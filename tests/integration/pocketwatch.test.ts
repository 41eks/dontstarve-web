import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import type { Combat } from '../../packages/componets/src/combat';
import type { InventoryStore, ItemEntity } from '../../packages/inventory/src';
import type { PlayerInstance } from '../../packages/prefab/src/player_common';
import { addComponent } from '../../packages/prefab/src/components';
import type { PocketWatchInstance } from '../../packages/prefab/src/pocketwatch_common';
import { pocketWatchMarkerPrefabs, RecallMarkerInstance } from '../../packages/prefab/src/pocketwatch_marker';
import {
  PortalEntranceInstance,
  PortalExitFxInstance,
  PortalExitInstance,
  pocketWatchPortalPrefabs,
} from '../../packages/prefab/src/pocketwatch_portal';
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
  const inst = prefab.instance as PlayerInstance & {
    readonly components: { readonly inventory: InventoryStore; readonly combat: Combat };
  };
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
  const shard = { worldid: 'Master', isWorldAvailable: vi.fn(() => true), isWorldFull: () => false, migratePlayer };
  const spawnPrefab = (name: string, position: { x: number; y: number; z: number }) =>
    items.prefabs.spawn(name, new THREE.Vector3(position.x, position.y, position.z));
  items.prefabs.register(
    pocketWatchPortalPrefabs({ shard, spawnPrefab, groundMap: { isLandTileAtPoint: () => true } as never }),
  );
  Object.assign(items.world, { shard });
  inst.BindWorld({ spawnPrefab: items.world.spawnPrefab, shard });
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
    shard,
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

it('cuts a failed cast short', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_heal');
    s.ticks(1);
    watch.components.rechargeable.Discharge(120);
    s.inst.sg.pushBufferedAction(createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch }));
    s.ticks(1);
    expect(s.inst.sg.stateName).toBe('pocketwatch_cast');
    let left = 0;
    while (s.inst.sg.stateName === 'pocketwatch_cast' && left++ < 200) {
      s.ticks(1);
    }
    expect(s.inst.sg.stateName).toBe('idle');
    // Frame 28 of the cast jumps to its frame 34: 7 frames and the 12 of useitem_pst are left, not 61 in all.
    expect(left).toBeLessThan(50);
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
    const others = [
      'pocketwatch_revive',
      'pocketwatch_warp',
      'pocketwatch_portal',
      'pocketwatch_weapon',
      'pocketwatch_parts',
      'pocketwatch_dismantler',
    ];
    for (const id of others) {
      const { ok } = await executeDebugCommand(`c_spawn("${id}")`, s.inventory, prefab => {
        s.items.prefabs.spawn(prefab, new THREE.Vector3(3, 0, 3));
        return true;
      });
      expect(ok, id).toBe(true);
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
    for (const id of others) {
      expect(entities[id], id).toHaveLength(1);
      expect(reloaded.items.prefabs.restore(id, entities[id][0]).prefab).toBe(id);
    }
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

type Setup = Awaited<ReturnType<typeof setup>>;
const all = <T>(s: Setup, id: string) =>
  [...s.items.prefabs.instances(id)].filter(inst => inst.isValid()) as unknown as T[];

it('opens a rift to the mark, leaves the recall watch behind and lands whoever jumps in', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_portal');
    watch.components.recallmark!.MarkPosition(300, 0, 9);
    s.ticks(1);
    s.inst.sg.pushBufferedAction(createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch }));
    s.ticks(1);
    expect(s.inst.sg.stateName).toBe('pocketwatch_openportal');
    s.ticks(19);
    const [entrance] = all<PortalEntranceInstance>(s, 'pocketwatch_portal_entrance');
    const [exit] = all<PortalExitInstance>(s, 'pocketwatch_portal_exit');
    expect(entrance.components.teleporter.GetTarget()).toBe(exit);
    expect(exit.position).toMatchObject({ x: 300, z: 9 });
    expect(all(s, 'pocketwatch_portal_entrance_overlay')).toHaveLength(1);
    // The rift watch is spent: a backtrek watch with its mark, recharging, takes its slot.
    expect(watch.isValid()).toBe(false);
    const left = s.inventory.FindItem(item => item.prefab === 'pocketwatch_recall') as PocketWatchInstance;
    expect(left.components.recallmark!.GetMarkedPosition()).toMatchObject({ x: 300, z: 9 });
    expect(left.components.rechargeable.IsCharged()).toBe(false);
    s.ticks(60);
    expect(entrance.light.json.value?.radius).toBeCloseTo(7.5);

    const act = createBufferedAction('JUMPIN', { doer: s.inst, target: entrance });
    s.inst.setPosition(entrance.position.x, 0, entrance.position.z);
    s.inst.sg.pushBufferedAction(act);
    const seen = new Set<string>();
    for (let i = 0; i < 300 && !(seen.has('pocketwatch_portal_land') && s.inst.sg.stateName === 'idle'); i++) {
      s.ticks(1);
      seen.add(s.inst.sg.stateName);
      if (s.inst.sg.stateName === 'pocketwatch_portal_land' && all(s, 'pocketwatch_portal_exit_fx').length > 0) {
        seen.add('fx');
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['jumpin', 'pocketwatch_portal_land', 'fx', 'idle']));
    expect(s.inst.position).toMatchObject({ x: 300, z: 9 });
    expect(s.inst.IsVisible()).toBe(true);
    expect(s.inst.components.health.IsInvincible()).toBe(false);

    // It closes after ten seconds and takes its exit and layers along.
    s.ticks(330);
    for (const id of ['entrance', 'entrance_overlay', 'entrance_underlay', 'exit']) {
      expect(all(s, `pocketwatch_portal_${id}`)).toHaveLength(0);
    }
    expect(all<PortalExitFxInstance>(s, 'pocketwatch_portal_exit_fx')).toHaveLength(0);
  } finally {
    s.dispose();
  }
}, 60_000);

it('opens a rift to the other shard, and none while that shard is down', async () => {
  const s = await setup();
  try {
    const watch = await s.give('pocketwatch_portal');
    watch.components.recallmark!.MarkPosition(6, 0, 3, 'Caves');
    s.ticks(1);
    s.shard.isWorldAvailable.mockReturnValue(false);
    const act = () => createBufferedAction('CAST_POCKETWATCH', { doer: s.inst, invobject: watch });
    s.inst.sg.pushBufferedAction(act());
    s.ticks(80);
    expect(all(s, 'pocketwatch_portal_entrance')).toHaveLength(0);
    expect(watch.isValid()).toBe(true);

    s.shard.isWorldAvailable.mockReturnValue(true);
    s.inst.sg.pushBufferedAction(act());
    s.ticks(80);
    const [entrance] = all<PortalEntranceInstance>(s, 'pocketwatch_portal_entrance');
    expect(entrance.hasTag('teleporter')).toBe(true);
    expect(entrance.components.inspectable!.getstatus!(entrance as never, s.inst as never)).toBe('DIFFERENTSHARD');
    expect(entrance.components.teleporter.Activate(s.inst)).toBe(true);
    expect(s.migratePlayer).toHaveBeenCalledWith(s.inst, undefined, 'Caves', { x: 6, y: 0, z: 3 });
  } finally {
    s.dispose();
  }
}, 60_000);

it('makes a rift watch that keeps the mark and the charge of its backtrek watch', async () => {
  const s = await setup();
  try {
    const recall = await s.give('pocketwatch_recall');
    recall.components.recallmark!.MarkPosition(12, 0, 9);
    recall.components.rechargeable.Discharge(480);
    recall.components.rechargeable.SetPercent(0.5);
    const portal = await s.give('pocketwatch_portal');
    portal.onPreBuilt!(portal, s.inst, new Map([['pocketwatch_recall', [recall]]]));
    expect(portal.components.recallmark!.GetMarkedPosition()).toMatchObject({ x: 12, z: 9 });
    expect(portal.components.rechargeable).toMatchObject({ chargetime: 480, current: 90 });
    expect(portal.hasTag('pocketwatch_inactive')).toBe(false);
  } finally {
    s.dispose();
  }
}, 60_000);

it('saves an open rift with its timers but not its exit', async () => {
  const s = await setup();
  try {
    const entrance = s.items.prefabs.spawn(
      'pocketwatch_portal_entrance',
      new THREE.Vector3(3, 0, 3),
    ) as unknown as PortalEntranceInstance;
    entrance.SpawnExit(undefined, 30, 0, 30);
    s.ticks(90);
    const save = () =>
      deserializeSave(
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
      ).world as { entities: Record<string, EntitySaveRecord[]> };
    const { entities } = save();
    expect(entities.pocketwatch_portal_exit).toBeUndefined();
    const [record] = entities.pocketwatch_portal_entrance;
    entrance.remove();
    const restored = s.items.prefabs.restore(
      'pocketwatch_portal_entrance',
      record,
    ) as unknown as PortalEntranceInstance;
    expect(restored.components.timer.GetTimeLeft('closeportal')).toBeCloseTo(7, 1);
    expect(restored.components.teleporter.IsActive()).toBe(false);
  } finally {
    s.dispose();
  }
}, 60_000);

it('strikes with the alarming clock, which burns nightmare fuel and only Wanda may hold', async () => {
  const s = await setup();
  try {
    const clock = await s.give('pocketwatch_weapon');
    s.ticks(2);
    expect(s.inventory.EquipFromInventory(clock)).toBe(true);
    expect(clock.hasTag('shadow_item')).toBe(true);
    const fx = () => [...(s.inst.children ?? [])].filter(child => child.prefab === 'pocketwatch_weapon_fx');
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
