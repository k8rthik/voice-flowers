import { TRAITS } from './analysis/traits.ts'
import { Flower, QUALITY } from './flower.ts'
import { formOf, oklch, shapeOf } from './form.ts'
import { MEANINGS } from './key.ts'
import type { Voice } from './voice.ts'

/** All measured on a sheet 2400 across, and scaled from there. */
const WIDE = 2400, TALL = 3000
const MARGIN = 170, FIRST_ROW = 2352, ROW = 118
const LOW_ENDS = 830, LINE_FROM = 880, LINE_TO = 1840, HIGH_STARTS = 1890, INSET = 26
const FACE = "'Ysabeau Variable', 'Gill Sans', sans-serif"

const css = (colour: readonly number[], alpha = 1) => `rgb(${colour.map(c => Math.round(255 * Math.min(1, c) ** (1 / 2.2))).join(' ')} / ${alpha})`

/** The flower up close, with where this voice sits on each trait written underneath. */
export async function poster(voice: Voice, width = WIDE): Promise<HTMLCanvasElement> {
  const scale = width / WIDE, height = Math.round(TALL * scale), form = formOf(voice), { tilt } = shapeOf(form)
  await Promise.all([document.fonts.load(`500 72px ${FACE}`, 'Pitch'), document.fonts.load(`380 72px ${FACE}`, 'low')]).catch(() => {})

  const sheet = document.createElement('canvas')
  sheet.width = width; sheet.height = height
  const g = sheet.getContext('2d')
  if (!g) throw new Error('no canvas')
  const film = document.createElement('canvas'), studio = new Flower(film, QUALITY.photo)
  try {
    studio.shape(form)
    studio.resize(width, height, 1)
    studio.aim(-0.03, 0.12)
    /* Every kind of flower already leans to show itself best. Come down a little from there, but never as far as its side. */
    studio.draw({ time: 3, grow: 1, colour: 1, line: 0, drawn: 0, lap: 1, settle: 1, pinch: 0, ahead: 0, swell: 0, listening: 0, yaw: 0.34, pitch: 0.66 - tilt * 0.75, zoom: 1.62 })
    g.drawImage(film, 0, 0)
  } finally {
    studio.dispose()
  }

  g.scale(scale, scale)
  const shade = g.createLinearGradient(0, 1980, 0, 2290)
  shade.addColorStop(0, 'rgb(0 0 0 / 0)'); shade.addColorStop(1, 'rgb(0 0 0 / 0.94)')
  g.fillStyle = shade
  g.fillRect(0, 1980, WIDE, TALL - 1980)

  const light = oklch(0.84, 0.12, form.rimHue)
  g.textBaseline = 'middle'
  TRAITS.forEach((trait, i) => {
    const { name, low, high } = MEANINGS[trait], y = FIRST_ROW + i * ROW, x = LINE_FROM + INSET + (LINE_TO - LINE_FROM - 2 * INSET) * voice.traits[trait]
    g.fillStyle = 'rgb(244 239 244)'
    g.font = `500 72px ${FACE}`
    g.textAlign = 'left'
    g.fillText(name, MARGIN, y)
    g.fillStyle = 'rgb(244 239 244 / 0.66)'
    g.font = `380 62px ${FACE}`
    g.textAlign = 'right'
    g.fillText(low, LOW_ENDS, y)
    g.textAlign = 'left'
    g.fillText(high, HIGH_STARTS, y)
    /* The line brightens towards the voice, so the eye goes straight to it. */
    const line = g.createLinearGradient(LINE_FROM, 0, LINE_TO, 0), at = (x - LINE_FROM) / (LINE_TO - LINE_FROM)
    line.addColorStop(0, css(light, 0.22)); line.addColorStop(at, css(light, 0.95)); line.addColorStop(1, css(light, 0.22))
    g.fillStyle = line
    g.fillRect(LINE_FROM, y - 2, LINE_TO - LINE_FROM, 4)
    const glow = g.createRadialGradient(x, y, 0, x, y, 62)
    glow.addColorStop(0, css(light, 0.75)); glow.addColorStop(0.35, css(light, 0.22)); glow.addColorStop(1, css(light, 0))
    g.fillStyle = glow
    g.fillRect(x - 62, y - 62, 124, 124)
    g.fillStyle = css(oklch(0.96, 0.04, form.rimHue))
    g.beginPath(); g.arc(x, y, 15, 0, 7); g.fill()
  })
  return sheet
}
