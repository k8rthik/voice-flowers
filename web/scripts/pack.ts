/**
 * Put one person's voice, recording and line into the single file their link opens.
 *   node scripts/pack.ts <slug> [--note 3] [--title "..."] [--to <folder>]
 * --note picks one of the offered recordings and keeps it. Set FLOWER_PASSCODE to seal the file; it is read from the
 * environment so it stays out of command listings. Files written with --to are for publishing and must be sealed.
 */
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROUNDS = 600_000
const { values, positionals: [slug] } = parseArgs({
  allowPositionals: true,
  options: { note: { type: 'string' }, title: { type: 'string', default: 'This is what your voice looks like' }, to: { type: 'string' } },
})
const fail = (message: string): never => { console.error(message); process.exit(1) }
if (!/^[a-z0-9-]+$/.test(slug ?? '')) fail('usage: node scripts/pack.ts <slug> [--note 3] [--title "..."] [--to <folder>]')

const passcode = process.env.FLOWER_PASSCODE?.trim().toLowerCase()
if (values.to && !passcode) fail('Someone’s recording should not be public. Set FLOWER_PASSCODE to publish it.')
if (values.to && passcode!.length < 8) fail('Use a passcode of at least 8 characters. Short ones can be guessed.')

const from = fileURLToPath(new URL(`../../data/voices/${slug}/`, import.meta.url))
if (values.note) for (const file of ['trace.json', 'clip.m4a']) copyFileSync(join(from, 'candidates', values.note.padStart(2, '0'), file), join(from, file))
const json = (name: string) => JSON.parse(readFileSync(join(from, name), 'utf8'))
const recording = existsSync(join(from, 'trace.json')) ? { trace: json('trace.json'), audio: readFileSync(join(from, 'clip.m4a')).toString('base64') } : null
const page = JSON.stringify({ voice: json('voice.json'), recording, title: values.title })

function seal(text: string, code: string) {
  const salt = randomBytes(16), iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(code, salt, ROUNDS, 32, 'sha256'), iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()])
  return JSON.stringify({ sealed: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), rounds: ROUNDS, data: data.toString('base64') })
}

/* A published file gets a name that gives nothing away. */
const name = values.to ? randomBytes(6).toString('hex') : slug
const folder = values.to ?? fileURLToPath(new URL('../public/flowers/', import.meta.url))
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, `${name}.json`), passcode ? seal(page, passcode) : page)
console.log(`${passcode ? 'Sealed' : 'Not sealed, for this machine only'}. Open it at ?flower=${name}`)
