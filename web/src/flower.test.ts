import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { downsampler } from './analysis/downsample.ts'
import { PitchFinder, SAMPLE_RATE } from './analysis/pitch.ts'
import { TRAITS, listen, measure } from './analysis/traits.ts'
import { voiceprintFeatures } from './analysis/voiceprint.ts'
import { decode, encode } from './gallery-store.ts'
import { fetchLetter } from './payload.ts'
import population from './population.json'
import { MOST_PETALS, MOST_RINGS, between, formOf, inTheMoment, shapeOf } from './form.ts'
import { DRIFT_RATE } from './analysis/traits.ts'
import { LiveLine } from './live-line.ts'
import { loopOf } from './ribbon.ts'
import { TRACE_RATE, lineOf, packTrace, swellOf, traceOf, unpackTrace } from './trace.ts'
import { FINGERPRINT_SIZE, Population, placeAmong, rankOf, type Voice } from './voice.ts'

const voice = (all = 0.5): Voice => ({ version: 4, traits: Object.fromEntries(TRAITS.map(t => [t, all])) as Voice['traits'], fingerprint: Array(4).fill(all) })

/** A buzzy voice-like tone with a syllable rhythm. hz may change over time. */
function talk(seconds: number, hz: (t: number) => number, syllables = 4): Float32Array {
  let phase = 0
  return Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, i) => {
    const t = i / SAMPLE_RATE
    phase += (2 * Math.PI * hz(t)) / SAMPLE_RATE
    let x = 0
    for (let h = 1; h <= 20; h++) x += Math.sin(phase * h) / h ** 1.3
    return x * 0.12 * (0.04 + Math.sin(Math.PI * syllables * t) ** 2)
  })
}

describe('hearing a voice', () => {
  it.each([90, 150, 240, 380])('finds a pitch of %i Hz', hz => {
    const found = new PitchFinder().track(talk(1, () => hz)).filter(x => x > 0)
    expect(found.length).toBeGreaterThan(70)
    found.forEach(x => expect(Math.abs(x - hz)).toBeLessThan(hz * 0.02))
  })
  it('hears no pitch in noise or silence', () => {
    const noise = Float32Array.from({ length: SAMPLE_RATE }, (() => { let s = 1; return () => { s = (s * 48271) % 2147483647; return (s / 2147483647 - 0.5) * 0.3 } })())
    expect(new PitchFinder().track(noise).filter(x => x > 0).length).toBeLessThan(10)
    expect(measure(new Float32Array(SAMPLE_RATE * 5))).toBeNull()
  })
  it.each([13, 50, 130])('does not mistake a rumbling room for a voice (%i Hz)', corner => {
    let s = corner, y = 0
    const keep = Math.exp((-2 * Math.PI * corner) / SAMPLE_RATE)
    const room = Float32Array.from({ length: SAMPLE_RATE * 12 }, () => { s = (s * 48271) % 2147483647; return (y = keep * y + (1 - keep) * (s / 2147483647 - 0.5)) })
    const peak = room.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
    expect(measure(room.map(v => (v / peak) * 0.3))).toBeNull()
  })
  it('tells pitch, melody and pace apart', () => {
    const plain = measure(talk(6, () => 130))!.traits
    const high = measure(talk(6, () => 260))!.traits
    const sung = measure(talk(6, t => 130 * 2 ** (Math.sin(t * 3) / 3)))!.traits
    const quick = measure(talk(6, () => 130, 6))!.traits
    expect(high.pitch - plain.pitch).toBeCloseTo(12, 0)
    expect(sung.melody).toBeGreaterThan(plain.melody + 4)
    expect(plain.pace).toBeCloseTo(4, 0)
    expect(quick.pace).toBeGreaterThan(plain.pace + 1)
  })
  it.each([44_100, 48_000])('sketches from a %i Hz microphone in 128-sample chunks', rate => {
    const out: number[] = [], feed = downsampler(rate, SAMPLE_RATE, x => out.push(x))
    for (let c = 0; c < rate / 128; c++) feed(Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * 200 * (c * 128 + i)) / rate)))
    expect(out.every(Number.isFinite)).toBe(true)
    expect(out.length / SAMPLE_RATE).toBeCloseTo(1, 1)
    const hz = new PitchFinder().track(Float32Array.from(out)).filter(x => x > 0)
    expect(hz[20]).toBeCloseTo(200, -1)
  })
  it('gives the voiceprint model finite, centred bands', () => {
    const features = voiceprintFeatures(talk(3, () => 180))
    expect(features.length % 80).toBe(0)
    expect(features.every(Number.isFinite)).toBe(true)
  })
})

describe('placing a voice', () => {
  const crowd = Population.parse(population)
  const usual = Object.fromEntries(TRAITS.map((t, i) => [t, crowd.usual[i]])) as Voice['traits']
  it('puts a middling voice near the middle, and moves it the way the trait moved', () => {
    const here = placeAmong(crowd, usual, crowd.centre).traits
    TRAITS.forEach((t, i) => {
      expect(here[t]).toBeGreaterThan(0.1)
      expect(here[t]).toBeLessThan(0.9)
      expect(placeAmong(crowd, { ...usual, [t]: usual[t] + 2 * crowd.spread[i] }, crowd.centre).traits[t]).toBeGreaterThan(here[t])
    })
  })
  it('ranks evenly, in order, and never leaves 0 to 1 however strange the voice', () => {
    const ranks = [1, 2, 3, 10, 11]
    expect(rankOf(3, ranks)).toBeCloseTo(0.5)
    const line = [-1e6, 0, 1, 1.5, 2.9, 6, 10.5, 11, 12, 1e6].map(v => rankOf(v, ranks))
    line.forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); if (i) expect(v).toBeGreaterThanOrEqual(line[i - 1]) })
  })
})

describe('the flower', () => {
  const at = (traits: Partial<Voice['traits']>, print = 0.5): Voice => ({ ...voice(), traits: { ...voice().traits, ...traits }, fingerprint: Array(FINGERPRINT_SIZE).fill(print) })
  it('is the same every time for the same voice', () => expect(shapeOf(formOf(voice()))).toEqual(shapeOf(formOf(voice()))))
  it('grows more petals the higher the voice', () => {
    const petals = [0, 0.25, 0.5, 0.75, 1].map(pitch => formOf(at({ pitch })).petals)
    petals.forEach((n, i) => { if (i) expect(n).toBeGreaterThan(petals[i - 1]) })
    expect(petals[4]).toBeLessThanOrEqual(MOST_PETALS)
  })
  it('stays drawable everywhere the sliders can reach', () => {
    const ends = [0, 0.5, 1]
    for (const pitch of ends) for (const tone of ends) for (const breath of ends) for (const pace of ends) for (const print of ends) {
      const { rings, ...rest } = shapeOf(formOf(at({ pitch, tone, breath, pace, melody: pace }, print)))
      expect(rings.length).toBeLessThanOrEqual(MOST_RINGS)
      expect(Object.values(rest).every(Number.isFinite)).toBe(true)
      for (const { stamen, colours, ...ring } of rings) {
        expect(Object.values(ring).every(Number.isFinite) && Object.values(colours).flat().every(Number.isFinite)).toBe(true)
        expect(ring.count).toBeGreaterThan(0)
        if (!stamen) expect(ring.reach).toBeLessThan(1.6)
      }
    }
  })
  it('has no sudden jumps along any trait: near voices get near flowers', () => {
    for (const t of TRAITS) {
      let before = shapeOf({ ...formOf(at({ [t]: 0 })), petals: 7 })
      for (let x = 0.01; x <= 1; x += 0.01) {
        const here = shapeOf({ ...formOf(at({ [t]: x })), petals: 7 }), a = before.rings[0], b = here.rings[0]
        for (const [p, q] of [[a.base, b.base], [a.tip, b.tip], [a.reach, b.reach], [a.width, b.width], [before.sweep, here.sweep], [before.fray, here.fray], [before.point, here.point]]) expect(Math.abs(p - q)).toBeLessThan(0.06)
        before = here
      }
    }
  })
  it('keeps the same parts and colours however someone speaks', () => {
    for (const rest of [0.1, 0.5, 0.9]) {
      const form = formOf(voice(rest)), parts = (sway: number) => shapeOf(inTheMoment(form, { pitch: sway, melody: sway, tone: sway, breath: sway, pace: sway })).rings.map(r => r.count)
      expect(parts(-1)).toEqual(parts(0))
      expect(parts(1)).toEqual(parts(0))
      const colours = (sway: number) => shapeOf(inTheMoment(form, { pitch: sway, melody: sway, tone: sway, breath: sway, pace: sway })).rings.map(r => r.colours)
      expect(colours(-1)).toEqual(colours(0))
      expect(colours(1)).toEqual(colours(0))
    }
  })
  it('passes from one form to another without breaking', () => {
    for (const t of [0, 0.3, 1]) expect(shapeOf(between(formOf(voice(0)), formOf(voice(1)), t)).rings.every(r => Number.isFinite(r.reach))).toBe(true)
  })
})

describe('the line', () => {
  const line = (hz: (t: number) => number) => { const s = talk(4, hz); return traceOf(s, listen(s)) }
  it('goes out when the voice goes up', () => {
    const t = line(s => (s < 2 ? 150 : 200))
    expect(t.height[320]).toBeGreaterThan(t.height[80] + 0.15)
  })
  it('leaves a gap for a pause, and stays unbroken across a consonant', () => {
    const frames = 400, f0 = new Float32Array(frames).fill(150).fill(0, 100, 112).fill(0, 200, 260)
    const t = lineOf({ f0, level: new Float32Array(frames).fill(-20) })
    expect(t.voiced[106]).toBeGreaterThan(0.95)
    expect(t.voiced[230]).toBe(0)
  })
  it('swells once for a phrase instead of jolting for each syllable', () => {
    const swell = swellOf(line(() => 150)), middle = swell.slice(1.5 * TRACE_RATE, 3 * TRACE_RATE)
    expect(Math.max(...middle) - Math.min(...middle)).toBeLessThan(0.15)
  })
  it('survives being stored', () => {
    const t = line(() => 150), back = unpackTrace(JSON.parse(JSON.stringify(packTrace(t))))
    expect(back.seconds).toBe(t.seconds)
    expect(Math.abs(back.height[200] - t.height[200])).toBeLessThan(0.005)
  })
})

describe('speaking right now', () => {
  const samples = talk(8, t => (t < 4 ? 140 : 180)), drift = traceOf(samples, listen(samples)).drift
  it('strays below the usual while low, and above it while high', () => {
    expect(drift.pitch[2 * DRIFT_RATE]).toBeLessThan(-0.3)
    expect(drift.pitch[6 * DRIFT_RATE]).toBeGreaterThan(0.3)
  })
  it('changes over a phrase, never in a jolt', () => {
    for (const track of Object.values(drift)) for (let i = 1; i < track.length; i++) expect(Math.abs(track[i] - track[i - 1])).toBeLessThan(0.15)
  })
  it('eases home in a pause', () => {
    const f0 = Float32Array.from(listen(samples).f0), quiet = samples.slice()
    quiet.fill(0, 3 * SAMPLE_RATE, 6 * SAMPLE_RATE); f0.fill(0, 300, 600)
    expect(Math.abs(traceOf(quiet, listen(quiet)).drift.pitch[4.5 * DRIFT_RATE])).toBeLessThan(0.1)
  })
  it('never changes the colours or how many petals there are', () => {
    const rest = formOf(voice()), moved = inTheMoment(rest, { pitch: 1, melody: 1, tone: 1, breath: 1, pace: 1 })
    for (const k of ['rimHue', 'heartHue', 'petals', 'crown', 'pleats'] as const) expect(moved[k]).toBe(rest[k])
    expect(moved).not.toEqual(rest)
  })
})

describe('the ribbon', () => {
  /** Someone thinking out loud: words, a click, a long pause, a slipped octave, more words. */
  const halting = () => {
    const f0 = new Float32Array(1400), level = new Float32Array(1400).fill(-62)
    const say = (from: number, to: number, hz: number) => { for (let i = from; i < to; i++) { f0[i] = i % 23 > 17 ? 0 : hz * 2 ** (Math.sin(i / 40) / 4); level[i] = -24 - 8 * Math.abs(Math.sin(i / 13)) } }
    say(80, 330, 150); f0.fill(140, 400, 403); say(560, 800, 190); f0.fill(75, 640, 644); say(960, 1250, 130)
    return { f0, level }
  }
  const live = (upTo = 1400) => { const { f0, level } = halting(), line = new LiveLine(2000); for (let i = 0; i < upTo; i++) line.push(f0[i], level[i]); return line }

  it('never changes what is already drawn', () => {
    const whole = live().ribbon
    for (const upTo of [300, 700, 1100]) {
      const early = live(upTo).ribbon
      expect(whole.place.slice(0, early.length * 4)).toEqual(early.place.slice(0, early.length * 4))
      expect(whole.open.slice(0, early.length)).toEqual(early.open.slice(0, early.length))
    }
  })
  it('never breaks or jumps, through clicks, pauses and slips', () => {
    for (const ribbon of [live().ribbon, loopOf(lineOf(halting()))]) {
      expect(ribbon.place.every(Number.isFinite)).toBe(true)
      for (let i = 1; i < ribbon.length; i++) {
        expect(Math.abs(ribbon.open[i] - ribbon.open[i - 1])).toBeLessThan(0.05)
        for (let k = 0; k < 4; k++) {
          expect(Math.abs(ribbon.place[i * 4 + k] - ribbon.place[i * 4 - 4 + k])).toBeLessThan(0.03)
          expect(Math.abs(ribbon.speed[i * 4 + k] - ribbon.speed[i * 4 - 4 + k])).toBeLessThan(0.25)
        }
      }
    }
  })
  it('gathers to a hair and drifts home in a pause, and opens again after it', () => {
    const line = live(), at = (frame: number) => frame - line.waited
    expect(line.ribbon.open[at(300)]).toBeGreaterThan(0.4)
    expect(line.ribbon.open[at(550)]).toBeLessThan(0.05)
    expect(line.ribbon.open[at(780)]).toBeGreaterThan(0.4)
  })
  it.each([500, 780, 1400])('carries on round to where it began when someone stops after %i frames, touching nothing drawn', frames => {
    const line = live(frames), before = line.ribbon.length, drawn = line.ribbon.place.slice(0, before * 4)
    line.finish()
    const { ribbon } = line, end = ribbon.length - 1
    expect(ribbon.length).toBe(ribbon.capacity)
    expect(ribbon.place.slice(0, before * 4)).toEqual(drawn)
    expect(ribbon.open[end]).toBeCloseTo(ribbon.open[0], 3)
    for (let k = 0; k < 4; k++) expect(ribbon.place[end * 4 + k]).toBeCloseTo(ribbon.place[k], 2)
    for (let i = before; i < ribbon.length; i++) expect(Math.abs(ribbon.place[i * 4] - ribbon.place[i * 4 - 4])).toBeLessThan(0.03)
  })
  it('meets itself exactly where the circle closes', () => {
    const loop = loopOf(lineOf(halting())), end = loop.length - 1
    expect(loop.open[end]).toBeCloseTo(loop.open[0], 3)
    for (let k = 0; k < 4; k++) { expect(loop.place[end * 4 + k]).toBeCloseTo(loop.place[k], 2); expect(loop.speed[end * 4 + k]).toBeCloseTo(loop.speed[k], 1) }
  })
})

describe('the gallery', () => {
  it('sends nine whole numbers and nothing else, and they draw the same flower', () => {
    const v: Voice = { version: 4, traits: { pitch: 0.7391, melody: 0.4184, tone: 0.5275, breath: 0.5447, pace: 0.9169 }, fingerprint: [0.1234, 0.9999, 0, 1] }
    expect(encode(v)).toEqual([739, 418, 528, 545, 917, 123, 1000, 0, 1000])
    expect(formOf(decode(encode(v))).petals).toBe(formOf(v).petals)
    expect(Math.abs(formOf(decode(encode(v))).rimHue - formOf(v).rimHue)).toBeLessThan(0.5)
  })
})

describe('a sealed page', () => {
  it('opens with the passcode and not without it', async () => {
    const salt = Buffer.alloc(16, 1), iv = Buffer.alloc(12, 2), rounds = 1000
    const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync('open sesame', salt, rounds, 32, 'sha256'), iv)
    const page = JSON.stringify({ voice: voice(), recording: { trace: packTrace((s => traceOf(s, listen(s)))(talk(1, () => 150))), audio: '' }, title: 'Hi' })
    const data = Buffer.concat([cipher.update(page, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64')
    vi.stubGlobal('fetch', async () => Response.json({ sealed: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), rounds, data }))
    const letter = await fetchLetter('x')
    if (letter.kind !== 'sealed') throw new Error('expected a sealed page')
    expect(await letter.unseal('wrong')).toBeNull()
    expect((await letter.unseal(' Open Sesame '))?.title).toBe('Hi')
  })
})
