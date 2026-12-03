import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: { index: 'src/index.ts', lab: 'src/lab.ts', features: 'src/features.ts' },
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
  {
    // feature extractor for the browser/Node parity test and non-bundler use
    entry: { 'unstuck.features.min': 'src/features.ts' },
    format: ['iife'],
    globalName: 'UnstuckFeatures',
    minify: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
])
