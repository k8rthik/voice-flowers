import { percentile } from './analysis/traits.ts'
import { REACH, SPECK, SWELL, TRACE_RATE, type Line } from './trace.ts'

/** How long the pen waits before committing, in hundredths of a second: enough to tell a consonant from a pause. */
export const LOOKAHEAD = 18
const BRIDGE = 12
const LOUD_RANGE = 32
const WEIGHTS = Array.from({ length: 2 * LOOKAHEAD + 1 }, (_, i) => Math.exp(-(((i - LOOKAHEAD) / (LOOKAHEAD * 0.45)) ** 2) / 2))

/** A line drawn while someone talks. Each point is decided once, a moment after it is heard, and never moves again. */
export class LiveLine {
  readonly height: Float32Array
  readonly loud: Float32Array
  readonly voiced: Float32Array
  /** Points committed so far. The first is the first sound of a voice. */
  length = 0
  /** Frames of silence before it. */
  waited = 0
  /** Loudness as the petals feel it. */
  swell = 0
  private readonly steps: number[] = []
  private readonly levels: number[] = []
  private readonly sung: number[] = []
  private usual = 0
  private median = 0
  private top = -60
  private speed = 0

  constructor(readonly capacity: number) {
    this.height = new Float32Array(capacity).fill(0.5)
    this.loud = new Float32Array(capacity)
    this.voiced = new Float32Array(capacity)
  }

  push(hz: number, level: number) {
    let step = hz > 0 ? 12 * Math.log2(hz) : NaN
    /* An octave slip is not a melody. */
    if (this.sung.length > 20 && Math.abs(step - this.usual) > REACH * 1.3) step = NaN
    if (!Number.isNaN(step)) {
      this.sung.push(step)
      if (this.sung.length < 60 || this.sung.length % 25 === 0) this.median = percentile(this.sung, 0.5)
      /* The first syllable sets the middle of the band; after that it only drifts, so the pen is never yanked. */
      this.usual = this.sung.length < LOOKAHEAD ? this.median : this.usual + (this.median - this.usual) * 0.02
      this.top = Math.max(level, this.top - 0.004)
    }
    this.steps.push(step)
    this.levels.push(level)
    if (this.steps.length > LOOKAHEAD && this.length < this.capacity) this.commit(this.steps.length - 1 - LOOKAHEAD)
  }

  private commit(i: number) {
    if (!this.length && !this.steps.slice(i, i + BRIDGE).some(s => !Number.isNaN(s))) { this.waited++; return }
    let pitch = 0, pitchWeight = 0, loud = 0, loudWeight = 0, before = false, after = false, sung = 0
    for (let k = -LOOKAHEAD; k <= LOOKAHEAD; k++) {
      const step = this.steps[i + k], level = this.levels[i + k]
      if (level === undefined) continue
      const w = WEIGHTS[k + LOOKAHEAD]
      loud += w * Math.min(1, Math.max(0, (level - this.top + LOUD_RANGE) / LOUD_RANGE)); loudWeight += w
      if (Number.isNaN(step)) continue
      pitch += w * step; pitchWeight += w; sung++
      if (k <= 0 && k >= -BRIDGE) before = true
      if (k >= 0 && k <= BRIDGE) after = true
    }
    const last = Math.max(0, i - 1), n = this.length
    const goal = pitchWeight > 0 ? 0.5 + (pitch / pitchWeight - this.usual) / (2 * REACH) : this.height[last]
    /* The pen glides, so even a leap in pitch is a curve. After a pause it may start wherever it likes. */
    const lifted = this.voiced[last] < 0.05
    this.height[n] = lifted ? clamp(goal) : clamp(this.height[last] + (goal - this.height[last]) * 0.14)
    this.loud[n] = loud / loudWeight
    this.voiced[n] = this.voiced[last] + ((before && after && sung >= SPECK ? 1 : 0) - this.voiced[last]) * 0.3
    const omega = 2 * Math.PI * SWELL, dt = 1 / TRACE_RATE
    this.speed += (omega * omega * (this.loud[n] * this.voiced[n] - this.swell) - 2 * omega * this.speed) * dt
    this.swell = Math.max(0, this.swell + this.speed * dt)
    this.length++
  }

  asLine(): Line {
    const cut = (v: Float32Array) => v.slice(0, Math.max(1, this.length))
    return { seconds: this.length / TRACE_RATE, height: cut(this.height), loud: cut(this.loud), voiced: cut(this.voiced) }
  }
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))
