import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { GetTime, type GetWatchWorldContent } from '@dontstarve-web/signals';
import { definePrefabIds } from './prefabRegistration';
import { Workable } from '../../componets/src/workable';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { Growable } from '../../componets/src/growable';
import { SimpleMagicGrower } from '../../componets/src/simplemagicgrower';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Waxable } from '../../componets/src/oceantreeSignatures';
import { Timer } from '../../componets/src/timer';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import type { Worker } from '../../componets/src/workable';
import { addComponent, removeComponent } from './components';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { LEIF_CONFIG } from './generated/leif.schema';
import type { LeifId, LeifInstance } from './leif';
import { PINECONE_SAPLING_CONFIG } from './generated/pinecone_sapling.schema';
import { PlaySound, type SoundEventPath, type SoundHandle } from './sound';
import {
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemoveLunarHailBuildup,
  RemovePhysicsColliders,
  SetLunarHailBuildupAmountLarge,
  SetLunarHailBuildupAmountMedium,
  SetLunarHailBuildupAmountSmall,
  WORLD_SCALE,
} from './standardcomponents';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { BurnableBinding, TREE_BURN_TIME, type FireFxHost } from './treeFire';
import type { WorldEventEmitter } from './worldContext';
import { TheSim } from './TheSim';

export const EVERGREEN_ID = 'evergreen' as const;
export const EVERGREEN_SPARSE_ID = 'evergreen_sparse' as const;
const EVERGREEN_IDS = [EVERGREEN_ID, EVERGREEN_SPARSE_ID] as const;
type EvergreenId = (typeof EVERGREEN_IDS)[number];
const EVERGREEN_VARIANTS = {
  [EVERGREEN_ID]: {
    spawnIds: [EVERGREEN_ID, 'evergreen_short', 'evergreen_normal', 'evergreen_tall'],
    buildArchive: 'evergreen_new.zip',
    minimapIcon: 'evergreen.png',
    loot: [['log'], ['log', 'pinecone'], ['log', 'log', 'log', 'pinecone', 'pinecone'], ['pinecone']],
    dropPinecones: true,
    leif: 'leif',
    minimumTint: 1,
  },
  [EVERGREEN_SPARSE_ID]: {
    spawnIds: [EVERGREEN_SPARSE_ID, 'evergreen_sparse_short', 'evergreen_sparse_normal', 'evergreen_sparse_tall'],
    buildArchive: 'evergreen_new_2.zip',
    minimapIcon: 'evergreen_lumpy.png',
    loot: [['log'], ['log', 'log'], ['log', 'log', 'log'], []],
    dropPinecones: false,
    leif: 'leif_sparse',
    minimumTint: 0.5,
  },
} as const;
/** GROWTH stages' leifscale; an old tree has none and becomes no leif. */
const LEIF_SCALE = [0.7, 1, 1.25] as const;
type EvergreenVariant = (typeof EVERGREEN_VARIANTS)[EvergreenId];
export const EVERGREEN_SPAWN_IDS = [
  ...EVERGREEN_VARIANTS[EVERGREEN_ID].spawnIds,
  ...EVERGREEN_VARIANTS[EVERGREEN_SPARSE_ID].spawnIds,
] as const;
export type EvergreenSpawnId = (typeof EVERGREEN_SPAWN_IDS)[number];
export const EVERGREEN_STAGES = ['short', 'normal', 'tall', 'old'] as const;
export const EVERGREEN_CHOPS = [5, 10, 15, 1] as const;
/** tuning.lua EVERGREEN_GROW_TIME, using day_time = 300 seconds. */
export const EVERGREEN_GROW_TIME = [
  { base: 450, random: 150 },
  { base: 1500, random: 600 },
  { base: 1500, random: 600 },
  { base: 300, random: 150 },
] as const;
const EVERGREEN_ANIM = ['evergreen_short_normal.zip', 'evergreen_tall_old.zip'] as const;
const DEAD_DECAY_TIME = 30 * TOTAL_DAY_TIME;

export function evergreenArchives(prefab: EvergreenId) {
  const { buildArchive: build } = EVERGREEN_VARIANTS[prefab];
  return [...EVERGREEN_ANIM.map(animation => ({ animation, build })), 'pine_needles.zip', 'snow.zip'];
}

// evergreens.lua OnBurnt: GetBuild(inst).drop_pinecones adds a 10% pinecone to the burnt tree's loot.
SetSharedLootTable('evergreen_burnt', [['pinecone', 0.1]]);

export interface EvergreenSaveState {
  stump?: true;
  burnt?: true;
  burntcone?: true;
}

export interface EvergreenWorld {
  readonly fire: FireFxHost;
  readonly camera: THREE.Camera;
  /** DefaultBurntFn: one ash at the burnt inst's position. */
  readonly worldEvents: WorldEventEmitter;
  /** SpawnPrefab for the needles a chop throws off, and the leif a tree becomes. */
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
  getWatchWorldContent?: GetWatchWorldContent;
  dropLoot(items: readonly { itemId: string; count: number }[], position: ReadonlyVector3): void;
}

/** evergreens.lua's normal and sparse builds share growth and work independently of loaded art. */
export class EvergreenInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    growable: Growable;
    simplemagicgrower?: SimpleMagicGrower;
    lootdropper: LootDropper;
    lunarhailbuildup?: LunarHailBuildup;
    timer: Timer;
    waxable: Waxable;
  };
  readonly world: EvergreenWorld;
  readonly random: () => number;
  readonly variant: EvergreenVariant;
  readonly sounds = new Set<SoundHandle>();
  /** MakeLargeBurnable/MakeMediumPropagator (or the stump's small pair) while the tree is awake. */
  fire?: BurnableBinding;
  burntcone = false;
  pineconetask?: EntityTask;
  /** What TransformIntoLeif and spawn_leif keep on the tree. */
  noleif?: boolean;
  leifscale?: number;
  chopper?: PrefabInstance;
  declare growfromseed: () => void;

  constructor(
    world: EvergreenWorld,
    position: ReadonlyVector3,
    stage: number,
    random: () => number,
    id: EvergreenId = EVERGREEN_ID,
  ) {
    super(id, new SpriteState({ name: 'sway1_loop_short', billboard: true }));
    this.world = world;
    this.random = random;
    this.variant = EVERGREEN_VARIANTS[id];
    this.setActive(false);
    this.setPosition(position.x, 0, position.z);
    this.deploySmartRadius = dstUnitsToWorld(1);
    this.minimap.SetPriority(-1);
    for (const tag of ['plant', 'tree', 'evergreens', id, 'petrifiable']) {
      this.addTag(tag);
    }
    const { minimumTint } = this.variant;
    if (minimumTint < 1) {
      const tint = minimumTint + random() * (1 - minimumTint);
      this.sprite.setColour([tint, tint, tint]);
    }
    // MakeSnowCoveredPristine: the build's own `snow` symbol is replaced from snow.zip; the display shows it while the
    // world is snow covered.
    MakeSnowCoveredPristine(this);
    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('CHOP');
    workable.SetOnWorkCallback(chop_tree);
    workable.SetOnFinishCallback(chop_down_tree);
    addComponent(this, 'lootdropper', LootDropper, prefab => {
      world.dropLoot([{ itemId: prefab, count: 1 }], this.position);
      return undefined;
    });
    const growable = addComponent(this, 'growable', Growable, world.getWatchWorldContent);
    growable.stages = EVERGREEN_GROW_TIME.map(time => ({
      time: () => time.base + (random() * 2 - 1) * time.random,
      fn: () => setStage(this),
      growfn: () => grow(this),
    }));
    growable.loopstages = true;
    growable.springgrowth = true;
    growable.magicgrowable = true;
    addComponent(this, 'simplemagicgrower', SimpleMagicGrower, growable).SetLastStage(growable.stages.length - 1);
    addComponent(this, 'timer', Timer, ['decay']);
    this.ListenForEvent('timerdone', (_inst, data) => {
      if (data.name === 'decay') {
        this.remove();
      }
    });
    this.OnSave = (_inst, data) => onsave(this, data);
    this.OnLoad = (_inst, data) => onload(this, data);
    this.OnEntitySleep = OnEntitySleep;
    this.OnEntityWake = OnEntityWake;
    this.growfromseed = () => handler_growfromseed(this);
    this.onRemove(() => {
      unbindFire(this);
      for (const sound of this.sounds) {
        sound.stop();
      }
      this.sounds.clear();
    });
    growable.SetStage(stage);
    growable.StartGrowing();
    // MakeSnowCovered comes after SetStage in evergreens.lua, so a new tree keeps the lunar hail buildup's medium
    // amounts until its next Set*; a loaded one gets its stage's from growable's OnLoad.
    MakeSnowCovered(this);
    addComponent(this, 'waxable', Waxable, { hasWaxFn: true, needsSpray: true });
  }
}

/** SetShort / SetNormal / SetTall's SetLunarHailBuildupAmount*; SetOld keeps the previous stage's amounts. */
const SET_LUNARHAIL_BUILDUP_AMOUNT = [
  SetLunarHailBuildupAmountSmall,
  SetLunarHailBuildupAmountMedium,
  SetLunarHailBuildupAmountLarge,
] as const;

const stageOf = (inst: EvergreenInstance) => inst.components.growable.GetStage() - 1;
// evergreens.lua old_anims: burnt/chop_burnt reuse the tall clips.
const burntStage = (inst: EvergreenInstance) => EVERGREEN_STAGES[Math.min(stageOf(inst), 2)];
const rest = (inst: EvergreenInstance) =>
  inst.hasTag('stump')
    ? `stump_${EVERGREEN_STAGES[stageOf(inst)]}`
    : inst.hasTag('burnt')
      ? `burnt_${burntStage(inst)}`
      : stageOf(inst) === 3
        ? 'idle_old'
        : `sway1_loop_${EVERGREEN_STAGES[stageOf(inst)]}`;

function playSound(inst: EvergreenInstance, path: SoundEventPath): void {
  for (const sound of inst.sounds) {
    if (sound.isPlaying?.() === false) {
      inst.sounds.delete(sound);
    }
  }
  inst.sounds.add(PlaySound(path, inst.position));
}

/** Set*: the stage's work, loot and shelter, then its resting clip. */
function setStage(inst: EvergreenInstance): void {
  inst.components.workable!.SetWorkLeft(EVERGREEN_CHOPS[stageOf(inst)]);
  SET_LUNARHAIL_BUILDUP_AMOUNT[stageOf(inst)]?.(inst);
  inst.components.lootdropper.SetLoot(inst.variant.loot[stageOf(inst)]);
  if (stageOf(inst) === 3) {
    inst.removeTag('shelter');
  } else {
    inst.addTag('shelter');
  }
  inst.sprite.start(rest(inst));
}

/** Grow*: the transition into the stage just set. */
function grow(inst: EvergreenInstance): void {
  if (inst.IsAsleep()) {
    return;
  }
  const stage = stageOf(inst);
  playSound(
    inst,
    stage === 3
      ? 'dontstarve/forest/treeWilt'
      : stage === 0
        ? 'dontstarve/forest/treeGrowFromWilt'
        : 'dontstarve/forest/treeGrow',
  );
  inst.sprite.playOnce(
    ['grow_old_to_short', 'grow_short_to_normal', 'grow_normal_to_tall', 'grow_tall_to_old'][stage],
    () => inst.sprite.start(rest(inst)),
  );
}

/** evergreens.lua: start the short stage and play the seed transition before the tree sways. */
function handler_growfromseed(inst: EvergreenInstance): void {
  inst.components.growable.SetStage(1);
  inst.sprite.playOnce(PINECONE_SAPLING_CONFIG.grownTreeClip.name);
  playSound(inst, 'dontstarve/forest/treeGrow');
  const [sway1, sway2] = PINECONE_SAPLING_CONFIG.grownTreeSways;
  inst.sprite.pushAnimation((inst.random() > 0.5 ? sway1 : sway2).name, true);
}

function unbindFire(inst: EvergreenInstance): void {
  inst.fire?.dispose();
  inst.fire = undefined;
}

/** OnEntityWake: MakeLargeBurnable + MakeMediumPropagator, or the stump's small pair, unless burnt. */
function bindFire(inst: EvergreenInstance): void {
  if (inst.IsAsleep() || inst.fire || inst.hasTag('burnt') || inst.isRemoved) {
    return;
  }
  inst.fire = new BurnableBinding(
    inst,
    inst.hasTag('stump')
      ? { propagator: 'small', burnTime: 10, fxLevel: 2, onBurnt: () => burnStump(inst) }
      : { propagator: 'medium', burnTime: TREE_BURN_TIME, fxLevel: 5, onBurnt: () => tree_burnt(inst) },
    inst.world,
  );
}

/** DefaultBurntFn on a stump: one ash, then the inst is removed. */
function burnStump(inst: EvergreenInstance): void {
  inst.world.worldEvents.emit('spawnAsh', inst.getPosition().clone());
  inst.remove();
}

function burntChanges(inst: EvergreenInstance): void {
  unbindFire(inst);
  inst.components.growable.StopGrowing();
  removeComponent(inst, 'simplemagicgrower');
  inst.removeTag('shelter');
  inst.removeTag('petrifiable');
  inst.components.lootdropper.SetLoot([]);
  if (inst.variant.dropPinecones) {
    inst.components.lootdropper.SetChanceLootTable('evergreen_burnt');
  }
  const workable = inst.components.workable;
  if (workable) {
    workable.SetWorkLeft(1);
    workable.SetOnWorkCallback(() => {});
    workable.SetOnFinishCallback(() => chop_down_burnt_tree(inst));
  }
}

/** OnBurnt: the burnt pose and tag at once; the component changes follow after .5 seconds. */
function OnBurnt(inst: EvergreenInstance, immediate: boolean): void {
  if (inst.hasTag('burnt')) {
    return;
  }
  inst.addTag('burnt');
  inst.minimap.SetIcon('evergreen_burnt.png');
  inst.sprite.start(rest(inst));
  startDecay(inst);
  if (immediate) {
    burntChanges(inst);
  } else {
    inst.DoTaskInTime(0.5, burntChanges);
  }
}

function dropGrouped(inst: EvergreenInstance, items: readonly string[], position: ReadonlyVector3): void {
  const loot = new Map<string, number>();
  for (const itemId of items) {
    loot.set(itemId, (loot.get(itemId) ?? 0) + 1);
  }
  if (loot.size) {
    inst.world.dropLoot(
      [...loot].map(([itemId, count]) => ({ itemId, count })),
      position,
    );
  }
}

/** onpineconetask: the 10% pinecone lands one unit away from the burnt tree, once. */
function startPineconeTask(inst: EvergreenInstance): void {
  if (inst.burntcone || inst.pineconetask) {
    return;
  }
  inst.pineconetask = inst.DoTaskInTime(10, () => {
    inst.pineconetask = undefined;
    const angle = inst.random() * Math.PI * 2;
    const position = inst
      .getPosition()
      .clone()
      .add(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(WORLD_SCALE));
    dropGrouped(inst, inst.components.lootdropper.GenerateLoot(), position);
    inst.burntcone = true;
  });
}

function tree_burnt(inst: EvergreenInstance): void {
  OnBurnt(inst, false);
  startPineconeTask(inst);
}

/** chop_down_burnt_tree: charcoal and the chance loot, then removal when the clip ends. */
function chop_down_burnt_tree(inst: EvergreenInstance): void {
  removeComponent(inst, 'workable');
  playSound(inst, 'dontstarve/forest/treeCrumble');
  playSound(inst, 'dontstarve/wilson/use_axe_tree');
  RemovePhysicsColliders(inst);
  inst.components.lootdropper.SpawnLootPrefab('charcoal');
  inst.components.lootdropper.DropLoot();
  inst.pineconetask?.Cancel();
  inst.pineconetask = undefined;
  inst.sprite.playOnce(`chop_burnt_${burntStage(inst)}`, () => inst.remove());
}

/** dig_up_stump. */
function dig_up_stump(inst: EvergreenInstance): void {
  inst.components.lootdropper.SpawnLootPrefab('log');
  inst.remove();
}

/** Both evergreen builds use the same DEAD_DECAY_TIME preset. An imported timer keeps its saved deadline. */
function startDecay(inst: EvergreenInstance): void {
  if (!inst.components.timer.TimerExists('decay')) {
    inst.components.timer.StartTimer('decay', DEAD_DECAY_TIME * (0.5 + inst.random()));
  }
}

/** make_stump: replace CHOP work with one DIG, removing the lunar hail buildup and shelter. */
function make_stump(inst: EvergreenInstance): void {
  unbindFire(inst);
  RemoveLunarHailBuildup(inst);
  inst.minimap.SetIcon('evergreen_stump.png');
  inst.addTag('stump');
  inst.components.growable.StopGrowing();
  removeComponent(inst, 'simplemagicgrower');
  inst.removeTag('shelter');
  RemovePhysicsColliders(inst);
  removeComponent(inst, 'workable');
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('DIG');
  workable.SetWorkLeft(1);
  workable.SetOnFinishCallback(dig_up_stump);
  bindFire(inst);
  startDecay(inst);
}

// Lua 386-388
function WakeUpLeif(ent: LeifInstance): void {
  ent.components.sleeper.WakeUp();
}

const LEIF_TAGS = ['leif'];
/** chop_tree: the sound always; an old tree shows nothing else. */
function chop_tree(inst: EvergreenInstance, chopper: Worker): void {
  if (inst.IsAsleep()) {
    return;
  }
  playSound(inst, 'dontstarve/wilson/use_axe_tree');
  if (stageOf(inst) === 3) {
    return;
  }
  inst.sprite.playOnce(`chop_${EVERGREEN_STAGES[stageOf(inst)]}`, () => inst.sprite.start(rest(inst)));
  const { x, z } = inst.position;
  inst.world.spawnPrefab('pine_needles_chop', inst.position).setPosition(x, inst.random() * 2 * WORLD_SCALE, z);

  //tell any nearby leifs to wake up
  const ents = TheSim.FindEntities(
    inst.position.x,
    inst.position.y,
    inst.position.z,
    LEIF_CONFIG.tuning.LEIF_REAWAKEN_RADIUS * WORLD_SCALE,
    LEIF_TAGS,
  );
  for (const v of ents as LeifInstance[]) {
    if (v.components.sleeper !== undefined && v.components.sleeper.IsAsleep()) {
      v.DoTaskInTime(inst.random(), WakeUpLeif);
    }
    v.components.combat.SuggestTarget(chopper instanceof PrefabInstance ? chopper : undefined);
  }
}

// Lua 436-440
function find_leif_spawn_target(item: EvergreenInstance): boolean {
  return !item.noleif && item.components.growable !== undefined && item.components.growable.GetStage() <= 3;
}

// Lua 442-458
function spawn_leif(target: EvergreenInstance): void {
  const leif = target.world.spawnPrefab(target.variant.leif satisfies LeifId, target.position) as LeifInstance;
  leif.sprite.setMultColour(target.sprite.getMultColour());
  leif.SetLeifScale(leif, target.leifscale!);

  if (target.chopper !== undefined) {
    leif.components.combat.SuggestTarget(target.chopper);
  }

  target.remove();

  leif.sg.goToState('spawn');
}

// Lua 489-494
function TransformIntoLeif(inst: EvergreenInstance, chopper: PrefabInstance | undefined): void {
  inst.noleif = true;
  inst.leifscale = LEIF_SCALE[stageOf(inst)] ?? 1;
  inst.chopper = chopper;
  inst.DoTaskInTime(1 + inst.random() * 3, spawn_leif);
}

const LEIFTARGET_MUST_TAGS = ['evergreens', 'tree'];
const LEIFTARGET_CANT_TAGS = ['leif', 'stump', 'burnt'];
/**
 * chop_down_tree Lua 530-549: the trees that a felled one wakes. TryLuckRoll is the plain chance: there is no luck
 * stat. Not ported (Lua 801-812): onhauntevergreen's leif, as the trees have no hauntable.
 */
function tryWakeLeifs(inst: EvergreenInstance, chopper: PrefabInstance | undefined): void {
  const { tuning } = LEIF_CONFIG;
  // TheWorld.state.cycles: the days the clock has run.
  const days_survived = chopper?.components.age?.GetAgeInDays() ?? Math.floor(GetTime() / TOTAL_DAY_TIME);
  if (days_survived < tuning.LEIF_MIN_DAY) {
    return;
  }
  let chance: number = tuning.LEIF_PERCENT_CHANCE;
  if (chopper?.hasTag('beaver')) {
    chance = chance * tuning.BEAVER_LEIF_CHANCE_MOD;
  } else if (chopper?.hasTag('woodcutter')) {
    chance = chance * tuning.WOODCUTTER_LEIF_CHANCE_MOD;
  }
  if (inst.random() <= chance) {
    const count = days_survived <= 30 ? 1 : Math.floor(inst.random() * (days_survived <= 80 ? 2 : 3)) + 1;
    for (let k = 0; k < count; k++) {
      const target = TheSim.FindEntities(
        inst.position.x,
        inst.position.y,
        inst.position.z,
        tuning.LEIF_MAXSPAWNDIST * WORLD_SCALE,
        LEIFTARGET_MUST_TAGS,
        LEIFTARGET_CANT_TAGS,
      ).find(
        (item): item is EvergreenInstance =>
          item !== inst && item instanceof EvergreenInstance && find_leif_spawn_target(item),
      );
      if (target !== undefined) {
        TransformIntoLeif(target, chopper);
      }
    }
  }
}

/** chop_down_tree: falls away from the chopper and scatters loot on the fall side. */
function chop_down_tree(inst: EvergreenInstance, worker: Worker): void {
  playSound(inst, 'dontstarve/forest/treeFall');
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(
    inst.world.camera.getWorldQuaternion(new THREE.Quaternion()),
  );
  const workerPosition = worker.getPosition?.();
  const onRight = workerPosition ? workerPosition.clone().sub(inst.position).dot(right) > 0 : inst.random() <= 0.5;
  dropGrouped(
    inst,
    inst.components.lootdropper.GenerateLoot(),
    inst
      .getPosition()
      .clone()
      .addScaledVector(right, onRight ? -WORLD_SCALE : WORLD_SCALE),
  );
  const clip =
    stageOf(inst) === 3 ? 'chop_old' : `${onRight ? 'fallleft' : 'fallright'}_${EVERGREEN_STAGES[stageOf(inst)]}`;
  make_stump(inst);
  inst.sprite.playOnce(clip, () => inst.sprite.start(rest(inst)));
  tryWakeLeifs(inst, worker instanceof PrefabInstance ? worker : undefined);
}

function inspect_tree(inst: EvergreenInstance): string | undefined {
  if (inst.hasTag('burnt')) {
    return 'BURNT';
  }
  return inst.hasTag('stump') ? 'CHOPPED' : undefined;
}

function OnEntityWake(inst: EvergreenInstance): void {
  bindFire(inst);
  if (inst.hasTag('burnt')) {
    startPineconeTask(inst);
  }
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => inspect_tree(inst);
}

function OnEntitySleep(inst: EvergreenInstance): void {
  if (inst.fire?.burnable.IsBurning()) {
    if (inst.hasTag('stump')) {
      inst.DoTaskInTime(0, burnStump);
    } else {
      OnBurnt(inst, true);
    }
  }
  unbindFire(inst);
  removeComponent(inst, 'inspectable');
}

/** onsave: a burning tree is saved as burnt; a burning stump is still a stump. */
function onsave(inst: EvergreenInstance, data: EntityPersistData): void {
  const stump = inst.hasTag('stump');
  const burnt = !stump && (inst.hasTag('burnt') || inst.fire?.burnable.IsBurning() === true);
  if (stump) {
    data.evergreen = { stump: true };
  } else if (burnt) {
    data.evergreen = { burnt: true, ...(inst.burntcone ? { burntcone: true as const } : {}) };
  }
  if (burnt) {
    data.growable = { stage: inst.components.growable.GetStage() };
  }
  // The timer's record keeps the name existing saves hold.
  if (data.timer) {
    data.evergreenTimer = data.timer;
  }
  delete data.timer;
}

function onload(inst: EvergreenInstance, data: EntityPersistData): void {
  inst.components.timer.OnLoad(data.evergreenTimer);
  if (data.evergreen?.stump) {
    make_stump(inst);
  } else if (data.evergreen?.burnt) {
    inst.burntcone = data.evergreen.burntcone === true;
    OnBurnt(inst, true);
    RemoveLunarHailBuildup(inst);
  }
}

function onSpawned(inst: EvergreenInstance): void {
  inst.sprite.start(rest(inst));
  inst.components.growable.OnEntitySleep();
  inst.CanMouseThrough = CanMouseThroughWithoutActions;
}

/** evergreens.lua tree(): each build uses the same bank, split across two animation archives. */
export function evergreenPrefabs(
  world: EvergreenWorld,
  random: () => number = Math.random,
): Readonly<Record<EvergreenSpawnId, PrefabEntityDefinition<EvergreenInstance>>> {
  const definition = (id: EvergreenId, stage: number): PrefabEntityDefinition<EvergreenInstance> => ({
    fn: position =>
      new EvergreenInstance(
        world,
        position,
        stage === 0 ? Math.min(3, Math.floor(random() * 3) + 1) : stage,
        random,
        id,
      ),
    assets: {
      animationArchive: EVERGREEN_ANIM[0],
      extraAnimationArchives: [EVERGREEN_ANIM[1]],
      buildArchives: [EVERGREEN_VARIANTS[id].buildArchive, 'snow.zip'],
      bank: 'evergreen_short',
    },
    assetOptions: {
      colour: EVERGREEN_VARIANTS[id].minimumTint < 1 ? [1, 1, 1] : undefined,
      staticBillboard: true,
      instancedAnimations: EVERGREEN_STAGES.flatMap(stage => [
        `sway1_loop_${stage}`,
        `stump_${stage}`,
        `burnt_${stage}`,
        'idle_old',
      ]),
    },
    physics: { make: MakeObstaclePhysics, radius: 0.25 },
    minimapIcon: EVERGREEN_VARIANTS[id].minimapIcon,
    onSpawned,
  });
  return Object.fromEntries(
    EVERGREEN_IDS.flatMap(id =>
      EVERGREEN_VARIANTS[id].spawnIds.map((spawnId, stage) => [spawnId, definition(id, stage)]),
    ),
  ) as Record<EvergreenSpawnId, PrefabEntityDefinition<EvergreenInstance>>;
}

export const evergreenRegistration = {
  create: evergreenPrefabs,
  families: { evergreens: definePrefabIds(EVERGREEN_IDS, EVERGREEN_SPAWN_IDS) },
};
