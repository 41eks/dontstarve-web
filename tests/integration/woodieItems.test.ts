import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import type { InventoryStore, ItemEntity } from '../../packages/inventory/src';
import type { PlayerInstance } from '../../packages/prefab/src/player_common';
import { addComponent } from '../../packages/prefab/src/components';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { WEREITEM_IDS } from '../../packages/prefab/src/wereitems';
import { WEREMODES, woodie } from '../../packages/prefab/src/woodie';
import { clockstate, scheduler } from '../../packages/signals/src';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
import { executeDebugCommand } from '../../src/debugCommands';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { registerPlayer } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  clockstate.set({ ...clockstate.value, phase: 'day' });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Woodie in a world of items. */
async function setup() {
  const { Talker } = await import('../../packages/componets/src/talker');
  const prefab = woodie('/dst/data/anim', new World(), {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const inst = prefab.instance as PlayerInstance & { readonly components: { readonly inventory: InventoryStore } };
  const inventory = createPickupInventory();
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    prefab.model,
  );
  inst.BindWorld({
    spawnPrefab: items.world.spawnPrefab,
    spawnItem: state => inventory.entities.create(state),
  });
  testPlayer({ entity: inst, inventory });
  addComponent(inst, 'talker', Talker);
  return {
    inst,
    inventory,
    items,
    async give(id: string, count = 1): Promise<ItemEntity> {
      expect((await executeDebugCommand(`c_give("${id}", ${count})`, inventory)).ok, id).toBe(true);
      return inventory.FindItem(item => item.prefab === id)!;
    },
    ticks(count: number) {
      for (let i = 0; i < count; i++) {
        scheduler.advance(FRAMES);
      }
    },
    dispose() {
      inst.BindWorld(undefined);
      items.dispose();
      inventory.dispose();
      inst.remove();
      prefab.display.dispose();
    },
  };
}

it('keeps one Lucy, who stays with a woodcutter and turns back into an axe without him', async () => {
  const s = await setup();
  try {
    const lucy = await s.give('lucy');
    s.ticks(1);
    expect(lucy.components.possessedaxe!.player).toBe(s.inst);
    expect(lucy.components.tool!.GetEffectiveness('CHOP')).toBe(2);
    expect(lucy.components.weapon!.damage).toBeCloseTo(13.6);

    // A second one does not stay in his inventory: its owner already has one.
    const second = s.items.prefabs.spawn('lucy', new THREE.Vector3(3, 0, 3)) as unknown as ItemEntity;
    s.inventory.GiveItem(second);
    s.ticks(2);
    expect(s.inventory.FindItem(item => item === second)).toBeFalsy();
    expect(s.inventory.FindItem(item => item === lucy)).toBe(lucy);

    // Nor does she stay with somebody who is no woodcutter.
    s.inst.removeTag('woodcutter');
    s.inventory.DropItem(lucy);
    s.inventory.GiveItem(lucy);
    s.ticks(2);
    expect(s.inventory.FindItem(item => item === lucy)).toBeFalsy();
  } finally {
    s.dispose();
  }
}, 60_000);

it('makes an axe Lucy as he chops with it, and an axe again once she waited too long', async () => {
  const s = await setup();
  try {
    const axe = s.inventory.entities.create({ itemId: 'axe', count: 1 });
    axe.components.finiteuses.setUses(40);
    s.inventory.Equip(axe);
    s.inst.PushEvent('working', { target: { components: { workable: { GetWorkAction: () => 'CHOP' } } } } as never);
    const lucy = s.inventory.GetEquippedItem('hand')!;
    expect(lucy.prefab).toBe('lucy');
    expect(axe.isValid()).toBe(false);
    s.ticks(2);
    expect(lucy.components.possessedaxe!.revert_uses).toBe(40);

    lucy.components.possessedaxe!.WaitForPlayer('gone', 1);
    s.ticks(31);
    const back = s.inventory.GetEquippedItem('hand')!;
    expect(back.prefab).toBe('axe');
    expect(back.components.finiteuses.remaining).toBe(40);
  } finally {
    s.dispose();
  }
}, 60_000);

it('turns into the form of the totem he eats', async () => {
  const s = await setup();
  try {
    const totem = await s.give('wereitem_moose');
    s.inst.components.eater!.Eat(totem, s.inst);
    s.ticks(150);
    expect(s.inst.weremode.value).toBe(WEREMODES.MOOSE);
  } finally {
    s.dispose();
  }
}, 60_000);

it('counts the monster meat he eats and turns at the second piece', async () => {
  const s = await setup();
  try {
    for (const id of ['monstermeat', 'cookedmonstermeat', 'monstermeat_dried']) {
      expect((await s.give(id, 2)).hasTag('monstermeat'), id).toBe(true);
    }
    const eat = () =>
      s.inst.components.eater!.Eat(s.inventory.FindItem(item => item.prefab === 'monstermeat')!, s.inst);
    expect(eat()).toBe(true);
    s.ticks(150);
    expect(s.inst.weremode.value).toBe(WEREMODES.NONE);
    expect(eat()).toBe(true);
    s.ticks(150);
    expect(s.inst.weremode.value).not.toBe(WEREMODES.NONE);
  } finally {
    s.dispose();
  }
}, 60_000);

it('keeps Lucy, the totems and his form through c_save', async () => {
  const s = await setup();
  const reloaded = await setup();
  try {
    const lucy = await s.give('lucy');
    lucy.components.possessedaxe!.revert_uses = 7;
    await s.give('wereitem_goose', 3);
    for (const id of ['lucy', ...WEREITEM_IDS]) {
      const { ok } = await executeDebugCommand(`c_spawn("${id}")`, s.inventory, prefab => {
        s.items.prefabs.spawn(prefab, new THREE.Vector3(3, 0, 3));
        return true;
      });
      expect(ok, id).toBe(true);
    }
    const saved = deserializeSave(
      serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: s.items.exportEntities(),
          inventory: s.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [6, 0, 9], rotationY: 0 },
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    const { entities } = saved.world as { entities: Record<string, EntitySaveRecord[]> };
    for (const id of ['lucy', ...WEREITEM_IDS]) {
      expect(entities[id], id).toHaveLength(1);
      expect(reloaded.items.prefabs.restore(id, entities[id][0]).prefab).toBe(id);
    }
    loadSavedInventory(reloaded.inventory, saved, SAVE_CATALOG.recipes);
    const held = reloaded.inventory.FindItem(item => item.prefab === 'lucy')!;
    expect(held.components.possessedaxe!.revert_uses).toBe(7);
    expect(
      reloaded.inventory.FindItem(item => item.prefab === 'wereitem_goose')!.components.stackable!.StackSize(),
    ).toBe(3);
  } finally {
    s.dispose();
    reloaded.dispose();
  }
}, 60_000);
