import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname, 'src/office3d'),
  base: '/',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:48765',
    },
  },
  build: {
    outDir: resolve(__dirname, 'web'),
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    lib: {
      entry: resolve(__dirname, 'src/office3d/main.js'),
      formats: ['es'],
      fileName: () => 'office-3d.js',
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) return 'office-3d.css';
          return 'office-3d-[name][extname]';
        },
        inlineDynamicImports: true,
      },
    },
  },
});
