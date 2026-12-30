import { linkTo } from './link.ts'
import { relabel } from './note.ts'
import { poster } from './poster.ts'
import type { Voice } from './voice.ts'

const NAME = 'voice-flower.png', TITLE = 'A flower grown from a voice'
/** Long enough for the sheet to be on screen before the drawing holds everything up. In milliseconds. */
const SETTLED = 320
const SAID = 1800

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const fileOf = (photo: Blob) => new File([photo], NAME, { type: 'image/png' })
/** Whether this device's own share menu takes pictures. */
const takesPictures = () => {
  try { return navigator.canShare?.({ files: [fileOf(new Blob([new Uint8Array(1)], { type: 'image/png' }))] }) ?? false } catch { return false }
}

/** The share sheet. The photo is made as it opens, so that whatever is chosen can happen at once, as browsers require. */
export function buildShare(width: number) {
  const sheet = get<HTMLDialogElement>('share-sheet'), picture = get<HTMLImageElement>('share-photo'), note = get('share-note')
  const send = get<HTMLButtonElement>('share-send'), copy = get<HTMLButtonElement>('share-copy'), link = get<HTMLButtonElement>('share-link'), save = get<HTMLButtonElement>('share-save')
  let photo: Blob | null = null, address = '', turn = 0
  send.hidden = !takesPictures()
  copy.hidden = !('ClipboardItem' in window && navigator.clipboard?.write)

  const ready = (is: boolean) => { for (const button of [send, copy, save]) button.disabled = !is }
  const clear = () => {
    turn++
    photo = null
    if (picture.src) URL.revokeObjectURL(picture.src)
    picture.removeAttribute('src')
    ready(false)
    note.textContent = ''
  }
  const label = (button: HTMLElement) => button.querySelector('span')!
  const say = (button: HTMLElement, words: string) => {
    const words_ = label(button), usual = button.dataset.usual ??= words_.textContent!
    relabel(words_, words)
    setTimeout(() => relabel(words_, usual), SAID)
  }

  send.addEventListener('click', async () => {
    if (!photo) return
    const files = [fileOf(photo)], both = { files, title: TITLE, url: address }
    try {
      await navigator.share(navigator.canShare(both) ? both : { files })
      sheet.close()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) note.textContent = 'The share menu would not open. Save the photo instead.'
    }
  })
  copy.addEventListener('click', async () => {
    if (!photo) return
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': photo })]); say(copy, 'Copied') }
    catch { note.textContent = 'The photo could not be copied. Save it instead.' }
  })
  link.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(address); say(link, 'Copied') }
    catch { note.textContent = address }
  })
  save.addEventListener('click', () => {
    if (!photo) return
    const file = document.createElement('a')
    file.href = picture.src
    file.download = NAME
    file.click()
    say(save, 'Saved')
  })
  get('share-close').addEventListener('click', () => sheet.close())
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close() })
  /* The keys that work the flower should not reach it from here. */
  sheet.addEventListener('keydown', e => e.stopPropagation())
  sheet.addEventListener('close', clear)

  return async (voice: Voice) => {
    clear()
    const mine = turn
    address = linkTo(voice)
    sheet.showModal()
    note.textContent = 'Developing'
    await new Promise(r => setTimeout(r, SETTLED))
    try {
      if (mine !== turn) return
      const made = await poster(voice, width), blob = await new Promise<Blob | null>(done => made.toBlob(done, 'image/png'))
      if (mine !== turn) return
      if (!blob) throw new Error('empty image')
      photo = blob
      picture.src = URL.createObjectURL(blob)
      note.textContent = ''
      ready(true)
    } catch (error) {
      console.error('photo failed', error)
      if (mine === turn) note.textContent = 'This device could not make a photo. You can still copy the link.'
    }
  }
}
