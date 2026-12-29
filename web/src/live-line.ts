import { percentile } from './analysis/traits.ts'
import { Ribbon, across, completeLap } from './ribbon.ts'

const LOUD_RANGE = 30
/** Of the last tenth of a second, how much must be voiced to count as talking and not a click or a breath. */
const RECENT = 10, ENOUGH = 5
/** Setting the pen off takes surer evidence, or a rumbling room would do it. */
const FIRST_WORD = 18, SURE = 14
/** An octave slip is not a melody. */
const SLIP = 9

/** Turns a live voice into a ribbon. Every point is final the moment it is drawn. */
export class LiveLine {
  readonly ribbon: Ribbon
  /** Frames of silence before the first sound. The pen waits for it. */
  waited = 0
  private readonly recent: number[] = []
  private started = false
  private readonly sung: number[] = []
  private usual = 0
  private median = 0
  private top = -Infinity

  constructor(capacity: number) { this.ribbon = new Ribbon(capacity) }

  /** Loudness as the petals feel it. */
  get swell() { return this.ribbon.length ? this.ribbon.open[this.ribbon.length - 1] : 0 }

  /** They have finished talking. The pen carries on round to where it started. */
  finish() { completeLap(this.ribbon) }

  push(hz: number, level: number) {
    let step = hz > 0 ? 12 * Math.log2(hz) : NaN
    if (this.sung.length > 25 && Math.abs(step - this.usual) > SLIP) step = NaN
    if (!Number.isNaN(step)) {
      this.sung.push(step)
      if (this.sung.length < 60 || this.sung.length % 25 === 0) this.median = percentile(this.sung, 0.5)
      this.usual = this.sung.length < 25 ? this.median : this.usual + (this.median - this.usual) * 0.01
    }
    this.recent.push(step)
    if (this.recent.length > FIRST_WORD) this.recent.shift()
    this.started ||= this.recent.filter(s => !Number.isNaN(s)).length >= SURE
    if (!this.started) { this.waited++; return }
    const voiced = this.recent.slice(-RECENT).filter(s => !Number.isNaN(s)), talking = voiced.length >= ENOUGH
    if (talking) this.top = Math.max(level, this.top - 0.004)
    this.ribbon.step(talking ? across(percentile(voiced, 0.5) - this.usual) : null, Math.min(1, Math.max(0, (level - this.top + LOUD_RANGE) / LOUD_RANGE)))
  }
}
