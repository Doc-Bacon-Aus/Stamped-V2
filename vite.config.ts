import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** `import url from './file?gzip'` embeds the file, losslessly compressed. */
const gzipAssets = (): Plugin => ({
  name: 'gzip-assets',
  enforce: 'pre',
  async load(id) {
    if (!id.endsWith('?gzip')) return null;
    const packed = gzipSync(await readFile(id.slice(0, -'?gzip'.length)), { level: 9 });
    return `export default "data:application/gzip;base64,${packed.toString('base64')}"`;
  },
});

// Everything (stamp base, fonts, geometry engine) is inlined into one
// index.html, so it runs by double-clicking it as well as from any web host.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: [gzipAssets(), viteSingleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 20000 },
  optimizeDeps: { exclude: ['manifold-3d'] },
});
