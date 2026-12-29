/** Private and development only: why two voices make different flowers. Choose a row to see that difference alone. */
import { TRAITS, type Trait } from './analysis/traits.ts'
import { Flower, QUALITY } from './flower.ts'
import { MEANINGS } from './key.ts'
import { between, formOf, type Form } from './form.ts'
import { Voice } from './voice.ts'

const load = async (slug: string) => Voice.parse(await (await fetch(`/voices/${slug}/voice.json`)).json())
/* Who to compare is private, so it lives with the recordings and not in the code. */
const [first, second] = (await (await fetch('/voices/people.json')).json()) as Array<{ slug: string; name: string }>
const names = [first.name, second.name]
document.querySelectorAll('h1').forEach((h, i) => { h.textContent = names[i] })
const [one, two] = await Promise.all([load(first.slug), load(second.slug)])
const people = [one, two].map((voice, i) => {
  const canvas = document.querySelectorAll('canvas')[i], flower = new Flower(canvas, QUALITY.desktop)
  const form = formOf(voice)
  flower.shape(form)
  return { voice, canvas, flower, form, goal: form }
})
const NEUTRAL: Voice = { version: 4, traits: Object.fromEntries(TRAITS.map(t => [t, 0.5])) as Voice['traits'], fingerprint: Array(4).fill(0.4) }

/** What each trait did to the flower, in the flower's own terms. */
const steps = (x: number, words: readonly string[]) => words[Math.min(words.length - 1, Math.floor(x * words.length))]
const SEEN: Record<Trait, (f: Form) => string> = {
  pitch: f => `${f.petals} petals`, melody: f => steps(f.melody, ['even', 'gently rippled', 'unruly']),
  tone: f => steps(f.tone, ['deep bowl', 'open cup', 'star', 'folded back', 'trumpet']), breath: f => steps(f.breath, ['crisp', 'soft', 'fraying', 'threads']),
  pace: f => steps(f.pace, ['still', 'turning', 'wound up']),
}
const HUES: ReadonlyArray<readonly [number, string]> = [[35, 'coral'], [65, 'orange'], [105, 'gold'], [165, 'green'], [205, 'sea green'], [245, 'sky blue'], [282, 'blue'], [315, 'violet'], [345, 'orchid'], [361, 'rose']]
function hueName(degrees: number) { const turn = ((degrees % 360) + 360) % 360; return HUES.find(([until]) => turn < until)![1] }

const rows = document.querySelector('#rows')!
const choose = (picked: Trait | 'all' | 'print') => {
  rows.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.trait === picked)))
  for (const p of people) p.goal = picked === 'all' ? formOf(p.voice) : picked === 'print' ? formOf({ ...NEUTRAL, fingerprint: p.voice.fingerprint }) : formOf({ ...NEUTRAL, traits: { ...NEUTRAL.traits, [picked]: p.voice.traits[picked] } })
}
const row = (trait: Trait | 'all' | 'print', html: string) => {
  const button = document.createElement('button')
  button.dataset.trait = trait
  button.innerHTML = html
  button.onclick = () => choose(trait)
  rows.append(button)
}
const colours = (v: Voice) => { const s = formOf(v); return `${hueName(s.rimHue)} to ${hueName(s.heartHue)}` }
row('all', '<b>Everything</b><small>The two flowers as they are. Choose a trait to see that difference on its own.</small>')
for (const t of TRAITS) {
  const mark = (v: Voice, who: string, letter: string) => `<i class="${who}" style="left:calc(13px + (100% - 26px) * ${v.traits[t]})">${letter}</i>`
  row(t, `<b>${MEANINGS[t].name}</b><span class="scale">${mark(one, 'a', names[0][0])}${mark(two, 'b', names[1][0])}</span><small>${names[0]}: ${SEEN[t](formOf(one))}<br>${names[1]}: ${SEEN[t](formOf(two))}</small>`)
}
row('print', `<b>Fingerprint</b><small>${names[0]}: ${colours(one)}<br>${names[1]}: ${colours(two)}</small>`)
choose('all')

const resize = () => people.forEach(p => p.flower.resize(p.canvas.clientWidth, p.canvas.clientHeight, Math.min(devicePixelRatio, 2)))
addEventListener('resize', resize); resize()
const frame = (ms: number) => {
  requestAnimationFrame(frame)
  for (const p of people) {
    p.form = between(p.form, p.goal, 0.07)
    p.flower.shape(p.form)
    p.flower.draw({ time: ms / 1000, grow: 1, colour: 1, line: 0, drawn: 0, lap: 1, settle: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, yaw: 0.12, pitch: 0.3, zoom: 1 })
  }
}
requestAnimationFrame(frame)
Object.assign(window, { choose, ready: true })
