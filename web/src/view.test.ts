import { expect, test } from 'vitest'
import { REST, about, homeFrom, isHome, moved, nearer, turned, type View } from './view.ts'

const across = 800
/** Where a point fixed to the flower shows on the screen. */
const shows = (v: View, p: { x: number; y: number }) => ({ x: v.x + v.zoom * (p.x * Math.cos(v.roll) - p.y * Math.sin(v.roll)), y: v.y + v.zoom * (p.x * Math.sin(v.roll) + p.y * Math.cos(v.roll)) })

test('zooming holds the point under the pointer still, all the way there', () => {
  const at = { x: 120, y: -80 }, close = about(REST, at, 2.5, 0, across)
  for (const t of [0.2, 0.5, 1]) {
    const now = shows(nearer(REST, close, t), at)
    expect(now.x).toBeCloseTo(at.x)
    expect(now.y).toBeCloseTo(at.y)
  }
})
test('a twist goes round the fingers', () => {
  const now = shows(about(REST, { x: 60, y: 40 }, 1.3, 0.5, across), { x: 60, y: 40 })
  expect(now.x).toBeCloseTo(60)
  expect(now.y).toBeCloseTo(40)
})
test('the flower cannot be lost', () => {
  const far = moved(REST, 9000, 0, across)
  expect(far.x).toBeLessThan(across / 2)
  expect(about(REST, { x: 0, y: 0 }, 1000, 0, across).zoom).toBe(6)
  expect(about(REST, { x: 0, y: 0 }, 0.001, 0, across).zoom).toBe(0.6)
})
test('it can be turned all the way round, and home is the short way back', () => {
  const round = turned(REST, -across * 2 - 100, 0, across), home = homeFrom(round)
  expect(Math.abs(round.yaw - home.yaw)).toBeLessThan(Math.PI)
  expect(isHome(round)).toBe(false)
  expect(isHome(home)).toBe(true)
})
