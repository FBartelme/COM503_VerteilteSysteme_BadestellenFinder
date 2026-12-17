import { defineConfig } from 'vitest/config';

// Tests gegen die Firebase-Emulatoren, siehe test-emulator/store.test.ts
export default defineConfig({
  test: { include: ['test-emulator/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
