/**
 * Play clean reference recordings through made-up microphones, room noise and echo, and measure what each does.
 * population.ts learns from the result how to undo it.   node scripts/simulate.ts <meetings folder> <LibriSpeech folder>
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { describe, ffmpeg, pcm } from './measure.ts'

export const SIMULATED = fileURLToPath(new URL('../../data/simulated.json', import.meta.url))
export const CONDITIONS = ['clean', 'microphone', 'another microphone', 'noise', 'room', 'everything'] as const
export interface Simulated { who: string; condition: (typeof CONDITIONS)[number]; traits: number[]; voiceprint: number[] }

interface Job { who: string; condition: Simulated['condition']; file: string; from: number; seconds: number; filter: string; noise: number }

/** Steady numbers, so a rerun makes the same microphones. */
let seed = 7
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
const microphone = () => [150, 400, 1000, 2200, 4500, 7000].map(hz => `equalizer=f=${hz}:t=o:w=1.3:g=${(random() * 14 - 7).toFixed(1)}`).join(',')
const room = 'aecho=0.8:0.7:17|31|53|79|113:0.45|0.35|0.28|0.2|0.12', smallRoom = 'aecho=0.8:0.7:19|37|61|89:0.35|0.28|0.2|0.12'

function versions(who: string, file: string, from: number, seconds: number): Job[] {
  const as = (condition: Job['condition'], filter = 'anull', noise = 0): Job => ({ who, condition, file, from, seconds, filter, noise })
  return [as('clean'), as('microphone', microphone()), as('another microphone', microphone()), as('noise', 'anull', 0.004 + 0.012 * random()),
    as('room', room), as('everything', `${microphone()},${smallRoom}`, 0.003 + 0.006 * random())]
}

async function hear({ file, from, seconds, filter, noise }: Job) {
  const voice = `[0:a]aresample=16000,aformat=channel_layouts=mono,dynaudnorm=f=500:g=31:p=0.5:m=6,${filter}`
  const graph = noise ? `${voice}[a];anoisesrc=c=pink:r=16000:a=${noise.toFixed(4)}:d=${seconds}:seed=${Math.round(noise * 1e6)}[n];[a][n]amix=inputs=2:duration=first:normalize=0` : voice
  return pcm(await ffmpeg(['-ss', String(from), '-t', String(seconds), '-i', file, '-filter_complex', graph, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']))
}

async function main() {
  const [meetings, read] = process.argv.slice(2)
  if (!read) { console.error('usage: node scripts/simulate.ts <meetings folder> <LibriSpeech folder>'); process.exit(1) }
  const visible = (folder: string) => readdirSync(folder).filter(f => !f.startsWith('.')).sort()
  const queue = [
    ...visible(meetings).filter((f, i) => f.endsWith('.flac') && i % 2 === 0).flatMap(f => versions(f, join(meetings, f), 20, 55)),
    ...visible(join(read, 'dev-clean')).slice(0, 30).flatMap(speaker => {
      const book = join(read, 'dev-clean', speaker, visible(join(read, 'dev-clean', speaker))[0])
      return versions(`read-${speaker}`, join(book, visible(book).filter(f => f.endsWith('.flac'))[2]), 0, 20)
    }),
  ]
  const heard: Simulated[] = []
  await Promise.all(Array.from({ length: 9 }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url))
    const next = () => { const job = queue.shift(); if (job) worker.postMessage(job); else { void worker.terminate(); resolve() } }
    worker.on('message', (m: Simulated | null) => { if (m) heard.push(m); next() })
    worker.on('error', reject)
    next()
  })))
  writeFileSync(SIMULATED, JSON.stringify(heard))
  console.log(`${heard.length} simulated recordings of ${new Set(heard.map(h => h.who)).size} people`)
}

if (isMainThread) { if (process.argv[1] === fileURLToPath(import.meta.url)) await main() }
else if (process.argv[1]?.endsWith('simulate.ts')) parentPort!.on('message', async (job: Job) => {
  const found = await hear(job).then(describe).catch(() => null)
  parentPort!.postMessage(found && { who: job.who, condition: job.condition, ...found })
})
