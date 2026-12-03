import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: { index: 'src/index.ts', lab: 'src/lab.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: true,
    target: 'es2020',
  },
  {
    entry: { 'unstuck.min': 'src/iife.ts' },
    format: ['iife'],
    globalName: 'Unstuck',
    minify: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
])
