/// <reference types='vitest/config' />

import * as path from 'node:path'
import { nxCopyAssetsPlugin } from '@nx/vite/plugins/nx-copy-assets.plugin'
import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin'
import replace from '@rollup/plugin-replace'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

export default defineConfig({
  root: __dirname,
  cacheDir: '../../node_modules/.vite/packages/weather',
  plugins: [
    nxViteTsPaths(),
    nxCopyAssetsPlugin(['assets/**/*', 'src/**/*', '*.md']),
    dts({
      outDir: '../../dist/packages/weather/types',
      entryRoot: 'src',
      tsconfigPath: path.join(__dirname, 'tsconfig.lib.json'),
      pathsToAliases: false,
      afterDiagnostic: diagnostics => {
        diagnostics.forEach(diagnostic => {
          console.warn(diagnostic)
        })
      }
    })
  ],

  // Configuration for building your library.
  build: {
    outDir: '../../dist/packages/weather',
    emptyOutDir: true,
    reportCompressedSize: true,
    commonjsOptions: {
      transformMixedEsModules: true
    },
    lib: {
      entry: {
        'build/index': 'src/index.ts'
      },
      name: 'weather'
    },
    sourcemap: true,
    rollupOptions: {
      output: [
        {
          format: 'es' as const,
          chunkFileNames: 'build/shared.js',
          plugins: [
            replace({
              'process.env.NODE_ENV': JSON.stringify('production')
            })
          ]
        },
        {
          format: 'cjs' as const,
          chunkFileNames: 'build/shared.cjs'
        }
      ].map(config => ({
        ...config,
        sourcemapExcludeSources: true,
        sourcemapIgnoreList: relativeSourcePath =>
          relativeSourcePath.includes('node_modules'),
        sourcemapPathTransform: relativeSourcePath =>
          relativeSourcePath
            .replace('../../../../node_modules', '../node_modules')
            .replace('../../../../packages/weather/src', '../src')
      })),
      external: [
        /^@takram\//,
        /^three\/?/,
        'postprocessing',
        'astronomy-engine',
        'tiny-invariant',
        'url-join',
        '@petamoriken/float16'
      ]
    }
  },
  test: {
    name: 'weather',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const
    }
  }
})
