import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { parseKtex } from '../../packages/animation/src/parseKtex';

const bootstrapUrl = '/src/bootstrap.tsx';
const sceneUrl = '/src/scene.ts';
const lightingUrl = '/packages/display/src/worldLighting.ts';
const textureLoaderUrl = '/packages/animation/src/textureLoader.ts';

function pixelHash(pixels: Uint8Array): number {
  let hash = 2166136261;
  for (const value of pixels) {
    hash = Math.imul(hash ^ value, 16777619);
  }
  return hash >>> 0;
}

async function openGame(page: Page): Promise<void> {
  await page.goto('/tests/browser/dst-lighting.html?save=initial-world.json');
  await page.evaluate(url => {
    const app = document.createElement('div');
    app.id = 'app';
    document.body.append(app);
    void import(url);
  }, bootstrapUrl);
}

test('keeps the loading page visible until the complete game renders and preserves its UI', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    (window as any).textureRequests = [];
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args: Parameters<typeof postMessage>) {
      const request = args[0];
      if (request && typeof request.url === 'string') {
        (window as any).textureRequests.push(request.url);
      }
      return postMessage.apply(this, args);
    };
  });
  await page.route('**/saves/initial-world.json', async route => {
    const response = await route.fetch();
    const save = await response.json();
    save.world.entities = {};
    save.players.local.stats.moisture = 45;
    await route.fulfill({ response, json: save });
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  let waiting = false;
  await page.route('**/dst/data/anim/vig.zip', async route => {
    waiting = true;
    await pending;
    await route.continue();
  });
  let releaseSound!: () => void;
  const pendingSound = new Promise<void>(resolve => {
    releaseSound = resolve;
  });
  let waitingForSound = false;
  // A global event absent from the empty save must still be ready for a later summon (prefabSounds.json global).
  await page.route('**/dst/data/sound/sfx.fsb-797.ogg', async route => {
    waitingForSound = true;
    await pendingSound;
    await route.continue();
  });
  await openGame(page);
  const loadingPage = page.getByRole('main', { name: '加载中' });
  const canvas = page.locator('canvas[data-game-canvas]');
  // The first visit compiles the bootstrap module graph on the test server, which can outlast the default 5s.
  await expect(loadingPage).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => waiting, { timeout: 90_000 }).toBe(true);
  await expect(canvas).toHaveAttribute('data-loaded', 'false');
  const clock = await page.evaluate(
    async ({ sceneUrl, lightingUrl }) => {
      const { world, worldState } = await import(sceneUrl);
      const { DstLightingRenderer } = await import(lightingUrl);
      const prewarm = DstLightingRenderer.prototype.prewarm;
      DstLightingRenderer.prototype.prewarm = async function (...args: any[]) {
        await prewarm.apply(this, args);
        (window as any).loadingGraphicsPrepared = true;
      };
      (window as any).loadingWorld = worldState;
      (window as any).loadingSteps = 0;
      (window as any).loadingDraws = 0;
      const step = world.step;
      world.step = (...args: any[]) => {
        (window as any).loadingSteps++;
        return step.apply(world, args);
      };
      const render = DstLightingRenderer.prototype.render;
      DstLightingRenderer.prototype.render = function (...args: any[]) {
        (window as any).loadingDraws++;
        return render.apply(this, args);
      };
      const observer = new MutationObserver(() => {
        if (document.querySelector('canvas[data-game-canvas][data-loaded="true"]')) {
          (window as any).drawsAtReady = (window as any).loadingDraws;
          observer.disconnect();
        }
      });
      observer.observe(document.querySelector('canvas[data-game-canvas]')!, { attributes: true });
      return worldState.clock.value;
    },
    { sceneUrl, lightingUrl },
  );
  // Waiting longer than the former five-second delay must not reveal the game.
  await page.waitForTimeout(5_500);
  await expect(loadingPage).toBeVisible();
  await expect(loadingPage).toHaveCSS('pointer-events', 'auto');
  await expect(loadingPage.getByText(/^加载中\.{0,3}$/)).toBeVisible();
  await expect(loadingPage.getByText('游戏载入失败', { exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      steps: (window as any).loadingSteps,
      draws: (window as any).loadingDraws,
      clock: (window as any).loadingWorld.clock.value,
    })),
  ).toEqual({ steps: 0, draws: 0, clock });
  await page.evaluate(() => {
    const map = document.querySelector('dst-minimap') as any;
    const prepare = map.prepareTerrain.bind(map);
    map.prepareTerrain = async () => {
      await prepare();
      (window as any).loadingTerrainPrepared = (await map.inspect()).ready;
      await new Promise<void>(resolve => {
        (window as any).releaseTerrain = resolve;
      });
    };
  });
  release();
  await expect.poll(() => page.evaluate(() => (window as any).loadingTerrainPrepared), { timeout: 30_000 }).toBe(true);
  await expect(loadingPage).toBeVisible();
  await expect(canvas).toHaveAttribute('data-loaded', 'false');
  expect(await page.evaluate(() => (window as any).loadingSteps)).toBe(0);
  await page.evaluate(() => (window as any).releaseTerrain());
  await expect.poll(() => waitingForSound, { timeout: 30_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as any).loadingGraphicsPrepared), { timeout: 30_000 }).toBe(true);
  await expect(loadingPage).toBeVisible();
  await expect(canvas).toHaveAttribute('data-loaded', 'false');
  expect(
    await page.evaluate(() => ({
      steps: (window as any).loadingSteps,
      draws: (window as any).loadingDraws,
      clock: (window as any).loadingWorld.clock.value,
    })),
  ).toEqual({ steps: 0, draws: 0, clock });
  releaseSound();
  await expect(canvas).toHaveAttribute('data-loaded', 'true', { timeout: 30_000 });
  await expect(loadingPage).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).drawsAtReady)).toBe(1);
  await expect(page.locator('#app > dst-crafting-ui')).toHaveCount(1);
  await expect(page.locator('dst-inventory-bar .inventory-bar__backdrop')).toHaveAttribute(
    'data-image',
    /\/dst\/data\/ui\/atlases\/hud\.png$/,
  );
  // The status badges load their art and bind to the player's stat events.
  await expect(page.locator('dst-status-hud .survival-hud')).toHaveAttribute('data-state', 'ready', {
    timeout: 15_000,
  });
  // A wet saved player loads the source moisture meter art and paints the expanded badge.
  await expect(page.locator('dst-status-hud .status-badge__hit--moisturemeter')).toBeVisible();
  await expect
    .poll(() =>
      page.locator('dst-status-hud .status-badge--moisturemeter').evaluate(element => {
        const canvas = element as HTMLCanvasElement;
        return canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((value, index) => index % 4 === 3 && value > 0);
      }),
    )
    .toBe(true);
  await page.keyboard.press('Backquote');
  await expect(page.locator('dst-debug-console input')).toBeFocused();
  const source = parseKtex(
    await readFile(new URL('../../public/dst/data/levels/tiles/deciduous.tex', import.meta.url)),
  );
  const decoded = await page.evaluate(async textureLoaderUrl => {
    const { loadKtexTexture } = await import(textureLoaderUrl);
    const texture = await loadKtexTexture('/dst/data/levels/tiles/deciduous.tex');
    let hash = 2166136261;
    for (const value of texture.pixels) {
      hash = Math.imul(hash ^ value, 16777619);
    }
    return {
      width: texture.width,
      height: texture.height,
      hash: hash >>> 0,
      requests: (window as any).textureRequests.filter((url: string) => url.endsWith('/levels/tiles/deciduous.tex'))
        .length,
    };
  }, textureLoaderUrl);
  // The ground decoded it once while loading and keeps no CPU copy once uploaded, so this read decodes it again.
  expect(decoded).toEqual({ width: source.width, height: source.height, hash: pixelHash(source.pixels), requests: 2 });
  expect(errors).toEqual([]);
});

test('keeps the loading page and reports a failed game load', async ({ page }) => {
  await page.route('**/saves/initial-world.json', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await openGame(page);
  const loadingPage = page.getByRole('main', { name: '加载中' });
  await expect(loadingPage.getByText('游戏载入失败', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(loadingPage.getByText('游戏载入失败，请刷新页面后重试。', { exact: true })).toBeVisible();
  await expect(loadingPage).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('canvas[data-game-canvas][data-loaded="true"]')).toHaveCount(0);
});

test('finishes loading when the WebGL context is lost and restored while the scene is being prepared', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  let waiting = false;
  // Hold loading before scene preparation so the prewarm can be instrumented first.
  await page.route('**/dst/data/anim/vig.zip', async route => {
    waiting = true;
    await pending;
    await route.continue();
  });
  await openGame(page);
  const canvas = page.locator('canvas[data-game-canvas]');
  await expect.poll(() => waiting, { timeout: 90_000 }).toBe(true);
  await page.evaluate(async lightingUrl => {
    const { DstLightingRenderer } = await import(lightingUrl);
    const prewarm = DstLightingRenderer.prototype.prewarm;
    (window as any).prewarmRuns = 0;
    DstLightingRenderer.prototype.prewarm = function (...args: any[]) {
      const run = ++(window as any).prewarmRuns;
      const running = prewarm.apply(this, args);
      if (run === 1) {
        // A GPU reset in the middle of preparation, as on the deployed site: the browser restores it shortly after.
        const control = this.renderer.getContext().getExtension('WEBGL_lose_context')!;
        control.loseContext();
        setTimeout(() => control.restoreContext(), 500);
      }
      return running;
    };
  }, lightingUrl);
  release();
  await expect(canvas).toHaveAttribute('data-loaded', 'true', { timeout: 150_000 });
  await expect(page.getByRole('main', { name: '加载中' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).prewarmRuns)).toBe(2);
  expect(errors).toEqual([]);
});
