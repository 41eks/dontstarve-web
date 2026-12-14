import { definePrefabIds } from './prefabRegistration';
import { addComponent, removeComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type TileStateQuery,
  type WorldSeason,
} from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type * as CANNON from 'cannon-es';
import {
  ChildSpawner,
  ChildSpawnerPreLoad,
  type ChildSpawnerChild,
  type ChildSpawnerTimerName,
} from '../../componets/src/childspawner';
import { Fishable } from '../../componets/src/fishable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { SlipperyFeetTarget } from '../../componets/src/slipperyfeettarget';
import { WaterSource } from '../../componets/src/watersource';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { WILSON_RUN_SPEED } from '../../componets/src/slipperyfeet';
import { COLLISION } from '../../componets/src/physicsState';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { MARSH_PLANT_ID } from './marsh_plant';
import { PrefabInstance, type EntityTask, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { WORLD_SCALE } from './tile';
import { MakePondPhysics } from './standardcomponents';
import { POND_MOS_CONFIG as MOS } from './generated/pond_mos.schema';

export const POND_ID = 'pond' as const;
export const POND_MOS_ID = MOS.prefab;
export const POND_IDS = [POND_ID, POND_MOS_ID] as const;
/** tuning.lua FISH_RESPAWN_TIME = day_time / 3, day_time = 8 * 60 * 0.5 * 2 / 2. */
const FISH_RESPAWN_TIME = 480 / 3;
/** pondfish.lua `inst.build`: the build SGwilson's catchfish swaps into fish01. */
const POND_FISH = { prefab: 'pondfish', build: 'fish01' } as const;
/** pond.lua OnSnowLevel: snowlevel above this freezes the pond. */
const POND_FREEZE_SNOWLEVEL = 0.02;

/** pond.lua SlipperyRate: running faster than WILSON_RUN_SPEED slips ten times faster. */
function SlipperyRate(_inst: PondInstance, target: unknown): number {
  const speed = (target as { getMotorSpeed?(): number }).getMotorSpeed?.() ?? 0;
  return speed > WILSON_RUN_SPEED ? 50 : 5;
}

/** What the scene injects into every pond. */
export interface PondWorld {
  scheduler: GameTimeScheduler;
  tickingarea?: TileStateQuery;
  getWatchWorldContent?: GetWatchWorldContent;
  physics?: CANNON.World;
  /** SpawnPrefab for the plants around the pond. */
  spawnPrefab?: (prefab: string, position: Vector3) => PrefabInstance | undefined;
}

/** A mosquito child: the mosquito prefab is not ported, so only what ReturnChildren would use. */
export interface PondChild extends ChildSpawnerChild<PondInstance> {
  readonly components: { homeseeker?: { GoHome(): void } };
  PushEvent?(name: string): void;
}

interface PondComponents extends PrefabComponents {
  fishable?: Fishable;
  watersource?: WaterSource<PondInstance>;
  hauntable?: Hauntable;
  inspectable?: Inspectable;
  childspawner?: ChildSpawner<PondInstance, PondChild>;
  worldsettingstimer?: WorldSettingsTimer<ChildSpawnerTimerName>;
  slipperyfeettarget?: SlipperyFeetTarget;
}

/** The per-Prefab part of pond.lua's commonfn and its own fn. */
interface PondVariant {
  readonly id: string;
  /** inst.pondtype: the clip suffix and the minimap icon name. */
  readonly pondType: string;
  readonly clip: string;
  readonly minimapIcon: string;
  readonly fish: { readonly prefab: string; readonly build?: string; readonly respawnTime: number };
  readonly plantType: string;
  readonly daySpawn: boolean;
  readonly tags: readonly string[];
  readonly hauntValue: number;
  readonly frozenClip: string;
  /** SpawnPlants draws this many marsh plants. */
  readonly plantCount: { readonly min: number; readonly max: number };
  readonly scrapbookAnim?: string;
  readonly noWetPrefix?: boolean;
  /** EntityScript:SetDeploySmartRadius, in DST units. */
  readonly deployRadius?: number;
  readonly childSpawner?: {
    readonly childname: string;
    readonly minChildren: number;
    readonly maxChildren: number;
    readonly spawnPeriod: number;
    readonly regenPeriod: number;
    readonly enabled: boolean;
  };
}

const POND_VARIANT: PondVariant = {
  id: POND_ID,
  pondType: '',
  clip: 'idle',
  minimapIcon: 'pond.png',
  fish: { ...POND_FISH, respawnTime: FISH_RESPAWN_TIME },
  plantType: MARSH_PLANT_ID,
  daySpawn: true,
  tags: ['watersource', 'pond', 'antlion_sinkhole_blocker', 'birdblocker'],
  hauntValue: 1,
  frozenClip: 'frozen',
  plantCount: { min: 2, max: 4 },
  noWetPrefix: true,
  deployRadius: 2,
};

const POND_MOS_VARIANT: PondVariant = {
  id: POND_MOS_ID,
  pondType: MOS.pondType,
  clip: MOS.clips[MOS.initialClip].name,
  minimapIcon: MOS.minimapIcon,
  fish: { prefab: MOS.fish.prefab, build: POND_FISH.build, respawnTime: MOS.fish.respawnTime },
  plantType: MOS.plantType,
  daySpawn: MOS.daySpawn,
  tags: MOS.tags,
  hauntValue: MOS.hauntable.hauntValue,
  frozenClip: MOS.clips.frozen.name,
  plantCount: { min: MOS.plants.minCount, max: MOS.plants.maxCount },
  scrapbookAnim: MOS.scrapbookAnim,
  noWetPrefix: MOS.noWetPrefix,
  deployRadius: MOS.deployRadius,
  childSpawner: {
    childname: MOS.childspawner.childname,
    minChildren: MOS.childspawner.minChildren,
    maxChildren: MOS.childspawner.maxChildren,
    spawnPeriod: MOS.childspawner.spawnPeriod,
    regenPeriod: MOS.childspawner.regenPeriod,
    enabled: MOS.childspawner.enabled,
  },
};

/**
 * pond.lua's pond inst: marsh_tile art on the ground, the fishable, watersource, inspectable and hauntable
 * components, and (for pond_mos) the mosquito child spawner. The plants are child entities.
 */
export class PondInstance extends PrefabInstance {
  declare readonly components: PondComponents;
  readonly variant: PondVariant;
  readonly world: PondWorld;
  /** Undefined until the first OnSnowLevel, as in the source. */
  frozen?: boolean;
  /** inst.plants: where the plants stand, in DST units from the pond; they outlive a burnt plant, not a freeze. */
  plants?: NonNullable<EntityPersistData['plants']>;
  plant_ents?: PrefabInstance[];
  /** inst.task: OnInit's time-0 task; OnLoad restores plants only while it is still pending. */
  task?: EntityTask;
  pondtype = '';
  dayspawn = false;
  planttype = '';
  no_wet_prefix?: boolean;
  scrapbook_anim?: string;
  /** The season watcher OnIsDay reads for iswinter; the snowlevel and day watchers call their callbacks. */
  season?: ReadonlySignal<{ season: WorldSeason }>;

  constructor(variant: PondVariant, world: PondWorld) {
    super(variant.id, new SpriteState({ name: variant.clip }));
    this.variant = variant;
    this.world = world;
    this.pondtype = variant.pondType;
    this.BindScheduler(world.scheduler);
    // OnGround: lift only the artwork above terrain; the entity/save origin stays grounded. Ground layers share
    // group order 0 and use mesh order. A negative group order would draw the pond before transparent turf, which covers it up.
    this.sprite.setGround(0);
    this.sprite.setMeshOrder(-0.5);
    for (const tag of variant.tags) {
      this.addTag(tag);
    }
    if (variant.noWetPrefix !== undefined) {
      this.no_wet_prefix = variant.noWetPrefix;
    }
    if (variant.deployRadius !== undefined) {
      this.deploySmartRadius = dstUnitsToWorld(variant.deployRadius);
    }
  }
}

/** pond.lua SpawnPlants: child marsh plants at the saved or newly drawn offsets. */
function SpawnPlants(inst: PondInstance): void {
  inst.task = undefined;
  if (inst.plant_ents !== undefined) {
    return;
  }
  if (inst.plants === undefined) {
    inst.plants = [];
    const { min, max } = inst.variant.plantCount;
    const count = min + Math.floor(Math.random() * (max - min + 1));
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * 2 * Math.PI;
      inst.plants.push({
        offset: [Math.sin(theta) * 1.9 + Math.random() * 0.3, 0, Math.cos(theta) * 2.1 + Math.random() * 0.3],
      });
    }
  }
  inst.plant_ents = [];
  for (const { offset } of inst.plants) {
    const position = new Vector3(
      inst.position.x + offset[0] * WORLD_SCALE,
      0,
      inst.position.z + offset[2] * WORLD_SCALE,
    );
    const plant = inst.world.spawnPrefab?.(inst.planttype, position);
    if (!plant) {
      continue;
    }
    plant.entityParent = inst;
    plant.persists = false;
    inst.plant_ents.push(plant);
  }
}

/** pond.lua DespawnPlants: the plants are parented with entity:SetParent and removed with the freeze. */
function DespawnPlants(inst: PondInstance): void {
  for (const plant of inst.plant_ents ?? []) {
    plant.remove();
  }
  inst.plant_ents = undefined;
  inst.plants = undefined;
}

/** pond.lua OnSnowLevel: freeze above the snowlevel, thaw below it, and spawn plants on the first call. */
function OnSnowLevel(inst: PondInstance, snowlevel: number): void {
  if (snowlevel > POND_FREEZE_SNOWLEVEL) {
    if (inst.frozen) {
      return;
    }
    inst.frozen = true;
    inst.sprite.playOnce(inst.variant.frozenClip);
    // Not ported: SoundEmitter:PlaySound("dontstarve/winter/pondfreeze"), which src/sound.ts does not map.
    inst.components.childspawner?.StopSpawning();
    inst.components.fishable?.Freeze();
    inst.physics.SetCollisionGroup(COLLISION.LAND_OCEAN_LIMITS);
    inst.physics.SetCollisionMask(COLLISION.WORLD, COLLISION.ITEMS);
    DespawnPlants(inst);
    if (inst.components.watersource) {
      inst.components.watersource.available = false;
    }
    addComponent(inst, 'slipperyfeettarget', SlipperyFeetTarget).SetSlipperyRate(SlipperyRate);
  } else if (inst.frozen) {
    inst.frozen = false;
    inst.sprite.start(inst.variant.clip);
    inst.components.childspawner?.StartSpawning();
    inst.components.fishable?.Unfreeze();
    inst.physics.SetCollisionGroup(COLLISION.OBSTACLES);
    inst.physics.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
    SpawnPlants(inst);
    if (inst.components.watersource) {
      inst.components.watersource.available = true;
    }
    removeComponent(inst, 'slipperyfeettarget');
  } else if (inst.frozen === undefined) {
    inst.frozen = false;
    SpawnPlants(inst);
  }
}

/** pond.lua OnSave: the plant offsets; nitreformations belong to the cave pond (not applicable). */
function OnSave(inst: PondInstance, data: EntityPersistData): void {
  if (inst.plants !== undefined) {
    data.plants = inst.plants;
  }
}

/** pond.lua OnLoad: restore the saved plants only while OnInit's task has not run yet. */
function OnLoad(inst: PondInstance, data: EntityPersistData): void {
  if (data !== undefined && inst.task !== undefined && inst.plants === undefined) {
    inst.plants = data.plants;
  }
}

/** worldsettingsutil.lua WorldSettings_ChildSpawner_PreLoad for the mosquito pond's old spawner records. */
function OnPreLoadMosquito(inst: PondInstance, data: EntityPersistData): void {
  const spawner = inst.variant.childSpawner;
  if (!spawner) {
    return;
  }
  const timers = ChildSpawnerPreLoad(data.childspawner, spawner.spawnPeriod, spawner.regenPeriod);
  if (timers !== undefined && data.worldsettingstimer === undefined) {
    inst.components.worldsettingstimer?.OnLoad(timers);
  }
}

/** pond.lua ReturnChildren: send every outside child home. */
function ReturnChildren(inst: PondInstance): void {
  for (const child of inst.components.childspawner?.childrenoutside ?? []) {
    child.components.homeseeker?.GoHome();
    child.PushEvent?.('gohome');
  }
}

/** pond.lua OnIsDay: mosquitoes spawn at night, outside winter; the day stops them and calls the children home. */
function OnIsDay(inst: PondInstance, isday: boolean): void {
  const spawner = inst.components.childspawner;
  if (!spawner) {
    return;
  }
  const iswinter = inst.season?.get().season === 'winter';
  if (isday !== inst.dayspawn) {
    spawner.StopSpawning();
    ReturnChildren(inst);
  } else if (!iswinter) {
    spawner.StartSpawning();
  }
}

/** pond.lua OnInit: watch isday and snowlevel, then run both callbacks with the current values. */
function OnInit(inst: PondInstance): void {
  inst.task = undefined;
  const watch = inst.world.getWatchWorldContent;
  if (!watch) {
    OnIsDay(inst, false);
    OnSnowLevel(inst, 0);
    return;
  }
  const cycle = watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  const isday = createMemo(() => cycle.get() === 'day');
  let previousDay = isday.value;
  inst.onRemove(
    createEffect(() => {
      const day = isday.get();
      if (day !== previousDay) {
        previousDay = day;
        untrack(() => OnIsDay(inst, day));
      }
    }),
  );
  inst.season = watch(WorldContentKey.Season, stop => inst.onRemove(stop));
  const snowlevel = watch(WorldContentKey.SnowLevel, stop => inst.onRemove(stop));
  // lua-api-map: WatchWorldState("snowlevel") is a createRenderEffect, so a freeze applies in the same task.
  inst.onRemove(
    createRenderEffect(() => {
      const level = snowlevel.get();
      untrack(() => OnSnowLevel(inst, level));
    }),
  );
  OnIsDay(inst, isday.value);
  OnSnowLevel(inst, snowlevel.value);
}

/** pond.lua commonfn(pondtype): the shared pond entity, before the variant's own fn. */
function commonfn(variant: PondVariant, world: PondWorld): PondInstance {
  // MakePondPhysics(inst, 1.95) is the definition's physics: it adds the blocker tag and the capsule.
  const inst = new PondInstance(variant, world);
  addComponent(inst, 'inspectable', Inspectable).nameoverride = 'pond';
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(variant.hauntValue);
  const fishable = addComponent(inst, 'fishable', Fishable, world.scheduler);
  fishable.SetRespawnTime(variant.fish.respawnTime);
  addComponent(inst, 'watersource', WaterSource<PondInstance>);
  if (variant.childSpawner) {
    const Spawner: new (home: PondInstance, scheduler: GameTimeScheduler) => ChildSpawner<PondInstance, PondChild> =
      ChildSpawner;
    addComponent(inst, 'childspawner', Spawner, world.scheduler);
  }
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  return inst;
}

/** pond.lua pondmos: the mosquito pond, its spawner timers and the day/snow watchers. */
function pondmos(world: PondWorld): PondInstance {
  const inst = commonfn(POND_MOS_VARIANT, world);
  inst.scrapbook_anim = inst.variant.scrapbookAnim;
  const spawner = inst.components.childspawner!;
  spawner.SetSpawnPeriod(MOS.childspawner.spawnPeriod);
  spawner.SetRegenPeriod(MOS.childspawner.regenPeriod);
  const maxChildren: number = MOS.childspawner.maxChildren;
  const enabled: boolean = MOS.childspawner.enabled;
  if (maxChildren === 0) {
    spawner.SetMaxChildren(0);
  } else {
    spawner.SetMaxChildren(
      MOS.childspawner.minChildren +
        Math.floor(Math.random() * (MOS.childspawner.maxChildren - MOS.childspawner.minChildren + 1)),
    );
  }
  const timers = addComponent(inst, 'worldsettingstimer', WorldSettingsTimer<ChildSpawnerTimerName>, world.scheduler);
  spawner.UseExternalTimers(
    timers,
    { duration: MOS.childspawner.spawnPeriod, enabled },
    { duration: MOS.childspawner.regenPeriod, enabled },
  );
  if (!enabled) {
    spawner.childreninside = 0;
  }
  spawner.StartRegen();
  spawner.childname = MOS.childspawner.childname;
  inst.components.fishable!.AddFish(MOS.fish.prefab, POND_FISH.build);
  inst.planttype = MOS.plantType;
  inst.dayspawn = MOS.daySpawn;
  inst.task = inst.DoTaskInTime(0, () => OnInit(inst));
  inst.OnPreLoad = OnPreLoadMosquito;
  return inst;
}

/** pond.lua pondfrog: the shared pond and OnInit; its frog spawner and scrapbook are not ported yet. */
function pondfrog(world: PondWorld): PondInstance {
  const inst = commonfn(POND_VARIANT, world);
  inst.components.fishable!.AddFish(POND_FISH.prefab, POND_FISH.build);
  inst.planttype = POND_VARIANT.plantType;
  inst.dayspawn = POND_VARIANT.daySpawn;
  inst.task = inst.DoTaskInTime(0, () => OnInit(inst));
  return inst;
}

/** The Prefab table pond.lua returns, as far as it is ported. */
export function pondPrefabs(
  world: PondWorld,
): Readonly<Record<(typeof POND_IDS)[number], PrefabEntityDefinition<PondInstance>>> {
  return {
    [POND_ID]: {
      fn: () => pondfrog(world),
      assets: { animationArchive: 'marsh_tile.zip', buildArchives: ['marsh_tile.zip'], bank: 'marsh_tile' },
      physics: { make: MakePondPhysics, radius: 1.95 },
      minimapIcon: POND_VARIANT.minimapIcon,
    },
    [POND_MOS_ID]: {
      fn: () => pondmos(world),
      assets: { animationArchive: MOS.archive, buildArchives: [MOS.archive], bank: MOS.bank },
      physics: { make: MakePondPhysics, radius: MOS.physics.radius },
      minimapIcon: POND_MOS_VARIANT.minimapIcon,
    },
  };
}

export const pondRegistration = {
  create: pondPrefabs,
  families: { ponds: definePrefabIds(POND_IDS, true) },
};
