import { TRAITS, type TraitValues } from './analysis/traits.ts'
import type { Voice } from './voice.ts'

export type Rgb = readonly [number, number, number]

/**
 * A flower is a position, not a list of parts: where the voice sits on each trait, plus what its fingerprint adds.
 * Everything drawn is worked out from that along the paths below, so whatever moves the position, a slider or a breathy
 * moment, moves every linked lever at once and cannot reach a combination nobody designed.
 */
export interface Form extends TraitValues {
  petals: number      // whole at rest; pitch sets it, but it holds still while someone speaks
  rimHue: number
  heartHue: number
  crown: number       // how much of a crown of stamens stands in the middle
  pleats: number
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const within = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x))
const smooth = (a: number, b: number, x: number) => { const t = within((x - a) / (b - a)); return t * t * (3 - 2 * t) }

/** Petals run from blue through violet, rose and coral to gold. The heart is always a clear step further on, never the same. */
const RIM = [225, 455] as const, STEP = [40, 130] as const

export function formOf({ traits, fingerprint }: Voice): Form {
  const rimHue = mix(...RIM, fingerprint[0])
  return {
    ...traits,
    petals: Math.round(mix(2.6, 12.4, traits.pitch ** 1.35)),
    rimHue,
    heartHue: rimHue + mix(...STEP, fingerprint[1]),
    crown: fingerprint[2],
    pleats: mix(0.8, 2.2, fingerprint[3]),
  }
}

/** How far a phrase that is fully unlike this voice moves each trait along its path. */
const SWAY: TraitValues = { pitch: 0.4, melody: 0.5, tone: 0.32, breath: 0.42, pace: 0.6 }

/**
 * The flower as someone is speaking right now. Each value in now says how far they have strayed from their own average,
 * -1 to 1. The fingerprint and the number of petals never move.
 */
export function inTheMoment(form: Form, now: TraitValues): Form {
  const swayed = Object.fromEntries(TRAITS.map(t => [t, within(form[t] + SWAY[t] * now[t])])) as TraitValues
  return { ...form, ...swayed }
}

/** Partway from one form to another, for watching a feature change. */
export function between(a: Form, b: Form, t: number): Form {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, mix(v, b[k as keyof Form], t)])) as unknown as Form
}

/** Tone's path: a deep bowl opens to a cup, flattens to a star, then folds back into a trumpet. */
const TONE = [
  { at: 0, base: -0.05, tip: 1.3, reach: 1.24, point: 0, tilt: 0.36 },
  { at: 0.3, base: 0.08, tip: 0.72, reach: 1.12, point: 0.12, tilt: 0.24 },
  { at: 0.58, base: 0.22, tip: -0.22, reach: 1.02, point: 0.5, tilt: 0.04 },
  { at: 0.8, base: 0.62, tip: -0.75, reach: 1.16, point: 0.8, tilt: 0.16 },
  { at: 1, base: 1.12, tip: -1.2, reach: 1.34, point: 1, tilt: 0.34 },
] as const
type Stop = Record<'base' | 'tip' | 'reach' | 'point' | 'tilt', number>

/** A smooth curve through the stops, so nothing changes speed abruptly on the way past one. */
function along(at: number): Stop {
  const i = Math.max(0, TONE.findLastIndex((s, k) => s.at <= at && k < TONE.length - 1))
  const a = TONE[i], b = TONE[i + 1], span = b.at - a.at, t = within((at - a.at) / span)
  const slope = (k: number, f: keyof Stop) => {
    const before = TONE[Math.max(0, k - 1)], after = TONE[Math.min(TONE.length - 1, k + 1)]
    return (after[f] - before[f]) / (after.at - before.at)
  }
  const curve = (f: keyof Stop) => {
    const t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * a[f] + (t3 - 2 * t2 + t) * span * slope(i, f) + (3 * t2 - 2 * t3) * b[f] + (t3 - t2) * span * slope(i + 1, f)
  }
  return { base: curve('base'), tip: curve('tip'), reach: curve('reach'), point: within(curve('point')), tilt: curve('tilt') }
}

/** One ring of parts, ready to draw. Angles are radians above flat: base where a part leaves the centre, tip where it ends. */
export interface Ring {
  stamen: boolean
  count: number       // between whole numbers while a petal is arriving or leaving
  reach: number
  offset: number
  base: number
  tip: number
  width: number       // half-width as a share of the space each part has; above 1 they overlap
  light: number       // below 1 while a ring is arriving or leaving
  phase: number
  silk: number
  colours: { root: Rgb; heart: Rgb; tip: Rgb }
}

/** Everything the shader needs. */
export interface Shape {
  rings: Ring[]
  point: number
  fray: number        // breath: how far petals have come apart into threads
  sweep: number
  ripple: number
  uneven: number
  pleats: number
  tilt: number
}

export const MOST_PETALS = 14
export const MOST_RINGS = 7

export function shapeOf(form: Form): Shape {
  const { pitch, melody, tone, breath, pace, petals } = form
  const arc = along(tone), trumpet = smooth(0.62, 1, tone), swing = form.heartHue - form.rimHue
  const colours = (depth: number) => {
    const hue = form.rimHue + swing * depth
    return { root: oklch(0.6, 0.2, hue + swing * 0.5 * (1 - depth)), heart: oklch(0.62, 0.21, hue + swing * 0.15), tip: oklch(0.72, 0.17, hue - swing * 0.18) }
  }
  /* Few petals means a grand, simple flower; many means a fine, layered one. A trumpet has no room for layers. */
  const most = mix(2.6, 6, smooth(2.5, 11.5, petals)), layers = mix(most, 2.4, trumpet * 0.85)
  /* The more petals there are, the less of its space each may fill, or the flower clogs. */
  const width = mix(1.22, 1.02, smooth(3, 11, petals)) * mix(1, 0.78, trumpet)
  const grand = mix(1.06, 0.96, pitch)
  const shrink = mix(0.78, 0.56, pace)

  /* How many there are depends only on what holds still in speech, so nothing is rebuilt mid-word. */
  const rings: Ring[] = Array.from({ length: Math.ceil(most - 1e-3) }, (_, i) => {
    /* Colour follows depth, so depth must not depend on anything that sways. */
    const d = Math.min(1, i / Math.max(1.6, most - 0.4))
    return {
      stamen: false, count: petals, width,
      reach: arc.reach * grand * mix(1, 0.26, d ** mix(1, 1.55, pace)) * (i % 2 ? mix(0.94, 0.8, shrink) : 1),
      offset: ((i % 2) * Math.PI) / petals,
      base: arc.base + d * mix(0.95, 0.3, trumpet),
      tip: arc.tip + d * mix(mix(0.5, 1.1, smooth(0, 0.5, tone)), 0.9, trumpet),
      light: within(layers - i), phase: i * 2.4, silk: 1.35 - 0.6 * d, colours: colours(d),
    }
  })
  /* Stamens need an open middle to stand in, so bowls and trumpets show them off and tight stars keep them short. */
  const room = Math.max(smooth(0.42, 0.05, tone), smooth(0.7, 1, tone)), crown = form.crown * mix(0.45, 1, room)
  rings.push({
    stamen: true, count: Math.round(mix(6, 24, form.crown)), width: 0.34,
    reach: mix(0.2, mix(0.5, 1.02, trumpet), crown), offset: 0, base: mix(1.05, 1.42, trumpet), tip: mix(0.45, 0.65, trumpet),
    light: smooth(0.02, 0.3, crown), phase: 1, silk: 0.45, colours: colours(1),
  })
  const fray = smooth(0.12, 1.08, breath)
  return {
    rings, tilt: arc.tilt, pleats: form.pleats,
    point: arc.point * mix(1, 0.7, fray),
    fray,
    /* A trumpet's petals already curl away; winding them hard as well only tangles them. */
    sweep: 0.95 * smooth(0.1, 1.1, pace) * mix(1, 0.5, trumpet),
    /* Broad petals ripple in proportion to a slim one, or their edges cross and knot. */
    ripple: 1.7 * melody ** 1.3 * mix(0.45, 1, smooth(3, 7, petals)) * mix(1, 0.5, trumpet),
    uneven: 0.42 * smooth(0.1, 1, melody) * mix(0.55, 1, smooth(3, 7, petals)),
  }
}

/** Linear-light RGB, clamped to what a screen can show. */
export function oklch(lightness: number, chroma: number, degrees: number): Rgb {
  const h = (degrees * Math.PI) / 180
  const a = chroma * Math.cos(h), b = chroma * Math.sin(h)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ]
}

