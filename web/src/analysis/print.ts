import { lowCut } from './lowcut.ts'
import { SAMPLE_RATE } from './pitch.ts'
import { measure } from './traits.ts'
import { unit } from './voiceprint.ts'

/** Voiceprints are taken a few seconds at a time, so the app can work while someone talks. Everything else must do the same. */
export const PIECE_SECONDS = 4
const MOST_PIECES = 7
type Embed = (speech: Float32Array) => Promise<Float32Array>

export const together = (prints: readonly Float32Array[]) => unit(prints[0].map((_, i) => prints.reduce((sum, p) => sum + p[i], 0)))

/** Null when a piece holds too little voice. Pieces are expected to be low-cut already. */
export async function printOfPiece(piece: Float32Array, embed: Embed): Promise<Float32Array | null> {
  const found = measure(piece)
  return found && embed(found.speech)
}

export async function printOf(raw: Float32Array, embed: Embed): Promise<Float32Array | null> {
  const samples = raw.map(lowCut()), size = PIECE_SECONDS * SAMPLE_RATE, prints: Float32Array[] = []
  for (let at = 0; at + size <= samples.length && prints.length < MOST_PIECES; at += size) {
    const print = await printOfPiece(samples.subarray(at, at + size), embed)
    if (print) prints.push(print)
  }
  return prints.length ? together(prints) : printOfPiece(samples, embed)
}
