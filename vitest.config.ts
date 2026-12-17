import path from 'node:path';
import { defineConfig } from 'vitest/config';

const sharedAlias = {
  '@wis/shared-types': path.resolve(import.meta.dirname, 'packages/shared-types/src/index.ts'),
  '@wis/shared-utils': path.resolve(import.meta.dirname, 'packages/shared-utils/src/index.ts'),
};

const pureNodeTests = [
  'packages/**/tests/**/*.test.ts',
  'companion/tests/**/*.test.ts',
  'extension/tests/unit/manifest.test.ts',
  'extension/tests/unit/window-bounds.test.ts',
  'extension/tests/unit/background.test.ts',
];

export default defineConfig({
  resolve: {
    alias: sharedAlias,
  },
  test: {
    pool: 'forks',
    maxWorkers: 4,
    testTimeout: 15_000,
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: pureNodeTests,
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: ['extension/tests/unit/**/*.test.{ts,tsx}'],
          exclude: pureNodeTests,
        },
      },
    ],
  },
});
