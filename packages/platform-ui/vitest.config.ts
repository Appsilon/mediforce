import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@mediforce/platform-core/testing': resolve(__dirname, '../platform-core/src/testing/index.ts'),
      '@mediforce/platform-core': resolve(__dirname, '../platform-core/src/index.ts'),
      '@mediforce/platform-api/contract': resolve(__dirname, '../platform-api/src/contract/index.ts'),
      '@mediforce/platform-api/handlers': resolve(__dirname, '../platform-api/src/handlers/index.ts'),
      '@mediforce/platform-api/services': resolve(__dirname, '../platform-api/src/services/index.ts'),
      '@mediforce/platform-api/personal-access-token': resolve(__dirname, '../platform-api/src/services/personal-access-token.ts'),
      '@mediforce/platform-api/client': resolve(__dirname, '../platform-api/src/client/index.ts'),
      '@mediforce/platform-api/errors': resolve(__dirname, '../platform-api/src/errors.ts'),
      '@mediforce/platform-api/auth': resolve(__dirname, '../platform-api/src/auth.ts'),
      '@mediforce/platform-api/repositories': resolve(__dirname, '../platform-api/src/repositories/index.ts'),
      '@mediforce/platform-api/testing': resolve(__dirname, '../platform-api/src/testing/index.ts'),
      '@mediforce/platform-api/runtime': resolve(__dirname, '../platform-api/src/runtime/index.ts'),
      '@mediforce/platform-api': resolve(__dirname, '../platform-api/src/index.ts'),
      '@mediforce/workflow-engine': resolve(__dirname, '../workflow-engine/src/index.ts'),
      '@mediforce/agent-runtime': resolve(__dirname, '../agent-runtime/src/index.ts'),
      '@mediforce/container-worker': resolve(__dirname, '../container-worker/src/index.ts'),
      '@mediforce/platform-infra': resolve(__dirname, '../platform-infra/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    exclude: ['e2e/**', 'node_modules/**', '.next/**', 'src/test/integration/action-flows/**'],
  },
});
