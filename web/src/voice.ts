import { z } from 'zod'
import { VOICEPRINT_SIZE } from './analysis/voiceprint.ts'
import { TRAITS, type TraitValues } from './analysis/traits.ts'

const unit = z.number().min(0).max(1)
export const FINGERPRINT_SIZE = 4

/** Who is speaking. Every value is a position from 0 to 1 among the reference voices. */
export const Voice = z.object({
  version: z.literal(4),
  traits: z.object({ pitch: unit, melody: unit, tone: unit, breath: unit, pace: unit }),
  fingerprint: z.array(unit).length(FINGERPRINT_SIZE),
})
export type Voice = z.infer<typeof Voice>

const TRAIT_COUNT = TRAITS.length
const numbers = (length: number) => z.array(z.number()).length(length)

/** The reference voices, boiled down to what is needed to place a new one among them. Built by scripts/population.ts. */
export const Population = z.object({
  voices: z.number().int(),
  talkers: z.number().int(),
  /** Undoes the microphone: what a clean recording would have measured, from the raw traits, the voiceprint and a constant. */
  usual: numbers(TRAIT_COUNT),
  spread: numbers(TRAIT_COUNT),
  centre: numbers(VOICEPRINT_SIZE),
  clean: z.array(numbers(TRAIT_COUNT + VOICEPRINT_SIZE + 1)).length(TRAIT_COUNT),
  /** Each trait's value at evenly spaced ranks through the talkers, lowest first. */
  ranks: z.array(z.array(z.number()).min(5)).length(TRAIT_COUNT),
  /** Directions the fingerprint is read along, with everything the traits already say taken out, and ranks as above. */
  axes: z.array(numbers(VOICEPRINT_SIZE)).length(FINGERPRINT_SIZE),
  echoes: z.array(numbers(TRAIT_COUNT)).length(FINGERPRINT_SIZE),
  axisRanks: z.array(z.array(z.number()).min(5)).length(FINGERPRINT_SIZE),
})
export type Population = z.infer<typeof Population>
type Cleaner = Pick<Population, 'usual' | 'spread' | 'centre' | 'clean'>

export const TRAIT_WEIGHT = 3, PRINT_WEIGHT = 6
/** The inputs the microphone correction is learned from and applied to. */
export function evidence({ usual, spread, centre }: Omit<Cleaner, 'clean'>, traits: TraitValues, voiceprint: ArrayLike<number>): number[] {
  const raw = TRAITS.map((t, i) => TRAIT_WEIGHT * Math.min(4, Math.max(-4, (traits[t] - usual[i]) / spread[i])))
  return [...raw, ...centre.map((c, i) => PRINT_WEIGHT * (voiceprint[i] - c)), 1]
}
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum }
/** In spreads from the usual voice. */
export const cleaned = (map: Cleaner, traits: TraitValues, voiceprint: ArrayLike<number>) => {
  const e = evidence(map, traits, voiceprint)
  return map.clean.map(row => dot(row, e))
}

/** Where a value falls among sorted ranks, 0 to 1, easing towards the ends beyond the last voice rather than stopping dead. */
export function rankOf(value: number, ranks: readonly number[]): number {
  const last = ranks.length - 1, edge = 0.5 / (last + 1)
  if (value <= ranks[0]) return edge * Math.exp((value - ranks[0]) / ((ranks[last] - ranks[0]) * 0.1))
  if (value >= ranks[last]) return 1 - edge * Math.exp((ranks[last] - value) / ((ranks[last] - ranks[0]) * 0.1))
  const i = ranks.findLastIndex(r => r <= value)
  return edge + (1 - 2 * edge) * ((i + (value - ranks[i]) / (ranks[i + 1] - ranks[i] || 1)) / last)
}

export function placeAmong(population: Population, traits: TraitValues, voiceprint: ArrayLike<number>): Voice {
  const place = (value: number) => Number(value.toFixed(4))
  const heard = cleaned(population, traits, voiceprint), away = population.centre.map((c, i) => voiceprint[i] - c)
  return Voice.parse({
    version: 4,
    traits: Object.fromEntries(TRAITS.map((t, i) => [t, place(rankOf(heard[i], population.ranks[i]))])),
    fingerprint: population.axes.map((axis, a) => place(rankOf(dot(axis, away) - dot(population.echoes[a], heard), population.axisRanks[a]))),
  })
}
