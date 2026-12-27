/** The Vite test server, the Chromium every run launches, and opening and starting the game page in it. */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/** The repository root, where the Vite test server runs. */
export const root = fileURLToPath(new URL('../..', import.meta.url));

/** The game canvas once the save has loaded. */
export const gameCanvas = 'canvas[data-game-canvas][data-loaded="true"]';

/** Starts the Vite test server on `port` and resolves once it serves the test page. */
export async function startServer(port) {
  const vite = spawn(
    `${root}node_modules/.bin/vite`,
    ['--config', 'tests/browser/vite.config.ts', '--port', String(port), '--strictPort'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  vite.stdout.on('data', chunk => (output += chunk));
  vite.stderr.on('data', chunk => (output += chunk));
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120_000;
  for (;;) {
    if (vite.exitCode !== null) {
      throw new Error(`vite exited (${vite.exitCode}):\n${output}`);
    }
    try {
      const response = await fetch(`${url}/tests/browser/fixture.html`);
      if (response.ok) {
        return { url, stop: () => vite.kill() };
      }
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) {
      vite.kill();
      throw new Error(`vite did not start on ${url}:\n${output}`);
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

export function launchBrowser(options) {
  return chromium.launch({
    headless: !options.headed,
    ...(options.hardware && {
      channel: 'chromium',
      env: { ...process.env, EGL_PLATFORM: 'surfaceless' },
      args: [
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--disable-software-rasterizer',
        '--use-gl=angle',
        '--use-angle=gles-egl',
      ],
    }),
  });
}

export async function openGameFixture(page, save, baseUrl) {
  await page.route(/stage\.worker\.ts/, route =>
    route.fulfill({ contentType: 'text/javascript', body: 'self.onmessage = () {};' }),
  );
  const query = save ? `?save=${encodeURIComponent(save)}` : '';
  await page.goto(`${baseUrl}/tests/browser/dst-lighting.html${query}`);
}

export async function startGame(page) {
  await page.evaluate(async bootstrapUrl => {
    const app = document.createElement('div');
    app.id = 'app';
    document.body.append(app);
    await import(bootstrapUrl);
  }, '/src/bootstrap.tsx');
}

export function watchGameProblems(page) {
  const problems = [];
  page.on('crash', () => problems.push('page crashed'));
  page.on('pageerror', error => problems.push(`page error: ${error.message}`));
  page.on('console', message => {
    if (/context lost|Unable to start/i.test(message.text())) {
      problems.push(`console: ${message.text()}`);
    }
  });
  return problems;
}
