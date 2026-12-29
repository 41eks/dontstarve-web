import { rm } from 'node:fs/promises';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    {
      name: 'remove-vitest-tmp-dir',
      // Vitest 5.0.1 removes each project's transformed-module copies on close, but not its own `_tmpDir` under
      // os.tmpdir(): every run left about 40 MB there. On a tmpfs /tmp this ran Chromium, which keeps its shared memory
      // in /tmp under Playwright, out of space while the default save loaded.
      configureVitest({ vitest }) {
        const { _tmpDir } = vitest as unknown as { _tmpDir: string };
        vitest.onClose(() => rm(_tmpDir, { recursive: true, force: true }));
      },
    },
  ],
  test: {
    include: ['packages/*/tests/**/*.test.{ts,mjs}', 'tests/integration/**/*.test.ts'],
    setupFiles: [
      './tests/fixtures/resetAnimationAssets.ts',
      './tests/fixtures/resetScheduler.ts',
      './tests/fixtures/resetTheWorld.ts',
    ],
    // Transforming the module graph takes most of a run. Keep the results in node_modules/.vitest-cache, keyed by each
    // file's contents, so that later runs of this checkout reuse them.
    fsModuleCache: true,
  },
});
