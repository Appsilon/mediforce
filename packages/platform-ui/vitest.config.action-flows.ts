import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

/**
 * Vitest config for action-flow e2e — drives webhook/cron triggers → http +
 * reshape actions → polling round-trip end-to-end through the real handlers
 * plus a local echo server. Off the default `pnpm test` suite to keep its
 * boot footprint (no Firebase emulators required, but spawns a Node http
 * server).
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@mediforce/platform-core/testing': resolve(__dirname, '../platform-core/src/testing/index.ts'),
      '@mediforce/platform-core': resolve(__dirname, '../platform-core/src/index.ts'),
      '@mediforce/platform-api/services': resolve(__dirname, '../platform-api/src/services/index.ts'),
      '@mediforce/platform-api/personal-access-token': resolve(__dirname, '../platform-api/src/services/personal-access-token.ts'),
      '@mediforce/platform-api/contract': resolve(__dirname, '../platform-api/src/contract/index.ts'),
      '@mediforce/platform-api/handlers': resolve(__dirname, '../platform-api/src/handlers/index.ts'),
      '@mediforce/platform-api/client': resolve(__dirname, '../platform-api/src/client/index.ts'),
      '@mediforce/platform-api/errors': resolve(__dirname, '../platform-api/src/errors.ts'),
      '@mediforce/platform-api/auth': resolve(__dirname, '../platform-api/src/auth.ts'),
      '@mediforce/platform-api/repositories': resolve(__dirname, '../platform-api/src/repositories/index.ts'),
      '@mediforce/platform-api/runtime': resolve(__dirname, '../platform-api/src/runtime/index.ts'),
      '@mediforce/platform-api': resolve(__dirname, '../platform-api/src/index.ts'),
      '@mediforce/workflow-engine': resolve(__dirname, '../workflow-engine/src/index.ts'),
      '@mediforce/agent-runtime': resolve(__dirname, '../agent-runtime/src/index.ts'),
      '@mediforce/container-worker': resolve(__dirname, '../container-worker/src/index.ts'),
      '@mediforce/platform-infra': resolve(__dirname, '../platform-infra/src/index.ts'),
      '@mediforce/core-actions': resolve(__dirname, '../core-actions/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    include: [
      'src/test/integration/action-flows/execution-summaries-api.test.ts',
      'src/test/integration/action-flows/food-log-proxy.test.ts',
      'src/test/integration/action-flows/daily-weather.test.ts',
    ],
    testTimeout: 30_000,
    hookTimeout: 15_000,
  },
});
