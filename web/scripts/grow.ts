/**
 * Grow one person's flower from every measured recording, and offer a dozen short, clean ones for it to move to.
 *   node scripts/grow.ts <thread folder> <speaker> <slug>
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listen, percentile } from '../src/analysis/traits.ts'
import { packTrace, traceOf } from '../src/trace.ts'
import { Population, placeAmong } from '../src/voice.ts'
import { decode } from './measure.ts'
import { summarise, takes } from './population.ts'

const OFFERED = 12, SHORTEST = 7, LONGEST = 18
const [thread, speaker, slug] = process.argv.slice(2)
if (!speaker || !/^[a-z0-9-]+$/.test(slug ?? '')) { console.error('usage: node scripts/grow.ts <thread folder> <speaker> <slug>'); process.exit(1) }
const out = fileURLToPath(new URL(`../../data/voices/${slug}/`, import.meta.url))
const population = Population.parse(JSON.parse(readFileSync(new URL('../src/population.json', import.meta.url), 'utf8')))

const all = takes(speaker), whole = summarise(all)
mkdirSync(join(out, 'candidates'), { recursive: true })
const voice = placeAmong(population, whole.traits, whole.voiceprint)
writeFileSync(join(out, 'voice.json'), JSON.stringify(voice))
console.log(slug, voice.traits)

interface Note { kind: string; sender: string; audio: string | null; duration_s: number | null; ts: string; transcript: string | null }
const typical = new Map(all.map(t => [t.name, t.voiceprint.reduce((s, v, i) => s + v * whole.voiceprint[i], 0)]))
const notes = (JSON.parse(readFileSync(join(thread, 'thread.json'), 'utf8')).messages as Note[])
  .filter(n => n.kind === 'voice' && n.sender === speaker && n.audio && typical.has(basename(n.audio)) && (n.duration_s ?? 0) >= SHORTEST && n.duration_s! <= LONGEST)

/** Decibels between the voice and the room behind it. */
const clean = new Map<Note, number>()
const queue = [...notes]
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let note = queue.shift(); note; note = queue.shift()) {
    const samples = await decode({ files: [join(thread, note.audio!)], studio: false }), levels: number[] = []
    for (let i = 0; i + 320 <= samples.length; i += 320) levels.push(10 * Math.log10(samples.subarray(i, i + 320).reduce((s, v) => s + v * v, 0) / 320 + 1e-10))
    clean.set(note, percentile(levels, 0.9) - percentile(levels, 0.08))
  }
}))
const rank = (score: (n: Note) => number) => new Map([...notes].sort((a, b) => score(a) - score(b)).map((n, i) => [n, i]))
const byClean = rank(n => clean.get(n)!), byTypical = rank(n => typical.get(basename(n.audio!))!)
const offered = [...notes].sort((a, b) => byClean.get(b)! + byTypical.get(b)! - byClean.get(a)! - byTypical.get(a)!).slice(0, OFFERED).sort((a, b) => a.ts.localeCompare(b.ts))

const list = []
for (const [i, note] of offered.entries()) {
  const folder = join(out, 'candidates', String(i + 1).padStart(2, '0')), source = join(thread, note.audio!)
  mkdirSync(folder, { recursive: true })
  const samples = await decode({ files: [source], studio: false })
  writeFileSync(join(folder, 'trace.json'), JSON.stringify(packTrace(traceOf(samples, listen(samples)))))
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', source, '-ac', '1', '-ar', '48000', '-af', 'loudnorm=I=-16:TP=-1.5', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', join(folder, 'clip.m4a')])
  list.push({ number: i + 1, when: note.ts, seconds: note.duration_s, words: note.transcript ?? '' })
}
writeFileSync(join(out, 'candidates/list.json'), JSON.stringify(list))
console.log(`${list.length} recordings offered out of ${notes.length} suitable ones`)
