import { Hand, stirred, type Stir } from './breeze.ts'
import type { Painter } from './painter.ts'

/** Shows the flower a voice has in the gallery beside its new one. Resolves to true only if the new one is chosen. */
export function buildSwap(painter: Painter) {
  const sheet = document.getElementById('swap-sheet') as HTMLDialogElement
  const canvases = [...sheet.querySelectorAll('canvas')], hand = new Hand()
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let answer = false
  document.getElementById('swap-yes')!.addEventListener('click', () => { answer = true; sheet.close() })
  document.getElementById('swap-no')!.addEventListener('click', () => sheet.close())
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close() })
  /* The keys that work the flower should not reach it from here. */
  sheet.addEventListener('keydown', e => e.stopPropagation())
  sheet.addEventListener('pointermove', e => hand.move(e.clientX, e.clientY))
  for (const end of ['pointerleave', 'pointercancel']) sheet.addEventListener(end, () => hand.leave())
  sheet.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') hand.leave() })

  return (old: readonly number[], fresh: readonly number[]) => new Promise<boolean>(done => {
    const shapes = [old, fresh]
    let stirs: (Stir | null)[] = [null, null], last = performance.now(), frame = 0, width = 0
    answer = false
    hand.leave()
    sheet.showModal()
    const step = (now: number) => {
      frame = requestAnimationFrame(step)
      const passed = Math.min(0.05, (now - last) / 1000)
      last = now
      hand.step(passed)
      const places = canvases.map(c => c.parentElement!.getBoundingClientRect()), resized = places[0].width !== width
      width = places[0].width
      stirs = stirs.map((was, i) => {
        const { left, top, width: across, height } = places[i]
        const x = hand.at ? (hand.at.x - left) / across - 0.5 : 1, y = hand.at ? (hand.at.y - top) / height - 0.5 : 1
        const next = calm.matches ? null : stirred(was, Math.hypot(x, y) < 0.5 ? { x, y } : null, hand.strength, passed)
        if (was || next || resized) painter.paint(canvases[i], shapes[i], across, next, now / 1000)
        return next
      })
    }
    frame = requestAnimationFrame(step)
    sheet.addEventListener('close', () => { cancelAnimationFrame(frame); done(answer) }, { once: true })
  })
}
