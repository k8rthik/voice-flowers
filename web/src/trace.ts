import { z } from 'zod'
import { HOP, SAMPLE_RATE } from './analysis/pitch.ts'
import { DRIFT_RATE, TRAITS, driftOf, percentile, type Listening, type Trait, type TraitValues } from './analysis/traits.ts'

/** What was said, as one line: how high, how loud and whether there was a voice, 100 times a second. */
export interface Line { seconds: number; height: Float32Array; loud: Float32Array; voiced: Float32Array }
/** The line, and how far each trait strays from the speaker's own average as they go. */
export interface Trace extends Line { drift: Record<Trait, Float32Array> }

export const TRACE_RATE = SAMPLE_RATE / HOP
/** Semitones either side of the speaker's usual pitch that fit in the band around the flower. */
export const REACH = 10
/** How quickly petals follow a phrase, in cycles a second. */
export const SWELL = 1.1
/** Gaps shorter than this, in hundredths of a second, are consonants. Longer ones are pauses. */
const SHORT_GAP = 26
/** Anything voiced for less than this is a click or a breath, not a stroke worth drawing. */
export const SPECK = 14

function smooth(values: Float32Array, reach: number): Float32Array {
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-(((i - reach) / (reach * 0.5)) ** 2) / 2))
  return values.map((_, i) => {
    let sum = 0, total = 0
    for (let k = -reach; k <= reach; k++) if (values[i + k] !== undefined) { sum += values[i + k] * weights[k + reach]; total += weights[k + reach] }
    return sum / total
  })
}

export function traceOf(samples: Float32Array, heard: Listening): Trace {
  return { ...lineOf(heard), drift: driftOf(samples, heard) }
}

/** The usual pitch sits mid-band and a semitone is always the same distance, so a flat voice draws a flat line. */
export function lineOf({ f0, level }: Listening): Line {
  const frames = f0.length
  const sung = f0.filter(hz => hz > 0)
  if (!sung.length) return { seconds: frames / TRACE_RATE, height: new Float32Array(frames).fill(0.5), loud: new Float32Array(frames), voiced: new Float32Array(frames) }
  const usual = percentile(sung, 0.5)
  const steps = Float32Array.from(f0, hz => (hz > 0 ? 12 * Math.log2(hz / usual) : NaN))
  const voiced = Float32Array.from(steps, s => (Number.isNaN(s) || Math.abs(s) > REACH * 1.3 ? 0 : 1))

  /* Carry the line across consonants, and leave real pauses as gaps. */
  let last = -1
  const held = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    if (!voiced[f]) { held[f] = last < 0 ? 0 : steps[last]; continue }
    const from = last < 0 ? steps[f] : steps[last]
    for (let g = last + 1; g < f; g++) {
      held[g] = from + ((steps[f] - from) * (g - last)) / (f - last)
      if (last >= 0 && f - last <= SHORT_GAP) voiced[g] = 1
    }
    held[f] = steps[f]; last = f
  }
  for (let f = 0; f < frames;) {
    let end = f
    while (end < frames && voiced[end]) end++
    if (end - f < SPECK) voiced.fill(0, f, end)
    f = end + 1
  }
  const top = percentile(level, 0.97), floor = Math.max(percentile(level, 0.05) + 4, top - 32)
  return {
    seconds: frames / TRACE_RATE,
    height: smooth(held, 26).map(s => Math.min(1, Math.max(0, 0.5 + s / (2 * REACH)))),
    loud: smooth(level.map(l => Math.min(1, Math.max(0, (l - floor) / (top - floor)))), 18),
    voiced: smooth(voiced, 6),
  }
}

/** Frames from the first sound of a voice to the last. Only this much goes round the circle, so silence leaves no gap. */
export function spokenSpan({ voiced }: Pick<Line, 'voiced'>): readonly [from: number, to: number] {
  const from = voiced.findIndex(v => v > 0.5), to = voiced.findLastIndex(v => v > 0.5)
  return from < 0 ? [0, voiced.length - 1] : [from, to]
}

/** The spoken part of a line, with its end led back round to its beginning so that the circle closes. */
export function closedLoop(line: Line): Line {
  const [from, to] = spokenSpan(line), cut = (v: Float32Array) => v.slice(from, to + 1)
  const height = cut(line.height), loud = cut(line.loud), voiced = cut(line.voiced), last = height.length - 1
  const seam = Math.min(45, Math.floor(last * 0.12)), edge = Math.min(12, seam)
  for (let k = 0; k <= seam; k++) {
    const t = 1 - k / Math.max(1, seam), ease = t * t * (3 - 2 * t), i = last - k
    height[i] += (height[0] - height[i]) * ease
    loud[i] += (loud[0] - loud[i]) * ease
    if (k <= edge) { voiced[i] = 1; voiced[k] = 1 }
  }
  return { seconds: height.length / TRACE_RATE, height, loud, voiced }
}

/** Loudness as the petals feel it: a swell for each phrase, not a jolt for each syllable. */
export function swellOf(trace: Line): Float32Array {
  const out = new Float32Array(trace.loud.length)
  let x = 0, v = 0
  const omega = 2 * Math.PI * SWELL, dt = 1 / TRACE_RATE
  trace.loud.forEach((goal, i) => { v += (omega * omega * (goal * trace.voiced[i] - x) - 2 * omega * v) * dt; x += v * dt; out[i] = Math.max(0, x) })
  return out
}

export function sample(values: Float32Array, seconds: number, rate = TRACE_RATE): number {
  const at = seconds * rate, i = Math.floor(at)
  if (at < 0 || i >= values.length) return 0
  return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * (at - i)
}

export const driftAt = (trace: Trace, seconds: number) =>
  Object.fromEntries(TRAITS.map(t => [t, sample(trace.drift[t], seconds, DRIFT_RATE)])) as TraitValues

/** Stored in a page as bytes. */
const pack = (v: Float32Array, low = 0) => btoa(String.fromCharCode(...Uint8Array.from(v, x => Math.round((255 * (x - low)) / (1 - low)))))
const unpack = (s: string, low = 0) => Float32Array.from(atob(s), c => low + ((1 - low) * c.charCodeAt(0)) / 255)

export const Packed = z.object({
  seconds: z.number().positive(), height: z.string(), loud: z.string(), voiced: z.string(),
  drift: z.object({ pitch: z.string(), melody: z.string(), tone: z.string(), breath: z.string(), pace: z.string() }),
})
export const packTrace = (t: Trace): z.infer<typeof Packed> => ({
  seconds: t.seconds, height: pack(t.height), loud: pack(t.loud), voiced: pack(t.voiced),
  drift: Object.fromEntries(TRAITS.map(k => [k, pack(t.drift[k], -1)])) as Record<Trait, string>,
})
export function unpackTrace(input: unknown): Trace {
  const p = Packed.parse(input)
  const trace: Trace = {
    seconds: p.seconds, height: unpack(p.height), loud: unpack(p.loud), voiced: unpack(p.voiced),
    drift: Object.fromEntries(TRAITS.map(k => [k, unpack(p.drift[k], -1)])) as Record<Trait, Float32Array>,
  }
  if (trace.height.length !== trace.loud.length || trace.loud.length !== trace.voiced.length || !trace.loud.length) throw new Error('This recording is incomplete.')
  return trace
}
