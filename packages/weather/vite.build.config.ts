import * as path from 'node:path'
import replace from '@rollup/plugin-replace'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

export default defineConfig({
  root: __dirname,
  plugins: [
    replace({
      preventAssignment: true,
      'process.env.NODE_ENV': JSON.stringify('production')
    }),
    dts({
      outDir: 'types',
      entryRoot: 'src',
      tsconfigPath: path.join(__dirname, 'tsconfig.lib.json'),
      pathsToAliases: false
    })
  ],
  build: {
    outDir: 'build',
    emptyOutDir: true,
    lib: {
      entry: 'src/index.ts'
    },
    sourcemap: true,
    rollupOptions: {
      output: [
        {
          format: 'es' as const,
          chunkFileNames: 'shared.js',
          entryFileNames: '[name].js'
        },
        {
          format: 'cjs' as const,
          chunkFileNames: 'shared.cjs',
          entryFileNames: '[name].cjs'
        }
      ],
      external: [
        /^three\/?/,
        'postprocessing',
        'astronomy-engine',
        'tiny-invariant',
        'url-join',
        '@petamoriken/float16'
      ]
    }
  }
})
