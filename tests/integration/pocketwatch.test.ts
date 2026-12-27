import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import type { ItemEntity } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import type { PocketWatchInstance } from '../../packages/prefab/src/pocketwatch_common';
import { pocketWatchMarkerPrefabs, RecallMarkerInstance } from '../../packages/prefab/src/pocketwatch_marker';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { staffCastingLightPrefabs } from '../../packages/prefab/src/staff_castinglight';
import { staffCastFxPrefabs } from '../../packages/prefab/src/staffcastfx';
import { Update } from '../../packages/prefab/src/update';
import { wanda } from '../../packages/prefab/src/wanda';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { getActionString } from '../../packages/stategraphs/src/actions';
import { collectInventoryActions, collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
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
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Wanda in a world of items, with what her watches spawn. */
async function setup() {
  const { Talker } = await import('../../packages/componets/src/talker');
  const prefab = wanda('/dst/data/anim', new World(), {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const inst = prefab.instance;
  const inventory = createPickupInventory();
  const fx = { spawn: vi.fn(), attach: vi.fn() };
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    prefab.model,
    {},
    {},
    undefined,
    undefined,
    fx as never,
  );
  items.prefabs.register({
    ...pocketWatchMarkerPrefabs(),
    ...staffCastFxPrefabs(),
    ...staffCastingLightPrefabs(),
  });
  const migratePlayer = vi.fn();
  inst.BindWorld({
    spawnPrefab: items.world.spawnPrefab,
    shard: { worldid: 'Master', isWorldAvailable: () => true, isWorldFull: () => false, migratePlayer },
  });
  inst.SpawnPrefab = (name, position) => items.prefabs.spawn(name, position);
  testPlayer({ entity: inst, inventory });
  addComponent(inst, 'talker', Talker);
  inst.OnNewSpawn!(inst);
  return {
    inst,
    inventory,
    items,
    fx,
    migratePlayer,
    async give(id: string): Promise<PocketWatchInstance> {
      await executeDebugCommand(`c_give("${id}")`, inventory);
      return inventory.FindItem(item => item.prefab === id) as PocketWatchInstance;
    },
    ticks(count: number) {
      for (let i = 0; i < count; i++) {
        scheduler.advance(FRAMES);
        Update(FRAMES);
      }
    },
    dispose() {
      // The scene takes the player out of its world before the world goes.
      inst.BindWorld(undefined);
      items.dispose();
      inventory.dispose();
      inst.remove();
      prefab.display.dispose();
    },
  };
}

it('heals with the ageless watch, which then recharges', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_heal');
    const { health } = s.inst.components;
    health.SetVal(20);
    expect(collectInventoryActions(watch, s.inst, true)).toEqual(['CAST_POCKETWATCH']);
    const act = createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch });
    expect(getActionString(act)).toBe('激活');
    expect(s.inst.sg.pushBufferedAction(act)).toBe(true);
    s.ticks(1);
    expect(s.inst.sg.stateName).toBe('pocketwatch_cast');
    s.ticks(26);
    expect(health.currenthealth).toBeGreaterThan(20);
    expect(s.fx.attach).toHaveBeenCalledWith('pocketwatch_heal_fx', { parent: s.inst });
    expect(watch.components.rechargeable.IsCharged()).toBe(false);
    expect(watch.hasTag('pocketwatch_inactive')).toBe(false);
    expect(collectInventoryActions(watch, s.inst, true)).toEqual([]);
    s.ticks(60);
    expect(s.inst.sg.stateName).toBe('idle');
    for (let i = 0; i < 1200; i++) {
      Update(0.1);
    }
    expect(watch.components.rechargeable.IsCharged()).toBe(true);
    expect(watch.hasTag('pocketwatch_inactive')).toBe(true);
  } finally {
    s.dispose();
  }
}, 60_000);

it('marks a point with the backtrek watch, shows its marker and goes back there', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_recall');
    s.inst.setPosition(12, 0, 9);
    const act = () => createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch });
    expect(getActionString(act())).toBe('在空间中设定时间');
    s.inst.sg.pushBufferedAction(act());
    s.ticks(40);
    expect(watch.components.recallmark!.GetMarkedPosition()).toMatchObject({ x: 12, z: 9 });
    const markers = () =>
      [...s.items.prefabs.instances('pocketwatch_recall_marker')].filter(m => m.isValid()) as RecallMarkerInstance[];
    expect(markers()).toHaveLength(1);
    expect(markers()[0].position).toMatchObject({ x: 12, z: 9 });
    s.ticks(60);

    s.inst.setPosition(300, 0, 0);
    s.inst.sg.pushBufferedAction(act());
    s.ticks(10);
    expect(s.inst.sg.stateName).toBe('pocketwatch_warpback');
    s.ticks(15);
    expect(s.inst.position).toMatchObject({ x: 12, z: 9 });
    expect(watch.components.rechargeable.chargetime).toBe(480);
    s.ticks(15);
    expect(s.inst.sg.hasStateTag('busy')).toBe(false);

    // Dropped, the watch shows its marker no more.
    s.inventory.DropItem(watch, true, false, s.inst.position.clone());
    s.ticks(30);
    expect(markers()).toHaveLength(0);
  } finally {
    s.dispose();
  }
}, 60_000);

it('goes to a mark on the other shard by migrating there', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_recall');
    watch.components.recallmark!.MarkPosition(6, 0, 3, 'Caves');
    s.inst.sg.pushBufferedAction(createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch }));
    s.ticks(30);
    expect(s.migratePlayer).toHaveBeenCalledWith(s.inst, undefined, 'Caves', { x: 6, y: 0, z: 3 });
  } finally {
    s.dispose();
  }
}, 60_000);

it('steps back along her history with the backstep watch, and fails without one', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_warp');
    const act = () => createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch });
    const failed = vi.fn();
    s.inst.ListenForEvent('actionfailed', (_inst, data) => failed((data as { reason?: string }).reason));
    s.inst.components.positionalwarp!.Reset();
    s.inst.sg.pushBufferedAction(act());
    s.ticks(12);
    expect(failed).toHaveBeenCalledWith('WARP_NO_POINTS_LEFT');
    for (const x of [10, 20, 30, 40]) {
      s.inst.setPosition(x, 0, 0);
      s.ticks(40);
    }
    const destination = s.inst.components.positionalwarp!.GetHistoryPosition(false)!.clone();
    s.inst.sg.pushBufferedAction(act());
    s.ticks(25);
    expect(s.inst.position.distanceTo(destination)).toBeLessThan(1e-6);
  } finally {
    s.dispose();
  }
}, 60_000);

it('revives a ghost with the second chance watch, and dismantles a charged watch', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_revive');
    const ghost = testPlayer({ tags: ['playerghost'] });
    const respawn = vi.fn();
    ghost.ListenForEvent('respawnfromghost', (_inst, data) => respawn(data));
    expect(collectInventoryActions(watch, s.inst, true)).toEqual([]);
    expect(collectUseItemActions(watch, s.inst, ghost, true)).toContain('CAST_POCKETWATCH');
    expect(watch.components.pocketwatch.CastSpell(s.inst, ghost)).toBe(true);
    expect(respawn).toHaveBeenCalledWith({ source: watch, from_haunt: false });
    expect(watch.components.rechargeable.chargetime).toBe(240);

    const tool = await s.give('pocketwatch_dismantler');
    expect(collectUseItemActions(tool, s.inst, watch, false)).toEqual(['DISMANTLE_POCKETWATCH']);
    const { pocketwatch_dismantler } = (tool as ItemEntity).components;
    expect(pocketwatch_dismantler!.CanDismantle(watch, s.inst)).toEqual({ ok: false, reason: 'ONCOOLDOWN' });
    watch.components.rechargeable.SetPercent(1);
    expect(pocketwatch_dismantler!.CanDismantle(watch, s.inst)).toBe(true);
  } finally {
    s.dispose();
  }
}, 60_000);

it('keeps the charge and mark of watches in the inventory and on the ground through c_save', async () => {
  const s = await setup();
  const reloaded = await setup();
  try {
    const held = await s.give('pocketwatch_recall');
    held.components.recallmark!.MarkPosition(12, 0, 9);
    held.components.rechargeable.Discharge(480);
    held.components.rechargeable.SetPercent(0.25);
    const heal = s.items.prefabs.spawn(
      'pocketwatch_heal',
      new THREE.Vector3(3, 0, 3),
    ) as unknown as PocketWatchInstance;
    for (const id of ['pocketwatch_parts', 'pocketwatch_dismantler']) {
      s.items.prefabs.spawn(id, new THREE.Vector3(3, 0, 3));
    }
    heal.components.rechargeable.Discharge(120);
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
    expect(entities.pocketwatch_parts).toHaveLength(1);
    expect(entities.pocketwatch_dismantler).toHaveLength(1);
    const [record] = entities.pocketwatch_heal;
    const restored = reloaded.items.prefabs.restore('pocketwatch_heal', record) as unknown as PocketWatchInstance;
    expect(restored.components.rechargeable).toMatchObject({ chargetime: 120, current: 0 });
    expect(restored.hasTag('pocketwatch_inactive')).toBe(false);

    loadSavedInventory(reloaded.inventory, saved, SAVE_CATALOG.recipes);
    const slot = reloaded.inventory.FindItem(item => item.prefab === 'pocketwatch_recall') as PocketWatchInstance;
    expect(slot.components.rechargeable.GetPercent()).toBeCloseTo(0.25);
    expect(slot.components.recallmark!.GetMarkedPosition()).toMatchObject({ x: 12, z: 9 });
    expect(slot.hasTag('recall_unmarked')).toBe(false);
  } finally {
    s.dispose();
    reloaded.dispose();
  }
}, 60_000);

it('strikes with the alarming clock, which burns nightmare fuel and only Wanda may hold', async () => {
  const s = await setup();
  try {
    const clock = await s.give('pocketwatch_weapon');
    s.ticks(2);
    expect(s.inventory.EquipFromInventory(clock)).toBe(true);
    expect(clock.hasTag('shadow_item')).toBe(true);
    const fx = () => [...s.inst.children].filter(child => child.prefab === 'pocketwatch_weapon_fx');
    expect(fx()).toHaveLength(1);
    // The equip event plays item_out first.
    s.ticks(30);

    const target = s.items.prefabs.spawn('pocketwatch_recall_marker', new THREE.Vector3(3, 0, 0));
    const perform = vi.spyOn(s.inst.components.combat, 'DoAttack').mockReturnValue(undefined as never);
    vi.spyOn(s.inst.components.combat, 'CanTarget').mockReturnValue(true);
    const swing = () => {
      const act = createBufferedAction('ATTACK', { doer: s.inst, invobject: clock, target: target as never });
      s.inst.sg.pushBufferedAction(act);
    };
    swing();
    s.ticks(1);
    expect(s.inst.sg.stateName).toBe('attack');
    s.ticks(8);
    expect(perform).not.toHaveBeenCalled();
    s.ticks(2);
    expect(perform).toHaveBeenCalledTimes(1);

    // Each hit burns a tiny fuel; an empty clock is weak and has no particles until it is fuelled again.
    const { weapon, fueled } = clock.components;
    expect(weapon!.damage).toBeCloseTo(81.6);
    weapon!.OnAttack(s.inst as never, target as never);
    expect(fueled!.currentfuel).toBeCloseTo(720 - 7.5);
    fueled!.MakeEmpty();
    expect(weapon!.damage).toBeCloseTo(27.2);
    expect(clock.hasTag('shadow_item')).toBe(false);
    expect(fx()).toHaveLength(0);
    const fuel = (await s.give('nightmarefuel')) as ItemEntity;
    expect(collectUseItemActions(fuel, s.inst, clock as never, true)).toContain('ADDFUEL');
    expect(fueled!.TakeFuelItem(fuel, s.inst)).toBe(true);
    expect(fueled!.currentfuel).toBeCloseTo(180);
    expect(weapon!.damage).toBeCloseTo(81.6);
    expect(fx()).toHaveLength(1);

    const taken = s.inventory.Unequip('hand')!;
    expect(fx()).toHaveLength(0);
    s.inst.removeTag('pocketwatchcaster');
    expect(s.inventory.Equip(taken)).toBe(false);
  } finally {
    s.dispose();
  }
}, 60_000);
