import { defineConfig } from 'vite'

// Demo config for the weather package
// Dev:  pnpm demo:dev   (or from root: pnpm --filter @takram/three-weather demo:dev)
// Build: pnpm demo:build
export default defineConfig({
  root: __dirname,
  server: {
    port: 5174,
    open: true
  },
  build: {
    outDir: './demo-dist',
    emptyOutDir: true,
    reportCompressedSize: true
  },
  resolve: {
    // Allow ?raw imports for GLSL files
    extensions: ['.ts', '.js', '.glsl']
  }
})
