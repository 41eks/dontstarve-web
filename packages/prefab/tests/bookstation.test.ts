import { withEntity } from '../../../tests/fixtures/entityFixture';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { inventorySlotAddress } from '../../inventory/src';

import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { BookstationInstance } from '../src/bookstation';
import { prefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { WorldContext } from '../src/worldContext';
import { smallHash } from '../../animation/src/animationAssets';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const held = inventorySlotAddress(0),
  shelf = (slot: number) => ({ containerId: 'world:bookstation:shelf', slotKey: String(slot) });

function stubArt() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
}

/** The world a bookstation is spawned in: the shared manager, the inventory its shelf registers with, and the player. */
function stationWorld(scheduler = new GameTimeScheduler(), tags: string[] = [], playerAt = new THREE.Vector3()) {
  const inventory = createPickupInventory(),
    player = withEntity(new THREE.Group(), 'wilson', tags);
  player.position.copy(playerAt);
  const world = {
    scene: new THREE.Scene(),
    player,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    scheduler,
    registerContainer: (...args: Parameters<typeof inventory.registerContainer>) =>
      inventory.registerContainer(...args),
    unregisterContainer: (...args: Parameters<typeof inventory.unregisterContainer>) =>
      inventory.unregisterContainer(...args),
    spawnItem: (state: Parameters<typeof inventory.entities.create>[0]) => {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    restoreItem: (record: Parameters<typeof inventory.entities.restore>[0]) => {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
  } as unknown as WorldContext;
  return { inventory, scheduler, buildings: managedBuildings(world), player: prefabInstance(player)! };
}

function createStation(tags: string[] = [], playerAt = new THREE.Vector3(0, 0, 0)) {
  stubArt();
  const { inventory, scheduler, buildings, player } = stationWorld(undefined, tags, playerAt);
  const model = buildings.spawnFromSave('bookstation', {
    id: 'shelf',
    transform: { position: [0, 0, 0], rotationY: 0 },
    components: { building: {} },
  });
  const inst = prefabInstance<BookstationInstance>(model)!;
  const container = inst.components.container!;
  /** UpdateBookAesthetics: the book layers inst.AnimState hides. */
  const hidden = () =>
    new Set(['empty', 'mid', 'full'].filter(layer => inst.AnimState.json.value.hiddenLayers.has(smallHash(layer))));
  const dispose = () => {
    buildings.dispose();
    player.remove();
    inventory.dispose();
    scheduler.dispose();
  };
  return {
    inventory,
    scheduler,
    inst,
    player,
    container,
    hidden,
    dispose,
    uses: (slot: number) => container.GetItemInSlot(slot + 1)!.components.finiteuses,
  };
}

it('keeps crafting through proximity changes and only the last activation restores the idle animation and stops sound', () => {
  const { scheduler, inst, player, dispose } = createStation();
  const stop = vi.fn(),
    setVolume = vi.fn();
  const play = vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop, setVolume, isPlaying: () => true });
  try {
    const prototyper = inst.components.prototyper!;
    prototyper.TurnOn(player);
    prototyper.Activate(player, { name: 'book_rain' });
    expect(inst.AnimState.IsCurrentAnimation('craft')).toBe(true);
    expect(play.mock.calls[0][0]).toBe('wickerbottom_rework/bookstation/craft');
    expect(setVolume).toHaveBeenCalledWith(0.5);
    scheduler.advance(0.5);
    inst.PushEvent('ms_giftopened');
    prototyper.TurnOff(player);
    expect(inst._activecount).toBe(2);
    expect(play).toHaveBeenCalledOnce();
    scheduler.advance(1.01);
    expect(inst._activecount).toBe(1);
    expect(stop).not.toHaveBeenCalled();
    expect(inst.AnimState.IsCurrentAnimation('craft')).toBe(true);
    prototyper.TurnOn(player);
    scheduler.advance(0.44); // 43.5 frames since the second activation
    expect(inst.AnimState.IsCurrentAnimation('idle')).toBe(true);
    scheduler.advance(0.03); // craft length + 2 frames
    expect(inst.AnimState.IsCurrentAnimation('proximity_loop')).toBe(true);
    expect(inst._activetask).toBeUndefined();
    scheduler.advance(0.03);
    expect(inst._activecount).toBe(0);
    expect(stop).toHaveBeenCalledOnce();
  } finally {
    dispose();
  }
});

it('counts occupied slots for the layers but only runs RestoreBooks while a book is present', () => {
  const { inventory, container, hidden, inst, dispose } = createStation();
  try {
    for (let i = 0; i < container.GetNumSlots(); i++) {
      inventory.add('papyrus', 2);
      expect(inventory.transfer(held, shelf(i), 2)).toBe(true);
      if (i === 9) {
        expect([...hidden()]).toEqual(['full']);
      }
    }
    expect(hidden().size).toBe(0);
    expect(container.HasItemWithTag('bookcabinet_item', 40)).toEqual([true, 40]);
    expect(inst.RestoreTask).toBeUndefined();
  } finally {
    dispose();
  }
});

it('accepts only bookcabinet items, shows shelf layers by fill level and restores book uses over time', () => {
  const { inventory, scheduler, inst, container, hidden, uses, dispose } = createStation();
  try {
    expect([...hidden()].sort()).toEqual(['empty', 'full', 'mid']); // an empty cabinet hides every layer
    inventory.add('cutgrass', 1);
    expect(inventory.transfer(held, shelf(0), 1)).toBe(false);
    expect(container.IsEmpty()).toBe(true);

    inventory.add('book_rain', 1);
    const second = inventorySlotAddress(1);
    inventory.getEntity(second)!.components.finiteuses.use(2);
    expect(inventory.transfer(second, shelf(0), 1)).toBe(true);

    expect(hidden().has('empty')).toBe(false);
    expect(hidden().has('mid')).toBe(true);
    expect(inst.RestoreTask).toBeDefined();

    scheduler.advance(29.9);
    expect(uses(0).remaining).toBe(3);
    scheduler.advance(0.2);
    expect(uses(0).remaining).toBeCloseTo(3.05);
    // The period repeats and survives the saved fractional uses.
    scheduler.advance(30 * 39);
    expect(uses(0).remaining).toBe(5);
    expect(container.OnSave().items[1].components.finiteuses?.uses).toBe(5);

    expect(inventory.transfer(shelf(0), second, 1)).toBe(true);
    expect(inst.RestoreTask).toBeUndefined();
    scheduler.advance(300);
    expect(inventory.getEntity(second)!.components.finiteuses.remaining).toBe(5);
    expect(hidden().has('empty')).toBe(true);
  } finally {
    dispose();
  }
});

it('doubles the restore for a nearby bookbuilder and stops when the station burns down', () => {
  const near = createStation(['bookbuilder']),
    far = createStation(['bookbuilder'], new THREE.Vector3(dstUnitsToWorld(12), 0, 0));
  try {
    for (const { inventory } of [near, far]) {
      inventory.add('book_rain', 1);
      inventory.getEntity(held)!.components.finiteuses.use(2);
      inventory.transfer(held, shelf(0), 1);
    }
    near.scheduler.advance(30);
    far.scheduler.advance(30);
    expect(near.uses(0).remaining).toBeCloseTo(3.1);
    expect(far.uses(0).remaining).toBeCloseTo(3.05);

    near.player.addTag('playerghost');
    near.scheduler.advance(30);
    expect(near.uses(0).remaining).toBeCloseTo(3.15);

    near.inst.PushEvent('ms_giftopened');
    // DefaultBurntStructureFn drops the books, and ItemLose cancels the task.
    near.inst.components.burnable!.onburnt!(near.inst);
    expect(near.inst.hasTag('burnt')).toBe(true);
    expect(near.inst.components.container).toBeUndefined();
    expect(near.inst.RestoreTask).toBeUndefined();
    near.scheduler.advance(2);
    near.inst.PushEvent('ms_giftopened');
    expect(near.inst.AnimState.IsCurrentAnimation('burnt')).toBe(true);
    expect(near.inst.GetPersistData().building).toEqual({ burnt: true });
  } finally {
    near.dispose();
    far.dispose();
  }
});

it('loads a burning shelf as burnt, drops its books and leaves one hammer hit', () => {
  const source = createStation();
  const loaded = stationWorld();
  try {
    source.inventory.add('book_rain', 1);
    source.inventory.transfer(held, shelf(0), 1);
    source.inst.components.burnable!.Ignite();
    const components = source.inst.GetPersistData();
    expect(components.building?.burnt).toBe(true);
    expect(components.container?.items[1].prefab).toBe('book_rain');
    const drop = vi.spyOn(loaded.inventory, 'DropItem');
    const model = loaded.buildings.spawnFromSave('bookstation', {
      id: 'shelf',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components,
    });
    const inst = prefabInstance<BookstationInstance>(model)!;
    expect(drop).toHaveBeenCalledOnce();
    expect(drop.mock.calls[0][0].prefab).toBe('book_rain');
    expect(inst.hasTag('burnt')).toBe(true);
    expect(inst.components.container).toBeUndefined();
    expect(inst.RestoreTask).toBeUndefined();
    inst.components.workable!.WorkedBy(loaded.player);
    expect(inst.isRemoved).toBe(true);
  } finally {
    source.dispose();
    loaded.buildings.dispose();
    loaded.inventory.dispose();
    loaded.player.remove();
    loaded.scheduler.dispose();
  }
});

it('spawns a skinned bookstation through c_spawn and keeps books with fractional uses through c_save and reload', async () => {
  stubArt();
  const library = (slot: number) => ({ containerId: 'world:bookstation:library', slotKey: String(slot) });
  const scheduler = new GameTimeScheduler();
  const { inventory, buildings } = stationWorld(scheduler);
  const { inventory: restored, buildings: restoredBuildings } = stationWorld(scheduler);
  try {
    const spawn = async (id: string) => {
      if (id !== 'bookstation') {
        return false;
      }
      buildings.spawnFromSave('bookstation', {
        id: 'library',
        transform: { position: [3, 0, -6], rotationY: 0 },
        skinname: 'bookstation_house',
        components: { building: {} },
      });
      return true;
    };
    expect(
      (await executeDebugCommand('c_spawn("bookstation"); c_give("book_rain"); c_give("papyrus", 3)', inventory, spawn))
        .ok,
    ).toBe(true);
    const book = inventory.getEntity(held)!;
    book.components.finiteuses.use(2);
    inventory.transfer(held, library(0), 1);
    inventory.transfer(inventorySlotAddress(1), { ...library(0), slotKey: '1' }, 3);
    scheduler.advance(30);
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
          const records = buildings.exportRecords().filter(({ prefabId }) => prefabId === 'bookstation');
          json = serializeSave(
            template,
            {
              entities: {
                bookstation: records.map(({ record }) => ({
                  ...record,
                  transform: { ...record.transform, position: [...record.transform.position] },
                })),
              },
              inventory: inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG),
      record = save.world.entities.bookstation[0];
    expect(record.skinname).toBe('bookstation_house');
    expect(Object.keys(record.components.container?.items ?? {})).toHaveLength(2);
    restoredBuildings.spawnFromSave('bookstation', record);
    expect(restored.getEntity(library(0))!.snapshot()).toEqual(book.snapshot());
    expect(restored.getEntity(library(0))!.snapshot().remainingUses).toBeCloseTo(3.05);
    scheduler.advance(30);
    expect(restored.getEntity(library(0))!.snapshot().remainingUses).toBeCloseTo(3.1);
    expect(restored.getEntity({ ...library(0), slotKey: '1' })).toMatchObject({ prefab: 'papyrus' });
  } finally {
    buildings.dispose();
    restoredBuildings.dispose();
    inventory.dispose();
    restored.dispose();
    scheduler.dispose();
  }
});

it('moves a partly used 3-use book between slots and restores it in 0.03 steps', () => {
  const { inventory, scheduler, uses, dispose } = createStation();
  try {
    inventory.add('book_moon', 1);
    inventory.getEntity(held)!.components.finiteuses.use(1);
    const second = inventorySlotAddress(1);
    expect(inventory.transfer(held, second, 1)).toBe(true);
    expect(inventory.transfer(second, shelf(0), 1)).toBe(true);
    scheduler.advance(30);
    expect(uses(0).remaining).toBeCloseTo(2.03);
    expect(inventory.transfer(shelf(0), held, 1)).toBe(true);
  } finally {
    dispose();
  }
});
