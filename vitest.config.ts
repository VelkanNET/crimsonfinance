import { defineConfig } from 'vitest/config';

// Testes do app (o backend tem os próprios, em server/).
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
