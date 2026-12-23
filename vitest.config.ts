import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/control-plane/src/**/*.test.ts', 'apps/host-daemon/src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    // beforeAll starts an in-memory Postgres; the 10 s default is too short on a busy machine.
    hookTimeout: 30_000,
    pool: 'forks',
  },
});
