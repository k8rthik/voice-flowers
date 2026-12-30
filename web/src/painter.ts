import type { Stir } from './breeze.ts'
import { Flower } from './flower.ts'
import { formOf } from './form.ts'
import { decode } from './gallery-store.ts'

const SIZE = 720, QUALITY = { strands: 9000, segments: 64 }
/** A picture is a little larger than the space it is given, to leave room for the glow. */
export const GLOW = 1.18

/** Draws small flowers into ordinary canvases, all from one hidden studio. */
export class Painter {
  private readonly film = document.createElement('canvas')
  private studio: Flower | null = null

  /** `across` is how wide the flower's space is on the page. */
  paint(canvas: HTMLCanvasElement, shape: readonly number[], across: number, stir: Stir | null = null, seconds = 0) {
    if (!this.studio) { this.studio = new Flower(this.film, QUALITY); this.studio.resize(SIZE, SIZE, 1) }
    const strength = stir?.strength ?? 0
    this.studio.shape(formOf(decode(shape)))
    this.studio.draw({
      time: 3, grow: 1, colour: 1, line: 0, drawn: 0, lap: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, zoom: 1.12,
      /* It leans a little towards the hand. */
      yaw: 0.16 - 0.3 * strength * (stir?.x ?? 0), pitch: 0.36 - 0.3 * strength * (stir?.y ?? 0),
      breeze: stir ? { angle: Math.atan2(-stir.y, stir.x), strength, seconds } : undefined,
    })
    const size = Math.min(SIZE, Math.ceil(across * GLOW * Math.min(2, devicePixelRatio)))
    if (canvas.width !== size) canvas.width = canvas.height = size
    canvas.getContext('2d')?.drawImage(this.film, 0, 0, size, size)
  }
}
