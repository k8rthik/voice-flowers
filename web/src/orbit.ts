import { REST, about, homeFrom, isHome, moved, nearer, turned, type Point, type View } from './view.ts'

/** How quickly the picture catches up with the hand, and how quickly a flick runs down, per second. */
const CATCH_UP = 16, HOMING = 6, FRICTION = 3.4
/** A press that travels further than this is a drag and not a tap. */
const SLIP = 5
/** Held still this long before letting go, a drag has no flick left in it. In milliseconds. */
const STALE = 70
const FASTEST = 1500
/** Two fingers have to mean it before they twist the flower. */
const TWIST = 0.14
const LINE = 16
const KEY_TURN = 90, KEY_MOVE = 70
const STEP = 1.45

/** Safari reports a trackpad pinch this way, and nobody else does. */
interface Gesture extends UIEvent { scale: number; rotation: number; clientX: number; clientY: number }

/**
 * The hands on the flower. Drag to turn; drag with the right button, Shift or two fingers to move; scroll or pinch to
 * come closer to that spot; twist two fingers to roll. It stays as it was left until it is sent home.
 */
export class Orbit {
  /** What is on screen, easing after where the hands have put it. */
  view = REST
  /** Where on the page the flower sits when it has not been moved. */
  centre: Point = { x: innerWidth / 2, y: innerHeight / 2 }
  dragged = false
  private goal = REST
  private homing = false
  /** Pixels a second, carried on after a flick. */
  private speed: Point = { x: 0, y: 0 }
  private moving = false
  private travelled = 0
  private when = 0
  /** How far two fingers have turned since they came down, until it is enough to count. */
  private twist = 0
  private readonly fingers = new Map<number, Point>()

  constructor(private readonly surface: HTMLElement) {
    surface.addEventListener('contextmenu', e => e.preventDefault())
    surface.addEventListener('pointerdown', e => {
      surface.setPointerCapture(e.pointerId)
      if (!this.fingers.size) { this.dragged = false; this.travelled = 0 }
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.twist = 0
      this.homing = false
      this.speed = { x: 0, y: 0 }
      this.when = e.timeStamp
      this.moving = e.button > 0 || e.shiftKey
      surface.toggleAttribute('data-moving', this.moving)
    })
    surface.addEventListener('pointermove', e => {
      const was = this.fingers.get(e.pointerId)
      if (!was) return
      const before = this.grip(), dx = e.clientX - was.x, dy = e.clientY - was.y
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.travelled += Math.hypot(dx, dy)
      if (this.travelled > SLIP) this.dragged = true
      if (!this.dragged) return
      const after = this.grip()
      if (before && after) { this.hold(before, after); return }
      const passed = Math.max(4, e.timeStamp - this.when) / 1000, fresh = Math.min(1, passed * 30)
      const cap = (v: number) => Math.max(-FASTEST, Math.min(FASTEST, v))
      this.speed = { x: this.speed.x + (cap(dx / passed) - this.speed.x) * fresh, y: this.speed.y + (cap(dy / passed) - this.speed.y) * fresh }
      this.when = e.timeStamp
      this.push(dx, dy)
    })
    const release = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return
      /* Lifting one finger of two leaves the other holding, not flicking. */
      if (this.fingers.size || !this.dragged || e.timeStamp - this.when > STALE) this.speed = { x: 0, y: 0 }
      this.when = e.timeStamp
      this.twist = 0
      if (!this.fingers.size) surface.removeAttribute('data-moving')
    }
    surface.addEventListener('pointerup', release)
    surface.addEventListener('pointercancel', release)
    surface.addEventListener('wheel', e => {
      e.preventDefault()
      const unit = e.deltaMode ? LINE : 1
      this.speed = { x: 0, y: 0 }
      if (e.shiftKey) { this.set(moved(this.goal, -(e.deltaX || e.deltaY) * unit, e.deltaX ? -e.deltaY * unit : 0, this.across)); return }
      /* A trackpad pinch comes as a scroll with Ctrl, in much smaller steps. A mouse wheel comes in big ones. */
      const turn = Math.max(-120, Math.min(120, e.deltaY * unit))
      this.closer(Math.exp(-turn * (e.ctrlKey ? 0.011 : 0.0022)), this.from(e.clientX, e.clientY))
    }, { passive: false })
    let last = { scale: 1, rotation: 0 }
    surface.addEventListener('gesturestart', e => { e.preventDefault(); last = { scale: 1, rotation: 0 } })
    surface.addEventListener('gesturechange', e => {
      e.preventDefault()
      const { scale, rotation, clientX, clientY } = e as Gesture
      /* On a phone the fingers have already been followed. */
      if (!this.fingers.size) this.set(about(this.goal, this.from(clientX, clientY), scale / last.scale, 0, this.across))
      last = { scale, rotation }
    })
  }

  get away() { return !isHome(this.goal) }
  /** Go back to how it was first seen, at once if nobody is looking. */
  home(atOnce = false) {
    this.speed = { x: 0, y: 0 }
    this.goal = homeFrom(this.goal)
    this.homing = true
    if (atOnce) this.view = this.goal = REST
  }
  /** One step closer or further, about the middle of what is in view. */
  zoom(way: 1 | -1) { this.closer(STEP ** way, { x: 0, y: 0 }) }

  /** Keys: arrows turn, Shift and arrows move, + and - come closer and go back, 0 goes home. */
  key(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (way) {
      const by = e.shiftKey ? KEY_MOVE : KEY_TURN
      this.set(e.shiftKey ? moved(this.goal, way[0] * by, way[1] * by, this.across) : turned(this.goal, way[0] * by, way[1] * by, this.across))
    } else if (e.key === '+' || e.key === '=') this.zoom(1)
    else if (e.key === '-' || e.key === '_') this.zoom(-1)
    else if (e.key === '0' || e.key === 'Home') this.home()
    else return false
    return true
  }

  step(dt: number) {
    if (!this.fingers.size && (this.speed.x || this.speed.y)) {
      this.push(this.speed.x * dt, this.speed.y * dt)
      const keep = Math.exp(-dt * FRICTION)
      this.speed = Math.hypot(this.speed.x, this.speed.y) < 4 ? { x: 0, y: 0 } : { x: this.speed.x * keep, y: this.speed.y * keep }
    }
    this.view = nearer(this.view, this.goal, 1 - Math.exp(-dt * (this.homing ? HOMING : CATCH_UP)))
  }

  private get across() { return Math.min(this.surface.clientWidth, this.surface.clientHeight) }
  private from(x: number, y: number): Point { return { x: x - this.centre.x, y: y - this.centre.y } }
  private set(view: View) { this.goal = view; this.homing = false }
  private push(dx: number, dy: number) { this.set((this.moving ? moved : turned)(this.goal, dx, dy, this.across)) }
  private closer(by: number, at: Point) { this.set(about(this.goal, at, by, 0, this.across)) }

  /** Two fingers: move, come closer and twist, all at once. */
  private hold(before: Grip, after: Grip) {
    const turn = Math.atan2(Math.sin(after.angle - before.angle), Math.cos(after.angle - before.angle)), meant = Math.abs(this.twist) > TWIST
    if (!meant) this.twist += turn
    const slid = moved(this.goal, after.x - before.x, after.y - before.y, this.across)
    this.set(about(slid, this.from(after.x, after.y), after.spread / before.spread, meant ? turn : 0, this.across))
  }
  private grip(): Grip | null {
    const [a, b] = [...this.fingers.values()]
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) } : null
  }
}
interface Grip extends Point { spread: number; angle: number }
