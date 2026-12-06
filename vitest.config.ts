import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@wis/shared-types': path.resolve(import.meta.dirname, 'packages/shared-types/src/index.ts'),
      '@wis/shared-utils': path.resolve(import.meta.dirname, 'packages/shared-utils/src/index.ts'),
    },
  },
  test: {
    pool: 'forks',
    environment: 'jsdom',
    include: ['packages/**/tests/**/*.test.ts', 'extension/tests/unit/**/*.test.{ts,tsx}'],
    globals: false,
  },
});
