import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  /* On the personal site this lives at /voice-flowers. */
  base: mode === 'site' ? '/voice-flowers/' : '/',
  /* public/ holds private recordings during development. It must never reach a published page. */
  build: { copyPublicDir: false, chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
}))
