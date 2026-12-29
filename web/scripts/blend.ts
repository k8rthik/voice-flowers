/**
 * Grow one flower from several people: the voice halfway between them, using all of everyone's recordings.
 * Each person counts equally, however many recordings they have.
 *   node scripts/blend.ts <slug> <speaker> <speaker> [...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TRAITS, type TraitValues } from '../src/analysis/traits.ts'
import { together } from '../src/analysis/print.ts'
import { Population, placeAmong } from '../src/voice.ts'
import { summarise, takes } from './population.ts'

const [slug, ...names] = process.argv.slice(2)
if (!/^[a-z0-9-]+$/.test(slug ?? '') || names.length < 2) { console.error('usage: node scripts/blend.ts <slug> <speaker> <speaker> [...]'); process.exit(1) }
const people = names.map(name => summarise(takes(name)))
const traits = Object.fromEntries(TRAITS.map(t => [t, people.reduce((sum, p) => sum + p.traits[t], 0) / people.length])) as TraitValues
const population = Population.parse(JSON.parse(readFileSync(new URL('../src/population.json', import.meta.url), 'utf8')))
const voice = placeAmong(population, traits, together(people.map(p => p.voiceprint)))
const out = fileURLToPath(new URL(`../../data/voices/${slug}/`, import.meta.url))
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'voice.json'), JSON.stringify(voice))
console.log(slug, voice.traits)
