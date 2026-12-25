import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  // Serve only the app bundle and the headers. Never copy an officer's
  // local JSON or addon export from public/ into a release.
  publicDir: false,
  plugins: [
    react(),
    tailwind(),
    {
      name: 'raidforge-headers',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: readFileSync(new URL('./public/_headers', import.meta.url)),
        });
      },
    },
  ],
});
