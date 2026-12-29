import { Fft, hann } from './fft.ts'
import { lowCut } from './lowcut.ts'
import { HOP, PitchFinder, SAMPLE_RATE } from './pitch.ts'

/** What an ear can pick out in how someone talks. */
export const TRAITS = ['pitch', 'melody', 'tone', 'breath', 'pace'] as const
export type Trait = (typeof TRAITS)[number]
export type TraitValues = Record<Trait, number>

export interface Listening { f0: Float32Array; level: Float32Array }
export interface Measurement { traits: TraitValues; speech: Float32Array }

const MIN_VOICED_FRAMES = 150
const semitones = (hz: number) => 12 * Math.log2(hz / 55)

export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort()
  const at = (sorted.length - 1) * p, low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

/** Pitch and loudness every 10 ms. */
export function listen(raw: Float32Array): Listening {
  const samples = raw.map(lowCut())
  const f0 = new PitchFinder().track(samples)
  const level = Float32Array.from(f0, (_, f) => {
    let sum = 0
    for (let i = f * HOP; i < (f + 1) * HOP; i++) sum += samples[i] ** 2
    return 10 * Math.log10(sum / HOP + 1e-10)
  })
  return { f0, level }
}

/** Frames where this person is talking: near a voiced sound and near their usual loudness. */
function talking({ f0, level }: Listening): number[] {
  const voicedLevels = level.filter((_, f) => f0[f] > 0)
  if (!voicedLevels.length) return []
  const own = percentile(voicedLevels, 0.9)
  const reach = 22
  const near = new Uint8Array(f0.length)
  f0.forEach((hz, f) => { if (hz > 0 && level[f] > own - 22) near.fill(1, Math.max(0, f - reach), f + reach) })
  return Array.from(near.keys()).filter(f => near[f])
}

/** Creaks and coughs can read as an octave off. Leave out what this voice could not have sung. */
function withoutSlips(f0: Float32Array, voiced: number[]): number[] {
  if (!voiced.length) return voiced
  const hz = voiced.map(f => f0[f])
  const low = 0.72 * percentile(hz, 0.25), high = 1.9 * percentile(hz, 0.75)
  return voiced.filter(f => f0[f] > low && f0[f] < high)
}

interface Timbre { frame: number; low: number; high: number; clarity: number }

/** At each voiced frame: energy below and above 1 kHz, and how clearly the pitch stands out from breath and noise. */
function timbre(samples: Float32Array, f0: Float32Array, voiced: number[], every: number): Timbre[] {
  const size = 1024, fft = new Fft(size), shape = hann(size)
  const frame = new Float64Array(size), power = new Float64Array(size / 2 + 1), logs = new Float64Array(size / 2 + 1)
  const mirrored = new Float64Array(size), cepstrum = new Float64Array(size / 2 + 1)
  const bin = (hz: number) => Math.round((hz * size) / SAMPLE_RATE)
  const out: Timbre[] = []
  for (let i = 0; i < voiced.length; i += every) {
    const f = voiced[i], start = f * HOP + HOP / 2 - size / 2
    if (start < 0 || start + size > samples.length) continue
    for (let k = 0; k < size; k++) frame[k] = samples[start + k] * shape[k]
    fft.power(frame, power)
    let low = 0, high = 0
    for (let k = bin(80); k < bin(1000); k++) low += power[k]
    for (let k = bin(1000); k < bin(5000); k++) high += power[k]
    for (let k = 0; k <= size / 2; k++) logs[k] = 10 * Math.log10(power[k] + 1e-9)
    fft.evenInverse(logs, mirrored, cepstrum)
    const lag = Math.round(SAMPLE_RATE / f0[f])
    let clarity = 0
    for (let q = Math.max(24, lag - 3); q <= Math.min(size / 2, lag + 3); q++) clarity = Math.max(clarity, cepstrum[q])
    out.push({ frame: f, low, high, clarity })
  }
  return out
}

/** Syllables show up as humps of loudness that carry a voice. A hump counts once it stands clear of the dips beside it. */
function syllables(level: Float32Array, f0: Float32Array, frames: number[]): number[] {
  const reach = 6, kernel = hann(2 * reach + 1), total = kernel.reduce((a, b) => a + b)
  const smooth = frames.map((_, i) => kernel.reduce((sum, w, k) => sum + w * level[frames[Math.min(frames.length - 1, Math.max(0, i + k - reach))]], 0) / total)
  const floor = percentile(smooth, 0.5) - 8, clear = 2.5
  const found: number[] = []
  let rising = true, crest = 0, dip = smooth[0]
  smooth.forEach((v, i) => {
    if (rising) {
      if (v > smooth[crest]) crest = i
      if (smooth[crest] - v < clear) return
      if (smooth[crest] > floor && f0[frames[crest]] > 0) found.push(frames[crest])
      rising = false; dip = v
    } else {
      dip = Math.min(dip, v)
      if (v - dip >= clear) { rising = true; crest = i }
    }
  })
  return found
}

function toneAndBreath(t: Timbre[]) {
  const sum = (read: (x: Timbre) => number) => t.reduce((s, x) => s + read(x), 0)
  return { tone: 10 * Math.log10(sum(x => x.high) / sum(x => x.low)), breath: -mean(t.map(x => x.clarity)) }
}

export const DRIFT_RATE = 20
/** Standard deviation, in seconds, of the window that counts as "now". About a phrase. */
const NOW = 0.55
/** How far a phrase must stray from the speaker's own average to count as fully different. */
export const STRAY: TraitValues = { pitch: 2, melody: 1, tone: 3, breath: 0.17, pace: 0.75 }
/** Hundredths of a second of voice the window needs before its reading is believed. */
const ENOUGH = 45

/**
 * How each trait, over the last phrase or so, differs from how this person sounds across the whole recording.
 * Twenty readings a second, -1 to 1, easing back to 0 through pauses.
 */
export function driftOf(samples: Float32Array, { f0, level }: Listening): Record<Trait, Float32Array> {
  const count = Math.max(1, Math.ceil((f0.length / 100) * DRIFT_RATE))
  const frames = talking({ f0, level }), voiced = withoutSlips(f0, frames.filter(f => f0[f] > 0))
  const colour = timbre(samples, f0, voiced, 2), beats = syllables(level, f0, frames)
  const read = (weight: (f: number) => number) => {
    let w = 0, notes = 0, squares = 0, low = 0, high = 0, cw = 0, clarity = 0, spoken = 0, beat = 0
    for (const f of voiced) { const k = weight(f), n = semitones(f0[f]); w += k; notes += k * n; squares += k * n * n }
    for (const c of colour) { const k = weight(c.frame); low += k * c.low; high += k * c.high; cw += k; clarity += k * c.clarity }
    for (const f of frames) spoken += weight(f)
    for (const f of beats) beat += weight(f)
    const pitch = notes / w
    const now: TraitValues = {
      pitch, melody: Math.sqrt(Math.max(0, squares / w - pitch * pitch)),
      tone: 10 * Math.log10(high / low), breath: -clarity / cw, pace: (100 * beat) / spoken,
    }
    return { now, trust: w / (w + ENOUGH) }
  }
  const usual = voiced.length ? read(() => 1).now : null
  const out = Object.fromEntries(TRAITS.map(t => [t, new Float32Array(count)])) as Record<Trait, Float32Array>
  if (!usual) return out
  for (let i = 0; i < count; i++) {
    const centre = (i * 100) / DRIFT_RATE
    const { now, trust } = read(f => { const d = (f - centre) / (NOW * 100); return d * d > 12 ? 0 : Math.exp((-d * d) / 2) })
    for (const t of TRAITS) { const away = (now[t] - usual[t]) / STRAY[t]; out[t][i] = Number.isFinite(away) ? Math.tanh(away) * trust : 0 }
  }
  /* Edges of the window can still arrive abruptly, at the start of a recording above all. */
  const eased = (v: Float32Array) => v.map((_, i) => mean(Array.from(v.subarray(Math.max(0, i - 5), i + 6))))
  return Object.fromEntries(TRAITS.map(t => [t, eased(out[t])])) as Record<Trait, Float32Array>
}

/** Null when there is too little voice to describe. */
export function measure(samples: Float32Array, heard = listen(samples)): Measurement | null {
  const { f0, level } = heard
  const frames = talking(heard)
  const voiced = withoutSlips(f0, frames.filter(f => f0[f] > 0))
  if (voiced.length < MIN_VOICED_FRAMES) return null
  const notes = voiced.map(f => semitones(f0[f]))
  const speech = new Float32Array(frames.length * HOP)
  frames.forEach((f, i) => speech.set(samples.subarray(f * HOP, (f + 1) * HOP), i * HOP))
  const traits = {
    pitch: percentile(notes, 0.5),
    melody: percentile(notes, 0.85) - percentile(notes, 0.15),
    ...toneAndBreath(timbre(samples, f0, voiced, 3)),
    pace: syllables(level, f0, frames).length / (frames.length / 100),
  }
  return Object.values(traits).every(Number.isFinite) ? { traits, speech } : null
}
