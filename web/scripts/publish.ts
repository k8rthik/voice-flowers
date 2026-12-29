/**
 * Build the recorder into the personal site, which serves it at /voice-flowers.
 *   node scripts/publish.ts <site folder>
 * Nothing goes live until the site itself is committed and pushed. Sealed flowers already there are kept.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const site = resolve(process.argv[2] ?? '')
if (!process.argv[2] || !existsSync(join(site, 'next.config.mjs'))) { console.error('usage: node scripts/publish.ts <site folder>'); process.exit(1) }
const cwd = fileURLToPath(new URL('../', import.meta.url)), out = join(site, 'public/voice-flowers')
execFileSync('npx', ['tsc'], { cwd, stdio: 'inherit' })
for (const old of ['assets', 'index.html']) rmSync(join(out, old), { recursive: true, force: true })
execFileSync('npx', ['vite', 'build', '--mode', 'site', '--outDir', out, '--logLevel', 'warn'], { cwd, stdio: 'inherit' })

const extra = readdirSync(out).filter(f => !['assets', 'index.html', 'flowers'].includes(f))
if (extra.length) throw new Error(`Unexpected files: ${extra.join(', ')}`)
const flowers = join(out, 'flowers')
for (const f of existsSync(flowers) ? readdirSync(flowers) : []) {
  if (JSON.parse(readFileSync(join(flowers, f), 'utf8')).sealed !== 1) throw new Error(`${f} is not sealed. Remove it before publishing.`)
}
if (!readFileSync(join(site, 'next.config.mjs'), 'utf8').includes('/voice-flowers/index.html')) console.warn('The site still needs its /voice-flowers rewrite. See the README.')
console.log(`Built into ${out}`)
