import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import snapshot from '../../tools/profile/snapshots/wereitem_goose.json' with { type: 'json' };
import { Eater } from '../../packages/componets/src/eater';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { WEREITEM_GOOSE_CONFIG as CONFIG } from '../../packages/prefab/src/generated/wereitem_goose.schema';
import { GROUND_ART_DEFINITIONS } from '../../packages/prefab/src/groundItems';
import { createEmptyEntity } from '../../packages/prefab/src/prefabInstance';
import type { WereItemInstance } from '../../packages/prefab/src/wereitems';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);

async function setup() {
  const unbind = BindTileMapSize(1000);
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
    new THREE.Group(),
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  return {
    world,
    inventory,
    registry,
    area,
    /** c_spawn, as the console calls it. */
    async spawn(): Promise<WereItemInstance> {
      const command = `c_spawn("${CONFIG.prefab}")`;
      const { ok } = await executeDebugCommand(command, inventory, prefab => registry.spawn(prefab));
      expect(ok).toBe(true);
      const inst = world.entities.get(`spawn:${CONFIG.prefab}`) as WereItemInstance;
      await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
      return inst;
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

const fetched = vi.fn(
  async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
);
beforeEach(() => {
  fetched.mockClear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function expectLook(inst: WereItemInstance) {
  expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips[CONFIG.idle].name, loop: CONFIG.loop });
  expect(CONFIG.tags.filter(tag => !inst.hasTag(tag))).toEqual([]);
  expect(inst.were_mode).toBe(CONFIG.wereMode);
}

it('spawns, sleeps with its tile, wakes and round-trips through c_save as the recorded idol', async () => {
  const scene = await setup();
  const again = await setup();
  try {
    const inst = await scene.spawn();
    expectLook(inst);
    expect(fetched.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    // The catalogs the item is also built from agree with the recording.
    const { bank, buildArchives, floater } = GROUND_ART_DEFINITIONS[CONFIG.prefab];
    expect({ bank, buildArchives }).toEqual({ bank: CONFIG.bank, buildArchives: [CONFIG.archive] });
    const { size, verticalOffset, scale } = CONFIG.floater;
    expect(floater).toEqual({ size, verticalOffset, scale });
    expect(INVENTORY_ITEM_SPECS[CONFIG.prefab]!.maxStack).toBe(CONFIG.stackSize);
    for (const name of CONFIG.components) {
      expect(inst.components, name).toHaveProperty(name);
    }
    expect(inst.components.edible).toMatchObject({ foodtype: CONFIG.edible.foodtype, hungervalue: 25 });

    await scene.area.visit(new THREE.Vector3(300, 0, 300));
    expect(inst.status.value).toBe('asleep');
    await scene.area.visit(position);
    expect(inst.status.value).toBe('active');
    expectLook(inst);

    expect((await executeDebugCommand(`c_give("${CONFIG.prefab}", 3)`, scene.inventory)).ok).toBe(true);
    const entities = scene.registry.exportRecords();
    let json = '';
    const { ok } = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities,
          inventory: scene.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[CONFIG.prefab]).toEqual(entities[CONFIG.prefab]);

    again.world.restoreEntities(saved.world.entities);
    const reloaded = again.world.entities.get(`spawn:${CONFIG.prefab}`) as WereItemInstance;
    expectLook(reloaded);
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.edible!.GetHealth()).toBe(CONFIG.edible.health);
    loadSavedInventory(again.inventory, saved, SAVE_CATALOG.recipes);
    const held = again.inventory.getEntity(inventorySlotAddress(0)) as WereItemInstance;
    expect([held.prefab, held.were_mode, held.components.stackable!.StackSize()]).toEqual([CONFIG.prefab, 'goose', 3]);
    expect(held.components.edible!.GetSanity()).toBe(CONFIG.edible.sanity);
  } finally {
    scene.dispose();
    again.dispose();
  }
}, 60_000);

it('answers each eater and a haunt as the recorded Lua callbacks did', async () => {
  const operations = snapshot.recordings.find(({ scenario }) => scenario.name === 'master')!.operations;
  const returned = (name: string) =>
    operations.filter(op => op.kind === 'return' && op.name === name).map(op => op.args[0]);
  const scene = await setup();
  const eaters = [undefined, ['werehuman'], ['werehuman', 'cursemaster']].map(tags => {
    const eater = tags && createEmptyEntity('eater').instance;
    tags?.forEach(tag => eater!.addTag(tag));
    return eater;
  });
  try {
    const inst = await scene.spawn();
    const asked = eaters.map(eater => eater && vi.spyOn(eater, 'hasTag'));
    const { edible, hauntable } = inst.components;
    expect(eaters.map(eater => edible!.GetHealth(eater))).toEqual(returned('SetGetHealthFn'));
    expect(eaters.map(eater => edible!.GetSanity(eater))).toEqual(returned('SetGetSanityFn'));
    // Each call asks its eater for the one tag.
    const lua = operations.filter(op => op.name === 'HasTag').map(op => op.args);
    expect(asked.flatMap(spy => spy?.mock.calls ?? [])).toEqual(lua);

    // The recorder answers for physics.lua's Launch, so the port's own fling is not compared.
    const cooldown = vi.spyOn(hauntable!, 'SetCooldown');
    const value = vi.spyOn(hauntable!, 'SetHauntValueForHaunt');
    const ghost = createEmptyEntity('ghost').instance;
    ghost.addTag('playerghost');
    expect([hauntable!.onhaunt!(inst as never, ghost as never)]).toEqual(returned('SetOnHauntFn'));
    expect(cooldown).toHaveBeenCalledExactlyOnceWith(CONFIG.haunt.cooldown);
    expect(value).toHaveBeenCalledExactlyOnceWith(CONFIG.haunt.value);
    ghost.remove();
  } finally {
    eaters.forEach(eater => eater?.remove());
    scene.dispose();
  }
}, 60_000);

it('hurts even a strong stomach, which spares its eater monster meat, but not a cursemaster', async () => {
  const scene = await setup();
  const eat = async (id: string, ...tags: string[]) => {
    const deltas = { health: vi.fn(), hunger: vi.fn(), sanity: vi.fn() };
    const { instance } = createEmptyEntity('eater');
    tags.forEach(tag => instance.addTag(tag));
    const components = Object.fromEntries(Object.entries(deltas).map(([name, DoDelta]) => [name, { DoDelta }]));
    const eater = new Eater({
      components,
      addTag: (tag: string) => instance.addTag(tag),
      removeTag: (tag: string) => instance.removeTag(tag),
      hasTag: (tag: string) => instance.hasTag(tag),
      PushEvent() {},
    } as never);
    eater.SetStrongStomach(true);
    await executeDebugCommand(`c_give("${id}")`, scene.inventory);
    const food = scene.inventory.FindItem(item => item.prefab === id)!;
    food.addTag('monstermeat'); // meats.lua monster tags its meat so; the port's meat does not yet. The idol has it.
    expect(eater.Eat(food)).toBe(true);
    instance.remove();
    return Object.values(deltas).map(delta => delta.mock.calls[0]?.[0]);
  };
  try {
    // eater.lua:244 and 266 ask about healthvalue and sanityvalue, which the idol leaves at 10 and 0.
    expect(await eat(CONFIG.prefab)).toEqual([-20, 25, -15]);
    expect(await eat(CONFIG.prefab, 'cursemaster')).toEqual([undefined, 25, undefined]);
    expect(await eat('monstermeat')).toEqual([undefined, 18.75, undefined]);
  } finally {
    scene.dispose();
  }
}, 60_000);
