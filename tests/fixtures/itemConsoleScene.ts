import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { ItemWorldFixture } from './itemWorldFixture';
import { createPickupInventory } from './pickupFixture';
import { createTestArea } from './tileMapFixture';

/**
 * A world of ground items and an inventory for the console commands: c_spawn makes `spawn:<prefab>` at `position`. It
 * serves the mirrored assets through a stubbed fetch, which the test unstubs.
 */
export async function createItemConsoleScene(position: THREE.Vector3) {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  return {
    world,
    inventory,
    registry,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}
