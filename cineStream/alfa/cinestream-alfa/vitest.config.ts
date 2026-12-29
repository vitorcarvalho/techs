import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/api/src/**/*.test.ts',
      'apps/worker/src/**/*.test.ts',
      'apps/web/src/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'text', 'html', 'lcov', 'json-summary'],
      include: ['packages/*/src/**/*.ts', 'apps/api/src/**/*.ts', 'apps/worker/src/**/*.ts', 'apps/web/src/lib/**/*.ts'],
      exclude: [
        '**/*.test.ts',
        // Arranque de processos (ligação, sinais, loop): exercitados no smoke test da VM, não em unit tests.
        'apps/api/src/index.ts',
        'apps/worker/src/index.ts',
        // Hooks React: finos sobre `createApi`, que está testado; as páginas validam-se no `next build` e no smoke test.
        'packages/client/src/react/**',
      ],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 70 },
    },
  },
});
