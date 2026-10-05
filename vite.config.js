import { defineConfig } from 'vite';
import { sites } from '@openai/sites-vite-plugin';
export default defineConfig({
  plugins: [{ ...sites(), configureServer: undefined }],
  publicDir: false,
  server: {
    host: '127.0.0.1', port: 4173, strictPort: true, watch: { usePolling: true },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.data/**'] },
  },
  build: {
    ssr: 'server/worker.js', outDir: 'dist/server', emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'index.js' } },
  },
  ssr: { target: 'webworker', noExternal: true },
});
