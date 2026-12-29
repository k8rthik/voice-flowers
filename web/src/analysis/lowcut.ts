import { SAMPLE_RATE } from './pitch.ts'

const CUT = 75, STAGES = 2

/** Takes out fans, traffic and handling noise, which sit below any voice but can look like a very low one. */
export function lowCut(): (sample: number) => number {
  const w = (2 * Math.PI * CUT) / SAMPLE_RATE, alpha = Math.sin(w) / Math.SQRT2, cos = Math.cos(w), scale = 1 + alpha
  const b = (1 + cos) / 2 / scale, a1 = (-2 * cos) / scale, a2 = (1 - alpha) / scale
  const memory = Array.from({ length: STAGES }, () => ({ x1: 0, x2: 0, y1: 0, y2: 0 }))
  return sample => {
    let x = sample
    for (const m of memory) {
      const y = b * (x - 2 * m.x1 + m.x2) - a1 * m.y1 - a2 * m.y2
      m.x2 = m.x1; m.x1 = x; m.y2 = m.y1; m.y1 = y
      x = y
    }
    return x
  }
}
