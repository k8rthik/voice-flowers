import { z } from 'zod'
import { TRAITS } from './analysis/traits.ts'
import { VOICEPRINT_SIZE } from './analysis/voiceprint.ts'
import { FINGERPRINT_SIZE, Voice, dot } from './voice.ts'

/** The gallery's address on whichever site this is served from. */
const API = '/api/voice-flowers'
const FINE = 1000
const MINE = 'voice-flowers.mine'

/** All that is ever sent: where a voice sits on each trait and its fingerprint, as nine whole numbers. Never any sound. */
export const encode = (voice: Voice) => [...TRAITS.map(t => voice.traits[t]), ...voice.fingerprint].map(v => Math.round(v * FINE))
export const decode = (shape: readonly number[]): Voice => Voice.parse({
  version: 4,
  traits: Object.fromEntries(TRAITS.map((t, i) => [t, shape[i] / FINE])),
  fingerprint: shape.slice(TRAITS.length).map(v => v / FINE),
})

const Entry = z.object({ id: z.string(), shape: z.array(z.number().int().min(0).max(FINE)).length(TRAITS.length + FINGERPRINT_SIZE) })
export type Entry = z.infer<typeof Entry>
const Page = z.object({ flowers: z.array(Entry), next: z.string().nullable() })
const Added = z.object({ id: z.string(), key: z.string() })
const Reply = z.object({ success: z.boolean(), data: z.unknown(), error: z.string().nullable() })

export class GalleryError extends Error {
  constructor(message: string, readonly status = 0) { super(message) }
}

async function ask<T>(shape: z.ZodType<T>, path = '', init?: RequestInit): Promise<T> {
  let status = 0
  const reply = await fetch(API + path, init).then(r => { status = r.status; return r.json() }).then(body => Reply.parse(body)).catch(() => null)
  if (!reply) throw new GalleryError('The gallery could not be reached. Try again in a moment.')
  if (!reply.success) throw new GalleryError(reply.error ?? 'That did not work. Try again in a moment.', status)
  return shape.parse(reply.data)
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/**
 * Flowers added from this browser: the key that can change each one, and the voiceprint it grew from. The print never
 * leaves here. It is how the page knows a voice again, so that everyone has one flower however often they record.
 */
const Own = z.record(z.string(), z.object({ key: z.string(), print: z.array(z.number()).length(VOICEPRINT_SIZE), shape: Entry.shape.shape.optional() }))
type Own = z.infer<typeof Own>
function owned(): Own {
  try { return Own.parse(JSON.parse(localStorage.getItem(MINE) ?? '{}')) } catch { return {} }
}
/** Private windows may refuse. The flower is still added; it just cannot be changed later. */
function remember(own: Own) {
  try { localStorage.setItem(MINE, JSON.stringify(own)) } catch (error) { console.warn('This browser will not remember which flower is yours.', error) }
}
/** How a flower added from here looked when it was. Not kept for the earliest ones. */
export const shapeOfMine = (id: string) => owned()[id]?.shape ?? null
export const isMine = (id: string) => id in owned()

/** How alike two voiceprints must be to be one person. Tested on single recordings: 3 in 100 strangers pass. */
const SAME_VOICE = 0.42
/** The flower this voice already has in the gallery, if it was added from here. */
export function flowerOf(print: ArrayLike<number>): string | null {
  const alike = Object.entries(owned()).map(([id, own]) => ({ id, like: dot(own.print, print) })).sort((x, y) => y.like - x.like)[0]
  return alike && alike.like > SAME_VOICE ? alike.id : null
}

export const list = (before: string | null) => ask(Page, before ? `?before=${encodeURIComponent(before)}` : '')

const Placed = z.object({ id: z.string() })
const own = (id: string, key: string, shape: number[], print: ArrayLike<number>): Own => ({ ...owned(), [id]: { key, shape, print: Array.from(print, v => Number(v.toFixed(4))) } })

/** Give a voice its flower, or if it already has one, put this in its place. */
export async function save(voice: Voice, print: ArrayLike<number>): Promise<Entry> {
  const shape = encode(voice), had = flowerOf(print)
  if (had) {
    const { key } = owned()[had]
    try {
      await ask(Placed, '', send('PUT', { id: had, key, shape }))
      remember(own(had, key, shape, print))
      return { id: had, shape }
    } catch (error) {
      if (!(error instanceof GalleryError) || error.status !== 404) throw error
      forget(had) // it was taken away somewhere else, so this one is new
    }
  }
  const { id, key } = await ask(Added, '', send('POST', { shape }))
  remember(own(id, key, shape, print))
  return { id, shape }
}

function forget(id: string) {
  const { [id]: _, ...rest } = owned()
  remember(rest)
}

export async function remove(id: string): Promise<void> {
  await ask(Placed, '', send('DELETE', { id, key: owned()[id]?.key }))
  forget(id)
}
