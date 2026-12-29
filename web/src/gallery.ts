import { Flower } from './flower.ts'
import { formOf } from './form.ts'
import { GalleryError, decode, isMine, list, type Entry } from './gallery-store.ts'
import { lanesFor, lapOf, placeOf } from './lanes.ts'

const SIZE = 720, QUALITY = { strands: 9000, segments: 64 }
/** Pixels a second: slow enough to follow one flower across. */
const DRIFT = 16
/** Seconds a row rests after someone has moved it, or been brought to their own flower. */
const REST = 2.5
/** How quickly a row takes up a new speed, and how quickly it glides to a flower, per second. */
const EASE = 2.2, GLIDE = 5
/** How quickly petals take up a breeze and settle after it, per second, and how much of it is left when the hand is still. */
const RISE = 5, SETTLE = 2.4, STILL_HAND = 0.55
/** Flowers moving at once: the one under the hand, and the one it has just left. */
const LIVELY = 2
/** A press that moves further than this is a drag, not a tap. */
const SLIP = 6
/** The list comes sixty at a time. This many pages is far more than anyone will watch go by. */
const PAGES = 20

interface Shown { entry: Entry; canvas: HTMLCanvasElement; button: HTMLButtonElement; seen: boolean; x: number; stir: Stir | null }
/** Where the hand is over a flower, from its centre in flower widths, and how far the petals have answered. */
interface Stir { x: number; y: number; strength: number }
interface Lane { element: HTMLElement; flowers: Shown[]; offset: number; speed: number; way: 1 | -1; goal: number | null; rest: number; held: boolean }

/** Everyone's flowers, drifting past in rows that loop. Each is drawn as it nears the screen and let go once it is far away. */
export class Gallery {
  private readonly rows: HTMLElement
  private readonly note: HTMLElement
  private readonly film = document.createElement('canvas')
  private studio: Flower | null = null
  /** Newest first. */
  private all: Shown[] = []
  private lanes: Lane[] = []
  private readonly gone = new Set<string>()
  private queue: Shown[] = []
  private drawing = false
  private size = 0
  private pitch = 0
  private width = 0
  private last = 0
  /** Where the pointer is on the page, and how briskly it has been moving, 0 to 1. */
  private hand: { x: number; y: number } | null = null
  private gust = 0
  private frame = 0
  private loading = false
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(root: HTMLElement, private readonly open: (entry: Entry) => void) {
    this.rows = root.querySelector('#rows')!
    this.note = root.querySelector('#gallery-note')!
    new ResizeObserver(() => this.measure()).observe(this.rows)
    this.rows.addEventListener('pointermove', e => {
      if (this.hand) this.gust = Math.min(1, this.gust + Math.hypot(e.clientX - this.hand.x, e.clientY - this.hand.y) / 260)
      this.hand = { x: e.clientX, y: e.clientY }
    })
    for (const end of ['pointerleave', 'pointercancel']) this.rows.addEventListener(end, () => { this.hand = null })
    this.rows.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') this.hand = null })
    this.rows.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], lane = step && this.laneOf(e.target)
      if (!step || !lane) return
      e.preventDefault()
      const at = lane.flowers.findIndex(f => f.button === e.target), next = lane.flowers[(at + step + lane.flowers.length) % lane.flowers.length]
      next.button.style.visibility = 'visible'
      next.button.focus({ preventScroll: true })
    })
    this.rows.addEventListener('focusin', e => { if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) this.centre(e.target) })
  }

  /** Set the rows moving, with everyone who has been added since, and bring one flower to the middle if asked. */
  async visit(highlight?: string) {
    this.start()
    if (highlight) this.bring(highlight)
    await this.gather()
    if (highlight) this.bring(highlight)
  }
  /** Stop, as the gallery is no longer on screen. */
  leave() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }

  /** Put a flower at the front, as its owner has just added it. */
  put(entry: Entry) {
    this.gone.delete(entry.id)
    this.release(entry.id)
    this.all = [this.grow(entry), ...this.all]
    this.arrange()
  }
  drop(id: string) {
    this.gone.add(id)
    this.release(id)
    this.arrange()
  }
  private release(id: string) {
    this.all.find(f => f.entry.id === id)?.button.remove()
    this.all = this.all.filter(f => f.entry.id !== id)
    this.queue = this.queue.filter(f => f.entry.id !== id)
  }

  private async gather() {
    if (this.loading) return
    this.loading = true
    if (!this.all.length) this.note.textContent = 'Gathering flowers'
    try {
      const found: Entry[] = []
      let next: string | null = null
      for (let page = 0; page < PAGES; page++) {
        const { flowers, next: more }: Awaited<ReturnType<typeof list>> = await list(next)
        found.push(...flowers)
        next = more
        if (!next) break
      }
      /* Anything added while the list was coming is kept, even if the list missed it. */
      const known = new Set(this.all.map(f => f.entry.id)), fresh = found.filter(e => !known.has(e.id) && !this.gone.has(e.id))
      if (fresh.length) this.all = [...this.all, ...fresh.map(e => this.grow(e))]
      this.arrange()
    } catch (error) {
      this.note.textContent = error instanceof GalleryError ? error.message : 'The gallery could not be shown. Try again in a moment.'
    } finally {
      this.loading = false
    }
  }

  private grow(entry: Entry): Shown {
    const button = document.createElement('button'), canvas = document.createElement('canvas'), mine = isMine(entry.id)
    button.dataset.id = entry.id
    button.style.visibility = 'hidden'
    button.setAttribute('aria-label', `${mine ? 'Your flower' : 'A flower'}, ${formOf(decode(entry.shape)).petals} petals`)
    button.append(canvas)
    if (mine) {
      const label = document.createElement('span')
      label.textContent = 'yours'
      button.append(label)
    }
    button.addEventListener('click', () => this.open(entry))
    return { entry, canvas, button, seen: false, x: 0, stir: null }
  }

  /** Deal the flowers out among as many rows as they need. */
  private arrange() {
    const count = lanesFor(this.all.length)
    while (this.lanes.length < count) this.lanes = [...this.lanes, this.lane(this.lanes.length)]
    for (const spare of this.lanes.slice(count)) spare.element.remove()
    this.lanes = this.lanes.slice(0, count)
    this.lanes.forEach((lane, i) => {
      lane.flowers = this.all.filter((_, at) => at % count === i)
      for (const { button } of lane.flowers) if (button.parentElement !== lane.element) lane.element.append(button)
    })
    this.rows.dataset.rows = String(count)
    this.note.textContent = this.all.length ? '' : 'Nothing has grown here yet. Yours could be the first.'
    this.measure()
  }

  private measure() {
    const first = this.lanes[0]?.element
    if (!first) return
    const style = getComputedStyle(this.rows)
    this.width = this.rows.clientWidth
    this.size = first.clientHeight
    this.pitch = this.size + parseFloat(style.columnGap)
    this.move(0)
  }

  private lane(index: number): Lane {
    const element = document.createElement('div')
    const lane: Lane = { element, flowers: [], offset: 0, speed: 0, way: index % 2 ? 1 : -1, goal: null, rest: 0, held: false }
    this.rows.append(element)
    let from = 0, at = 0, when = 0, dragged = false
    element.addEventListener('pointerdown', e => {
      if (e.button) return
      from = at = e.clientX
      when = e.timeStamp
      dragged = false
      Object.assign(lane, { held: true, goal: null, speed: 0 })
    })
    element.addEventListener('pointermove', e => {
      if (!lane.held) return
      if (!dragged && Math.abs(e.clientX - from) > SLIP) { dragged = true; element.setPointerCapture(e.pointerId) }
      if (!dragged) return
      const moved = e.clientX - at, took = Math.max(1, e.timeStamp - when) / 1000
      lane.offset += moved
      lane.speed += (Math.max(-2500, Math.min(2500, moved / took)) - lane.speed) * 0.4
      at = e.clientX
      when = e.timeStamp
    })
    const letGo = (e: PointerEvent) => {
      if (!lane.held) return
      lane.held = false
      if (dragged) lane.rest = REST
      if (e.timeStamp - when > 80) lane.speed = 0
    }
    element.addEventListener('pointerup', letGo)
    element.addEventListener('pointercancel', letGo)
    /* Letting go of a drag over a flower is not choosing it. */
    element.addEventListener('click', e => { if (dragged && e.detail) { e.stopPropagation(); e.preventDefault() } }, true)
    element.addEventListener('wheel', e => {
      e.preventDefault()
      lane.goal = null
      lane.speed = 0
      lane.rest = REST
      lane.offset -= Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    }, { passive: false })
    return lane
  }

  private laneOf(target: EventTarget | null) { return this.lanes.find(l => l.flowers.some(f => f.button === target)) }
  private bring(id: string) {
    const flower = this.all.find(f => f.entry.id === id)
    if (!flower) return
    this.centre(flower.button, true)
    flower.button.focus({ preventScroll: true })
  }
  /** Bring a flower to the middle the shorter way round, and rest there a while. */
  private centre(button: HTMLButtonElement, atOnce = false) {
    const lane = this.laneOf(button)
    if (!lane) return
    const goal = lane.offset - placeOf(lane.flowers.findIndex(f => f.button === button), lane.flowers.length, this.lapOf(lane), lane.offset)
    lane.speed = 0
    lane.rest = REST
    if (atOnce || this.calm.matches) { lane.offset = goal; lane.goal = null; this.move(0) } else lane.goal = goal
  }
  private lapOf(lane: Lane) { return lapOf(lane.flowers.length, this.pitch, this.width) }

  private start() {
    if (this.frame) return
    this.last = performance.now()
    const step = (now: number) => {
      this.frame = requestAnimationFrame(step)
      /* After a hidden tab, carry on from where it was. */
      const passed = Math.min(0.05, (now - this.last) / 1000)
      this.last = now
      this.move(passed)
      this.ruffle(passed, now / 1000)
    }
    this.frame = requestAnimationFrame(step)
  }

  private move(passed: number) {
    for (const lane of this.lanes) {
      if (!lane.flowers.length || !this.size) continue
      const focused = lane.element.querySelector(':focus-visible') !== null
      if (lane.goal !== null) {
        lane.offset += (lane.goal - lane.offset) * (1 - Math.exp(-GLIDE * passed))
        if (Math.abs(lane.goal - lane.offset) < 0.3) lane.goal = null
      } else if (!lane.held) {
        lane.rest = Math.max(0, lane.rest - passed)
        const wanted = lane.rest || focused || this.calm.matches ? 0 : DRIFT * lane.way
        lane.speed += (wanted - lane.speed) * (1 - Math.exp(-EASE * passed))
        lane.offset += lane.speed * passed
      }
      this.set(lane)
    }
  }

  /** Put every flower in its place. Those in the middle are brightest, and the rest fall back into the dark. */
  private set(lane: Lane) {
    const lap = this.lapOf(lane), edge = this.width / 2 + this.size * 0.6
    lane.flowers.forEach((flower, i) => {
      const x = placeOf(i, lane.flowers.length, lap, lane.offset), far = Math.abs(x), { button } = flower
      flower.x = x
      if (far < edge + this.size && !flower.seen) { flower.seen = true; this.queue.push(flower); this.draw() }
      else if (far > edge + this.size * 2 && flower.seen) {
        flower.seen = false
        this.queue = this.queue.filter(f => f !== flower)
        flower.canvas.width = 0
        flower.stir = null
        button.classList.remove('drawn')
      }
      const visibility = far < edge ? 'visible' : 'hidden'
      if (button.style.visibility !== visibility) button.style.visibility = visibility
      if (visibility === 'hidden') return
      const away = Math.min(1, far / edge), near = 1 - away * away * (3 - 2 * away)
      button.style.opacity = (0.2 + 0.8 * near).toFixed(3)
      button.style.transform = `translate3d(${(x - this.size / 2).toFixed(2)}px, 0, 0) scale(${(0.8 + 0.2 * near).toFixed(4)})`
    })
  }

  /** The flower under the pointer, wherever the rows have drifted to. */
  private under(): { flower: Shown; x: number; y: number } | null {
    if (!this.hand) return null
    for (const lane of this.lanes) {
      const { left, top } = lane.element.getBoundingClientRect(), y = (this.hand.y - top) / this.size - 0.5
      if (Math.abs(y) > 0.5) continue
      for (const flower of lane.flowers) {
        const x = (this.hand.x - left - this.width / 2 - flower.x) / this.size
        if (Math.hypot(x, y) < 0.5) return { flower, x, y }
      }
    }
    return null
  }

  /** Petals stir where the pointer passes, and settle back into the picture they were. */
  private ruffle(passed: number, seconds: number) {
    if (this.calm.matches) return
    this.gust *= Math.exp(-1.6 * passed)
    const over = this.under()
    if (over?.flower.button.classList.contains('drawn')) over.flower.stir ??= { x: over.x, y: over.y, strength: 0 }
    const moving = this.all.filter(f => f.stir).sort((a, b) => Number(b === over?.flower) - Number(a === over?.flower) || b.stir!.strength - a.stir!.strength)
    for (const flower of moving.slice(0, LIVELY)) {
      const held = over?.flower === flower ? over : null, was = flower.stir!
      const goal = held ? STILL_HAND + (1 - STILL_HAND) * this.gust : 0, ease = 1 - Math.exp(-(held ? RISE : SETTLE) * passed), follow = held ? 1 - Math.exp(-7 * passed) : 0
      const stir = { x: was.x + ((held?.x ?? 0) - was.x) * follow, y: was.y + ((held?.y ?? 0) - was.y) * follow, strength: was.strength + (goal - was.strength) * ease }
      const settled = !held && stir.strength < 0.004
      flower.stir = settled ? null : stir
      this.paint(flower, settled ? undefined : stir, seconds)
    }
  }

  private paint(flower: Shown, stir: Stir | undefined, seconds: number) {
    if (!this.studio) { this.studio = new Flower(this.film, QUALITY); this.studio.resize(SIZE, SIZE, 1) }
    const strength = stir?.strength ?? 0
    this.studio.shape(formOf(decode(flower.entry.shape)))
    this.studio.draw({
      time: 3, grow: 1, colour: 1, line: 0, drawn: 0, lap: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, zoom: 1.12,
      /* It leans a little towards the hand. */
      yaw: 0.16 - 0.3 * strength * (stir?.x ?? 0), pitch: 0.36 - 0.3 * strength * (stir?.y ?? 0),
      breeze: stir && { angle: Math.atan2(-stir.y, stir.x), strength, seconds },
    })
    const across = Math.min(SIZE, Math.ceil(this.size * 1.18 * Math.min(2, devicePixelRatio)))
    if (flower.canvas.width !== across) flower.canvas.width = flower.canvas.height = across
    flower.canvas.getContext('2d')?.drawImage(this.film, 0, 0, across, across)
  }

  /** One at a time, a frame each, so the rows stay smooth. */
  private draw() {
    if (this.drawing) return
    this.drawing = true
    const step = () => {
      const flower = this.queue.shift()
      if (!flower) { this.drawing = false; return }
      this.paint(flower, undefined, 0)
      flower.button.classList.add('drawn')
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}
