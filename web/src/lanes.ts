/** How many flowers a carousel takes on before the next one starts beneath it. */
const FILLED = [6, 16]

/** One row for a few flowers, a second and a third as more arrive. After that the rows get longer instead. */
export const lanesFor = (count: number) => 1 + FILLED.filter(most => count > most).length

/** Once round. Always longer than the screen, so a flower is never in two places at once. */
export const lapOf = (count: number, pitch: number, width: number) => Math.max(count * pitch, width + pitch)

/** Where a flower is, measured from the middle of the screen, after its row has moved on by `offset`. */
export function placeOf(index: number, count: number, lap: number, offset: number): number {
  const along = (index - (count - 1) / 2) * (lap / count) + offset
  return along - lap * Math.round(along / lap)
}
