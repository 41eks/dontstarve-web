import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplay, SpriteState } from '@dontstarve-web/display';
import { PrefabInstance } from '../src/prefabInstance';
import { spawnTorchfire } from '../src/torchfire';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('lets the holder display load the declared fire VFX, emit fire before delayed smoke and remove the particles with the follower', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      return new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)));
    }),
  );
  const holder = new PrefabInstance('wilson', new SpriteState({ name: 'idle' }));
  const { sprite, transform } = holder;
  const display = new PrefabDisplay({ root: transform.model, sprite, art: { empty: true } });
  // The empty display draws no frame of its own: the symbol stands in for its sprite's.
  display.getSymbolPosition = (_symbol, x, y, point) => {
    point.set(x, y, 0);
    return true;
  };
  const fire = spawnTorchfire(holder, 'swap_object');
  await display.artLoaded();
  sprite.update(0);
  const node = display.model.getObjectByName('symbol-follower')!;
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([
    '/dst/data/fx/smoke.tex',
    '/dst/data/fx/torchfire.tex',
  ]);
  expect(fire.entityParent).toBe(holder);
  expect(node.position.y).toBe(-110);
  expect(node.children).toHaveLength(2);
  for (let i = 0; i < 12; i++) {
    sprite.update(1 / 30);
  }
  const flame = node.getObjectByName('fx/torchfire.tex') as THREE.Mesh;
  expect(flame.geometry.drawRange.count).toBeGreaterThan(0);
  // Smoke starts after its source delay (-50 particles at 80 per second).
  expect((node.getObjectByName('fx/smoke.tex') as THREE.Mesh).geometry.drawRange.count).toBe(0);

  fire.remove();
  await Promise.resolve();
  expect(node.parent).toBeNull();
  expect(node.children).toHaveLength(0);
  display.dispose();
});
