import { defineConfig } from 'vitest/config';

// Tests gegen die laufende App, siehe test/system/app.test.ts
export default defineConfig({
  test: { include: ['test/system/**/*.test.ts'], testTimeout: 60_000 },
});
