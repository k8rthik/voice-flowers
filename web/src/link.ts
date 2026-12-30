import { encode } from './gallery-store.ts'
import type { Voice } from './voice.ts'

const MOST = 1000, DIGITS = 2, BASE = 36, NUMBERS = 9
const FLOWER = new RegExp(`^#flower=([0-9a-z]{${DIGITS * NUMBERS}})$`)

/** The nine numbers that draw a flower, after the # of a link. Browsers never send that part to a server. */
export const hashOf = (voice: Voice) => `#flower=${encode(voice).map(n => n.toString(BASE).padStart(DIGITS, '0')).join('')}`

/** The numbers in a link, or null if it does not hold a flower. */
export function shapeIn(hash: string): number[] | null {
  const packed = FLOWER.exec(hash)?.[1]
  if (!packed) return null
  const shape = Array.from({ length: NUMBERS }, (_, i) => parseInt(packed.slice(i * DIGITS, (i + 1) * DIGITS), BASE))
  return shape.every(n => n <= MOST) ? shape : null
}
export const linkTo = (voice: Voice) => `${location.origin}${location.pathname}${hashOf(voice)}`
