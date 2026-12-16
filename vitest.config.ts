/** Runs grid tests in a simulated browser with shared React instances and inlined UI dependencies. */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { dedupe: ['react', 'react-dom'] },
  test: {
    environment: 'jsdom',
    server: { deps: { inline: ['@fae-suite/ui'] } },
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
  },
});
