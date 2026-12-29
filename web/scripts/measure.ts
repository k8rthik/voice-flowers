/**
 * Measure every recording of every speaker. Reruns only speakers that are missing.
 *   node scripts/measure.ts capture <thread folder> | librispeech <folder> | meetings <folder>
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import * as ort from 'onnxruntime-node'
import { SAMPLE_RATE } from '../src/analysis/pitch.ts'
import { printOf } from '../src/analysis/print.ts'
import { TRAITS, measure } from '../src/analysis/traits.ts'
import { BANDS, unit, voiceprintFeatures } from '../src/analysis/voiceprint.ts'

/** Studio recordings make a round trip through Opus first, so they carry the same losses as a voice note. */
interface Job { files: string[]; studio: boolean; from?: number; seconds?: number }
interface Row { name: string; traits?: number[]; voiceprint?: number[]; skipped?: string }

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
/** Measurements from different versions of the analyser must never be mixed, so each version keeps its own folder. */
const ANALYSER = ['../models/voiceprint.onnx', ...['downsample', 'fft', 'lowcut', 'pitch', 'print', 'traits', 'voiceprint'].map(f => `../src/analysis/${f}.ts`)]
const version = ANALYSER.reduce((hash, f) => hash.update(readFileSync(here(f))), createHash('sha256')).digest('hex').slice(0, 10)
export const FEATURES = here(`../../data/features/${version}/`)
const RAW = ['-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le']

export function ffmpeg(args: string[], input?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile('ffmpeg', ['-v', 'error', ...args], { encoding: 'buffer', maxBuffer: 1 << 28 },
      (error, stdout, stderr) => (error ? reject(new Error(stderr.toString().trim() || error.message)) : resolve(stdout)))
    if (input) { child.stdin!.on('error', () => {}); child.stdin!.end(input) }
  })
}

export async function decode(job: Job): Promise<Float32Array> {
  const span = job.seconds ? ['-ss', String(job.from ?? 0), '-t', String(job.seconds)] : []
  let raw: Buffer = Buffer.concat(await Promise.all(job.files.map(file => ffmpeg([...span, '-i', file, ...RAW, '-']))))
  if (job.studio) raw = await ffmpeg(['-f', 'ogg', '-i', '-', ...RAW, '-'], await ffmpeg([...RAW, '-i', '-', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', '-'], raw))
  return pcm(raw)
}
export const pcm = (raw: Buffer) => new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.byteLength & ~3)))

let session: ort.InferenceSession | undefined
export async function describe(samples: Float32Array) {
  const found = measure(samples)
  if (!found) return null
  session ??= await ort.InferenceSession.create(here('../models/voiceprint.onnx'), { intraOpNumThreads: 1 })
  const print = await printOf(samples, async speech => {
    const features = voiceprintFeatures(speech)
    const { last_hidden_state } = await session!.run({ input_features: new ort.Tensor('float32', features, [1, features.length / BANDS, BANDS]) })
    return unit(last_hidden_state.data as Float32Array)
  })
  return print && { traits: TRAITS.map(t => found.traits[t]), voiceprint: Array.from(print, v => Number(v.toFixed(5))) }
}

const listing = (folder: string) => readdirSync(folder).filter(f => !f.startsWith('.')).sort()

const SOURCES: Record<string, (root: string) => Map<string, Job[]>> = {
  capture(root) {
    const messages: Array<{ kind: string; sender: string; audio: string | null }> = JSON.parse(readFileSync(join(root, 'thread.json'), 'utf8')).messages
    const notes = messages.filter(m => m.kind === 'voice' && m.audio && existsSync(join(root, m.audio)))
    return Map.groupBy(notes, m => m.sender).entries().reduce((all, [sender, own]) => all.set(sender, own.map(m => ({ files: [join(root, m.audio!)], studio: false }))), new Map<string, Job[]>())
  },
  /** Three utterances in a row make one piece about as long as a voice note. */
  librispeech(root) {
    const jobs = new Map<string, Job[]>()
    for (const set of ['dev-clean', 'test-clean']) for (const speaker of listing(join(root, set))) {
      const files = listing(join(root, set, speaker)).flatMap(book => listing(join(root, set, speaker, book)).filter(f => f.endsWith('.flac')).map(f => join(root, set, speaker, book, f)))
      const threes = Array.from({ length: Math.floor(files.length / 3) }, (_, i) => files.slice(i * 3, i * 3 + 3))
      jobs.set(`ref-read-${speaker}`, threes.filter((_, i) => i % Math.max(1, Math.floor(threes.length / 4)) === 0).slice(0, 4).map(files => ({ files, studio: true })))
    }
    return jobs
  },
  meetings(root) {
    return new Map(listing(root).filter(f => f.endsWith('.flac')).map(f => [`ref-talk-${f.slice(0, -5)}`, [0, 60, 120, 180].map(from => ({ files: [join(root, f)], studio: true, from, seconds: 60 }))]))
  },
}

async function work(job: Job): Promise<Row> {
  const name = job.files[0].split('/').at(-1)! + (job.from === undefined ? '' : `@${job.from}`)
  try {
    const found = await describe(await decode(job))
    return found ? { name, ...found } : { name, skipped: 'too little voice' }
  } catch (error) {
    return { name, skipped: (error as Error).message }
  }
}

async function main() {
  const [kind, root] = process.argv.slice(2)
  if (!SOURCES[kind] || !root) { console.error(`usage: node scripts/measure.ts ${Object.keys(SOURCES).join('|')} <folder>`); process.exit(1) }
  mkdirSync(FEATURES, { recursive: true })
  const pending = [...SOURCES[kind](root)].filter(([speaker]) => !existsSync(join(FEATURES, `${speaker}.json`)))
  const queue = pending.flatMap(([speaker, jobs]) => jobs.map(job => ({ speaker, job })))
  const rows = new Map<string, Row[]>()
  await Promise.all(Array.from({ length: Math.min(queue.length, Math.max(1, availableParallelism() - 2)) }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url))
    let speaker = ''
    const next = () => {
      const item = queue.shift()
      if (!item) { void worker.terminate(); return resolve() }
      speaker = item.speaker
      worker.postMessage(item.job)
    }
    worker.on('message', (row: Row) => { rows.set(speaker, [...(rows.get(speaker) ?? []), row]); next() })
    worker.on('error', reject)
    next()
  })))
  let kept = 0, total = 0
  for (const [speaker, all] of rows) {
    const good = all.filter(r => r.traits).sort((a, b) => a.name.localeCompare(b.name))
    kept += good.length; total += all.length
    if (good.length) writeFileSync(join(FEATURES, `${speaker}.json`), JSON.stringify(good))
  }
  if (!pending.length) return console.log('Already measured by this version of the analyser.')
  console.log(`${rows.size} speakers, kept ${kept} of ${total} recordings`)
}

if (!isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) parentPort!.on('message', async (job: Job) => parentPort!.postMessage(await work(job)))
else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) await main()
