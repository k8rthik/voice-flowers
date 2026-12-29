import * as THREE from 'three'
import type { LiveLine } from './live-line.ts'
import { TRACE_RATE, type Line } from './trace.ts'

/** The band the line is drawn in, as distances from the flower's centre. Shared with the shader. */
export const BAND = [1.1, 1.5] as const
const FIELDS = 4 // height, slope, loudness, voice

/** The line's direction is read over this many points, so stored rounding never shows as speckle. */
const SLOPE_OVER = 8

type Shape = Pick<Line, 'height' | 'loud' | 'voiced'>

/** Never look back past the start of a stroke: the pen may have landed somewhere new. */
function strokeStart(voiced: Float32Array, j: number) {
  let k = j
  while (k > 0 && j - k < SLOPE_OVER && voiced[k - 1] > 0.05) k--
  return k
}

function write(out: Float32Array, i: number, s: Shape, at: number) {
  const j = Math.min(s.height.length - 1, Math.max(0, at)), before = strokeStart(s.voiced, j)
  const values = [s.height[j], ((s.height[j] - s.height[before]) * TRACE_RATE) / Math.max(1, j - before), s.loud[j], s.voiced[j]]
  for (let side = 0; side < 2; side++) out.set(values, (i * 2 + side) * FIELDS)
}

/** A strip of points 100 a second. Where they fall on the circle is up to the shader, so the lap can stretch smoothly. */
export class LineGeometry extends THREE.BufferGeometry {
  private written = 0

  /** Points for a finished loop, optionally remembering how they looked while being drawn live, some frames earlier or later. */
  constructor(points: number, finished?: Shape, live?: Shape, shift = 0) {
    super()
    const when = new Float32Array(points * 4), now = new Float32Array(points * 2 * FIELDS), was = new Float32Array(points * 2 * FIELDS)
    const index: number[] = []
    for (let i = 0; i < points; i++) {
      when.set([i / TRACE_RATE, -1, i / TRACE_RATE, 1], i * 4)
      if (finished) write(now, i, finished, i)
      if (finished) write(was, i, live ?? finished, live ? i + shift : i)
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2)
    }
    this.setAttribute('when', new THREE.BufferAttribute(when, 2))
    this.setAttribute('now', new THREE.BufferAttribute(now, FIELDS).setUsage(finished ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage))
    this.setAttribute('was', new THREE.BufferAttribute(was, FIELDS))
    this.setIndex(index)
    this.setDrawRange(0, finished ? Infinity : 0)
  }

  /** Add whatever the live line has committed since last time. */
  extend(live: LiveLine) {
    if (live.length === this.written) return
    const now = this.getAttribute('now') as THREE.BufferAttribute
    for (let i = this.written; i < live.length; i++) write(now.array as Float32Array, i, live, i)
    now.clearUpdateRanges()
    now.addUpdateRange(this.written * 2 * FIELDS, (live.length - this.written) * 2 * FIELDS)
    now.needsUpdate = true
    this.written = live.length
    this.setDrawRange(0, Math.max(0, live.length - 1) * 6)
  }
}
