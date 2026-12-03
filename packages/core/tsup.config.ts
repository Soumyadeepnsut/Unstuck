import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      lab: 'src/lab.ts',
      features: 'src/features.ts',
      model: 'src/model.ts',
      debug: 'src/debug.ts',
    },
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
    // core + model support: <script src="unstuck.model.min.js" data-auto>
    entry: { 'unstuck.model.min': 'src/iife-model.ts' },
    format: ['iife'],
    globalName: 'Unstuck',
    minify: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
  {
    // core + overlay + model: <script src="unstuck.debug.min.js" data-auto data-debug>
    entry: { 'unstuck.debug.min': 'src/iife-debug.ts' },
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
