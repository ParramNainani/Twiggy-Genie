import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': import.meta.dirname } },
  test: { env: { PGLITE_DIR: 'memory://', DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' }, testTimeout: 30_000, hookTimeout: 60_000 },
});
