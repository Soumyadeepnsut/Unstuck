import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pages serves the demo from /<repo>/; set DEMO_BASE in the Pages workflow.
  base: process.env.DEMO_BASE ?? '/',
  resolve: {
    alias: [
      {
        find: /^unstuck\/debug$/,
        replacement: fileURLToPath(new URL('../../packages/core/src/debug.ts', import.meta.url)),
      },
      {
        find: /^unstuck$/,
        replacement: fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      },
    ],
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
})
