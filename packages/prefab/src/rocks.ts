import { definePrefabIds } from './prefabRegistration';
import { Workable } from '../../componets/src/workable';
import * as THREE from 'three';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import {
  MakeHauntableWork,
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemovePhysicsColliders,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { ErodeAway } from '../../componets/src/erodeaway';
import { LootDropper, SetSharedLootTable, type ChanceLootTable } from '../../componets/src/lootdropper';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import type { SpawnGroundItem } from './groundPrefab';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { PlaySound } from './sound';
import { MOONROCKSEED_ID } from './moonrockseed';
import { ROCK1_CONFIG as CONFIG } from './generated/rock1.schema';

export const ROCK_PREFABS = [
  'rock1',
  'rock2',
  'rock_flintless',
  'rock_flintless_med',
  'rock_flintless_low',
  'rock_moon_shell',
  'rock_moon',
] as const;
export type RockPrefabId = (typeof ROCK_PREFABS)[number];

/** tuning.lua ROCKS_MINE, ROCKS_MINE_MED and ROCKS_MINE_LOW. */
const ROCKS_MINE = CONFIG.tuning.ROCKS_MINE,
  ROCKS_MINE_MED = CONFIG.tuning.ROCKS_MINE_MED,
  ROCKS_MINE_LOW = CONFIG.tuning.ROCKS_MINE_LOW;

/** baserock_fn's bank, build, anim, minimap icon and tag per Prefab, with each fn's work and loot table. */
interface RockDefinition {
  bank: string;
  build: string;
  anim: 'full' | 'med' | 'low';
  minimapicon: string;
  tag?: string;
  workleft: number;
  loot: ChanceLootTable;
}

const ROCKS: Readonly<Record<RockPrefabId, RockDefinition>> = {
  rock1: {
    bank: 'rock',
    build: 'rock',
    anim: 'full',
    minimapicon: 'rock.png',
    workleft: ROCKS_MINE,
    loot: CONFIG.lootTables.rock1,
  },
  rock2: {
    bank: 'rock2',
    build: 'rock2',
    anim: 'full',
    minimapicon: 'rock_gold.png',
    workleft: ROCKS_MINE,
    loot: CONFIG.lootTables.rock2,
  },
  rock_flintless: {
    bank: 'rock_flintless',
    build: 'rock_flintless',
    anim: 'full',
    minimapicon: 'rock_flintless.png',
    workleft: ROCKS_MINE,
    loot: CONFIG.lootTables.rock_flintless,
  },
  rock_flintless_med: {
    bank: 'rock_flintless',
    build: 'rock_flintless',
    anim: 'med',
    minimapicon: 'rock_flintless.png',
    workleft: ROCKS_MINE_MED,
    loot: CONFIG.lootTables.rock_flintless_med,
  },
  rock_flintless_low: {
    bank: 'rock_flintless',
    build: 'rock_flintless',
    anim: 'low',
    minimapicon: 'rock_flintless.png',
    workleft: ROCKS_MINE_LOW,
    loot: CONFIG.lootTables.rock_flintless_low,
  },
  rock_moon_shell: {
    bank: 'moonrock_shell',
    build: 'moonrock_shell',
    anim: 'full',
    minimapicon: 'rock_moon.png',
    tag: 'meteor_protection',
    workleft: ROCKS_MINE,
    loot: CONFIG.lootTables.rock_moon_shell,
  },
  rock_moon: {
    bank: 'rock5',
    build: 'rock7',
    anim: 'full',
    minimapicon: 'rock_moon.png',
    workleft: ROCKS_MINE,
    loot: CONFIG.lootTables.rock_moon,
  },
};

// Every shared table the file declares, including the petrified tree sizes and the moon glass.
for (const [name, entries] of Object.entries(CONFIG.lootTables)) {
  SetSharedLootTable(name, entries);
}

export function isRockPrefab(value: string): value is RockPrefabId {
  return ROCK_PREFABS.some(known => known === value);
}

/** The archives a save scan warms for a rock prefab; the moon shell also drops its orb. */
export function rockArchives(prefab: RockPrefabId) {
  return [
    { animation: `${ROCKS[prefab].build}.zip`, build: `${ROCKS[prefab].build}.zip` },
    ...(prefab === 'rock_moon_shell' ? [{ animation: 'moonrock_seed.zip', build: 'moonrock_seed.zip' }] : []),
  ];
}

export interface RockWorld {
  scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab when the rock is mined out; the loot's display loads its art. */
  spawnGroundItem: SpawnGroundItem;
  /** SpawnPrefab for the shell's moonrock seed and the petrified trees' collapse FX. */
  spawnPrefab?: (prefab: string, position: THREE.Vector3) => PrefabInstance | undefined;
}

export type RockShellWorld = RockWorld;

/** rocks.lua baserock_fn: MakeObstaclePhysics is the definition's `physics`, the minimap icon its `minimapIcon`. */
export class RockInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { lootdropper: LootDropper; hauntable: Hauntable };
  /** inst.doNotRemoveOnWorkDone: OnWork drops the loot and leaves the entity to its workfinished listener. */
  doNotRemoveOnWorkDone = false;
  /** inst.showCloudFXwhenRemoved: the petrified trees spawn collapse_small. */
  showCloudFXwhenRemoved = false;
  scrapbook_anim?: string;
  scrapbook_bank?: string;
  scrapbook_build?: string;
  scrapbook_proxy?: string;
  scrapbook_deps?: readonly string[];
  readonly rockWorld: RockWorld;

  constructor(prefab: string, world: RockWorld, anim: string | readonly string[], tag?: string, multcolour = 0.5) {
    const [initial, ...queued] = typeof anim === 'string' ? [anim] : anim;
    super(prefab, new SpriteState({ name: initial!, billboard: true }));
    this.rockWorld = world;
    this.BindScheduler(world.scheduler);
    this.sprite.playOnce(initial!); // PlayAnimation(anim), never looping.
    this.scrapbook_anim = initial;
    for (const next of queued) {
      this.sprite.pushAnimation(next, false);
    }
    MakeSnowCoveredPristine(this);
    this.addTag('boulder');
    if (tag) {
      this.addTag(tag);
    }

    addComponent(this, 'lootdropper', LootDropper, (loot, position) =>
      world.spawnGroundItem(
        { ...GROUND_ITEM_DEFINITIONS[loot], itemId: loot, count: 1 },
        new THREE.Vector3(position.x, position.y, position.z),
      ),
    );
    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('MINE');
    workable.SetWorkLeft(ROCKS_MINE);
    workable.SetOnWorkCallback(OnWork);
    if (0 <= multcolour && multcolour < 1) {
      const colour = multcolour + Math.random() * (1 - multcolour);
      this.sprite.setColour([colour, colour, colour]);
    }
    // MakeHauntableWork: the work attempt is commented out in source, so a haunt only fails.
    MakeHauntableWork(this);
    // Constructor-only dependencies: inspectable's tag is its source constructor's, and nameoverride configures
    // behavior these classes do not have yet.
    this.addTag('inspectable');
    addComponent(this, 'inspectable', Inspectable);
    MakeSnowCovered(this);
    SetLunarHailBuildupAmountSmall(this);
  }
}

/** rocks.lua OnWork; worker.components.spooked is skipped because no worker has that component yet. */
function OnWork(inst: RockInstance, _worker: unknown, workleft: number): void {
  if (workleft <= 0) {
    // rock_break_fx.lua has no art: its local proxy only plays this sound.
    PlaySound('dontstarve/wilson/rock_break', inst.position);
    inst.components.lootdropper.DropLoot(inst.position);
    if (inst.showCloudFXwhenRemoved) {
      // Not ported: SpawnPrefab("collapse_small") at the rock; the collapse prefab is not registered in the project.
    }
    if (!inst.doNotRemoveOnWorkDone) {
      inst.remove();
    }
  } else {
    inst.sprite.playOnce(workleft < ROCKS_MINE / 3 ? 'low' : workleft < (ROCKS_MINE * 2) / 3 ? 'med' : 'full');
  }
}

/** rocks.lua rock_moon_shell: the shell outlives its work to break open around a celestial orb. */
export class RockMoonShellInstance extends RockInstance {
  private readonly world: RockShellWorld;
  /** DoTaskInTime(2, ErodeAway), once the shell breaks. */
  readonly erode: ErodeAway;

  constructor(world: RockShellWorld) {
    const { anim, tag } = ROCKS.rock_moon_shell;
    super('rock_moon_shell', world, anim, tag);
    this.world = world;
    this.components.lootdropper.SetChanceLootTable('rock_moon_shell');
    this.doNotRemoveOnWorkDone = true;
    this.erode = new ErodeAway(
      world.scheduler,
      amount => this.sprite.setErosion(amount),
      () => this.remove(),
      FRAMES,
    );
    this.onRemove(() => this.erode.dispose());
    this.ListenForEvent('workfinished', () => OnRockMoonCapsuleWorkFinished(this));
  }

  spawnSeed(): void {
    this.world.spawnPrefab?.(MOONROCKSEED_ID, this.position.clone());
  }
}

/** rocks.lua OnRockMoonCapsuleWorkFinished; moonrockseed has no OnSpawned yet. */
function OnRockMoonCapsuleWorkFinished(inst: RockMoonShellInstance): void {
  RemovePhysicsColliders(inst);
  inst.spawnSeed();
  inst.persists = false;
  inst.addTag('NOCLICK');
  inst.sprite.playOnce('break');
  inst.erode.start(2);
}

const rockAssets = (prefab: RockPrefabId) => {
  const { bank, build } = ROCKS[prefab];
  return {
    animationArchive: `${build}.zip`,
    buildArchives: [`${build}.zip`, 'snow.zip'],
    bank,
    hiddenLayers: ['snow'],
  };
};

/** The rock entries in the Prefab table rocks.lua returns, besides the moon glass rock and petrified trees below. */
export function rockPrefabs(
  world: RockShellWorld,
): Readonly<Record<RockPrefabId, PrefabEntityDefinition<RockInstance>>> {
  const prefabs = {} as Record<RockPrefabId, PrefabEntityDefinition<RockInstance>>;
  for (const prefab of ROCK_PREFABS) {
    const { anim, tag, workleft, minimapicon } = ROCKS[prefab];
    prefabs[prefab] = {
      fn: () => {
        if (prefab === 'rock_moon_shell') {
          return new RockMoonShellInstance(world);
        }
        const inst = new RockInstance(prefab, world, anim, tag);
        inst.components.lootdropper.SetChanceLootTable(prefab);
        inst.components.workable!.SetWorkLeft(workleft);
        inst.components.inspectable!.nameoverride = 'ROCK';
        return inst;
      },
      assets: rockAssets(prefab),
      // colour: [1,1,1] gives each instance its own tint in the batch, without changing the shared frames.
      assetOptions: { instancedAnimations: 'all', colour: [1, 1, 1] },
      physics: { make: MakeObstaclePhysics, radius: 1 },
      minimapIcon: minimapicon,
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    };
  }
  return prefabs;
}

export const rockRegistration = {
  create: rockPrefabs,
  families: { rocks: definePrefabIds(ROCK_PREFABS, true) },
};

export const PETRIFIED_TREE_PREFABS = [
  'rock_petrified_tree',
  'rock_petrified_tree_short',
  'rock_petrified_tree_med',
  'rock_petrified_tree_tall',
  'rock_petrified_tree_old',
] as const;
export type PetrifiedTreeId = (typeof PETRIFIED_TREE_PREFABS)[number];
export type PetrifiedTreeSize = 1 | 2 | 3 | 4;

/** rocks.lua setPetrifiedTreeSize: bank/build, loot table, work and capsule per saved size. */
const PETRIFIED_SIZES: Readonly<
  Record<PetrifiedTreeSize, { build: string; loot: keyof typeof CONFIG.lootTables; work: number; capsule: number }>
> = {
  1: {
    build: 'petrified_tree_short',
    loot: 'rock_petrified_tree_short',
    work: CONFIG.tuning.PETRIFIED_TREE_SMALL,
    capsule: 0.25,
  },
  2: {
    build: 'petrified_tree',
    loot: 'rock_petrified_tree',
    work: CONFIG.tuning.PETRIFIED_TREE_NORMAL,
    capsule: 0.65,
  },
  3: {
    build: 'petrified_tree_tall',
    loot: 'rock_petrified_tree_tall',
    work: CONFIG.tuning.PETRIFIED_TREE_TALL,
    capsule: 1,
  },
  4: {
    build: 'petrified_tree_old',
    loot: 'rock_petrified_tree_old',
    work: CONFIG.tuning.PETRIFIED_TREE_OLD,
    capsule: 0.25,
  },
};

/** rocks.lua setPetrifiedTreeSize: the saved size selects art, loot, work and collider. */
function setPetrifiedTreeSize(inst: PetrifiedTreeInstance): void {
  const size = PETRIFIED_SIZES[inst.treeSize];
  inst.AnimState.SetBuild(`${size.build}.zip`);
  inst.AnimState.SetBank(size.build);
  inst.components.lootdropper.SetChanceLootTable(size.loot);
  inst.components.workable!.SetWorkLeft(size.work);
  inst.physics.SetCapsule(size.capsule, 2);
}

/** rocks.lua rock_petrified_tree_common: the petrified tree saves its size and resets the work on load. */
export class PetrifiedTreeInstance extends RockInstance {
  treeSize!: PetrifiedTreeSize;

  constructor(world: RockWorld, size?: PetrifiedTreeSize) {
    super('rock_petrified_tree', world, ['petrify_in', 'full'], 'shelter');
    this.showCloudFXwhenRemoved = true;
    if (size === undefined) {
      this.scrapbook_anim = 'full';
      this.scrapbook_bank = 'petrified_tree_tall';
      this.scrapbook_build = 'petrified_tree_tall';
      const rand = Math.random();
      size = rand > 0.9 ? 4 : rand > 0.6 ? 1 : rand < 0.3 ? 2 : 3;
    } else {
      this.scrapbook_proxy = 'rock_petrified_tree';
    }
    this.treeSize = size;
    setPetrifiedTreeSize(this);
    this.components.inspectable!.nameoverride = 'PETRIFIED_TREE';
    this.OnSave = (_inst, data) => {
      data.treeSize = this.treeSize;
    };
    // The source notes that this resets workleft too.
    this.OnLoad = (_inst, data) => {
      const size = data?.treeSize;
      if (size === 1 || size === 2 || size === 3 || size === 4) {
        this.treeSize = size;
        setPetrifiedTreeSize(this);
      }
    };
  }
}

/** The petrified tree entries in the Prefab table rocks.lua returns. */
export function petrifiedTreePrefabs(
  world: RockWorld,
): Readonly<Record<PetrifiedTreeId, PrefabEntityDefinition<PetrifiedTreeInstance>>> {
  const fixedSize: Readonly<Record<PetrifiedTreeId, PetrifiedTreeSize | undefined>> = {
    rock_petrified_tree: undefined,
    rock_petrified_tree_short: 1,
    rock_petrified_tree_med: 2,
    rock_petrified_tree_tall: 3,
    rock_petrified_tree_old: 4,
  };
  const prefabs = {} as Record<PetrifiedTreeId, PrefabEntityDefinition<PetrifiedTreeInstance>>;
  for (const prefab of PETRIFIED_TREE_PREFABS) {
    prefabs[prefab] = {
      fn: () => new PetrifiedTreeInstance(world, fixedSize[prefab]),
      assets: {
        animationArchive: 'petrified_tree.zip',
        buildArchives: [
          'petrified_tree.zip',
          'petrified_tree_tall.zip',
          'petrified_tree_short.zip',
          'petrified_tree_old.zip',
          'snow.zip',
        ],
        bank: 'petrified_tree',
        hiddenLayers: ['snow'],
      },
      assetOptions: { instancedAnimations: 'all', colour: [1, 1, 1] },
      physics: { make: MakeObstaclePhysics, radius: 1 },
      minimapIcon: 'petrified_tree.png',
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    };
  }
  return prefabs;
}

export const petrifiedTreeRegistration = {
  create: petrifiedTreePrefabs,
  families: { petrifiedTrees: definePrefabIds(PETRIFIED_TREE_PREFABS, true) },
};

/** The archives a save scan warms for a petrified tree; the saved size selects the drawn build. */
export function petrifiedTreeArchives(records: readonly { readonly components?: { readonly treeSize?: number } }[]) {
  const sizes = new Set(
    records
      .flatMap(record => record.components?.treeSize ?? [])
      .filter((size): size is PetrifiedTreeSize => size === 1 || size === 2 || size === 3 || size === 4),
  );
  return [...sizes].map(size => ({ animation: 'petrified_tree.zip', build: `${PETRIFIED_SIZES[size].build}.zip` }));
}

export const MOONGLASS_ROCK_ID = 'moonglass_rock' as const;
/** rocks.lua set_moonglass_type: math.random(4) picks the bank and build, and OnSave keeps the pick. */
const MOONGLASS_ROCK_TYPES = [1, 2, 3, 4] as const;
export type MoonglassRockType = (typeof MOONGLASS_ROCK_TYPES)[number];

const moonglassRockBank = (type: MoonglassRockType): string =>
  type === 1 ? 'moonglass_rock' : `moonglass_rock${type}`;
/** rocks.lua moonglass assets: the four rock types' ANIM archives, each its own bank and build. */
const MOONGLASS_ANIMATION_ARCHIVES = MOONGLASS_ROCK_TYPES.map(type => `${moonglassRockBank(type)}.zip`);

/** The saved rocks' banks, so a scan of the save warms their decoders; an unsaved type is only rolled at spawn. */
export function moonglassRockArchives(
  records: readonly { readonly components?: { readonly rock_type?: MoonglassRockType } }[],
) {
  const types = new Set(records.flatMap(record => record.components?.rock_type ?? []));
  return [...types].map(type => ({
    animation: `${moonglassRockBank(type)}.zip`,
    build: `${moonglassRockBank(type)}.zip`,
  }));
}

export type MoonglassRockWorld = RockWorld;

/** rocks.lua rock_moon_glass: multcolour 1.0 leaves the rock untinted. No skin, and SetPrefabName keeps its own name. */
export class MoonglassRockInstance extends RockInstance {
  rock_type!: MoonglassRockType;

  constructor(world: MoonglassRockWorld, art: SpriteResources['archives']) {
    super(MOONGLASS_ROCK_ID, world, 'full', 'moonglass', 1);
    this.AnimState.DeclareAnimationAssets(MOONGLASS_ANIMATION_ARCHIVES, art);
    this.components.lootdropper.SetChanceLootTable('rock_moon_glass');
    set_moonglass_type(this, MOONGLASS_ROCK_TYPES[Math.floor(Math.random() * MOONGLASS_ROCK_TYPES.length)]);
    this.OnSave = (_inst, data) => {
      data.rock_type = this.rock_type;
    };
    this.OnLoad = (_inst, data) => {
      if (data.rock_type) {
        set_moonglass_type(this, data.rock_type);
      }
    };
  }
}

function set_moonglass_type(inst: MoonglassRockInstance, new_type: MoonglassRockType): void {
  inst.rock_type = new_type;
  const anim_name = moonglassRockBank(new_type);
  inst.AnimState.SetBuild(`${anim_name}.zip`);
  inst.AnimState.SetBank(anim_name);
}

/** The moon glass rock's entry in the Prefab table rocks.lua returns; the other rocks are rockPrefabs above. */
export function moonglassRockPrefabs(
  world: MoonglassRockWorld,
): Readonly<Record<typeof MOONGLASS_ROCK_ID, PrefabEntityDefinition<MoonglassRockInstance>>> {
  return {
    [MOONGLASS_ROCK_ID]: {
      fn: (_position, sprites) => new MoonglassRockInstance(world, sprites.archives),
      // baserock_fn's moonglass_rock bank and build; set_moonglass_type's SetBank / SetBuild picks the drawn one.
      assets: {
        animationArchive: 'moonglass_rock.zip',
        buildArchives: ['moonglass_rock.zip', 'snow.zip'],
        bank: 'moonglass_rock',
        hiddenLayers: ['snow'],
      },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
      physics: { make: MakeObstaclePhysics, radius: 1 },
      minimapIcon: 'rock_moonglass.png',
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
  };
}

export const moonglassRockRegistration = {
  create: moonglassRockPrefabs,
  families: { moonglassRocks: definePrefabIds([MOONGLASS_ROCK_ID], true) },
};
