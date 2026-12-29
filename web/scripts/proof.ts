/** Does one person keep one flower, and is one recording enough?  node scripts/proof.ts */
import { readFileSync } from 'node:fs'
import { TRAITS } from '../src/analysis/traits.ts'
import { formOf } from '../src/form.ts'
import { Population, placeAmong, type Voice } from '../src/voice.ts'
import { speakers, summarise, takes, type Take } from './population.ts'

const population = Population.parse(JSON.parse(readFileSync(new URL('../src/population.json', import.meta.url), 'utf8')))
const place = (all: Take[]) => { const s = summarise(all); return placeAmong(population, s.traits, s.voiceprint) }
const numbers = (v: Voice) => [...TRAITS.map(t => v.traits[t]), ...v.fingerprint]
const apart = (a: Voice, b: Voice) => { const x = numbers(a), y = numbers(b); return x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length }
/** Hues wrap round, and every other feature stays far below 180. */
const gap = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180)
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

const crowd = speakers('ref-').map(s => place(takes(s)))
speakers('').filter(s => !s.startsWith('ref-')).forEach((speaker, i) => {
  const all = takes(speaker), whole = place(all), form = formOf(whole)
  const halves = apart(place(all.filter((_, k) => k % 2 === 0)), place(all.filter((_, k) => k % 2 === 1)))
  const singles = all.map(t => place([t]))
  const strangers = crowd.map(v => apart(whole, v)).sort((a, b) => a - b)
  const within = (read: (s: ReturnType<typeof formOf>) => number, by: number) => `${Math.round(100 * mean(singles.map(v => (gap(read(formOf(v)), read(form)) <= by ? 1 : 0))))}%`
  console.log(`Speaker ${i + 1}, ${all.length} recordings`)
  console.log(`  halves differ ${halves.toFixed(3)}, one recording differs ${mean(singles.map(v => apart(v, whole))).toFixed(3)}, nearest stranger ${strangers[0].toFixed(3)}, typical stranger ${strangers[strangers.length >> 1].toFixed(3)}`)
  console.log(`  from one recording: petals within 1 ${within(s => s.petals, 1)}, rim within 40 degrees ${within(s => s.rimHue, 40)}, heart within 40 degrees ${within(s => s.heartHue, 40)}`)
})
