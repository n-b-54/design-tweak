import {defineConfig} from 'tsup'

const shared = {
  format: ['esm'] as const,
  dts: true,
  sourcemap: true,
  external: ['react', 'react-dom', 'next'],
}

export default defineConfig([
  // client overlay: one bundle with the directive so Next treats it as a client boundary
  {...shared, entry: {index: 'src/index.ts'}, banner: {js: "'use client'"}, clean: true},
  {...shared, entry: {define: 'src/define.ts', 'server/index': 'src/server/index.ts'}, clean: false},
])
