import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture, itemEntities } from '../../../tests/fixtures/itemWorldFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('window', new EventTarget());
  const inventory = createInventoryStore([]);
  const player = new THREE.Group();
  const ground = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as THREE.WebGLRenderer,
    inventory,
    '/dst/data/anim',
    player,
  );
  return {
    inventory,
    ground,
    dispose: () => {
      inventory.dispose();
    },
  };
}

it('gives a hat, and keeps it and a skinned one on the ground through c_save', async () => {
  const ID = 'bat_bosscorpsehat';
  const s = setup(),
    restored = setup();
  try {
    const command = await executeDebugCommand(`c_give("${ID}")`, s.inventory);
    expect(command.ok).toBe(true);
    s.ground.spawnFromSave(
      'test:hat',
      { ...SAVE_CATALOG.items[ID], itemId: ID, count: 1, skinId: 'hatbat_bosscorpse_vampire' },
      new THREE.Vector3(3, 0, 4),
    );
    expect(s.inventory.count(ID)).toBe(1);
    let json = '';
    const saving = await executeDebugCommand('c_save()', s.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: { ...s.ground.exportEntities() },
          inventory: s.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(saving.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(JSON.stringify(saved.players.local)).toContain(`"prefab":"${ID}"`);
    expect(itemEntities(saved.world.entities)[ID]).toHaveLength(1);
    restored.ground.restoreEntities(saved.world.entities);
    expect(restored.ground.exportEntities()).toEqual(s.ground.exportEntities());
  } finally {
    s.dispose();
    restored.dispose();
  }
}, 20_000);
