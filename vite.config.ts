import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Everything (stamp base, fonts, geometry engine) is inlined into one
// index.html, so it runs by double-clicking it as well as from any web host.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.stl'],
  plugins: [viteSingleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 20000 },
  optimizeDeps: { exclude: ['manifold-3d'] },
});
