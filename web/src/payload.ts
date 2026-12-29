import { z } from 'zod'
import { Packed, unpackTrace, type Trace } from './trace.ts'
import { Voice } from './voice.ts'

/** One person's page: their voice, one recording and the line it draws. Built by scripts/pack.ts. */
/** A flower grown from several people has no one recording to play. */
const Open = z.object({ voice: Voice, recording: z.object({ trace: Packed, audio: z.string() }).nullable(), title: z.string() })
const Sealed = z.object({ sealed: z.literal(1), salt: z.string(), iv: z.string(), rounds: z.number().int(), data: z.string() })

export interface Recording { trace: Trace; audio: Blob }
export interface Payload { voice: Voice; title: string; recording: Recording | null }
export type Letter = { kind: 'open'; payload: Payload } | { kind: 'sealed'; unseal(passcode: string): Promise<Payload | null> }

const bytes = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0))

function read(input: unknown): Payload {
  const { voice, recording, title } = Open.parse(input)
  return { voice, title, recording: recording && { trace: unpackTrace(recording.trace), audio: new Blob([bytes(recording.audio)], { type: 'audio/mp4' }) } }
}

/** Resolves to null when the passcode is wrong. */
async function unseal(box: z.infer<typeof Sealed>, passcode: string): Promise<Payload | null> {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(box.salt), iterations: box.rounds },
    secret, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data))
  } catch {
    return null
  }
  return read(JSON.parse(new TextDecoder().decode(plain)))
}

export async function fetchLetter(url: string): Promise<Letter> {
  const response = await fetch(url)
  const body: unknown = response.ok ? await response.json().catch(() => null) : null
  if (!body) throw new Error('This flower could not be found. Check the link.')
  const box = Sealed.safeParse(body)
  return box.success ? { kind: 'sealed', unseal: code => unseal(box.data, code) } : { kind: 'open', payload: read(body) }
}
