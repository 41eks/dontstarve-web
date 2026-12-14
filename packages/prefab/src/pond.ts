import { definePrefabIds } from './prefabRegistration';
import { addComponent, removeComponent } from './components';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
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
import { AcidLevel } from '../../componets/src/acidlevel';
import { Fishable } from '../../componets/src/fishable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { SlipperyFeetTarget } from '../../componets/src/slipperyfeettarget';
import { WaterSource } from '../../componets/src/watersource';
import { Workable } from '../../componets/src/workable';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { WILSON_RUN_SPEED } from '../../componets/src/slipperyfeet';
import { COLLISION } from '../../componets/src/physicsState';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { MARSH_PLANT_ID } from './marsh_plant';
import {
  createArchiveEntity,
  PrefabInstance,
  type EntityTask,
  type PrefabComponents,
  type PrefabEntityDefinition,
} from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { WORLD_SCALE } from './tile';
import { groundLootSpawner } from './groundPrefab';
import { STRINGS } from '../../componets/src/stringutil';
import { MakePondPhysics } from './standardcomponents';
import { POND_MOS_CONFIG as MOS } from './generated/pond_mos.schema';
import { POND_CAVE_CONFIG as CAVE } from './generated/pond_cave.schema';

export const POND_ID = 'pond' as const;
export const POND_MOS_ID = MOS.prefab;
export const POND_CAVE_ID = CAVE.prefab;
export const POND_IDS = [POND_ID, POND_MOS_ID, POND_CAVE_ID] as const;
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
  /** SpawnPrefab for the loot the cave pond's mining drops. */
  spawnGroundItem?: import('./groundPrefab').SpawnGroundItem;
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
  lootdropper?: LootDropper;
  workable?: Workable<PondInstance>;
  acidlevel?: AcidLevel;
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
  /** commonfn adds a childspawner even when the variant configures nothing on it. */
  readonly hasChildSpawner?: boolean;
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

const POND_CAVE_VARIANT: PondVariant = {
  id: POND_CAVE_ID,
  pondType: CAVE.pondType,
  clip: CAVE.clips[CAVE.initialClip].name,
  minimapIcon: CAVE.minimapIcon,
  fish: { prefab: CAVE.fish.prefab, respawnTime: CAVE.fish.respawnTime },
  plantType: CAVE.plantType,
  daySpawn: false,
  tags: CAVE.tags,
  hauntValue: CAVE.hauntable.hauntValue,
  frozenClip: CAVE.clips.frozen.name,
  plantCount: { min: 2, max: 4 },
  scrapbookAnim: CAVE.scrapbookAnim,
  noWetPrefix: CAVE.noWetPrefix,
  deployRadius: CAVE.deployRadius,
  hasChildSpawner: true,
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
  scrapbook_specialinfo?: string;
  /** The season watcher OnIsDay reads for iswinter; the snowlevel and day watchers call their callbacks. */
  season?: ReadonlySignal<{ season: WorldSeason }>;
  /** The cave pond's acid state: grown nitre, its layout and spawned crystals, and the display-name callback. */
  acidinfused?: boolean;
  nitreformations?: [number, number, number, number][];
  nitreformation_ents?: PrefabInstance[];
  highlightchildren?: PrefabInstance[];
  displaynamefn?: (inst: PondInstance) => string | undefined;
  /** The sprite resources of this prefab's definition, for the nitre child's own archive. */
  sprites?: SpriteResources;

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
  if (inst.nitreformations !== undefined) {
    data.nitreformations = inst.nitreformations;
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
  if (variant.childSpawner || variant.hasChildSpawner) {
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

/** pond.lua SpawnNitreFormations: the saved or newly drawn crystals as pond children. */
function SpawnNitreFormations(inst: PondInstance): void {
  if (inst.nitreformation_ents !== undefined) {
    return;
  }
  if (inst.nitreformations === undefined) {
    inst.nitreformations = [];
    let theta = Math.random() * 2 * Math.PI;
    const count = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      theta += (2 * Math.PI) / count;
      const radius = Math.sqrt(Math.random()) * 1.25 + 0.25;
      inst.nitreformations.push([
        Math.cos(theta) * radius,
        0,
        Math.sin(theta) * radius,
        1 + Math.floor(Math.random() * 3),
      ]);
    }
  }
  inst.nitreformation_ents = [];
  for (const v of inst.nitreformations) {
    if (v.length < 4) {
      continue;
    }
    const sprites = inst.sprites;
    if (!sprites) {
      continue;
    }
    const clip = { name: `idle${v[3]}`, held: true, billboard: true };
    const child = new PrefabInstance('nitre_formation', new SpriteState(clip), undefined, inst.status);
    const source = sprites.archive(
      { animationArchive: 'pond_nitrecrystal.zip', buildArchives: ['pond_nitrecrystal.zip'], bank: 'pond_rock' },
      { dynamicParent: true, pickable: false },
    );
    createArchiveEntity('nitre_formation', source, { ...clip, instance: child }, 'nitre_formation', nitre => {
      nitre.addTag('FX');
      // AnimState:SetScale(0.75, 0.75): the sprite has no animation scale, so the transform is scaled instead.
      nitre.setScale(0.75, 0.75, 0.75);
    });
    inst.AddChild(child);
    child.setPosition(v[0], v[1], v[2]);
    child.persists = false;
    inst.nitreformation_ents.push(child);
  }
  // TheNet:IsDedicated() is false here, so the crystals join the scrapbook highlight.
  inst.highlightchildren = inst.nitreformation_ents;
}

/** pond.lua DespawnNitreFormations: remove the crystals and forget the layout. */
function DespawnNitreFormations(inst: PondInstance): void {
  for (const nitre of inst.nitreformation_ents ?? []) {
    if (!nitre.isRemoved) {
      nitre.remove();
    }
  }
  inst.nitreformation_ents = undefined;
  inst.nitreformations = undefined;
  inst.highlightchildren = undefined;
}

/** pond.lua PlayBubble: the cave bubble loop, once. */
function PlayBubble(inst: PondInstance): void {
  if (!inst.AnimState.IsCurrentAnimation(CAVE.clips.bubble_cave.name)) {
    inst.AnimState.PlayAnimation(CAVE.clips.bubble_cave.name, true);
  }
  // Not ported: SoundEmitter:PlaySound("hookline_2/creatures/boss/crabking/bubble").
}

/** pond.lua SetBackToNormal_Cave: splash then idle, spawner and fishing back on, plants and nitre off. */
function SetBackToNormal_Cave(inst: PondInstance): void {
  inst.AnimState.PushAnimation(CAVE.clips.splash_cave.name, true);
  inst.AnimState.PushAnimation(CAVE.clips[CAVE.acid.clips.normal].name, true);
  // Not ported: SoundEmitter:PlaySound("turnoftides/common/together/water/splash/small").
  inst.components.workable?.SetWorkable(false);
  inst.components.childspawner?.StartSpawning();
  inst.components.fishable?.Unfreeze();
  if (inst.components.watersource) {
    inst.components.watersource.available = true;
  }
  if (inst.components.inspectable) {
    inst.components.inspectable.nameoverride = 'pond';
  }
  DespawnNitreFormations(inst);
}

/** pond.lua SetAcidic_Cave: the nitre loop, workable on, spawner and fishing off, crystals placed. */
function SetAcidic_Cave(inst: PondInstance): void {
  // The source plays "idle_nitre"; the bank spells the clip "Idle_Nitre", so the port plays the bank's name.
  inst.AnimState.PlayAnimation(CAVE.clips.Idle_Nitre.name, true);
  // Not ported: SoundEmitter:PlaySound("hookline_2/common/shells/creature/dig").
  inst.components.workable?.SetWorkable(true);
  inst.components.childspawner?.StopSpawning();
  inst.components.fishable?.Freeze();
  if (inst.components.watersource) {
    inst.components.watersource.available = false;
  }
  if (inst.components.inspectable) {
    inst.components.inspectable.nameoverride = 'nitre_formation';
  }
  SpawnNitreFormations(inst);
}

type AcidLevelDelta = { readonly oldpercent: number; readonly newpercent: number };

/** pond.lua OnAcidLevelDelta_Cave: grow nitre above the work threshold, dissolve it at zero, bubble between. */
function OnAcidLevelDelta_Cave(inst: PondInstance, data?: AcidLevelDelta): void {
  if (!data) {
    return;
  }
  const oldacidic = data.oldpercent;
  const newacidic = data.newpercent;
  if (newacidic > oldacidic) {
    // Grow nitre.
    if (newacidic >= CAVE.acid.workStartsPercent) {
      if (!inst.acidinfused) {
        inst.acidinfused = true;
        // Make the extreme pop so when it flips state it has time to go backwards.
        inst.components.acidlevel?.SetPercent(1);
        SetAcidic_Cave(inst);
      }
    } else {
      PlayBubble(inst);
    }
  } else if (newacidic < oldacidic) {
    // Dissolve nitre.
    if (newacidic < CAVE.acid.workStartsPercent) {
      if (newacidic === 0) {
        if (inst.acidinfused) {
          inst.acidinfused = undefined;
          inst.components.acidlevel?.SetPercent(0);
          SetBackToNormal_Cave(inst);
        }
      } else {
        PlayBubble(inst);
      }
    }
  }
}

/** pond.lua OnStopIsAcidRaining: return to normal when the rain ends and no nitre is infused. */
function OnStopIsAcidRaining(inst: PondInstance): void {
  if (!inst.acidinfused) {
    // Stop bubbling when idle even if slightly acidic.
    SetBackToNormal_Cave(inst);
  }
}

/** pond.lua OnPondCaveMinedFinished: 2 + math.random(2) nitre, the work and acid reset. */
function OnPondCaveMinedFinished(inst: PondInstance): void {
  const pt = inst.position;
  for (let i = 0; i < 3 + Math.floor(Math.random() * 2); i++) {
    inst.components.lootdropper?.SpawnLootPrefab('nitre', pt);
  }
  inst.components.workable?.SetWorkLeft(CAVE.workable.maxWork);
  inst.components.acidlevel?.SetPercent(0);
}

/** pond.lua PondCaveDisplayNameFn: the crystal's name while it is mineable. */
function PondCaveDisplayNameFn(inst: PondInstance): string | undefined {
  return inst.hasTag('MINE_workable') ? STRINGS.NAMES.NITRE_FORMATION : undefined;
}

/** pond.lua OnPreLoadCave: an older save's crystal layout. */
function OnPreLoadCave(inst: PondInstance, data: EntityPersistData): void {
  inst.nitreformations = data?.nitreformations;
}

/** pond.lua pondcave: the shared cave pond plus its nitre, workable and acid components. */
function pondcave(world: PondWorld, sprites: SpriteResources): PondInstance {
  const inst = commonfn(POND_CAVE_VARIANT, world);
  inst.sprites = sprites;
  inst.displaynamefn = PondCaveDisplayNameFn;
  inst.scrapbook_anim = CAVE.scrapbookAnim;
  inst.scrapbook_specialinfo = CAVE.scrapbookSpecialInfo;
  inst.components.fishable!.AddFish(CAVE.fish.prefab);
  addComponent(
    inst,
    'lootdropper',
    LootDropper,
    world.spawnGroundItem ? groundLootSpawner({ spawnGroundItem: world.spawnGroundItem }) : () => undefined,
  );
  const workable = addComponent(inst, 'workable', Workable<PondInstance>);
  workable.SetWorkAction(CAVE.workable.action);
  workable.SetOnFinishCallback(() => OnPondCaveMinedFinished(inst));
  workable.SetMaxWork(CAVE.workable.maxWork);
  workable.SetWorkLeft(CAVE.workable.maxWork);
  workable.SetWorkable(false);
  workable.savestate = CAVE.workable.savestate;
  const acidlevel = addComponent(inst, 'acidlevel', AcidLevel);
  inst.ListenForEvent('acidleveldelta', (_inst, data) => OnAcidLevelDelta_Cave(inst, data));
  acidlevel.SetOnStopIsAcidRainingFn(() => OnStopIsAcidRaining(inst));
  acidlevel.SetOnStopIsRainingFn(() => OnStopIsAcidRaining(inst));
  inst.ListenForEvent('gainrainimmunity', () => OnStopIsAcidRaining(inst));
  inst.planttype = CAVE.plantType;
  inst.task = inst.DoTaskInTime(0, () => SpawnPlants(inst));
  inst.OnPreLoad = OnPreLoadCave;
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
    [POND_CAVE_ID]: {
      fn: (_position, sprites) => pondcave(world, sprites),
      assets: { animationArchive: CAVE.archive, buildArchives: [CAVE.archive], bank: CAVE.bank },
      physics: { make: MakePondPhysics, radius: CAVE.physics.radius },
      minimapIcon: POND_CAVE_VARIANT.minimapIcon,
    },
  };
}

export const pondRegistration = {
  create: pondPrefabs,
  families: { ponds: definePrefabIds(POND_IDS, true) },
};
