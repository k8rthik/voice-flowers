import * as ort from 'onnxruntime-web/wasm'
import runtime from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import model from '../models/voiceprint.onnx?url'
import { printOf, printOfPiece, together } from './analysis/print.ts'
import { listen, measure } from './analysis/traits.ts'
import { BANDS, unit, voiceprintFeatures } from './analysis/voiceprint.ts'
import population from './population.json'
import { traceOf, type Trace } from './trace.ts'
import { Population, placeAmong, type Voice } from './voice.ts'

/** Pieces arrive while someone talks, so that by the time they finish most of the work is done. */
export type Question = { kind: 'begin' } | { kind: 'piece'; samples: Float32Array } | { kind: 'finish'; samples: Float32Array }
/** The voiceprint is for this browser alone, to know the same voice again. */
export type Answer = { voice: Voice; trace: Trace; print: Float32Array } | { failed: 'quiet' | 'broken' }

ort.env.wasm.wasmPaths = { wasm: runtime }
ort.env.wasm.numThreads = 1
const session = ort.InferenceSession.create(model)
session.catch(() => {}) // reported when a recording is finished
const crowd = Population.parse(population)

async function voiceprint(speech: Float32Array): Promise<Float32Array> {
  const features = voiceprintFeatures(speech)
  const { last_hidden_state } = await (await session).run({ input_features: new ort.Tensor('float32', features, [1, features.length / BANDS, BANDS]) })
  return unit(last_hidden_state.data as Float32Array)
}

let prints: Float32Array[] = []

async function grow(samples: Float32Array): Promise<Answer> {
  const heard = listen(samples), found = measure(samples, heard)
  if (!found) return { failed: 'quiet' }
  const print = prints.length ? together(prints) : await printOf(samples, voiceprint)
  if (!print) return { failed: 'quiet' }
  return { voice: placeAmong(crowd, found.traits, print), trace: traceOf(samples, heard), print }
}

/* One thing at a time, in the order it was asked. */
let line = Promise.resolve()
addEventListener('message', ({ data }: MessageEvent<Question>) => {
  line = line.then(async () => {
    if (data.kind === 'begin') { prints = []; return }
    try {
      if (data.kind === 'finish') return postMessage(await grow(data.samples))
      const print = await printOfPiece(data.samples, voiceprint)
      if (print) prints.push(print)
    } catch (error) {
      console.error(error)
      if (data.kind === 'finish') postMessage({ failed: 'broken' } satisfies Answer)
    }
  })
})
