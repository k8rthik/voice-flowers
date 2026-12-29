/** Boil the reference voices down to src/population.json. Changing it changes every flower.  node scripts/population.ts */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAITS, percentile, type TraitValues } from '../src/analysis/traits.ts'
import { unit } from '../src/analysis/voiceprint.ts'
import { FINGERPRINT_SIZE, cleaned, dot, evidence, type Population } from '../src/voice.ts'
import { FEATURES } from './measure.ts'
import { SIMULATED, type Simulated } from './simulate.ts'

export interface Take { name: string; traits: number[]; voiceprint: number[] }
export const takes = (speaker: string): Take[] => JSON.parse(readFileSync(join(FEATURES, `${speaker}.json`), 'utf8'))
export const speakers = (prefix: string) => (existsSync(FEATURES) ? readdirSync(FEATURES) : []).filter(f => f.startsWith(prefix)).map(f => f.slice(0, -5)).sort()

const average = (rows: ArrayLike<number>[]) => Float64Array.from(rows[0], (_, i) => rows.reduce((sum, r) => sum + r[i], 0) / rows.length)

/** One person from all their takes: the middle value of each trait, and the average voiceprint. */
export function summarise(all: Take[]): { traits: TraitValues; voiceprint: Float32Array } {
  return {
    traits: Object.fromEntries(TRAITS.map((t, i) => [t, percentile(all.map(x => x.traits[i]), 0.5)])) as TraitValues,
    voiceprint: unit(average(all.map(x => x.voiceprint))),
  }
}

/** The directions along which voiceprints differ most, by power iteration. */
function mainDirections(rows: Float64Array[], count: number) {
  const left = rows.map(r => r.slice())
  return Array.from({ length: count }, (_, n) => {
    let axis = Float64Array.from(left[0], (_, i) => Math.sin(i * 1.3 + n + 1))
    for (let step = 0; step < 300; step++) {
      const next = new Float64Array(axis.length)
      for (const r of left) { const along = r.reduce((s, v, i) => s + v * axis[i], 0); r.forEach((v, i) => { next[i] += along * v }) }
      axis = Float64Array.from(unit(next))
    }
    const along = left.map(r => r.reduce((s, v, i) => s + v * axis[i], 0))
    left.forEach((r, k) => axis.forEach((a, i) => { r[i] -= along[k] * a }))
    return { axis, reach: Math.sqrt(along.reduce((s, v) => s + v * v, 0) / along.length) }
  })
}

/** Weights that best turn inputs into targets, preferring small ones. Solves the normal equations by Cholesky. */
function ridge(inputs: number[][], targets: number[][], shrink: number): number[][] {
  const n = inputs[0].length, m = targets[0].length
  const a = Array.from({ length: n }, () => new Float64Array(n)), b = Array.from({ length: n }, () => new Float64Array(m))
  inputs.forEach((x, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j <= i; j++) a[i][j] += x[i] * x[j]; for (let j = 0; j < m; j++) b[i][j] += x[i] * targets[k][j] } })
  for (let i = 0; i < n; i++) {
    a[i][i] += shrink
    for (let j = 0; j <= i; j++) {
      let sum = a[i][j]
      for (let k = 0; k < j; k++) sum -= a[i][k] * a[j][k]
      a[i][j] = i === j ? Math.sqrt(sum) : sum / a[j][j]
    }
  }
  return Array.from({ length: m }, (_, t) => {
    const y = new Float64Array(n), w = new Array<number>(n)
    for (let i = 0; i < n; i++) { let sum = b[i][t]; for (let k = 0; k < i; k++) sum -= a[i][k] * y[k]; y[i] = sum / a[i][i] }
    for (let i = n - 1; i >= 0; i--) { let sum = y[i]; for (let k = i + 1; k < n; k++) sum -= a[k][i] * w[k]; w[i] = sum / a[i][i] }
    return w
  })
}

const SHRINK = 30, RANKS = 41
const named = (values: number[]) => Object.fromEntries(TRAITS.map((t, i) => [t, values[i]])) as TraitValues
const ranksOf = (values: number[]) => Array.from({ length: RANKS }, (_, i) => percentile(values, i / (RANKS - 1)))

/** Learn, from the same people heard through many microphones, how to tell what a clean one would have said. */
export function learnCleaning(simulated: Simulated[]) {
  const people = Map.groupBy(simulated, s => s.who).values().map(all => ({ all, clean: all.find(s => s.condition === 'clean') })).filter(p => p.clean).toArray()
  const usual = TRAITS.map((_, i) => people.reduce((s, p) => s + p.clean!.traits[i], 0) / people.length)
  const spread = TRAITS.map((_, i) => Math.sqrt(people.reduce((s, p) => s + (p.clean!.traits[i] - usual[i]) ** 2, 0) / people.length))
  const centre = Array.from(average(simulated.map(s => s.voiceprint)))
  const inputs: number[][] = [], targets: number[][] = []
  for (const { all, clean } of people) for (const s of all) {
    inputs.push(evidence({ usual, spread, centre }, named(s.traits), s.voiceprint))
    targets.push(TRAITS.map((_, i) => (clean!.traits[i] - usual[i]) / spread[i]))
  }
  return { usual, spread, centre, clean: ridge(inputs, targets, SHRINK) }
}

if (process.argv[1]?.endsWith('population.ts')) {
  const map = learnCleaning(JSON.parse(readFileSync(SIMULATED, 'utf8')))
  const people = speakers('ref-').map(name => ({ name, takes: takes(name) })).filter(p => p.takes.length >= 2).map(p => {
    const s = summarise(p.takes)
    return { ...p, voiceprint: s.voiceprint, heard: cleaned(map, s.traits, s.voiceprint) }
  })
  /* Audiobook readers perform, so how someone talks is judged against people in conversation. */
  const talkers = people.filter(p => p.name.startsWith('ref-talk-'))
  if (talkers.length < 40) throw new Error('Too few conversational voices. Run measure.ts meetings first.')
  /* What the traits already say about a voiceprint is taken out, or the colours would simply repeat the pitch. */
  const away = people.map(p => map.centre.map((c, i) => p.voiceprint[i] - c)), said = people.map(p => [...p.heard, 1])
  const explained = ridge(said, away, 1)
  const left = away.map((v, k) => Float64Array.from(v, (x, i) => x - dot(explained[i], said[k])))
  const axes = mainDirections(left, FINGERPRINT_SIZE).map(d => Array.from(d.axis))
  const echoes = axes.map(axis => TRAITS.map((_, t) => axis.reduce((sum, w, i) => sum + w * explained[i][t], 0)))
  const tidy = (v: number) => Number(v.toFixed(5)), all = (rows: number[][]) => rows.map(r => r.map(tidy))
  const population: Population = {
    voices: people.length, talkers: talkers.length, usual: map.usual.map(tidy), spread: map.spread.map(tidy), centre: map.centre.map(tidy), clean: all(map.clean),
    ranks: all(TRAITS.map((_, t) => ranksOf(talkers.map(p => p.heard[t])))), axes: all(axes), echoes: all(echoes),
    axisRanks: all(axes.map((axis, a) => ranksOf(people.map((p, k) => dot(axis, away[k]) - dot(echoes[a], p.heard))))),
  }
  writeFileSync(new URL('../src/population.json', import.meta.url), JSON.stringify(population))
  console.log(`${people.length} voices, ${talkers.length} of them in conversation`)
}
