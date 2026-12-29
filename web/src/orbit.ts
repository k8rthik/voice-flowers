const REST = { yaw: 0.16, pitch: 0.36, zoom: 1 }
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** Drag to turn, pinch or scroll to come closer. Drifts gently and returns to rest when left alone. */
export class Orbit {
  yaw = REST.yaw
  pitch = REST.pitch
  zoom = 1
  dragged = false
  private speed = { yaw: 0, pitch: 0 }
  private zoomGoal = 1
  private touched = -Infinity
  private readonly fingers = new Map<number, { x: number; y: number }>()

  constructor(surface: HTMLElement) {
    surface.addEventListener('pointerdown', e => {
      surface.setPointerCapture(e.pointerId)
      if (!this.fingers.size) this.dragged = false
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    })
    surface.addEventListener('pointermove', e => {
      const was = this.fingers.get(e.pointerId)
      if (!was) return
      const spread = this.spread()
      const dx = e.clientX - was.x, dy = e.clientY - was.y
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (Math.hypot(dx, dy) > 2) this.dragged = true
      this.touched = performance.now()
      if (this.fingers.size > 1) { this.zoomTo(this.zoomGoal * (this.spread() / Math.max(spread, 1))); return }
      this.speed = { yaw: -dx * 0.0045, pitch: dy * 0.0045 }
      this.turn()
    })
    const release = (e: PointerEvent) => this.fingers.delete(e.pointerId)
    surface.addEventListener('pointerup', release)
    surface.addEventListener('pointercancel', release)
    surface.addEventListener('wheel', e => {
      e.preventDefault()
      this.touched = performance.now()
      this.zoomTo(this.zoomGoal * Math.exp(-e.deltaY * 0.0015))
    }, { passive: false })
  }

  nudge(yaw: number, pitch: number) { this.speed = { yaw, pitch }; this.touched = performance.now() }

  step(dt: number) {
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 7))
    if (this.fingers.size) return
    const keep = Math.exp(-dt * 3.2)
    this.speed = { yaw: this.speed.yaw * keep, pitch: this.speed.pitch * keep }
    this.turn()
    if (performance.now() - this.touched < 4000) return
    const ease = 1 - Math.exp(-dt * 0.5)
    this.yaw += (REST.yaw - this.yaw) * ease
    this.pitch += (REST.pitch - this.pitch) * ease
  }

  private turn() {
    this.yaw = clamp(this.yaw + this.speed.yaw, -1.35, 1.35)
    this.pitch = clamp(this.pitch + this.speed.pitch, -1.2, 1.35)
  }
  private zoomTo(z: number) { this.zoomGoal = clamp(z, 0.75, 3) }
  private spread() {
    const [a, b] = [...this.fingers.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
}
