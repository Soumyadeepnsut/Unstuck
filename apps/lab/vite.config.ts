import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const core = (p: string) => fileURLToPath(new URL(`../../packages/core/src/${p}`, import.meta.url))

export default defineConfig({
  base: process.env.LAB_BASE ?? '/',
  resolve: {
    alias: [
      { find: /^unstuck\/lab$/, replacement: core('lab.ts') },
      { find: /^unstuck$/, replacement: core('index.ts') },
    ],
  },
  server: { port: 5174, strictPort: true },
  preview: { port: 4174, strictPort: true },
})
