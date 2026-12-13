import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import type { World } from 'cannon-es';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { Pickable } from './components/pickable';
import { Workable, type Worker } from '../../componets/src/workable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Inspectable } from '../../componets/src/inspectable';
import { Hauntable, HAUNT_COOLDOWN_MEDIUM } from '../../componets/src/hauntable';
import { BurnableBinding } from './treeFire';
import { DefaultExtinguishFn, MakeNoGrowInWinter, MakeObstaclePhysics } from './standardcomponents';
import { groundLootSpawner } from './groundPrefab';
import type { EntityPersistData } from './saveRecord';
import type { PlantPrefabWorld } from './worldContext';
import type { Burnable } from '../../componets/src/burnable';
import type { Propagator } from '../../componets/src/propagator';
import catalog from './groundItems.json' with { type: 'json' };

// Ported from the `pnpm extract:lua --scaffold prefabs/cave_banana_tree.lua` scaffold.

export const CAVE_BANANA_TREE_ID = 'cave_banana_tree' as const;
export const CAVE_BANANA_STUMP_ID = 'cave_banana_stump' as const;
export const CAVE_BANANA_BURNT_ID = 'cave_banana_burnt' as const;
export const CAVE_BANANA_TREE_IDS = [CAVE_BANANA_TREE_ID, CAVE_BANANA_BURNT_ID, CAVE_BANANA_STUMP_ID] as const;
type CaveBananaTreeId = (typeof CAVE_BANANA_TREE_IDS)[number];

/** Asset("ANIM", "anim/cave_banana_tree.zip"): bank and build of all three prefabs. */
export const CAVE_BANANA_TREE_ARCHIVE = 'cave_banana_tree.zip';
const BANK = 'cave_banana_tree';
/** tuning.lua CAVE_BANANA_GROW_TIME: 4 * total_day_time. */
export const CAVE_BANANA_GROW_TIME = 4 * 480;
const FRAMES = 1 / 30;

/** SpawnPrefab of the stump or burnt tree that replaces the tree, in its world. */
export interface CaveBananaTreeWorld extends PlantPrefabWorld {
  readonly physics?: World;
  spawnPrefab(
    prefab: typeof CAVE_BANANA_STUMP_ID | typeof CAVE_BANANA_BURNT_ID,
    position: ReadonlyVector3,
  ): PrefabInstance | undefined;
}

/** cave_banana_tree.lua tree_fn's inst. */
export class CaveBananaTreeInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    workable: Workable<CaveBananaTreeInstance>;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    burnable: Burnable;
    propagator: Propagator;
  };
  declare SoundEmitter: ReturnType<PrefabInstance['AddSoundEmitter']>;
  world!: CaveBananaTreeWorld;
}

/** cave_banana_tree.lua stump_fn's inst. */
export class CaveBananaStumpInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    inspectable: Inspectable;
    workable: Workable<CaveBananaStumpInstance>;
    burnable: Burnable;
    propagator: Propagator;
  };
  declare SoundEmitter: ReturnType<PrefabInstance['AddSoundEmitter']>;
  world!: CaveBananaTreeWorld;
  /** inst:SetPrefabNameOverride("cave_banana_tree"). */
  nameoverride?: string;
}

/** cave_banana_tree.lua burnt_fn's inst. */
export class CaveBananaBurntInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<CaveBananaBurntInstance>;
    hauntable: Hauntable;
  };
  declare SoundEmitter: ReturnType<PrefabInstance['AddSoundEmitter']>;
  world!: CaveBananaTreeWorld;
  /** inst:SetPrefabNameOverride("cave_banana_tree"). */
  nameoverride?: string;
  /** Set by tree_burnt and burnt_onload: the tree had no banana when it burnt. */
  no_banana?: boolean;
}

/** Lua 27-31: `local function onregenfn`. */
function onregenfn(inst: CaveBananaTreeInstance): void {
  // Lua 28
  inst.AnimState.PlayAnimation('grow');
  // Lua 29
  inst.AnimState.PushAnimation('idle_loop', true);
  // Lua 30
  inst.AnimState.Show('BANANA');
}

/** Lua 33-37: `local function makefullfn`. */
function makefullfn(inst: CaveBananaTreeInstance): void {
  // Lua 34
  inst.AnimState.PlayAnimation('grow');
  // Lua 35
  inst.AnimState.PlayAnimation('idle_loop', true);
  // Lua 36
  inst.AnimState.Show('BANANA');
}

/** Lua 39-44: `local function onpickedfn`. */
function onpickedfn(inst: CaveBananaTreeInstance): void {
  // Lua 40
  inst.SoundEmitter.PlaySound('dontstarve/wilson/pickup_reeds');
  // Lua 41
  inst.AnimState.PlayAnimation('pick');
  // Lua 42
  inst.AnimState.PushAnimation('idle_loop');
  // Lua 43
  inst.AnimState.Hide('BANANA');
}

/** Lua 46-49: `local function makeemptyfn`. */
function makeemptyfn(inst: CaveBananaTreeInstance): void {
  // Lua 47
  inst.AnimState.PlayAnimation('idle_loop');
  // Lua 48
  inst.AnimState.Hide('BANANA');
}

/** Lua 51-54: `local function setupstump`. */
function setupstump(inst: CaveBananaTreeInstance): void {
  // Lua 52
  inst.world.spawnPrefab(CAVE_BANANA_STUMP_ID, inst.position);
  // Lua 53
  inst.remove();
}

/** Lua 56-74: `local function tree_chopped`. */
function tree_chopped(inst: CaveBananaTreeInstance, worker?: Worker): void {
  if (
    // Lua 57
    !(worker !== undefined && worker.hasTag?.('playerghost'))
  ) {
    // Lua 58
    inst.SoundEmitter.PlaySound('dontstarve/wilson/use_axe_tree');
  }

  // Lua 61
  inst.SoundEmitter.PlaySound('dontstarve/forest/treefall');

  // Lua 63
  inst.components.lootdropper.SpawnLootPrefab('log');
  // Lua 64
  inst.components.lootdropper.SpawnLootPrefab('twigs');
  // Lua 65
  inst.components.lootdropper.SpawnLootPrefab('twigs');
  // Lua 66
  inst.AnimState.Hide('BANANA');
  if (
    // Lua 67
    inst.components.pickable !== undefined &&
    inst.components.pickable.canBePicked
  ) {
    // Lua 68
    inst.components.lootdropper.SpawnLootPrefab('cave_banana');
  }
  // Lua 70
  inst.components.pickable.canInteractWith = false;
  // Lua 71
  inst.components.workable.SetWorkable(false);
  // Lua 72-73: PlayAnimation("fall") and ListenForEvent("animover", setupstump). playOnce completes at once when the
  // tree is not drawn, so the stump replaces it without waiting for the display; a removed tree gets no animover.
  inst.sprite.playOnce('fall', () => {
    if (!inst.isRemoved) {
      setupstump(inst);
    }
  });
}

/** Lua 76-82: `local function tree_chop`. */
function tree_chop(inst: CaveBananaTreeInstance, worker?: Worker): void {
  // Lua 77
  inst.AnimState.PlayAnimation('chop');
  // Lua 78
  inst.AnimState.PushAnimation('idle_loop', true);
  if (
    // Lua 79
    !(worker !== undefined && worker.hasTag?.('playerghost'))
  ) {
    // Lua 80
    inst.SoundEmitter.PlaySound('dontstarve/wilson/use_axe_tree');
  }
}

/** Lua 84-88: `local function tree_startburn`. */
function tree_startburn(inst: CaveBananaTreeInstance): void {
  if (
    // Lua 85
    inst.components.pickable !== undefined
  ) {
    // Lua 86
    inst.components.pickable.canInteractWith = false;
  }
}

/** Lua 90-98: `local function tree_burnt`. */
function tree_burnt(inst: CaveBananaTreeInstance): void {
  // Lua 91-92
  const burnt_tree = inst.world.spawnPrefab(CAVE_BANANA_BURNT_ID, inst.position);
  if (burnt_tree instanceof CaveBananaBurntInstance) {
    // Lua 93
    burnt_tree.no_banana = inst.components.pickable === undefined || !inst.components.pickable.canBePicked;
    if (
      // Lua 94
      burnt_tree.no_banana
    ) {
      // Lua 95
      burnt_tree.AnimState.Hide('BANANA');
    }
  }
  // Lua 97
  inst.remove();
}

/** Lua 100-105: `local function tree_onsave`. */
function tree_onsave(inst: CaveBananaTreeInstance, data: EntityPersistData): void {
  if (
    // Lua 101
    inst.components.burnable !== undefined &&
    inst.components.burnable.IsBurning()
  ) {
    // Lua 102
    data.burnt = true;
    // Lua 103: the record keeps no_banana only when true; a false one loads the same.
    if (inst.components.pickable === undefined || !inst.components.pickable.canBePicked) {
      data.no_banana = true;
    }
  }
}

/** Lua 107-116: `local function tree_onload`. */
function tree_onload(inst: CaveBananaTreeInstance, data: EntityPersistData | undefined): void {
  if (
    // Lua 108
    data !== undefined
  ) {
    if (
      // Lua 109
      data.burnt
    ) {
      if (
        // Lua 110
        data.no_banana &&
        inst.components.pickable !== undefined
      ) {
        // Lua 111
        inst.components.pickable.canBePicked = false;
      }
      // Lua 113
      tree_burnt(inst);
    }
  }
}

/** Lua 118-177: `local function tree_fn`. */
function tree_fn(world: CaveBananaTreeWorld): CaveBananaTreeInstance {
  // Lua 119-125, 134-136: the entity with its sound emitter and the looping idle_loop of the cave_banana_tree bank and
  // build. Lua 127 (MakeObstaclePhysics) and 129 (the minimap icon) are declared on the prefab definition.
  const inst = new CaveBananaTreeInstance(CAVE_BANANA_TREE_ID, new SpriteState({ name: 'idle_loop', billboard: true }));
  inst.world = world;
  inst.AddSoundEmitter();
  inst.BindScheduler(world.scheduler);

  // Lua 131
  inst.addTag('plant');
  // Lua 132
  inst.addTag('high_dolongaction');

  // Lua 144
  inst.sprite.setFrameAt(Math.random());

  // Lua 146-152: pickable with its picksound, SetUp and the four callbacks.
  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    undefined,
    undefined,
    1,
    () => onpickedfn(inst),
    () => onregenfn(inst),
    undefined,
    { scheduler: world.scheduler, onEmpty: () => makeemptyfn(inst) },
  );
  pickable.picksound = 'dontstarve/wilson/pickup_reeds';
  pickable.SetUp('cave_banana', CAVE_BANANA_GROW_TIME);
  pickable.makefullfn = () => makefullfn(inst);

  // Lua 154
  const workable = addComponent(inst, 'workable', Workable<CaveBananaTreeInstance>);
  // Lua 155
  workable.SetWorkAction('CHOP');
  // Lua 156
  workable.SetWorkLeft(3);
  // Lua 157
  workable.SetOnFinishCallback(tree_chopped);
  // Lua 158
  workable.SetOnWorkCallback(tree_chop);

  // Lua 160
  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  // Lua 161
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 164-165, 169-170: MakeMediumBurnable and MakeSmallPropagator, then SetOnIgniteFn(tree_startburn) and
  // SetOnBurntFn(tree_burnt).
  const burn = new BurnableBinding(
    inst,
    {
      propagator: 'small',
      burnTime: 20,
      fxLevel: 3,
      onIgnite: () => tree_startburn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => tree_burnt(inst),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());
  // Lua 166
  MakeNoGrowInWinter(inst, world.getWatchWorldContent);

  // Not ported (Lua 171): regrowthmanager is not ported.
  // AddToRegrowthManager(inst)

  // Lua 173
  inst.OnSave = tree_onsave;
  // Lua 174
  inst.OnLoad = tree_onload;

  // Lua 176
  return inst;
}

/** Lua 179-182: `local function stump_startburn`, a blank fn: unlike DefaultBurnFn it keeps the stump saved. */
function stump_startburn(_inst: CaveBananaStumpInstance): void {}

/** Lua 184-187: `local function stump_burnt`. */
function stump_burnt(inst: CaveBananaStumpInstance): void {
  // Lua 185
  inst.world.spawnGroundItem({ ...catalog.items.ash, itemId: 'ash', count: 1 }, inst.position);
  // Lua 186
  inst.remove();
}

/** Lua 189-192: `local function stump_dug`. */
function stump_dug(inst: CaveBananaStumpInstance): void {
  // Lua 190
  inst.components.lootdropper.SpawnLootPrefab('log');
  // Lua 191
  inst.remove();
}

/** Lua 194-196: `local function stump_onsave`. */
function stump_onsave(inst: CaveBananaStumpInstance, data: EntityPersistData): void {
  // Lua 195
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    data.burnt = true;
  }
}

/** Lua 198-203: `local function stump_onload`. */
function stump_onload(inst: CaveBananaStumpInstance, data: EntityPersistData | undefined): void {
  if (
    // Lua 199
    data !== undefined &&
    data.burnt
  ) {
    // Lua 200
    stump_burnt(inst);
    // Not ported (Lua 201): lunarhailbuildup is not ported on the stump, so there is no buildup to remove.
    // RemoveLunarHailBuildup(inst)
  }
}

/** Lua 205-248: `local function stump_fn`. */
function stump_fn(world: CaveBananaTreeWorld): CaveBananaStumpInstance {
  // Lua 206-212, 219-221: the entity with its sound emitter and idle_stump, played once and held. Lua 214 (the minimap
  // icon) is declared on the prefab definition.
  const inst = new CaveBananaStumpInstance(
    CAVE_BANANA_STUMP_ID,
    new SpriteState({ name: 'idle_stump', held: true, billboard: true }),
  );
  inst.world = world;
  inst.AddSoundEmitter();
  inst.BindScheduler(world.scheduler);

  // Lua 216
  inst.addTag('plant');
  // Lua 217
  inst.addTag('stump');

  // Lua 223
  inst.nameoverride = CAVE_BANANA_TREE_ID;

  // Lua 231
  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  // Lua 232
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 234
  const workable = addComponent(inst, 'workable', Workable<CaveBananaStumpInstance>);
  // Lua 235
  workable.SetWorkAction('DIG');
  // Lua 236
  workable.SetWorkLeft(1);
  // Lua 237
  workable.SetOnWorkCallback(stump_dug);

  // Lua 239-242: MakeSmallBurnable and MakeSmallPropagator, then SetOnIgniteFn(stump_startburn) and
  // SetOnBurntFn(stump_burnt).
  const burn = new BurnableBinding(
    inst,
    {
      propagator: 'small',
      burnTime: 10,
      fxLevel: 2,
      onIgnite: () => stump_startburn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => stump_burnt(inst),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());

  // Lua 244
  inst.OnSave = stump_onsave;
  // Lua 245
  inst.OnLoad = stump_onload;

  // Lua 247
  return inst;
}

/** Lua 250-257: `local function burnt_chopped`. */
function burnt_chopped(inst: CaveBananaBurntInstance): void {
  // Lua 251
  inst.components.workable.SetWorkable(false);
  // Lua 252
  inst.SoundEmitter.PlaySound('dontstarve/forest/treeCrumble');
  // Lua 253
  inst.AnimState.PlayAnimation('chop_burnt');
  // Lua 254
  inst.components.lootdropper.SpawnLootPrefab('charcoal');
  // Lua 255
  inst.persists = false;
  // Lua 256
  inst.DoTaskInTime(50 * FRAMES, inst => inst.remove());
}

/** Lua 259-261: `local function burnt_onsave`. */
function burnt_onsave(inst: CaveBananaBurntInstance, data: EntityPersistData): void {
  // Lua 260
  if (inst.no_banana) {
    data.no_banana = true;
  }
}

/** Lua 263-268: `local function burnt_onload`. */
function burnt_onload(inst: CaveBananaBurntInstance, data: EntityPersistData | undefined): void {
  if (
    // Lua 264
    data !== undefined &&
    data.no_banana
  ) {
    // Lua 265
    inst.no_banana = data.no_banana;
    // Lua 266
    inst.AnimState.Hide('BANANA');
  }
}

/** Lua 270-311: `local function burnt_fn`. */
function burnt_fn(world: CaveBananaTreeWorld): CaveBananaBurntInstance {
  // Lua 271-277, 285-287: the entity with its sound emitter and burnt, played once and held. Lua 279
  // (MakeObstaclePhysics) and 281 (the minimap icon) are declared on the prefab definition.
  const inst = new CaveBananaBurntInstance(
    CAVE_BANANA_BURNT_ID,
    new SpriteState({ name: 'burnt', held: true, billboard: true }),
  );
  inst.world = world;
  inst.AddSoundEmitter();
  inst.BindScheduler(world.scheduler);

  // Lua 283
  inst.addTag('plant');

  // Lua 289
  inst.nameoverride = CAVE_BANANA_TREE_ID;

  // Lua 297
  addComponent(inst, 'inspectable', Inspectable);
  // Lua 298
  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));

  // Lua 300
  const workable = addComponent(inst, 'workable', Workable<CaveBananaBurntInstance>);
  // Lua 301
  workable.SetWorkAction('CHOP');
  // Lua 302
  workable.SetWorkLeft(1);
  // Lua 303
  workable.SetOnFinishCallback(burnt_chopped);

  // Lua 305: MakeHauntableWorkAndIgnite. Its work and ignite branches are commented out in the Lua (HAUNTFIX), so the
  // haunt keeps the cooldown and returns false.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(HAUNT_COOLDOWN_MEDIUM);
  hauntable.SetOnHauntFn(() => false);

  // Lua 307
  inst.OnSave = burnt_onsave;
  // Lua 308
  inst.OnLoad = burnt_onload;

  // Lua 310
  return inst;
}

/** cave_banana_tree.lua: Prefab("cave_banana_tree"), Prefab("cave_banana_burnt") and Prefab("cave_banana_stump"). */
export function caveBananaTreePrefabs(world: CaveBananaTreeWorld): {
  readonly [CAVE_BANANA_TREE_ID]: PrefabEntityDefinition<CaveBananaTreeInstance>;
  readonly [CAVE_BANANA_BURNT_ID]: PrefabEntityDefinition<CaveBananaBurntInstance>;
  readonly [CAVE_BANANA_STUMP_ID]: PrefabEntityDefinition<CaveBananaStumpInstance>;
} {
  const assets = { animationArchive: CAVE_BANANA_TREE_ARCHIVE, buildArchives: [CAVE_BANANA_TREE_ARCHIVE], bank: BANK };
  // The idle loop is instanced, each tree keeping its own frame; the BANANA layer is hidden per tree.
  const assetOptions = { instancedAnimations: 'all', staticBillboard: true } as const;
  // MakeObstaclePhysics(inst, .25) on the tree and the burnt tree; the stump has no physics.
  const physics = { make: MakeObstaclePhysics, radius: 0.25 };
  return {
    [CAVE_BANANA_TREE_ID]: {
      fn: () => tree_fn(world),
      assets,
      assetOptions,
      physics,
      minimapIcon: 'cave_banana_tree.png',
    },
    [CAVE_BANANA_BURNT_ID]: {
      fn: () => burnt_fn(world),
      assets,
      assetOptions,
      physics,
      minimapIcon: 'cave_banana_tree_burnt.png',
    },
    [CAVE_BANANA_STUMP_ID]: {
      fn: () => stump_fn(world),
      assets,
      assetOptions,
      minimapIcon: 'cave_banana_tree_stump.png',
    },
  };
}

export const caveBananaTreeRegistration = {
  create: caveBananaTreePrefabs,
  families: { caveBananaTrees: definePrefabIds(CAVE_BANANA_TREE_IDS satisfies readonly CaveBananaTreeId[], true) },
};
