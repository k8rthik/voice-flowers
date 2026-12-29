/** Photos and a short film of one flower, in keepsakes/<slug>/.  node scripts/keepsakes.ts <slug> [--film] */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const [slug, flag] = process.argv.slice(2)
if (!/^[a-z0-9-]+$/.test(slug ?? '')) { console.error('usage: node scripts/keepsakes.ts <slug> [--film]'); process.exit(1) }
const root = fileURLToPath(new URL('../', import.meta.url)), out = `${root}keepsakes/${slug}/`
const FPS = 30
mkdirSync(out, { recursive: true })
const spoken = existsSync(`${root}../data/voices/${slug}/trace.json`)
const seconds = spoken ? (JSON.parse(readFileSync(`${root}../data/voices/${slug}/trace.json`, 'utf8')) as { seconds: number }).seconds : 0

const server = await createServer({ root, server: { port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 750 } })
  await page.goto(`${server.resolvedUrls!.local[0]}lab.html?voice=${slug}&photo`)
  await page.waitForFunction('window.ready')
  const size = (w: number, h: number) => page.evaluate(`flower.resize(${w}, ${h}, 1)`)
  const shoot = async (at: number | null, extra: object, type: string) => {
    const url = await page.evaluate(`(draw(${at}, ${JSON.stringify(extra)}), document.querySelector('canvas').toDataURL('${type}', 0.96))`) as string
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  }
  await size(2400, 3000)
  const photos: Record<string, [at: number | null, extra: object]> = {
    'flower': [null, {}],
    ...(spoken && {
      'with-its-line': [seconds, { listening: 0, swell: 0, pinch: 0, drawn: seconds + 2 }] as [number, object],
      'mid-sentence': [seconds * 0.55, {}] as [number, object],
    }),
  }
  for (const [name, [at, extra]] of Object.entries(photos)) writeFileSync(`${out}${name}.png`, await shoot(at, extra, 'image/png'))
  const url = await page.evaluate(`poster().then(sheet => sheet.toDataURL('image/png'))`) as string
  writeFileSync(`${out}close-up.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  console.log(`${Object.keys(photos).length + 1} photos in ${out}`)

  if (flag === '--film' && spoken) {
    await size(1080, 1350)
    const ffmpeg = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-itsoffset', '2', '-i', `${root}../data/voices/${slug}/clip.m4a`, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', `${out}film.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] })
    const from = await page.evaluate('from') as number
    const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
    for (let f = 0; f < (seconds + 4.5) * FPS; f++) {
      const t = f / FPS, at = t - 2, over = ease((at - seconds) / 1.2)
      const extra = { time: t, grow: 0.34 + 0.66 * ease((t - 0.3) / 2.4), line: ease((t - 1) / 1), listening: ease(at / 0.6) * (1 - over), drawn: Math.max(0, at - from) + 3 * Math.max(0, at - seconds), pinch: 1 - over, ahead: 0.05 * (1 - over), yaw: 0.16 + 0.05 * Math.sin(t * 0.3) }
      if (!ffmpeg.stdin.write(await shoot(Math.min(seconds, Math.max(0, at)), extra, 'image/jpeg'))) await once(ffmpeg.stdin, 'drain')
    }
    ffmpeg.stdin.end()
    const [code] = await once(ffmpeg, 'close')
    if (code) throw new Error('ffmpeg could not write the film')
    console.log(`film in ${out}`)
  }
} finally {
  await browser.close()
  await server.close()
}
