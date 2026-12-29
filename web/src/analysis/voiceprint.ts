import { Fft } from './fft.ts'
import { SAMPLE_RATE } from './pitch.ts'

/** Input features for WeSpeaker's ResNet34-LM, which turns speech into 256 numbers that identify the speaker. */
export const BANDS = 80
export const VOICEPRINT_SIZE = 256
const FRAME = 400, STEP = 160, SIZE = 512
const LONGEST = 30 * SAMPLE_RATE

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700)

const filters = (() => {
  const low = mel(20), width = (mel(SAMPLE_RATE / 2) - low) / (BANDS + 1)
  return Array.from({ length: BANDS }, (_, b) => {
    const left = low + b * width, bins: Array<readonly [bin: number, weight: number]> = []
    for (let k = 0; k < SIZE / 2; k++) {
      const x = (mel((k * SAMPLE_RATE) / SIZE) - left) / width
      if (x > 0 && x < 2) bins.push([k, x <= 1 ? x : 2 - x])
    }
    return bins
  })
})()

/** Kaldi-style log mel energies, frames x 80, with each band centred on zero. */
export function voiceprintFeatures(speech: Float32Array): Float32Array {
  const input = speech.subarray(0, LONGEST)
  const frames = 1 + Math.floor((input.length - FRAME) / STEP)
  if (frames < 100) throw new Error('A voiceprint needs at least a second of speech.')
  const window = Float64Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)))
  const fft = new Fft(SIZE), frame = new Float64Array(FRAME), power = new Float64Array(SIZE / 2 + 1)
  const out = new Float32Array(frames * BANDS), sums = new Float64Array(BANDS)
  for (let f = 0; f < frames; f++) {
    let mean = 0
    for (let i = 0; i < FRAME; i++) mean += (input[f * STEP + i] * 32768) / FRAME
    for (let i = 0; i < FRAME; i++) frame[i] = input[f * STEP + i] * 32768 - mean
    for (let i = FRAME - 1; i > 0; i--) frame[i] -= 0.97 * frame[i - 1]
    frame[0] -= 0.97 * frame[0]
    for (let i = 0; i < FRAME; i++) frame[i] *= window[i]
    fft.power(frame, power)
    filters.forEach((bins, b) => {
      let energy = 0
      for (const [k, w] of bins) energy += power[k] * w
      const v = Math.log(Math.max(energy, 1.1920929e-7))
      out[f * BANDS + b] = v; sums[b] += v / frames
    })
  }
  for (let f = 0; f < frames; f++) for (let b = 0; b < BANDS; b++) out[f * BANDS + b] -= sums[b]
  return out
}

export function unit(vector: ArrayLike<number>): Float32Array {
  let length = 0
  for (let i = 0; i < vector.length; i++) length += vector[i] ** 2
  return Float32Array.from(vector, v => v / Math.sqrt(length))
}
