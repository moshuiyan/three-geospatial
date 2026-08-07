import path from 'node:path'
import { defineConfig } from 'vite'

// Demo config for the weather package
// Dev:  pnpm demo:dev   (or from root: pnpm --filter @takram/three-weather demo:dev)
// Build: pnpm demo:build
export default defineConfig({
  root: __dirname,
  server: {
    port: 5174,
    open: true,
    // Allow Vite dev server to serve files from the package root (src/, etc.)
    // which are outside the demo/ root directory
    fs: {
      allow: [
        path.resolve(__dirname, '..') // packages/weather/
      ]
    }
  },
  build: {
    outDir: './demo-dist',
    emptyOutDir: true,
    reportCompressedSize: true
  },
  resolve: {
    // Allow ?raw imports for GLSL files
    extensions: ['.ts', '.js', '.glsl']
  },
  assetsInclude: ['**/*.glsl']
})
