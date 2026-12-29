import { Fft, hann } from './fft.ts'

/** Pitch by autocorrelation, after Boersma (1993), the method Praat uses. */
export const SAMPLE_RATE = 16_000
export const HOP = 160
const WINDOW = 640, SIZE = 2048
const FLOOR = 65, CEILING = 500
const SILENCE = 0.03, VOICING = 0.35, OCTAVE = 0.01, JUMP = 0.35, VOICE_CHANGE = 0.14
const CANDIDATES = 5
const FLATTEN = 0.8

interface Candidate { hz: number; strength: number }

export class PitchFinder {
  private readonly fft = new Fft(SIZE)
  private readonly window = hann(WINDOW)
  private readonly ownShape: Float64Array
  private readonly frame = new Float64Array(WINDOW)
  private readonly spectrum = new Float64Array(SIZE / 2 + 1)
  private readonly mirrored = new Float64Array(SIZE)
  private readonly lags = new Float64Array(SIZE / 2 + 1)

  constructor() {
    this.ownShape = this.correlate(this.window).slice()
  }

  private correlate(frame: Float64Array) {
    this.fft.power(frame, this.spectrum)
    /* A microphone that favours some frequencies can make a harmonic outshout the pitch itself. Flattening evens them out. */
    for (let k = 0; k < this.spectrum.length; k++) this.spectrum[k] = this.spectrum[k] ** FLATTEN
    return this.fft.evenInverse(this.spectrum, this.mirrored, this.lags)
  }

  /** Possible pitches for the 40 ms around a sample. The first candidate always means "no voice". */
  candidates(samples: Float32Array, centre: number, loudestPeak: number): Candidate[] {
    const start = centre - WINDOW / 2
    let mean = 0, peak = 0
    for (let i = 0; i < WINDOW; i++) mean += (samples[start + i] ?? 0) / WINDOW
    for (let i = 0; i < WINDOW; i++) {
      const x = (samples[start + i] ?? 0) - mean
      peak = Math.max(peak, Math.abs(x))
      this.frame[i] = x * this.window[i]
    }
    const quiet = Math.max(0, 2 - peak / Math.max(loudestPeak, 1e-6) / (SILENCE / (1 + VOICING)))
    const found: Candidate[] = [{ hz: 0, strength: VOICING + quiet }]
    if (peak < 1e-5) return found
    const r = this.correlate(this.frame)
    const at = (lag: number) => (r[lag] / r[0]) / (this.ownShape[lag] / this.ownShape[0])
    const peaks: Candidate[] = []
    for (let lag = Math.floor(SAMPLE_RATE / CEILING); lag <= Math.ceil(SAMPLE_RATE / FLOOR); lag++) {
      const a = at(lag - 1), b = at(lag), c = at(lag + 1)
      if (b < a || b <= c || b < 0.2) continue
      const shift = (0.5 * (a - c)) / (a - 2 * b + c)
      const height = Math.min(1, b - 0.25 * (a - c) * shift)
      const hz = SAMPLE_RATE / (lag + shift)
      peaks.push({ hz, strength: height + OCTAVE * Math.log2(hz / FLOOR) })
    }
    return [...found, ...peaks.sort((a, b) => b.strength - a.strength).slice(0, CANDIDATES)]
  }

  /** Hz every 10 ms, 0 where there is no voice, choosing the smoothest believable path. */
  track(samples: Float32Array): Float32Array {
    const frames = Math.floor(samples.length / HOP)
    let loudest = 0
    for (const x of samples) loudest = Math.max(loudest, Math.abs(x))
    const steps = Array.from({ length: frames }, (_, f) => this.candidates(samples, f * HOP + HOP / 2, loudest))
    let scores = steps[0]?.map(c => c.strength) ?? []
    const cameFrom: number[][] = [[]]
    for (let f = 1; f < frames; f++) {
      const links: number[] = [], next: number[] = []
      for (const here of steps[f]) {
        let best = -Infinity, link = 0
        steps[f - 1].forEach((before, i) => {
          const cost = !here.hz && !before.hz ? 0 : !here.hz || !before.hz ? VOICE_CHANGE : JUMP * Math.abs(Math.log2(here.hz / before.hz))
          if (scores[i] - cost > best) { best = scores[i] - cost; link = i }
        })
        links.push(link); next.push(best + here.strength)
      }
      cameFrom.push(links); scores = next
    }
    const out = new Float32Array(frames)
    let i = scores.indexOf(Math.max(...scores))
    for (let f = frames - 1; f >= 0; f--) { out[f] = steps[f][i].hz; i = cameFrom[f][i] ?? 0 }
    return out
  }
}
