import { REACH, TRACE_RATE, spokenSpan, type Line } from './trace.ts'

/**
 * The line a voice draws: a ribbon of silk pulled along by a pen with some weight to it.
 *
 * It is never cut. A voice opens it and moves it; a pause lets it gather to a single hair and drift home. Its threads are
 * fastened to the pen more or less loosely, so they fan apart while the pitch is moving and fall back together as it holds.
 */

/** How tightly threads follow the pen, in cycles a second, from one edge of the ribbon to the other, on a lap of USUAL_LAP seconds. */
const SLACK = [1.35, 0.95, 0.68, 0.48] as const, USUAL_LAP = 12
/** The hand holding the pen smooths things too, in seconds. */
const HAND = 0.11
export const THREADS = SLACK.length
/** Swelling is quicker than letting go. */
const SWELL_UP = 1.15, LET_GO = 0.6
/** Frames over which a ribbon grows from a point when it begins. */
const BEGINNING = 110
/** Frames without a voice before the pen starts for home, and how long it takes to get there. */
const PATIENCE = 22, HOMEWARD = 0.9
/** After a pause the pen is picked up gently: how loose the grip gets, and how long it takes to firm up, in seconds. */
const LOOSE = 0.42, FIRM = 0.7
/** Semitones from the usual pitch that take the pen most of the way across its band. */
const STRETCH = 6.5

/** Pitch as a place across the band, -1 to 1, that leaps can approach but never pass. */
export const across = (semitones: number) => Math.tanh(semitones / STRETCH)

export class Ribbon {
  /** For each frame, where each fastening is across the band and how fast it is moving. */
  readonly place: Float32Array
  readonly speed: Float32Array
  /** For each frame, how open the ribbon is, 0 to 1. */
  readonly open: Float32Array
  length = 0
  private readonly x = new Float64Array(THREADS)
  private readonly v = new Float64Array(THREADS)
  private goal = 0
  private quiet = Infinity
  private opened = 0
  private opening = 0
  private held = 0
  private grip = LOOSE
  private readonly tightness: number

  /** Room for this many frames, which will fill one lap. A slower lap squeezes the same movement into less space, so it is softened. */
  constructor(readonly capacity: number) {
    this.tightness = (USUAL_LAP / Math.max(3, capacity / TRACE_RATE)) ** 0.65
    this.place = new Float32Array(capacity * THREADS)
    this.speed = new Float32Array(capacity * THREADS)
    this.open = new Float32Array(capacity)
  }

  /** One hundredth of a second. Null when there is no voice. */
  step(goal: number | null, loudness: number) {
    if (this.length >= this.capacity) return
    const dt = 1 / TRACE_RATE
    if (goal === null) {
      this.quiet++
      if (this.quiet > PATIENCE) this.goal *= 1 - dt / HOMEWARD
    } else {
      this.quiet = 0
      this.goal = goal
    }
    this.grip += ((this.quiet > PATIENCE ? LOOSE : 1) - this.grip) * (1 - Math.exp(-dt / FIRM))
    this.held += (this.goal - this.held) * (1 - Math.exp(-dt / HAND))
    for (let k = 0; k < THREADS; k++) {
      const w = 2 * Math.PI * SLACK[k] * this.tightness * this.grip
      this.v[k] += (w * w * (this.held - this.x[k]) - 2 * w * this.v[k]) * dt
      this.x[k] += this.v[k] * dt
      this.place[this.length * THREADS + k] = this.x[k]
      this.speed[this.length * THREADS + k] = this.v[k]
    }
    /* Consonants are part of a word, so the ribbon only starts to let go once they have had time to pass. */
    const wanted = this.quiet < PATIENCE ? loudness : 0, w = 2 * Math.PI * (wanted > this.opened ? SWELL_UP : LET_GO)
    this.opening += (w * w * (wanted - this.opened) - 2 * w * this.opening) * dt
    this.opened = Math.max(0, this.opened + this.opening * dt)
    const t = Math.min(1, this.length / BEGINNING)
    this.open[this.length++] = this.opened * t * t * (3 - 2 * t)
  }
}

/** Lead the last frames to rest, so that the end of a lap runs into its beginning and the join cannot be found. */
function comeToRest(ribbon: Ribbon, frames: number) {
  const seam = Math.min(frames, ribbon.length - 1)
  for (let i = ribbon.length - seam; i < ribbon.length; i++) {
    const t = (i - (ribbon.length - seam)) / Math.max(1, seam - 1), keep = 1 - t * t * t * (t * (6 * t - 15) + 10)
    ribbon.open[i] *= keep
    for (let k = 0; k < THREADS; k++) { ribbon.place[i * THREADS + k] *= keep; ribbon.speed[i * THREADS + k] *= keep }
  }
}

/** The pen sets off just before the first word, and the ribbon has a moment to settle after the last. */
const LEAD = 25, TAIL = 95
/** Seconds a live lap keeps free at the end, so that even the longest recording has room to come home. */
export const HOMECOMING = 1.5
/** Weight makes the pen late, so for a recording we already know, it is told a little early. */
export const FORESIGHT = 26

export function loopSpan(line: Line): readonly [from: number, frames: number] {
  const [from, to] = spokenSpan(line), start = Math.max(0, from - LEAD)
  return [start, to - start + TAIL]
}

/** A whole recording as a ribbon whose end meets its beginning. Both are at rest there, so it closes by itself. */
export function loopOf(line: Line): Ribbon {
  const [from, frames] = loopSpan(line), ribbon = new Ribbon(frames)
  for (let i = 0; i < frames; i++) {
    const at = from + i + FORESIGHT
    ribbon.step((line.voiced[at] ?? 0) > 0.5 ? across((line.height[at] - 0.5) * 2 * REACH) : null, line.loud[at] ?? 0)
  }
  comeToRest(ribbon, TAIL)
  return ribbon
}

/** The voice has finished: carry an unfinished lap on round to where it began. Nothing already drawn is touched. */
export function completeLap(ribbon: Ribbon) {
  const left = ribbon.capacity - ribbon.length
  while (ribbon.length < ribbon.capacity) ribbon.step(null, 0)
  comeToRest(ribbon, left)
}
