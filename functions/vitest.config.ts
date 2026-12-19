import { defineConfig } from 'vitest/config';

// Schnelle Tests ohne externe Dienste (test/unit). Die Build-Ergebnisse in lib/ bleiben außen vor.
export default defineConfig({ test: { include: ['test/unit/**/*.test.ts'] } });
