import './style.css'
import { PIECE_SECONDS } from './analysis/print.ts'
import type { Answer, Question } from './analysis.worker.ts'
import { Gallery } from './gallery.ts'
import { GalleryError, decode, encode, flowerOf, isMine, remove, save, shapeOfMine, type Entry } from './gallery-store.ts'
import { buildKey } from './key.ts'
import { relabel, tell } from './note.ts'
import type { LiveLine } from './live-line.ts'
import { Microphone, MicrophoneError } from './microphone.ts'
import { fetchLetter, type Payload, type Recording } from './payload.ts'
import { Player } from './player.ts'
import { oklch, formOf } from './form.ts'
import { shapeIn } from './link.ts'
import { buildShare } from './share.ts'
import { buildSwap } from './swap.ts'
import { Stage, phone } from './stage.ts'
import type { Voice } from './voice.ts'

type Scene = 'loading' | 'sealed' | 'gift' | 'invite' | 'listening' | 'growing' | 'flower' | 'gallery' | 'trouble'

/** The words at the bottom of each scene, which the flower stays above. */
const SPACE: Partial<Record<Scene, string>> = { gift: 'gift', invite: 'invite', listening: 'listening', growing: 'listening', flower: 'controls' }
/** Seconds of talking that fill the circle, and seconds to wait for the first word. */
const CIRCLE = 20, PATIENCE = 30
const PROMPTS = ['Talk about anything you like.', 'Say whatever comes to mind.', 'Tell a story, or just ramble.']

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const page = document.body
let onScene = () => {}
const setScene = (scene: Scene) => { page.dataset.scene = scene; onScene() }
/** The way back to the site this lives on. */
const HOME = import.meta.env.MODE === 'site' ? '/' : 'https://www.keerthik.dev/'
const inScene = (scene: Scene) => page.dataset.scene === scene

function report(message: string) {
  setScene('trouble')
  find('trouble').textContent = message
}

function start() {
  const canvas = find<HTMLCanvasElement>('flower')
  const stage = new Stage(canvas)
  if (import.meta.env.DEV) Object.assign(window, { stage })
  let player: Player | null = null
  let key: ReturnType<typeof buildKey> | null = null

  /* Playing back. The pen follows the sound, and leaves its line behind when it is done. */
  let wasPlaying = false
  const home = find('recentre')
  find('closer').addEventListener('click', () => stage.orbit.zoom(1))
  find('further').addEventListener('click', () => stage.orbit.zoom(-1))
  home.addEventListener('click', () => stage.orbit.home())
  stage.onFrame = () => {
    home.toggleAttribute('data-away', stage.orbit.away)
    const playing = player?.playing ?? false
    if (playing === wasPlaying) return
    wasPlaying = playing
    page.toggleAttribute('data-playing', playing)
    find('play').setAttribute('aria-label', playing ? 'Pause' : 'Play')
    if (!playing && stage.pen.kind === 'following') {
      const { at } = stage.pen
      if (at(performance.now() / 1000) >= lineSeconds - 0.15) stage.pen = { kind: 'drawn' }
    }
  }
  let lineSeconds = 0
  const play = (from?: number) => {
    if (!player) return
    const current = player
    setKey(false)
    stage.pen = { kind: 'following', at: wall => current.now(wall) }
    current.play(from).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      tell('This browser could not play the recording. Try Safari or Chrome.')
      stage.pen = { kind: 'drawn' }
    })
  }
  const toggle = () => (player?.playing ? player.pause() : play())

  const present = (voice: Voice, recording: Recording | null, live?: LiveLine) => {
    player?.dispose()
    player = recording && new Player(recording.audio)
    find('play').hidden = !recording
    if (recording) {
      lineSeconds = recording.trace.seconds
      stage.setTrace(recording.trace, live)
    }
    key = buildKey(find('traits'), stage, voice)
    if (!stage.opened) stage.be(voice)
    stage.coloured = true
    const tint = oklch(0.82, 0.13, formOf(voice).rimHue).map(c => Math.round(255 * Math.min(1, c) ** (1 / 2.2))).join(' ')
    document.documentElement.style.setProperty('--tint', tint)
  }
  const open = () => { stage.opened = true; setScene('flower') }

  /* The key. The line steps aside so the flower can be looked at alone. */
  const setKey = (show: boolean) => {
    if (show === 'key' in page.dataset) return
    if (show) { page.dataset.key = ''; player?.pause(); stage.pen = { kind: 'away' } }
    else { delete page.dataset.key; key?.reset(); if (player) stage.pen = { kind: 'drawn' } }
    find('key').inert = !show
    find('explain').setAttribute('aria-expanded', String(show))
    find(show ? 'close' : 'explain').focus({ preventScroll: true })
    aim()
  }
  const aim = () => {
    const open = 'key' in page.dataset, wide = innerWidth > 760
    const words = document.querySelector<HTMLElement>(`#${SPACE[page.dataset.scene as Scene] ?? 'controls'}`)!
    const bottom = open && !wide ? innerHeight * 0.5 : innerHeight - words.getBoundingClientRect().top
    stage.keepClear(bottom, open && wide ? 384 : 0)
  }
  onScene = aim
  addEventListener('resize', aim)
  find('explain').addEventListener('click', () => setKey(!('key' in page.dataset)))
  find('close').addEventListener('click', () => setKey(false))
  addEventListener('keydown', e => { if (e.key === 'Escape') setKey(false) })

  find('begin').addEventListener('click', () => { open(); play(0) })
  find('play').addEventListener('click', toggle)
  canvas.addEventListener('click', () => {
    if (stage.orbit.dragged) return
    if (inScene('gift')) { open(); play(0) } else if (inScene('flower') && !('key' in page.dataset)) toggle()
  })
  /* The keys work without choosing the flower first, as long as nothing else wants them. */
  addEventListener('keydown', e => { if (e.target === page && inScene('flower') && stage.orbit.key(e)) e.preventDefault() })
  canvas.addEventListener('keydown', e => {
    if (stage.orbit.key(e)) e.preventDefault()
    if (e.key === ' ' && inScene('flower')) { toggle(); e.preventDefault() }
  })
  const share = buildShare(phone ? 1600 : 2400)
  find('share').addEventListener('click', () => { if (!key) return; player?.pause(); void share(key.shown()) })

  return { stage, present, open, play, explain: () => setKey(true), hush: () => { setKey(false); player?.pause() } }
}

/** Someone's finished flower, sent as a link. */
function showGift(payload: Payload) {
  const { present } = start()
  present(payload.voice, payload.recording)
  if (!payload.recording) find('begin').textContent = 'See it open'
  find('add').hidden = true
  find('visit').hidden = true
  find('title').textContent = document.title = payload.title
  find('again').hidden = true
  setScene('gift')
}

/** Record a voice and grow its flower on the spot. */
function openStudio() {
  /* From the first word to the open flower the circle must not change size, so all of it is framed the same way. */
  SPACE.flower = 'listening'
  const app = start(), { stage, present, open, play, hush } = app
  let analyst: Worker | null = null
  let turn = 0
  let grown: Grown | null = null
  const gallery = tendGallery(app, () => grown, () => { if (grown) { showOwn(grown); return } invite() })
  const showOwn = (own: Grown) => {
    present(own.voice, own.recording, own.line)
    stage.pen = { kind: 'drawn' }
    open()
  }

  const invite = (note = '') => {
    hush()
    grown = null
    stage.orbit.home()
    stage.opened = false; stage.coloured = false; stage.pen = { kind: 'away' }
    stage.become(null)
    find('invite-note').textContent = note
    setScene('invite')
  }

  const record = async () => {
    /* The voiceprint model loads while they talk. */
    analyst ??= new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
    let microphone: Microphone
    try {
      find('invite-note').textContent = 'Allow the microphone when your browser asks.'
      microphone = await Microphone.open(CIRCLE)
    } catch (error) {
      return invite(error instanceof MicrophoneError ? error.message : 'The microphone would not start. Try again.')
    }
    const ask = (question: Question) => analyst!.postMessage(question)
    ask({ kind: 'begin' })
    find('prompt').textContent = PROMPTS[turn++ % PROMPTS.length]
    setScene('listening')
    stage.drawLive(microphone.line)

    type Ending = 'finished' | 'cancelled' | 'left' | 'silent'
    const ending = await new Promise<Ending>(resolve => {
      const watching = setInterval(() => {
        const piece = microphone.nextPiece(PIECE_SECONDS)
        if (piece) ask({ kind: 'piece', samples: piece })
        if (microphone.full) settle('finished')
        else if (microphone.secondsWaited > PATIENCE) settle('silent')
      }, 100)
      const settle = (how: Ending) => {
        clearInterval(watching)
        find('cancel').onclick = null
        document.removeEventListener('visibilitychange', left)
        resolve(how)
      }
      const left = () => { if (document.hidden) settle('left') }
      document.addEventListener('visibilitychange', left)
      find('cancel').onclick = () => settle('cancelled')
    })
    if (ending !== 'finished') {
      microphone.stop()
      return invite({ cancelled: '', left: 'Recording stopped because you left the page.', silent: 'No voice was heard. Check that the right microphone is on and try again.' }[ending])
    }

    setScene('growing')
    stage.waiting = true
    stage.bringHome(microphone.line)
    const { samples, audio } = await microphone.finish()
    const answer = await new Promise<Answer>(resolve => {
      analyst!.onmessage = ({ data }: MessageEvent<Answer>) => resolve(data)
      analyst!.onerror = () => resolve({ failed: 'broken' })
      ask({ kind: 'finish', samples })
    })
    stage.waiting = false
    if ('failed' in answer) {
      if (answer.failed === 'quiet') return invite('There wasn’t enough voice to grow from. Move closer to the microphone and try again.')
      analyst.terminate(); analyst = null
      return invite('The flower could not be grown. Check your connection and try again.')
    }
    grown = { voice: answer.voice, recording: { trace: answer.trace, audio }, line: microphone.line, print: answer.print, entry: null }
    present(grown.voice, grown.recording, grown.line)
    gallery.offer()
    open()
    /* Let it open first, then play, unless they have already chosen something themselves. */
    const waiting = setTimeout(() => { removeEventListener('pointerdown', stay); if (inScene('flower')) play(0) }, 2600)
    const stay = () => clearTimeout(waiting)
    addEventListener('pointerdown', stay, { once: true })
    addEventListener('keydown', stay, { once: true })
  }

  let busy = false
  const once = async () => { if (busy) return; busy = true; try { await record() } finally { busy = false } }
  find('record').addEventListener('click', () => void once())
  find('again').addEventListener('click', () => { gallery.away(); invite() })
  invite()
  if (new URLSearchParams(location.search).has('gallery')) gallery.enter()
  /* A link to one flower opens straight onto it. */
  const linked = () => { const shape = shapeIn(location.hash); if (shape && !busy) gallery.show(shape) }
  linked()
  addEventListener('hashchange', linked)
}

/** The flower someone has just grown, and its place in the gallery if they have given it one. */
interface Grown { voice: Voice; recording: Recording; line: LiveLine; print: Float32Array; entry: Entry | null }

/** Everything to do with other people's flowers: looking round them, adding yours, and taking it away again. */
function tendGallery({ stage, present, open, explain, hush }: ReturnType<typeof start>, own: () => Grown | null, leave: () => void) {
  let looking: Entry | null = null
  const adding = find<HTMLButtonElement>('add'), visiting = find('visit')
  /** The flower came from a link and not from the gallery, so whoever opened it may never have grown one. */
  let sent = false
  const look = (entry: Entry, fromLink = false) => {
    gallery.leave()
    looking = entry
    sent = fromLink
    hush()
    stage.pen = { kind: 'away' }
    stage.startAfresh()
    present(decode(entry.shape), null)
    stage.paused = false
    show()
    open()
    if (!sent) explain()
  }
  const gallery = new Gallery(find('gallery'), entry => look(entry)), compare = buildSwap(gallery.painter)
  const away = () => {
    looking = null
    if (sent) history.replaceState(null, '', location.pathname + location.search)
    sent = false
    show()
  }

  /* Which buttons make sense depends on whose flower it is. */
  const show = () => {
    find('again').hidden = !!looking && !sent
    find('again').textContent = sent ? 'Grow yours' : 'Record again'
    adding.hidden = !!looking
    find('remove').hidden = !looking || !isMine(looking.id)
    visiting.textContent = looking && !sent ? 'Back to the gallery' : 'Gallery'
    tell('')
  }
  const enter = (highlight?: string) => {
    hush()
    away()
    stage.pen = { kind: 'away' }
    setScene('gallery')
    visiting.textContent = own() ? 'Back to your flower' : 'Grow yours'
    /* Let the field fade in over the last flower before that one stops moving. */
    setTimeout(() => { stage.paused = inScene('gallery') }, 900)
    find('gallery').focus({ preventScroll: true })
    void gallery.visit(highlight)
  }
  visiting.addEventListener('click', () => {
    if (!inScene('gallery')) return enter(looking?.id)
    gallery.leave()
    stage.paused = false
    stage.startAfresh()
    document.documentElement.style.removeProperty('--tint')
    show()
    leave()
    offer()
  })
  addEventListener('keydown', e => { if (e.key === 'Escape' && looking && inScene('flower') && !('key' in page.dataset)) enter(looking.id) })

  /* A voice has one flower in the gallery. Recording again offers to put the new one in its place. */
  const offer = () => {
    const mine = own()
    adding.disabled = false
    relabel(adding, mine?.entry ? 'See it in the gallery' : mine && flowerOf(mine.print) ? 'Replace mine in the gallery' : 'Add to the gallery')
  }
  adding.addEventListener('click', async () => {
    const mine = own()
    if (!mine) return
    if (mine.entry) return enter(mine.entry.id)
    const had = flowerOf(mine.print)
    adding.disabled = true
    /* Both are shown first, and nothing changes unless the new one is chosen. If the old one has gone, there is nothing to compare. */
    const old = had && (shapeOfMine(had) ?? await gallery.shapeOf(had)), replacing = old !== null
    if (old && !(await compare(old, encode(mine.voice)))) { adding.disabled = false; return }
    relabel(adding, replacing ? 'Replacing' : 'Adding')
    try {
      mine.entry = await save(mine.voice, mine.print)
      gallery.put(mine.entry)
      tell(replacing ? 'Replaced.' : 'Added.', true)
    } catch (error) {
      tell(error instanceof GalleryError ? error.message : 'It could not be added. Try again in a moment.')
    }
    offer()
  })
  find('remove').addEventListener('click', async () => {
    if (!looking) return
    const { id } = looking, mine = own()
    try {
      await remove(id)
      gallery.drop(id)
      if (mine?.entry?.id === id) mine.entry = null
      enter()
    } catch (error) {
      tell(error instanceof GalleryError ? error.message : 'It could not be removed. Try again in a moment.')
    }
  })
  return { enter, offer, away, show: (shape: number[]) => look({ id: '', shape }, true) }
}

/** Development only: "someone:03" tries a candidate recording before it is packed. */
async function rehearsal(name: string): Promise<Payload> {
  const [slug, number] = name.split(':')
  const [{ Voice }, { unpackTrace }] = await Promise.all([import('./voice.ts'), import('./trace.ts')])
  const get = (file: string) => fetch(`/voices/${slug}/${file}`)
  const [voice, trace, audio] = await Promise.all([get('voice.json'), get(`candidates/${number}/trace.json`), get(`candidates/${number}/clip.m4a`)])
  return { voice: Voice.parse(await voice.json()), recording: { trace: unpackTrace(await trace.json()), audio: await audio.blob() }, title: `Note ${Number(number)}` }
}

async function begin() {
  find<HTMLAnchorElement>('home').href = HOME
  const name = new URLSearchParams(location.search).get('flower')
  if (!name) return openStudio()
  if (import.meta.env.DEV && name.includes(':')) return showGift(await rehearsal(name))
  const letter = await fetchLetter(`${import.meta.env.BASE_URL}flowers/${encodeURIComponent(name)}.json`)
  if (letter.kind === 'open') return showGift(letter.payload)
  setScene('sealed')
  find('gate').addEventListener('submit', async e => {
    e.preventDefault()
    const note = find('gate-note')
    note.textContent = 'Opening'
    const payload = await letter.unseal(find<HTMLInputElement>('passcode').value)
    if (!payload) { note.textContent = 'That passcode didn’t work. Try again.'; return }
    find('passcode').blur()
    showGift(payload)
  })
}

begin().catch((error: unknown) => {
  console.error(error)
  report(error instanceof Error && !('issues' in error) ? error.message : 'This flower’s file is damaged. Ask for a new link.')
})
