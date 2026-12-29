import { TRAITS, type Trait } from './analysis/traits.ts'
import type { Stage } from './stage.ts'
import { FINGERPRINT_SIZE, type Voice } from './voice.ts'

export const MEANINGS: Record<Trait, { name: string; low: string; high: string }> = {
  pitch: { name: 'Pitch', low: 'low', high: 'high' },
  melody: { name: 'Melody', low: 'level', high: 'sing-song' },
  tone: { name: 'Tone', low: 'round', high: 'bright' },
  breath: { name: 'Breath', low: 'clear', high: 'airy' },
  pace: { name: 'Pace', low: 'slow', high: 'quick' },
}

/** One slider per trait, with a mark where this voice sits. Moving one shows what that trait alone does. */
export function buildKey(root: HTMLElement, stage: Stage, home: Voice) {
  let shown = home
  const back = document.createElement('button')
  back.className = 'back'
  back.textContent = 'Back to this voice'
  const inputs = new Map<Trait, HTMLInputElement>()
  const show = (voice: Voice) => { shown = voice; back.hidden = voice === home; stage.become(voice) }
  const reset = () => { inputs.forEach((input, t) => { input.value = String(home.traits[t]) }); show(home) }
  back.addEventListener('click', reset)

  const rows = TRAITS.map(trait => {
    const { name, low, high } = MEANINGS[trait]
    const row = document.createElement('div')
    row.className = 'trait'
    row.innerHTML = '<label></label><div class="scale"><input type="range" min="0" max="1" step="0.01"><i></i></div><div class="ends"><span></span><span></span></div>'
    const input = row.querySelector('input')!, label = row.querySelector('label')!
    input.id = `trait-${trait}`
    label.htmlFor = input.id
    label.textContent = name
    const [from, to] = row.querySelectorAll('span')
    from.textContent = low; to.textContent = high
    row.style.setProperty('--home', String(home.traits[trait]))
    input.value = String(home.traits[trait])
    input.addEventListener('input', () => show({ ...shown, traits: { ...shown.traits, [trait]: Number(input.value) } }))
    inputs.set(trait, input)
    return row
  })

  const print = document.createElement('div')
  print.className = 'trait'
  print.innerHTML = '<h3>Fingerprint</h3><p>What makes a voice recognizable as one person’s, and what sets the colors, the stamens and the folds in the petals.</p>'
  const swap = document.createElement('button')
  swap.className = 'swap'
  swap.textContent = 'Try someone else’s'
  swap.addEventListener('click', () => show({ ...shown, fingerprint: Array.from({ length: FINGERPRINT_SIZE }, Math.random) }))
  print.append(swap)
  root.replaceChildren(...rows, print, back)
  reset()
  return { reset, shown: () => shown }
}
