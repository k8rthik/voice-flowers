import { expect, test } from 'vitest'
import { Hand, stirred, type Stir } from './breeze.ts'

const run = (stir: Stir | null, over: { x: number; y: number } | null, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) stir = stirred(stir, over, 0.55, 1 / 60)
  return stir
}
test('petals take up a breeze gradually, then come fully to rest', () => {
  const first = stirred(null, { x: 0.2, y: 0 }, 0.55, 1 / 60)
  expect(first?.strength).toBe(0)
  const blown = run(first, { x: 0.2, y: 0 }, 2)
  expect(blown?.strength).toBeCloseTo(0.55, 2)
  expect(run(blown, null, 0.3)?.strength).toBeLessThan(0.55)
  expect(run(blown, null, 4)).toBeNull()
})
test('a brisk hand stirs more than a still one', () => {
  const hand = new Hand()
  hand.move(0, 0)
  const still = hand.strength
  hand.move(200, 0)
  expect(hand.strength).toBeGreaterThan(still)
})
