import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../../../', import.meta.url));
export default defineConfig({
  root,
  publicDir: false,
  plugins: [react()],
  base: '/entrar-ui/',
  css: { postcss: repo },
  resolve: { alias: { '@': fileURLToPath(new URL('../../../src/', import.meta.url)) } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'login.js', assetFileNames: 'login[extname]' } },
  },
});
