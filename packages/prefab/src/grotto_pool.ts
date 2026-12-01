import { definePrefabIds } from './prefabRegistration';
import { Workable } from '../../componets/src/workable';
import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  createEffect,
  createMemo,
  WorldContentKey,
  type GameTimeScheduler,
  type GetWatchWorldContent,
} from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { WaterSource } from '../../componets/src/watersource';
import type { Worker } from '../../componets/src/workable';
import { addComponent } from './components';
import type { SpawnGroundItem } from './groundPrefab';
import { PrefabInstance, type NewEnts, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { PlaySound } from './sound';
import { MakeObstaclePhysics } from './standardcomponents';
import { TILE_SIZE } from './tile';
import { ToolMouseTarget, type ToolMouseTargetWorld } from './toolMouseTarget';
import type { WorldFx } from './world_fx';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';

const WORLD_SCALE = TILE_SIZE / 4;
export const GROTTO_POOL_BIG_ID = 'grotto_pool_big' as const;
export const GROTTO_POOL_SMALL_ID = 'grotto_pool_small' as const;
export const GROTTO_POOL_IDS = [GROTTO_POOL_BIG_ID, GROTTO_POOL_SMALL_ID] as const;
export const GROTTO_MOONGLASS_IDS = ['grotto_moonglass_1', 'grotto_moonglass_3', 'grotto_moonglass_4'] as const;
export const GROTTO_WATERFALL_IDS = [
  'grotto_waterfall_big',
  'grotto_waterfall_small1',
  'grotto_waterfall_small2',
] as const;
/** Every persistent prefab of grotto_pool_big.lua / grotto_pool_small.lua / grotto_pool_moonglass.lua / grotto_waterfall_*.lua. */
export const GROTTO_IDS = [...GROTTO_POOL_IDS, ...GROTTO_MOONGLASS_IDS, ...GROTTO_WATERFALL_IDS] as const;
/** makebigmist / makesmallmist: an unnamed, non-networked entity in the source. */
export const GROTTO_POOL_MIST_ID = 'grotto_pool_mist' as const;
export type GrottoPoolId = (typeof GROTTO_POOL_IDS)[number];
export type GrottoId = (typeof GROTTO_IDS)[number];
type MineableId = (typeof GROTTO_MOONGLASS_IDS)[number] | 'grotto_waterfall_small1' | 'grotto_waterfall_small2';
type ChildId = Exclude<GrottoId, GrottoPoolId>;
const SMALL_WATERFALLS = ['grotto_waterfall_small1', 'grotto_waterfall_small2'] as const;

/** tuning.lua ROCKS_MINE, GROTTO_POOL_BIG_RADIUS / GROTTO_POOL_SMALL_RADIUS / GROTTO_MOONGLASS_REGROW_CHANCE. */
const ROCKS_MINE = 6;
const POOL_RADIUS = { grotto_pool_big: 5.5, grotto_pool_small: 2 } as const;
const REGROW_CHANCE = 0.1;
/** LAYER_BACKGROUND with sort order 3: drawn under the world entities. */
const BACKGROUND_RENDER_ORDER = -0.5;

// grotto_pool_moonglass.lua "moonglass_prop"; grotto_waterfall_small.lua defines "smallfalls" but both falls use "moonglass_prop".
SetSharedLootTable('moonglass_prop', [
  ['moonglass', 1],
  ['moonglass', 1],
  ['moonglass', 0.5],
]);
SetSharedLootTable('smallfalls', [
  ['moonglass', 1],
  ['moonglass', 0.5],
]);

/** grotto_pool_big.lua prefab_layout. */
const BIG_LAYOUT = [
  { name: 'grotto_waterfall_big', x: 0, z: 0 },
  { name: 'grotto_moonglass_1', x: 1.15, z: -2.77 },
  { name: 'grotto_moonglass_3', x: -1.15, z: 2.77 },
  { name: 'grotto_moonglass_4', x: 2.49, z: 1.16 },
  { name: 'grotto_moonglass_4', x: -2.49, z: -1.16 },
] as const satisfies readonly { name: ChildId; x: number; z: number }[];

const POOLS = {
  grotto_pool_big: { animation: 'idle', light: { radius: 0.9, intensity: 0.5 }, smartRadius: 5 },
  grotto_pool_small: { animation: 'smallpool_idle', light: { radius: 0.6, intensity: 0.3 }, smartRadius: 2.5 },
} as const satisfies Record<GrottoPoolId, unknown>;
const POOL_LIGHT_COLOUR = [227 / 255, 227 / 255, 227 / 255] as const;

/** mineable_glass(name, anim) and falls1 / falls2: the anim, SetDeploySmartRadius, the whole prop's SetPhysicsRadiusOverride and SetLightOverride. */
const MINEABLES = {
  grotto_moonglass_1: { animation: 'moonglass_1', smartRadius: 2, physicsRadius: 2 },
  grotto_moonglass_3: { animation: 'moonglass_3', smartRadius: 2, physicsRadius: 2 },
  grotto_moonglass_4: { animation: 'moonglass_4', smartRadius: 2, physicsRadius: 2 },
  grotto_waterfall_small1: { animation: 'water_small1', smartRadius: 1.5, physicsRadius: 2.5, lightOverride: 0.1 },
  grotto_waterfall_small2: { animation: 'water_small2', smartRadius: 1, physicsRadius: 2.5, lightOverride: 0.1 },
} as const satisfies Record<
  MineableId,
  { animation: string; smartRadius: number; physicsRadius: number; lightOverride?: number }
>;

const POOL_ASSETS = {
  animationArchive: 'moonglasspool_tile.zip',
  buildArchives: ['moonglasspool_tile.zip'],
  bank: 'moonglasspool_tile',
};
const PROP_ASSETS = {
  animationArchive: 'moonglass_bigwaterfall.zip',
  buildArchives: ['moonglass_bigwaterfall.zip'],
  bank: 'moonglass_bigwaterfall',
};
const MIST_ASSETS = {
  animationArchive: 'moonglass_bigwaterfall_steam.zip',
  buildArchives: ['moonglass_bigwaterfall_steam.zip'],
  bank: 'moonglass_bigwaterfall_steam',
};
const INSTANCED = { instancedAnimations: 'all', staticBillboard: true } as const;

/** on_save: the child entity IDs with their prefab_layout index (the small pool's `wf_id` is index 1). */
export interface GrottoPoolSaveState {
  children: { index: number; id: string }[];
}
/** workable.savestate = true on the mineable props, saved under this project's `grottoGlass` key. */
export interface GrottoGlassSaveState {
  workleft: number;
}

export interface GrottoPoolWorld extends ToolMouseTargetWorld {
  scheduler: GameTimeScheduler;
  /** World sound presentation owns nearest-pool selection, fading and playback (ms_registergrottopool). */
  registerWaterfallPool(position: THREE.Vector3, radius: number, large: boolean): () => void;
  getWatchWorldContent?: GetWatchWorldContent;
  fx: Pick<WorldFx, 'spawn'>;
  /** lootdropper:SpawnLootPrefab when a prop is mined; the loot's display loads its art. */
  spawnGroundItem: SpawnGroundItem;
  /** SpawnPrefab for the layout children and the mist. */
  spawnPrefab(prefab: ChildId | typeof GROTTO_POOL_MIST_ID, position: ReadonlyVector3): PrefabInstance;
}

/** A pool's child: spawned by setup_children, or a saved entity on_load_postpass finds in `newents`. */
type GrottoPoolChild = NonNullable<ReturnType<NewEnts>>;

export function isGrottoId(value: string): value is GrottoId {
  return GROTTO_IDS.some(known => known === value);
}

/** grotto_pool_big.lua / grotto_pool_small.lua poolfn. */
export class GrottoPoolInstance extends PrefabInstance {
  declare readonly prefab: GrottoPoolId;
  readonly no_wet_prefix = true;
  /** `_children` in prefab_layout order; the small pool's `_waterfall` is slot 0. */
  readonly _children: (GrottoPoolChild | undefined)[] = [];
  /** makebigmist / makesmallmist's entity, removed with the pool. */
  _mist?: PrefabInstance;
  /** register_pool's ms_registergrottopool, undone when the pool goes. */
  _unregisterPool?: () => void;
  readonly world: GrottoPoolWorld;

  constructor(world: GrottoPoolWorld, prefab: GrottoPoolId, position: ReadonlyVector3) {
    super(prefab, new SpriteState({ name: POOLS[prefab].animation }));
    this.world = world;
    this.BindScheduler(world.scheduler);
    const definition = POOLS[prefab];
    this.setPosition(position.x, 0, position.z);
    // SetOrientation(OnGround), SetLayer(LAYER_BACKGROUND), SetSortOrder(3).
    this.sprite.setGround(0);
    this.sprite.setMeshOrder(BACKGROUND_RENDER_ORDER);
    this.sprite.setLightOverride(0.25);
    this.light.set({
      radius: definition.light.radius * WORLD_SCALE,
      falloff: 0.6,
      intensity: definition.light.intensity,
      colour: POOL_LIGHT_COLOUR,
    });
    this.addTag('blocker'); // MakeObstaclePhysics
    for (const tag of ['antlion_sinkhole_blocker', 'birdblocker', 'watersource']) {
      this.addTag(tag);
    }
    this.deploySmartRadius = definition.smartRadius * WORLD_SCALE;
    this.addTag('inspectable');
    addComponent(this, 'inspectable', Inspectable);
    addComponent(this, 'watersource', WaterSource);

    // poolfn's three 0-second tasks, in its order: the mist (client), register_pool (client), then setup_children
    // (master). A load's on_load_postpass has claimed the saved children before they run.
    this.DoTaskInTime(0, makemist);
    this.DoTaskInTime(0, register_pool);
    this.ListenForEvent('onremove', on_removed);
    this.DoTaskInTime(0, setup_children);
    this.OnSave = on_save;
    this.OnLoadPostPass = on_load_postpass;
  }
}

/** makebigmist / makesmallmist: the steam entity, removed with its pool (proxy:ListenForEvent("onremove")). */
function makemist(inst: GrottoPoolInstance): void {
  const mist = inst.world.spawnPrefab(GROTTO_POOL_MIST_ID, inst.position);
  mist.entityParent = inst;
  mist.sprite.start(
    inst.prefab === GROTTO_POOL_BIG_ID ? 'steam_big' : `steam_small${1 + Math.floor(Math.random() * 2)}`,
  );
  inst._mist = mist;
}

/** TheWorld:PushEvent("ms_registergrottopool", { pool = inst, small = ... }): the world's waterfall sound. */
function register_pool(inst: GrottoPoolInstance): void {
  inst._unregisterPool = inst.world.registerWaterfallPool(
    inst.transform.model.position,
    POOL_RADIUS[inst.prefab],
    inst.prefab === GROTTO_POOL_BIG_ID,
  );
}

/** on_save: each child's GUID with its prefab_layout index (the small pool's wf_id is index 1). */
function on_save(inst: GrottoPoolInstance, data: EntityPersistData): void {
  data.grottoPool = {
    children: inst._children.flatMap((child, slot) => (child ? [{ index: slot + 1, id: String(child.entityId) }] : [])),
  };
}

/** on_load_postpass: the saved children this load restored, by GUID, back in their slots. */
function on_load_postpass(inst: GrottoPoolInstance, newents: NewEnts, data: EntityPersistData): void {
  const saved = data.grottoPool?.children;
  if (saved !== undefined) {
    inst._children.length = 0;
    for (const { index, id } of saved) {
      const child = newents(id);
      if (child !== undefined) {
        inst._children[index - 1] = child;
      }
    }
  }
}

/**
 * setup_children: spawns each empty prefab_layout slot (the small pool's one random waterfall), and every child clears
 * its slot when it is removed.
 */
function setup_children(inst: GrottoPoolInstance): void {
  const layout: readonly { name: ChildId; x: number; z: number }[] =
    inst.prefab === GROTTO_POOL_BIG_ID
      ? BIG_LAYOUT
      : [{ name: SMALL_WATERFALLS[Math.floor(Math.random() * SMALL_WATERFALLS.length)], x: 0, z: 0 }];
  layout.forEach(({ name, x, z }, slot) => {
    if (inst._children[slot] === undefined) {
      inst._children[slot] = inst.world.spawnPrefab(
        name,
        new THREE.Vector3(inst.position.x + x * WORLD_SCALE, 0, inst.position.z + z * WORLD_SCALE),
      );
    }
    inst._children[slot]?.ListenForEvent('onremove', () => {
      inst._children[slot] = undefined;
    });
  });
}

/** on_removed: the children from the last slot to the first; the pool's mist and sound go with it. */
function on_removed(inst: GrottoPoolInstance): void {
  for (const child of [...inst._children].reverse()) {
    if (child !== undefined && !child.isRemoved) {
      child.remove();
    }
  }
  inst._mist?.remove();
  inst._unregisterPool?.();
}

/** makebigmist / makesmallmist: FX and NOCLICK, never asleep and never saved. */
function createMist(position: ReadonlyVector3): PrefabInstance {
  const inst = new PrefabInstance(GROTTO_POOL_MIST_ID, new SpriteState({ name: 'steam_big', billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  inst.persists = false;
  inst.sprite.setLightOverride(0.5);
  return inst;
}

/** grotto_waterfall_big.lua fn. */
function createBigWaterfall(position: ReadonlyVector3): PrefabInstance {
  const inst = new PrefabInstance('grotto_waterfall_big', new SpriteState({ name: 'water_big', billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.addTag('NOCLICK');
  Object.assign(inst, { no_wet_prefix: true });
  inst.deploySmartRadius = 3.5 * WORLD_SCALE;
  inst.sprite.setFrameAt(Math.random());
  return inst;
}

/** grotto_pool_moonglass.lua mineable_glass and grotto_waterfall_small.lua falls1 / falls2. */
export class GrottoGlassInstance extends PrefabInstance {
  declare readonly prefab: MineableId;
  readonly no_wet_prefix = true;
  /** SetPrefabNameOverride. */
  readonly prefabNameOverride = 'moonglass_rock';
  /** `_anim`, or `"water_small".._type`. */
  readonly _anim: string;
  readonly world: GrottoGlassWorld;
  private readonly stopMoonWatch: (() => void)[] = [];

  constructor(world: GrottoGlassWorld, prefab: MineableId, position: ReadonlyVector3) {
    const definition = MINEABLES[prefab];
    super(prefab, new SpriteState({ name: definition.animation, billboard: true }));
    this.world = world;
    this._anim = definition.animation;
    this.setPosition(position.x, 0, position.z);
    if ('lightOverride' in definition) {
      this.sprite.setLightOverride(definition.lightOverride);
    }
    this.deploySmartRadius = definition.smartRadius * WORLD_SCALE;
    this.physicsRadiusOverride = definition.physicsRadius;
    this.addTag('moonglass');

    const workable = addComponent(this, 'workable', Workable);
    workable.savestate = true;
    workable.SetWorkAction('MINE');
    workable.SetWorkLeft(ROCKS_MINE);
    workable.SetOnWorkCallback((_inst, worker, workleft) => on_mined(this, worker, workleft));
    workable.SetOnLoadFn(() => {
      if (workable.workleft.value <= 0) {
        set_mined(this);
      }
    });
    const lootdropper = addComponent(this, 'lootdropper', LootDropper, (itemId, point) =>
      world.spawnGroundItem(
        { ...GROUND_ITEM_DEFINITIONS[itemId], itemId, count: 1 },
        new THREE.Vector3(point.x, point.y, point.z),
        { fling: true },
      ),
    );
    lootdropper.SetChanceLootTable('moonglass_prop');

    this.sprite.setFrameAt(Math.random());

    // The project's save keeps workable's OnSave under `grottoGlass`.
    this.OnSave = (_inst, data) => {
      const work = data.workable;
      delete data.workable;
      if (work?.workleft !== undefined) {
        data.grottoGlass = { workleft: work.workleft };
      }
    };
    this.OnLoad = (_inst, data) => {
      if (data.grottoGlass) {
        workable.OnLoad({ workleft: data.grottoGlass.workleft });
      }
    };
    this.onRemove(() => this.stopMoonWatch.splice(0).forEach(stop => stop()));
  }

  /** WatchWorldState("iscavefullmoon", OnCaveFullMoon): worldstate.lua's night + full moon; the cave clock is not separate yet. */
  watchCaveFullMoon(): void {
    this.stopWatchingCaveFullMoon();
    const active = createMemo(() => this.status.get() === 'active');
    this.stopMoonWatch.push(() => active.dispose());
    const moon = this.world.getWatchWorldContent?.(WorldContentKey.Moon, stop => this.stopMoonWatch.push(stop), {
      active,
    });
    const cycle = this.world.getWatchWorldContent?.(WorldContentKey.Cycle, stop => this.stopMoonWatch.push(stop), {
      active,
    });
    if (!moon || !cycle) {
      return;
    }
    const fullMoon = createMemo(() => moon.get().phase === 'full' && cycle.get() === 'night');
    this.stopMoonWatch.push(() => fullMoon.dispose());
    let previous = fullMoon.value;
    this.stopMoonWatch.push(
      createEffect(() => {
        const value = fullMoon.get();
        if (value === previous) {
          return;
        }
        previous = value;
        OnCaveFullMoon(this);
      }),
    );
  }

  stopWatchingCaveFullMoon(): void {
    this.stopMoonWatch.splice(0).forEach(stop => stop());
  }
}

type GrottoGlassWorld = Pick<GrottoPoolWorld, 'getWatchWorldContent' | 'fx' | 'spawnGroundItem'>;

function on_mined(inst: GrottoGlassInstance, worker: Worker | undefined, workleft: number): void {
  if (workleft > 0) {
    return;
  }
  // rock_break_fx.lua has no art: its local proxy only plays this sound.
  PlaySound('dontstarve/wilson/rock_break', inst.position);
  inst.components.lootdropper!.DropLoot(worker?.getPosition?.() ?? inst.position);
  set_mined(inst);
}

function set_mined(inst: GrottoGlassInstance): void {
  inst.physicsRadiusOverride = undefined;
  inst.addTag('NOCLICK');
  inst.sprite.start(`${inst._anim}_mined`);
  inst.watchCaveFullMoon();
}

function OnCaveFullMoon(inst: GrottoGlassInstance): void {
  // Assume we only ran this function if we're mined out.
  if (REGROW_CHANCE > Math.random()) {
    set_full(inst);
    inst.stopWatchingCaveFullMoon();
  }
}

function set_full(inst: GrottoGlassInstance): void {
  inst.physicsRadiusOverride = MINEABLES[inst.prefab].physicsRadius;
  inst.removeTag('NOCLICK');
  inst.components.workable!.SetWorkLeft(ROCKS_MINE);
  inst.world.fx.spawn('halloween_moonpuff', inst.transform.model.position);
  inst.sprite.start(inst._anim);
}

/** The Prefabs of grotto_pool_big.lua, grotto_pool_small.lua, grotto_pool_moonglass.lua, grotto_waterfall_*.lua and the pools' mist. */
export function grottoPoolPrefabs(
  world: GrottoPoolWorld,
): Readonly<Record<GrottoId | typeof GROTTO_POOL_MIST_ID, PrefabEntityDefinition<PrefabInstance>>> {
  const pool = (prefab: GrottoPoolId): PrefabEntityDefinition<PrefabInstance> => ({
    fn: position => new GrottoPoolInstance(world, prefab, position),
    // LAYER_BACKGROUND ground art stays out of the upright instanced batches.
    assets: POOL_ASSETS,
    physics: { make: MakeObstaclePhysics, radius: POOL_RADIUS[prefab] },
    minimapIcon: `${prefab}.png`,
  });
  const mineable = (prefab: MineableId): PrefabEntityDefinition<PrefabInstance> => ({
    fn: position => new GrottoGlassInstance(world, prefab, position),
    assets: PROP_ASSETS,
    assetOptions: INSTANCED,
    onSpawned: inst => {
      new ToolMouseTarget(inst, world.handEquipment);
    },
  });
  return {
    grotto_pool_big: pool('grotto_pool_big'),
    grotto_pool_small: pool('grotto_pool_small'),
    grotto_moonglass_1: mineable('grotto_moonglass_1'),
    grotto_moonglass_3: mineable('grotto_moonglass_3'),
    grotto_moonglass_4: mineable('grotto_moonglass_4'),
    grotto_waterfall_small1: mineable('grotto_waterfall_small1'),
    grotto_waterfall_small2: mineable('grotto_waterfall_small2'),
    grotto_waterfall_big: { fn: createBigWaterfall, assets: PROP_ASSETS, assetOptions: INSTANCED },
    // SetCanSleep(false): the mist draws wherever its pool is.
    [GROTTO_POOL_MIST_ID]: {
      fn: createMist,
      assets: MIST_ASSETS,
      assetOptions: INSTANCED,
      targetable: false,
      alwaysActive: true,
    },
  };
}

export const grottoPoolRegistration = {
  create: grottoPoolPrefabs,
  families: { grottoPools: definePrefabIds(GROTTO_IDS, true) },
};
