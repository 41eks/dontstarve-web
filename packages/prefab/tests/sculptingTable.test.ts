import { testPicker } from '../../../tests/fixtures/pickerFixture';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { SCULPTING_TABLE_ID } from '../src/sculptingtable';
import { smallHash } from '../../animation/src/animationAssets';
import { deserializeSave } from '../../../src/save/deserialize';
import type { SaveDocument } from '../../../src/save/types';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import definitions from '../src/definitions.json' with { type: 'json' };
import type { WorldContext } from '../src/worldContext';
import * as sound from '../src/sound';
import { prefabInstance } from '../src/prefabInstance';
import { reskinEntity, reskinTargetOf } from '../src/reskin_tool';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function createPlacement() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const dropLoot = vi.fn(),
    spawnGroundItem = vi.fn(() => undefined);
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    dropLoot,
    spawnGroundItem,
  } as unknown as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  return { placement, dropLoot, spawnGroundItem };
}

/** The held block the table's own AnimState declares for its sprite: OverrideSymbol("cutstone01", swapfile, symbol). */
const heldBlock = (model: THREE.Object3D) => {
  const declared = prefabInstance(model)!.sprite.sprite.value.appearance.get('anim-state');
  return declared?.kind === 'anim-state'
    ? declared.state.value.overrides.get(smallHash('cutstone01'))?.sources
    : undefined;
};

const offer = (prefab: string) => {
  const taken = vi.fn(() => true);
  return { entity: { prefab, hasTag: () => false }, take: taken };
};

it('accepts one marble or cutstone, hands it back on PICK and restores it from a save', async () => {
  const handles: sound.SoundHandle[] = [];
  const play = vi.spyOn(sound, 'PlaySound').mockImplementation(() => {
    const handle = { stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() };
    handles.push(handle);
    return handle;
  });
  const itemSound = 'dontstarve/common/together/moonbase/moonstaff_place';
  const { placement, spawnGroundItem } = await createPlacement();
  try {
    placement.spawn(SCULPTING_TABLE_ID);
    const [{ model }] = workTargets('HAMMER');
    const trader = prefabInstance(model)!.components.trader,
      pickable = prefabInstance(model)!.components.pickable;
    expect(heldBlock(model)).toBeUndefined();
    expect(prefabInstance(model)!.listTags()).toContain('trader');
    expect(prefabInstance(model)!.listTags()).not.toContain('pickable');
    expect(placement.exportRecords()[0].record.components).not.toHaveProperty('sculptingtable');

    // abletoaccepttest: only sculptable materials, and only into an empty slot.
    expect(trader!.AbleToAccept({ prefab: 'log', hasTag: () => false })).toEqual({
      ok: false,
      reason: 'NOTSCULPTABLE',
    });
    const log = offer('log');
    expect(trader!.AcceptGift(log.entity, log.take)).toBe(false);
    expect(log.take).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();

    const cancelled = offer('marble');
    expect(trader!.AcceptGift(cancelled.entity, () => false)).toBe(false);
    expect(play).not.toHaveBeenCalled();

    const marble = offer('marble');
    expect(trader!.AcceptGift(marble.entity, marble.take)).toBe(true);
    expect(marble.take).toHaveBeenCalledOnce();
    expect(play).toHaveBeenCalledExactlyOnceWith(itemSound, model.position);
    expect(heldBlock(model)).toEqual([{ archive: 'marble.zip', symbol: smallHash('marble01') }]);
    expect(prefabInstance(model)!.listTags()).toContain('pickable');
    expect(trader!.AbleToAccept(offer('cutstone').entity)).toEqual({ ok: false, reason: 'SLOTFULL' });
    const full = offer('cutstone');
    expect(trader!.AcceptGift(full.entity, full.take)).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
    expect(placement.exportRecords()[0].record.components.sculptingtable).toEqual({ itemname: 'marble' });

    // The save parser accepts the exported block, rejects other items, and restoring consumes nothing.
    const saved = placement.exportRecords()[0].record;
    const parse = (record: typeof saved) => {
      const save = structuredClone(initialWorld) as unknown as SaveDocument;
      save.world.entities = {
        sculptingtable: [
          { ...structuredClone(record), transform: { ...record.transform, position: [...record.transform.position] } },
        ],
      };
      save.players.local.inventory = { items: {}, equip: {} };
      save.players.local.builder = { bufferedBuilds: [] };
      return deserializeSave(JSON.stringify(save), {
        items: {},
        skins: {},
        recipes: {},
        recipeSkins: {},
        buildings: definitions.animatedBuildings,
        walls: Object.keys(definitions.walls),
      });
    };
    expect(() => parse({ ...saved, components: { ...saved.components, sculptingtable: { itemname: 'log' } } })).toThrow(
      /itemname/,
    );
    const restored = await placement.spawnFromSave(SCULPTING_TABLE_ID, parse(saved).world.entities.sculptingtable[0]);
    expect(prefabInstance(restored)!.components.pickable!.product).toBe('marble');
    expect(prefabInstance(restored)!.listTags()).toContain('pickable');
    // Lua onload calls giveitem, including its sound; reskinning only replaces art.
    expect(play).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenLastCalledWith(itemSound, restored.position);
    expect(reskinEntity(reskinTargetOf(prefabInstance(model))!)).toBe(true);
    expect(play).toHaveBeenCalledTimes(2);
    // The declaration belongs to the entity, so the new skin's sprite is dressed with the same block.
    expect(heldBlock(model)).toEqual([{ archive: 'marble.zip', symbol: smallHash('marble01') }]);

    // pickable.lua Pick: the product goes to the picker, then the block disappears and the slot reopens.
    const doer = testPicker();
    expect(pickable!.Pick(doer)).toBe(true);
    expect(play).toHaveBeenCalledTimes(3);
    expect(play).toHaveBeenLastCalledWith(itemSound, model.position);
    expect(spawnGroundItem.mock.calls).toEqual([
      [expect.objectContaining({ itemId: 'marble', count: 1 }), model.position],
    ]);
    expect(heldBlock(model)).toBeUndefined();
    expect(prefabInstance(model)!.listTags()).not.toContain('pickable');
    expect(pickable!.Pick(doer)).toBe(false);
    expect(play).toHaveBeenCalledTimes(3);
    expect(placement.exportRecords()[0].record.components).not.toHaveProperty('sculptingtable');
    const cutstone = offer('cutstone');
    expect(trader!.AcceptGift(cutstone.entity, cutstone.take)).toBe(true);
    expect(play).toHaveBeenCalledTimes(4);
    expect(placement.exportRecords()[0].record.components.sculptingtable).toEqual({ itemname: 'cutstone' });
  } finally {
    placement.dispose();
  }
  expect(handles.every(handle => vi.mocked(handle.stop).mock.calls.length === 1)).toBe(true);
});

it('drops the held block with the recipe loot when hammered', async () => {
  const { placement, dropLoot } = await createPlacement();
  try {
    await placement.spawn(SCULPTING_TABLE_ID);
    const [{ model }] = workTargets('HAMMER');
    const marble = offer('marble');
    prefabInstance(model)!.components.trader!.AcceptGift(marble.entity, marble.take);
    const target = workTargets('HAMMER')[0];
    for (let hit = 0; hit < 4; hit++) {
      target.work();
    }
    const items = dropLoot.mock.calls.flatMap(([items]) => items) as { itemId: string; count: number }[];
    expect(items).toContainEqual({ itemId: 'marble', count: 1 });
    expect(items.some(({ itemId }) => itemId === 'boards')).toBe(true);
    expect(placement.exportRecords()).toEqual([]);
    expect(prefabInstance(model)!.isRemoved).toBe(true);
  } finally {
    placement.dispose();
  }
});
