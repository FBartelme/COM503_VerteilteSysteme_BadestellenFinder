import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Gemeinsame Datentypen mit dem Backend
    alias: { '@shared': fileURLToPath(new URL('../functions/src/shared', import.meta.url)) },
  },
  server: {
    // Im Entwicklungsmodus Anfragen an die Firebase-Emulatoren weiterleiten
    proxy: { '/api': 'http://127.0.0.1:5000' },
  },
  // MapLibre ist groß und wird getrennt geladen (siehe App.tsx)
  build: { chunkSizeWarningLimit: 1200 },
});
