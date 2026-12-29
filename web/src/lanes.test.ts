import { expect, test } from 'vitest'
import { lanesFor, lapOf, placeOf } from './lanes.ts'

test('rows are added as flowers arrive, up to three', () => {
  expect([1, 2, 6, 7, 16, 17, 500].map(lanesFor)).toEqual([1, 1, 1, 2, 2, 3, 3])
})

test('a flower only jumps back to the start while it is out of sight', () => {
  const width = 1280, pitch = 500, size = 400
  for (const count of [1, 2, 3, 9]) {
    const lap = lapOf(count, pitch, width)
    for (let offset = 0; offset < lap * 2; offset += 5) {
      const now = placeOf(0, count, lap, offset), then = placeOf(0, count, lap, offset + 5)
      if (Math.abs(then - now - 5) > 0.001) expect(Math.min(Math.abs(now), Math.abs(then))).toBeGreaterThan(width / 2 + size / 2)
    }
  }
})

test('two flowers start side by side about the middle', () => {
  const lap = lapOf(2, 500, 1280)
  expect(placeOf(0, 2, lap, 0)).toBeCloseTo(-placeOf(1, 2, lap, 0))
})
