import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  /* On the personal site this lives at /voice-flowers. */
  base: mode === 'site' ? '/voice-flowers/' : '/',
  /* public/ holds private recordings during development. It must never reach a published page. */
  build: { copyPublicDir: false, chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  /* The gallery is kept by the site this lives on. Run that alongside to use it here. */
  server: { proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } } },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
}))
