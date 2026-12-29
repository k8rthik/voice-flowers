import { Flower } from './flower.ts'
import { formOf } from './form.ts'
import { GalleryError, decode, isMine, list, type Entry } from './gallery-store.ts'

const SIZE = 720, QUALITY = { strands: 9000, segments: 64 }
/** How far beyond the screen flowers are kept drawn: a screen's width either way. */
const NEARBY = '0px 100%'

/** Everyone's flowers in a single row, one at the centre and its neighbours receding into the dark. Each is drawn as it comes near the screen and let go once it is far away. */
export class Gallery {
  private readonly row: HTMLElement
  /** Marks the end of the row, to know when more are wanted. */
  private readonly last = document.createElement('i')
  private readonly note: HTMLElement
  private readonly film = document.createElement('canvas')
  private studio: Flower | null = null
  private readonly shown = new Map<string, { entry: Entry; canvas: HTMLCanvasElement; button: HTMLButtonElement }>()
  private readonly gone = new Set<string>()
  private queue: string[] = []
  private drawing = false
  private receding = false
  private settling = 0
  private next: string | null = null
  private loading = false
  private readonly near: IntersectionObserver
  private readonly end: IntersectionObserver

  constructor(root: HTMLElement, private readonly open: (entry: Entry) => void) {
    this.row = root.querySelector('#row')!
    this.row.append(this.last)
    this.note = root.querySelector('#gallery-note')!
    this.near = new IntersectionObserver(seen => {
      for (const { target, isIntersecting } of seen) {
        const id = (target as HTMLElement).dataset.id!, flower = this.shown.get(id)
        if (!flower) continue
        if (isIntersecting) { this.queue.push(id); this.draw() }
        else { this.queue = this.queue.filter(q => q !== id); flower.canvas.width = 0; flower.button.classList.remove('drawn') }
      }
    }, { root: this.row, rootMargin: NEARBY })
    this.end = new IntersectionObserver(([edge]) => { if (edge.isIntersecting && this.next) void this.more() }, { root: this.row, rootMargin: NEARBY })
    this.row.addEventListener('scroll', () => this.recede(), { passive: true })
    new ResizeObserver(() => this.recede()).observe(this.row)
    /* A mouse wheel only turns one way, so let it move along the row. */
    this.row.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      /* Small steps would be pulled straight back, so let go while it turns and settle once it stops. */
      this.row.style.scrollSnapType = 'none'
      this.row.scrollLeft += e.deltaY
      clearTimeout(this.settling)
      this.settling = window.setTimeout(() => this.centre(this.nearest()), 160)
    }, { passive: false })
    this.row.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!step) return
      e.preventDefault()
      const all = [...this.row.querySelectorAll('button')]
      all[all.indexOf(this.nearest()!) + step]?.focus({ preventScroll: true })
    })
    this.row.addEventListener('focusin', e => { if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) this.centre(e.target) })
  }

  /** Load the newest flowers, keeping any this browser has just added even if the list has not caught up. */
  async visit(highlight?: string) {
    if (!this.shown.size) this.note.textContent = 'Gathering flowers'
    this.next = null
    await this.more()
    if (!highlight) return
    const { button } = this.shown.get(highlight) ?? {}
    button?.scrollIntoView({ inline: 'center', block: 'nearest' })
    button?.focus({ preventScroll: true })
  }

  /** Put a flower at the front, as its owner has just added it. */
  put(entry: Entry) {
    this.drop(entry.id)
    this.gone.delete(entry.id)
    this.place(entry, true)
    this.describe()
  }
  drop(id: string) {
    this.gone.add(id)
    const flower = this.shown.get(id)
    if (!flower) return
    this.near.unobserve(flower.button)
    flower.button.remove()
    this.shown.delete(id)
    this.recede()
    this.describe()
  }

  private async more() {
    if (this.loading) return
    this.loading = true
    try {
      const page = await list(this.next)
      for (const entry of page.flowers) if (!this.shown.has(entry.id) && !this.gone.has(entry.id)) this.place(entry, false)
      this.next = page.next
      this.describe()
    } catch (error) {
      this.note.textContent = error instanceof GalleryError ? error.message : 'The gallery could not be shown. Try again in a moment.'
    } finally {
      this.loading = false
      /* Watching afresh asks again whether the end is still in sight, which it is on a tall screen. */
      this.end.unobserve(this.last)
      if (this.next) this.end.observe(this.last)
    }
  }

  private describe() { this.note.textContent = this.shown.size ? '' : 'Nothing has grown here yet. Yours could be the first.' }

  private place(entry: Entry, first: boolean) {
    const button = document.createElement('button'), canvas = document.createElement('canvas'), mine = isMine(entry.id)
    button.dataset.id = entry.id
    button.setAttribute('aria-label', `${mine ? 'Your flower' : 'A flower'}, ${formOf(decode(entry.shape)).petals} petals`)
    button.append(canvas)
    if (mine) {
      const label = document.createElement('span')
      label.textContent = 'yours'
      button.append(label)
    }
    /* One that has fallen back comes to the middle first. */
    button.addEventListener('click', () => (button === this.nearest() ? this.open(entry) : this.centre(button)))
    this.shown.set(entry.id, { entry, canvas, button })
    if (first) this.row.prepend(button)
    else this.last.before(button)
    this.near.observe(button)
    this.recede()
  }

  private nearest(): HTMLButtonElement | null {
    const middle = this.row.scrollLeft + this.row.clientWidth / 2, from = (b: HTMLElement) => Math.abs(b.offsetLeft - this.row.offsetLeft + b.offsetWidth / 2 - middle)
    return [...this.shown.values()].map(f => f.button).reduce<HTMLButtonElement | null>((best, b) => (best && from(best) <= from(b) ? best : b), null)
  }
  private centre(button: HTMLButtonElement | null) {
    if (!button) return
    this.row.style.scrollSnapType = 'none'
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.row.scrollTo({ left: button.offsetLeft - this.row.offsetLeft + (button.offsetWidth - this.row.clientWidth) / 2, behavior: calm ? 'auto' : 'smooth' })
    clearTimeout(this.settling)
    this.settling = window.setTimeout(() => { this.row.style.scrollSnapType = '' }, 700)
  }

  /** The flower in the middle is brightest and largest, and those beside it fall back. */
  private recede() {
    if (this.receding) return
    this.receding = true
    requestAnimationFrame(() => {
      this.receding = false
      const { left, width } = this.row.getBoundingClientRect(), middle = left + width / 2
      const places = [...this.shown.values()].map(({ button }) => ({ button, x: button.offsetLeft + button.offsetWidth / 2 - this.row.scrollLeft - middle }))
      for (const { button, x } of places) {
        const away = Math.min(1, Math.abs(x) / (width * 0.62 + button.offsetWidth * 0.3))
        button.style.setProperty('--near', (1 - 0.72 * away * away * (3 - 2 * away)).toFixed(3))
      }
    })
  }

  /** One at a time, a frame each, so scrolling stays smooth. */
  private draw() {
    if (this.drawing) return
    this.drawing = true
    const step = () => {
      const id = this.queue.shift(), flower = id && this.shown.get(id)
      if (!id) { this.drawing = false; return }
      if (flower) {
        if (!this.studio) { this.studio = new Flower(this.film, QUALITY); this.studio.resize(SIZE, SIZE, 1) }
        this.studio.shape(formOf(decode(flower.entry.shape)))
        this.studio.draw({ time: 3, grow: 1, colour: 1, line: 0, drawn: 0, lap: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, yaw: 0.16, pitch: 0.36, zoom: 1.12 })
        flower.canvas.width = flower.canvas.height = SIZE
        flower.canvas.getContext('2d')?.drawImage(this.film, 0, 0)
        flower.button.classList.add('drawn')
      }
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}
