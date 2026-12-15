import { defineConfig } from 'vitest/config';

// Nur die TypeScript-Quellen testen, nicht die Build-Ergebnisse in lib/
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
