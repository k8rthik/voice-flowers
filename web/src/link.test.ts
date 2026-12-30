import { expect, test } from 'vitest'
import { decode, encode } from './gallery-store.ts'
import { hashOf, shapeIn } from './link.ts'

test('a link holds the whole flower', () => {
  const shape = [0, 1000, 37, 999, 500, 1, 36, 35, 713]
  const hash = hashOf(decode(shape))
  expect(shapeIn(hash)).toEqual(shape)
  expect(encode(decode(shapeIn(hash)!))).toEqual(shape)
})
test('anything else is not a flower', () => {
  for (const hash of ['', '#', '#flower=', '#flower=zzzzzzzzzzzzzzzzzz', '#flower=00', `#flower=${'0'.repeat(19)}`, '#flower=<b>00000000000000']) expect(shapeIn(hash)).toBeNull()
})
