/** How quickly petals take up a breeze and settle after it, per second. */
const RISE = 5, SETTLE = 2.4, FOLLOW = 7
/** How much of the breeze is left when the hand is still. */
const STILL_HAND = 0.55
const GONE = 0.004

/** Where the hand is over a flower, from its centre, and how far the petals have answered, 0 to 1. */
export interface Stir { x: number; y: number; strength: number }
export interface Spot { x: number; y: number }

/** A pointer over the page. A brisk one stirs more than one that is still. */
export class Hand {
  at: Spot | null = null
  private gust = 0
  move(x: number, y: number) {
    if (this.at) this.gust = Math.min(1, this.gust + Math.hypot(x - this.at.x, y - this.at.y) / 260)
    this.at = { x, y }
  }
  leave() { this.at = null }
  step(passed: number) { this.gust *= Math.exp(-1.6 * passed) }
  get strength() { return STILL_HAND + (1 - STILL_HAND) * this.gust }
}

/** One frame of petals answering a hand at `over`, or settling once it has gone. Null when they are still again. */
export function stirred(was: Stir | null, over: Spot | null, strength: number, passed: number): Stir | null {
  if (!was) return over && { ...over, strength: 0 }
  const ease = 1 - Math.exp(-(over ? RISE : SETTLE) * passed), follow = over ? 1 - Math.exp(-FOLLOW * passed) : 0, to = over ?? was
  const next = { x: was.x + (to.x - was.x) * follow, y: was.y + (to.y - was.y) * follow, strength: was.strength + ((over ? strength : 0) - was.strength) * ease }
  return !over && next.strength < GONE ? null : next
}
