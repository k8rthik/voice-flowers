import * as THREE from 'three'
import { THREADS, type Ribbon } from './ribbon.ts'
import { TRACE_RATE } from './trace.ts'

export const STRANDS = 46

/** The pieces of a ribbon each vertex needs: where the fastenings are, how fast they move, and how open it is. */
class Fields {
  readonly place: THREE.BufferAttribute
  readonly speed: THREE.BufferAttribute
  readonly open: THREE.BufferAttribute
  constructor(points: number, usage: THREE.Usage) {
    const make = (size: number) => new THREE.BufferAttribute(new Float32Array(points * 2 * size), size).setUsage(usage)
    this.place = make(THREADS); this.speed = make(THREADS); this.open = make(1)
  }
  write(i: number, ribbon: Ribbon, at: number) {
    const j = Math.min(ribbon.length - 1, Math.max(0, at))
    for (let side = 0; side < 2; side++) {
      const v = i * 2 + side
      for (let k = 0; k < THREADS; k++) {
        this.place.array[v * THREADS + k] = ribbon.place[j * THREADS + k]
        this.speed.array[v * THREADS + k] = ribbon.speed[j * THREADS + k]
      }
      this.open.array[v] = ribbon.open[j]
    }
  }
}

/** One strand's worth of points, 100 a second, drawn once for every strand. The shader decides where each strand runs. */
export class LineGeometry extends THREE.InstancedBufferGeometry {
  private written = 0
  private readonly now: Fields

  /** A finished loop, optionally remembering how it looked while being drawn live, some frames earlier or later. */
  constructor(points: number, finished?: Ribbon, live?: Ribbon, shift = 0) {
    super()
    const when = new Float32Array(points * 4), index: number[] = []
    this.now = new Fields(points, finished ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage)
    const was = finished && live?.length ? new Fields(points, THREE.StaticDrawUsage) : this.now
    for (let i = 0; i < points; i++) {
      when.set([i / TRACE_RATE, -1, i / TRACE_RATE, 1], i * 4)
      if (finished) this.now.write(i, finished, i)
      if (was !== this.now) was.write(i, live!, i + shift)
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2)
    }
    this.setAttribute('when', new THREE.BufferAttribute(when, 2))
    this.setAttribute('nowPlace', this.now.place); this.setAttribute('nowSpeed', this.now.speed); this.setAttribute('nowOpen', this.now.open)
    this.setAttribute('wasPlace', was.place); this.setAttribute('wasSpeed', was.speed); this.setAttribute('wasOpen', was.open)
    const strands = Float32Array.from({ length: STRANDS * 2 }, (_, i) => (i % 2 ? (Math.floor(i / 2) * 0.618) % 1 : (i / 2 / (STRANDS - 1)) * 2 - 1))
    this.setAttribute('strand', new THREE.InstancedBufferAttribute(strands, 2))
    this.instanceCount = STRANDS
    this.setIndex(index)
    this.setDrawRange(0, finished ? Infinity : 0)
  }

  /** Add whatever has been drawn since last time. What is already there is never touched. */
  extend(ribbon: Ribbon) {
    if (ribbon.length === this.written) return
    for (let i = this.written; i < ribbon.length; i++) this.now.write(i, ribbon, i)
    for (const a of [this.now.place, this.now.speed, this.now.open]) {
      a.clearUpdateRanges()
      a.addUpdateRange(this.written * 2 * a.itemSize, (ribbon.length - this.written) * 2 * a.itemSize)
      a.needsUpdate = true
    }
    this.written = ribbon.length
    this.setDrawRange(0, Math.max(0, ribbon.length - 1) * 6)
  }
}
