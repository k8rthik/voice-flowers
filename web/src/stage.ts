import type { TraitValues } from './analysis/traits.ts'
import { Hand, stirred, type Stir } from './breeze.ts'
import { Flower, QUALITY, type Moment } from './flower.ts'
import { Orbit } from './orbit.ts'
import { between, inTheMoment, formOf, type Form } from './form.ts'
import type { LiveLine } from './live-line.ts'
import { FORESIGHT, loopSpan } from './ribbon.ts'
import { TRACE_RATE, driftAt, sample, swellOf, type Trace } from './trace.ts'
import type { Voice } from './voice.ts'

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
export const phone = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700
const BUD = 0.34
/** How far from the centre, in petal lengths, the pointer still stirs the flower. */
const WITHIN = 1.1
const STILL: TraitValues = { pitch: 0, melody: 0, tone: 0, breath: 0, pace: 0 }

/** What the pen is doing. "drawn" leaves a finished line in place. */
export type Pen =
  | { kind: 'away' }
  | { kind: 'following'; at: (wall: number) => number }
  | { kind: 'live'; line: LiveLine }
  | { kind: 'drawn' }

const PLAIN: Form = formOf({ version: 4, traits: { pitch: 0.4, melody: 0.4, tone: 0.5, breath: 0.15, pace: 0.5 }, fingerprint: [0.5, 0.5, 0.5, 0.5] })

/** Owns the flower on screen and eases it between states. The rest of the page only says what should be true. */
export class Stage {
  readonly orbit: Orbit
  pen: Pen = { kind: 'away' }
  opened = false
  coloured = false
  /** Something is being worked out, so the bud stirs. */
  waiting = false
  /** Nothing is drawn while something else covers the stage. */
  paused = false
  onFrame: (wall: number) => void = () => {}
  private readonly flower: Flower
  private form = PLAIN
  private goal = PLAIN
  private trace: Trace | null = null
  /** Seconds of line drawn each second, while the pen is on its own. */
  private pace = 1
  /** When the first sound comes, in seconds. */
  private from = 0
  private now = STILL
  private swell = new Float32Array(1)
  /** Pixels taken by words and controls, which the flower keeps clear of. */
  private covered = { bottom: 0, right: 0 }
  private shift = { x: 0, y: 0, scale: 1 }
  private readonly hand = new Hand()
  private stir: Stir | null = null
  private ratio = Math.min(devicePixelRatio, 2)
  private moment: Moment = { time: 0, grow: BUD, colour: 0, line: 0, drawn: 0, lap: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, yaw: 0, pitch: 0, zoom: 1 }
  private last = performance.now()
  private readonly paces: number[] = []

  constructor(canvas: HTMLCanvasElement) {
    this.orbit = new Orbit(canvas)
    canvas.addEventListener('pointermove', e => {
      /* Turning the flower with a mouse is not brushing past it. A finger can only do both. */
      if (e.pointerType === 'mouse' && e.buttons) this.hand.leave()
      else this.hand.move(e.clientX, e.clientY)
    })
    for (const end of ['pointerleave', 'pointercancel']) canvas.addEventListener(end, () => this.hand.leave())
    canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') this.hand.leave() })
    this.flower = new Flower(canvas, phone ? QUALITY.phone : QUALITY.desktop)
    this.flower.shape(PLAIN)
    addEventListener('resize', () => this.resize())
    this.resize()
    requestAnimationFrame(this.frame)
  }

  /** Grow towards this voice. The form morphs there, so it is easy to see what changed. */
  become(voice: Voice | null) { this.goal = voice ? formOf(voice) : PLAIN }
  /** Take the form on at once. For use while the bud is closed and there is nothing to see. */
  be(voice: Voice | null) { this.become(voice); this.form = this.goal; this.flower.shape(this.form) }
  /** A finished recording. If its line was drawn live, that line stays exactly as it is. */
  setTrace(trace: Trace, live?: LiveLine) {
    this.trace = trace
    this.swell = swellOf(trace) as Float32Array<ArrayBuffer>
    if (live) { this.from = (live.waited - FORESIGHT) / TRACE_RATE; return }
    const [from, frames] = loopSpan(trace)
    this.from = from / TRACE_RATE
    this.flower.trace(trace)
    this.moment = { ...this.moment, lap: frames / TRACE_RATE }
  }
  /** An empty line, to be drawn as someone talks. */
  drawLive(line: LiveLine) {
    this.trace = null
    this.now = STILL
    this.flower.beginLine(line.ribbon.capacity)
    this.moment = { ...this.moment, line: 0, drawn: 0, lap: line.ribbon.capacity / TRACE_RATE, swell: 0 }
    this.pen = { kind: 'live', line }
  }
  /** They have finished talking: the pen carries on round to where it began. */
  bringHome(line: LiveLine) {
    line.finish()
    this.flower.extendLine(line)
    this.pen = { kind: 'drawn' }
  }
  /** Close to a bud with nothing left of the last flower, for when nobody can see it happen. */
  startAfresh() {
    this.opened = this.coloured = false
    this.orbit.home(true)
    this.now = STILL
    this.be(null)
    this.moment = { ...this.moment, grow: BUD, colour: 0, line: 0, swell: 0, listening: 0 }
  }

  keepClear(bottom: number, right: number) { this.covered = { bottom, right } }

  private framing() {
    const { bottom, right } = this.covered
    return { x: right / 2 / innerWidth, y: bottom / 2 / innerHeight, scale: Math.min(1, Math.min(innerWidth - right, innerHeight - bottom) / Math.min(innerWidth, innerHeight)) }
  }

  private resize() { this.flower.resize(innerWidth, innerHeight, this.ratio) }

  private readonly frame = (ms: number) => {
    requestAnimationFrame(this.frame)
    const dt = Math.min(0.1, Math.max(0, (ms - this.last) / 1000)), wall = ms / 1000
    this.last = ms
    if (this.paused) return
    this.onFrame(wall)
    const towards = (from: number, to: number, speed: number) => from + (to - from) * (1 - Math.exp(-dt * speed))
    const { pen, moment: m, trace } = this

    if (this.form !== this.goal) {
      const next = between(this.form, this.goal, 1 - Math.exp(-dt * 4.5))
      const settled = Object.entries(this.goal).every(([k, v]) => Math.abs(v - next[k as keyof Form]) < 0.002 * Math.max(1, Math.abs(v)))
      this.form = settled ? this.goal : next
    }
    const goal = this.framing()
    const { view } = this.orbit
    this.shift = { x: towards(this.shift.x, goal.x, 4), y: towards(this.shift.y, goal.y, 4), scale: towards(this.shift.scale, goal.scale, 4) }
    this.orbit.centre = { x: innerWidth * (0.5 - this.shift.x), y: innerHeight * (0.5 - this.shift.y) }
    this.orbit.step(dt)
    /* Looking closely, the idle sway would be a lurch. */
    const sway = calm ? 0 : 1 / Math.max(1, view.zoom)

    const at = pen.kind === 'following' ? pen.at(wall) : 0
    const listening = pen.kind === 'following' || pen.kind === 'live'
    if (listening) this.pace = 1
    const heard = pen.kind === 'following' && trace ? sample(this.swell, at) : pen.kind === 'live' ? pen.line.swell : 0
    if (pen.kind === 'live') this.flower.extendLine(pen.line)
    /* While a recording plays, the flower takes on the way it is being spoken. */
    if (pen.kind === 'following' && trace) this.now = driftAt(trace, at)
    this.flower.shape(inTheMoment(this.form, Object.fromEntries(Object.entries(this.now).map(([t, v]) => [t, v * m.listening])) as TraitValues))
    const time = m.time + dt * (calm ? 0.3 : 1)
    this.moment = {
      time,
      grow: towards(m.grow, this.opened ? 1 : this.waiting ? BUD + 0.07 + 0.05 * Math.sin(time * 4) : BUD, this.waiting ? 3 : 1.1),
      colour: towards(m.colour, this.coloured ? 1 : 0, 1.4),
      line: towards(m.line, pen.kind === 'away' ? 0 : 1, 3),
      drawn: pen.kind === 'following' ? Math.max(0, at - this.from) : pen.kind === 'live' ? this.livePen(m.drawn, dt, pen.line) : pen.kind === 'drawn' ? this.glideHome(m, dt) : m.drawn,
      lap: m.lap,
      pinch: towards(m.pinch, listening || (pen.kind === 'drawn' && m.drawn < m.lap) ? 1 : 0, 3),
      /* A finished circle is lit all the way round, so when playback starts it dims from there instead of going dark. */
      ahead: towards(m.ahead, pen.kind === 'following' ? 0.05 : pen.kind !== 'drawn' ? 0 : m.drawn < m.lap ? m.ahead : 0.52, 3),
      swell: pen.kind === 'live' ? towards(m.swell, heard, 8) : heard,
      listening: towards(m.listening, listening ? 1 : 0, 2.5),
      yaw: view.yaw + sway * 0.05 * Math.sin(time * 0.17),
      pitch: view.pitch + sway * 0.03 * Math.sin(time * 0.13),
      zoom: 1,
      lens: view.zoom,
      roll: view.roll,
    }
    this.flower.aim(this.shift.x - view.x / innerWidth, this.shift.y - view.y / innerHeight)
    this.ruffle(dt)
    this.flower.draw({ ...this.moment, breeze: this.stir ? { angle: Math.atan2(this.stir.y, this.stir.x), strength: this.stir.strength * (1 - 0.6 * this.moment.listening), seconds: wall } : undefined, zoom: this.moment.zoom * this.shift.scale })
    this.keepPace(dt)
  }

  /** Petals stir where the pointer passes over the open flower. */
  private ruffle(dt: number) {
    if (calm) return
    this.hand.step(dt)
    const { at } = this.hand, spot = at && this.moment.grow > 0.75 ? this.flower.under(at.x, at.y) : null
    this.stir = stirred(this.stir, spot && Math.hypot(spot.x, spot.y) < WITHIN ? spot : null, this.hand.strength, dt)
  }

  /** Gathers speed over whatever is left of the lap, then eases in to the place it started. */
  private glideHome({ drawn, lap }: Moment, dt: number) {
    const left = lap - drawn, goal = left > 0 ? Math.min(13, Math.max(1.6, left * 2.4)) : 2.5
    this.pace += (goal - this.pace) * (1 - Math.exp(-dt * 4.5))
    return drawn + this.pace * dt
  }

  /** Sound arrives in bursts, so the pen keeps its own steady pace and only leans towards what has been committed. */
  private livePen(drawn: number, dt: number, line: LiveLine) {
    const ready = line.ribbon.length / TRACE_RATE, slack = ready - drawn
    return Math.min(ready, drawn + dt * (slack > 0.5 ? 4 : 1 + 2 * (slack - 0.06)))
  }

  /** Trade sharpness for smoothness on slower devices. */
  private keepPace(dt: number) {
    if (document.visibilityState !== 'visible' || dt >= 0.1) return
    this.paces.push(dt)
    if (this.paces.length < 60) return
    const typical = this.paces.sort((a, b) => a - b)[30]
    this.paces.length = 0
    if (typical > 1 / 40 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.35); this.resize() }
  }
}
