/** Any voice at any moment, for judging the mapping and making photos. /lab.html?v=<voice JSON>&at=<seconds> */
import { HOP, SAMPLE_RATE } from './analysis/pitch.ts'
import { Flower, QUALITY, type Moment } from './flower.ts'
import { TRAITS } from './analysis/traits.ts'
import { inTheMoment, formOf } from './form.ts'
import { loopSpan } from './ribbon.ts'
import { TRACE_RATE, driftAt, lineOf, sample, swellOf, unpackTrace, type Trace } from './trace.ts'
import '@fontsource-variable/ysabeau'
import { poster } from './poster.ts'
import { Voice } from './voice.ts'

const params = new URLSearchParams(location.search)
const slug = params.get('voice')
const get = async (path: string) => (await fetch(path)).json()
const plain = { version: 4, traits: { pitch: 0.5, melody: 0.5, tone: 0.5, breath: 0.5, pace: 0.5 }, fingerprint: [0.45, 0.6, 0.5, 0.4] }
const print = params.get('print')?.split(',').map(Number)
if (print) plain.fingerprint = print
const set = Object.fromEntries([...params].filter(([k]) => k in plain.traits).map(([k, v]) => [k, Number(v)]))
const voice = Voice.parse(slug ? await get(`/voices/${slug}/voice.json`) : { ...plain, traits: { ...plain.traits, ...set } })

/** A made-up sentence, when there is no recording to hand. */
function pretend(): Trace {
  const frames = (8 * SAMPLE_RATE) / HOP
  const phrase = (f: number) => (f % 260) / 260
  return { ...lineOf({
    f0: Float32Array.from({ length: frames }, (_, f) => (phrase(f) > 0.8 || f % 37 > 31 ? 0 : 200 * 2 ** ((5 * Math.sin(phrase(f) * 5) + 2 * Math.sin(f / 21)) / 12))),
    level: Float32Array.from({ length: frames }, (_, f) => (phrase(f) > 0.8 ? -70 : -25 - 9 * Math.abs(Math.sin(f / 14)))),
  }), drift: Object.fromEntries(TRAITS.map((t, k) => [t, Float32Array.from({ length: 160 }, (_, i) => Math.sin(i / 12 + k * 1.7))])) as Trace['drift'] }
}
const recorded = slug ? await fetch(`/voices/${slug}/trace.json`) : null
const trace = recorded?.headers.get('content-type')?.includes('json') ? unpackTrace(await recorded.json()) : pretend()
const swell = swellOf(trace), [first, frames] = loopSpan(trace), from = first / TRACE_RATE, lap = frames / TRACE_RATE
const flower = new Flower(document.querySelector('canvas')!, params.has('photo') ? QUALITY.photo : QUALITY.desktop)
const form = formOf(voice)
flower.trace(trace)
flower.resize(innerWidth, innerHeight, devicePixelRatio)
const STILL = { pitch: 0, melody: 0, tone: 0, breath: 0, pace: 0 }
const draw = (at: number | null, extra: Partial<Moment> = {}) => {
  const amount = extra.listening ?? 1, now = at === null ? STILL : driftAt(trace, at)
  flower.shape(inTheMoment(form, Object.fromEntries(TRAITS.map(t => [t, now[t] * amount])) as typeof STILL))
  flower.draw({
  time: 3, grow: 1, colour: 1, yaw: 0.16, pitch: 0.36, zoom: 1, ahead: 0.05, lap, settle: 1,
  ...(at === null ? { line: 0, drawn: 0, swell: 0, listening: 0, pinch: 0 } : { line: 1, drawn: Math.max(0, at - from), swell: sample(swell, at), listening: 1, pinch: 1 }), ...extra,
  })
}
const at = params.get('at')
draw(at === null ? null : Number(at))
/** Any voice, optionally mid-phrase, without reloading. For contact sheets. */
const show = (voice: Pick<Voice, 'traits' | 'fingerprint'>, now = STILL) => {
  flower.shape(inTheMoment(formOf({ version: 4, ...voice }), { ...STILL, ...now }))
  flower.draw({ time: 3, grow: 1, colour: 1, yaw: 0.16, pitch: 0.36, zoom: 1, ahead: 0, line: 0, drawn: 0, lap: 1, settle: 1, swell: 0, listening: 0, pinch: 0 })
}
Object.assign(window, { from, poster: () => poster(voice), show, draw, flower, trace, ready: true })
