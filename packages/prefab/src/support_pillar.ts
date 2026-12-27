import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import { ConstructionSite, CONSTRUCTION_PLANS } from '../../componets/src/constructionsite';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { getRecipe } from '../../componets/src/recipes';
import { DeployHelper } from '../../componets/src/deployhelper';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  SUPPORT_PILLAR_CONFIG as CONFIG,
  type IsHitAnim as IsHitAnimFn,
  type LootSetupFn as LootSetupFnType,
  type OnAnimOver as OnAnimOverFn,
  type onhammered as OnHammered,
  type onhit as OnHit,
  type OnLevelDirty as OnLevelDirtyFn,
  type OnLoad as OnLoadFn,
  type OnSave as OnSaveFn,
  type RegisterPathFinding as RegisterPathFindingFn,
  type UnregisterPathFinding as UnregisterPathFindingFn,
  type UpdateLevel as UpdateLevelFn,
} from './generated/support_pillar.schema';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import type { Pathfinder } from './pathfinder';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics, WORLD_SCALE } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { WorldFx } from './world_fx';

export const SUPPORT_PILLAR_ID = CONFIG.prefab;
/** OnDebrisFXDirty's CreateEntity has no prefab name; the manager that draws it needs one. */
export const SUPPORT_PILLAR_DEBRIS_ID = 'support_pillar_debris_fx';
/** CreateHelperRadiusCircle is a local entity in Lua, identified here for the shared prefab manager. */
export const SUPPORT_PILLAR_HELPER_ID = 'support_pillar_helper';
const HELPER_ARCHIVE = 'firefighter_placement.zip';
export const SUPPORT_PILLAR_ARCHIVES = [CONFIG.archive, HELPER_ARCHIVE];
/** tuning.lua SUPPORT_PILLAR_REINFORCED_LEVELS. */
export const SUPPORT_PILLAR_REINFORCED_LEVELS = CONFIG.reinforcedLevels;
const CLIPS = CONFIG.clips;
/** GetMaterial(inst.prefab). */
const MATERIAL = CONSTRUCTION_PLANS[SUPPORT_PILLAR_ID][0].type;
const FRAMES = 1 / 30;
/** Decrement: a hit of this much work empties the pillar. */
const CRITICAL_WORK = 1000;

type Suffix = '' | '_1' | '_2' | '_3' | '_4';
type DebrisClip = typeof CONFIG.debris.hitClip | typeof CONFIG.debris.collapseClip;
type ClipName = keyof typeof CLIPS;

/** OnSave's field: data.reinforced when not 0. data.regen is only written by the dreadstone pillar's regen task. */
export interface SupportPillarSaveState {
  reinforced?: number;
}

export interface SupportPillarWorld {
  fx: Pick<WorldFx, 'collapse'>;
  pathfinder?: Pick<Pathfinder, 'AddWall' | 'RemoveWall'>;
  spawnGroundItem: SpawnGroundItem;
  isCave?: boolean;
  spawnPrefab(
    prefab: typeof SUPPORT_PILLAR_DEBRIS_ID | typeof SUPPORT_PILLAR_HELPER_ID,
    position: Vector3,
  ): PrefabInstance;
}

/** support_pillar.lua MakePillar's fn: the fields it sets on inst. */
export class SupportPillarInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    deployhelper: DeployHelper<SupportPillarInstance>;
    constructionsite: ConstructionSite;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable;
  };
  declare SoundEmitter: SoundEmitter;
  declare world: SupportPillarWorld;
  /** inst._level (net_tinybyte): 0 full of material .. 4 empty. */
  _level = 4;
  /** inst.suffix: the idle / hit / quake / repair clips' level suffix. */
  suffix: Suffix = '_4';
  /** inst.reinforced: the levels above a full pillar. */
  reinforced = 0;
  /** CreateHelperRadiusCircle, while a placer triggers the component. */
  helper?: PrefabInstance;
  /** inst._pfpos: where the walls stand. */
  _pfpos?: Vector3;
  /** SetPrefabNameOverride: the name and the examine line of a wreck or a reinforced pillar. */
  nameoverride?: string;
}

const walls = (inst: SupportPillarInstance): Vector3[] =>
  CONFIG.walls.map(([x, z]) => new Vector3(x * WORLD_SCALE, 0, z * WORLD_SCALE).add(inst._pfpos!));

const UnregisterPathFinding: UnregisterPathFindingFn = inst => {
  for (const wall of walls(inst)) {
    inst.world.pathfinder?.RemoveWall(wall);
  }
};

const RegisterPathFinding: RegisterPathFindingFn = inst => {
  inst._pfpos = inst.position.clone();
  for (const wall of walls(inst)) {
    inst.world.pathfinder?.AddWall(wall);
  }
  inst.OnRemoveEntity = () => UnregisterPathFinding(inst);
};

/** PushDebrisFX and OnDebrisFXDirty: a debris entity at the pillar. The quake's debris comes with the unported quakes. */
function PushDebrisFX(inst: SupportPillarInstance, clip: DebrisClip): void {
  const fx = inst.world.spawnPrefab(SUPPORT_PILLAR_DEBRIS_ID, inst.position.clone());
  if (clip === CONFIG.debris.collapseClip) {
    fx.sprite.setFacingRotation(0);
    fx.AnimState.PlayAnimation(clip);
    const erode = new ErodeAway(
      amount => fx.sprite.setErosion(amount),
      () => fx.remove(),
      FRAMES,
    );
    fx.onRemove(() => erode.dispose());
    erode.start(CONFIG.debris.erodeDelay);
  } else {
    fx.AddSoundEmitter().PlaySound(CONFIG.sounds.debris);
    fx.sprite.playOnce(clip, () => fx.remove());
  }
}

const OnLevelDirty: OnLevelDirtyFn = inst => {
  inst.nameoverride =
    inst._level === 4 ? `${inst.prefab}_broken` : inst._level === 0 ? `${inst.prefab}_complete` : undefined;
};

/** UpdateLevel; SetEnableWatchQuake needs the unported quaker's startquake. */
const UpdateLevel: UpdateLevelFn = inst => {
  const num = inst.components.constructionsite.GetSlotCount(1);
  inst._level = num >= 40 ? 0 : num >= 20 ? 1 : num >= 10 ? 2 : num > 0 ? 3 : 4;
  inst.suffix = inst._level > 0 ? (`_${inst._level}` as Suffix) : '';
  OnLevelDirty(inst);
  if (inst.suffix === '_4') {
    inst.removeTag('quake_blocker');
  } else {
    inst.addTag('quake_blocker');
    if (inst.suffix === '') {
      inst.components.constructionsite.Disable();
    }
  }
};

const idle = (inst: SupportPillarInstance) => CLIPS[`idle${inst.suffix}`].name;

const IsHitAnim: IsHitAnimFn = inst =>
  [CLIPS.idle_hit, CLIPS.idle_hit_1, CLIPS.idle_hit_2, CLIPS.idle_hit_3].some(
    ({ name }) => name === inst.sprite.currentAnimation,
  );

/**
 * AnimState:PlayAnimation for a clip whose animover matters. An undrawn pillar reports it at once, so callers change
 * the state Lua changes after PlayAnimation first.
 */
function play(inst: SupportPillarInstance, clip: ClipName): void {
  inst.sprite.playOnce(clip, () => {
    if (inst.isValid()) {
      OnAnimOver(inst);
    }
  });
}

/** What Decrement reads of the worker. */
interface PillarWorker {
  readonly components?: { readonly locomotor?: unknown };
  getPosition?(): ReadonlyVector3;
}

/** Decrement. */
function Decrement(inst: SupportPillarInstance, worker: PillarWorker | undefined, numworks: number): boolean {
  const { constructionsite, lootdropper } = inst.components;
  const crit = numworks >= CRITICAL_WORK;
  if (crit) {
    inst.reinforced = 0;
  } else if (inst.reinforced > 0) {
    inst.reinforced -= 1;
    return true;
  }
  const removed = constructionsite.RemoveMaterial(MATERIAL, crit ? constructionsite.GetMaterialCount(MATERIAL) : 1);
  if (removed <= 0) {
    return false;
  }
  const oldsuffix = inst.suffix;
  UpdateLevel(inst);
  const guaranteed = oldsuffix !== inst.suffix ? 1 : 0;
  const loot = Math.floor((removed - guaranteed) * Math.random() * 0.3) + guaranteed;
  // worker ~= nil and worker.components.locomotor ~= nil
  if (worker?.components?.locomotor !== undefined && worker.getPosition) {
    lootdropper.SetFlingTarget(worker.getPosition(), 45);
  } else {
    lootdropper.SetFlingTarget(undefined, undefined);
  }
  for (let i = 0; i < loot; i++) {
    lootdropper.SpawnLootPrefab(MATERIAL);
    // Not ported (Lua 362-363): a body in flight cannot be raised.
    //   loot.Physics:Teleport(x, 2 + math.random(), z)
  }
  return true;
}

const OnAnimOver: OnAnimOverFn = inst => {
  const collapsing = inst.sprite.currentAnimation === CLIPS.collapse.name;
  // MakeReinforced's build and the quake's clips are never played.
  if (!collapsing && !IsHitAnim(inst)) {
    return;
  }
  if (inst.suffix === '_4' && !collapsing) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.collapse);
    play(inst, CLIPS.collapse.name);
    return;
  }
  if (collapsing && inst.suffix === '_4') {
    PushDebrisFX(inst, CONFIG.debris.collapseClip);
  }
  inst.AnimState.PlayAnimation(idle(inst));
  if (inst.suffix !== '') {
    inst.components.constructionsite.Enable();
  }
  inst.components.workable.SetWorkable(true);
};

/** onhit. ToggleOrRestartRegen does nothing for this material. */
const onhit: OnHit = (inst, worker, _workleft, numworks) => {
  if (numworks <= 0) {
    return;
  }
  const { constructionsite, workable } = inst.components;
  const oldsuffix = inst.suffix;
  if (Decrement(inst, worker as PillarWorker | undefined, numworks)) {
    workable.SetWorkLeft(CONFIG.workable.workLeft);
  }
  const collapsing = inst.sprite.currentAnimation === CLIPS.collapse.name;
  if (collapsing || (inst.suffix === '_4' && oldsuffix === '_4')) {
    return;
  }
  if (inst.suffix !== oldsuffix) {
    PushDebrisFX(inst, CONFIG.debris.hitClip);
  }
  if (inst.suffix !== '_4') {
    play(inst, CLIPS[`idle_hit${inst.suffix}`].name);
  } else {
    workable.SetWorkable(false);
    constructionsite.Disable();
    play(inst, CLIPS.idle_hit_3.name);
  }
};

const onhammered: OnHammered = inst => {
  const { constructionsite, lootdropper } = inst.components;
  lootdropper.spawn_loot_inside_prefab = true;
  lootdropper.y_speed = undefined;
  lootdropper.SetFlingTarget(undefined, undefined);
  lootdropper.DropLoot(inst.position);
  constructionsite.DropAllMaterials((itemId, count) =>
    inst.world.spawnGroundItem({ ...GROUND_ITEM_DEFINITIONS[itemId], itemId, count }, inst.position, { fling: true }),
  );
  inst.world.fx.collapse('big', inst.position, CONFIG.collapseMaterial);
  inst.remove();
};

/** LootSetupFn: the scaffold's ingredients without its boards. */
const LootSetupFn: LootSetupFnType = lootdropper => {
  const ingredients = getRecipe(`${SUPPORT_PILLAR_ID}_scaffold`)?.ingredients ?? [];
  lootdropper.SetLoot(
    ingredients
      .filter(({ type }) => type !== 'boards')
      .flatMap(({ type, amount }) => Array.from({ length: amount }, () => type)),
  );
};

const OnSave: OnSaveFn = (inst, data) => {
  // data.regen: the rock pillar never has a _regentask.
  if (inst.reinforced !== 0) {
    data.supportPillar = { reinforced: inst.reinforced };
  }
};

/** OnLoad, after constructionsite's OnLoad restored the materials. */
const OnLoad: OnLoadFn = (inst, data) => {
  inst.reinforced = data.supportPillar?.reinforced ?? 0;
  UpdateLevel(inst);
  inst.AnimState.PlayAnimation(idle(inst));
};

/** Lua 29: the radius of the firefighter placement art in DST units. */
const CIRCLE_RADIUS_SCALE = 1888 / 150 / 2;

/** Lua 31-59: CreateHelperRadiusCircle. */
function CreateHelperRadiusCircle(): PrefabInstance {
  // Lua 32: local inst = CreateEntity()
  const inst = new PrefabInstance(SUPPORT_PILLAR_HELPER_ID, new SpriteState({ name: 'idle', held: true }));
  // Lua 35: inst.entity:SetCanSleep(false) — alwaysActive in the entity definition.
  // Lua 36: inst.persists = false
  inst.persists = false;
  // Lua 38-39: Transform and AnimState are provided by PrefabInstance.
  // Lua 41-43: inst:AddTag
  inst.addTag('CLASSIFIED');
  inst.addTag('NOCLICK');
  inst.addTag('placer');
  // Lua 45-46: bank/build "firefighter_placement", declared in its assets.
  // Lua 47: inst.AnimState:PlayAnimation("idle")
  inst.AnimState.PlayAnimation('idle');
  // Lua 48: inst.AnimState:SetAddColour(0, .2, .5, 0)
  inst.AnimState.SetAddColour(0, 0.2, 0.5, 0);
  // Lua 49: inst.AnimState:SetLightOverride(1)
  inst.sprite.setLightOverride(1);
  // Lua 50: inst.AnimState:SetOrientation(ANIM_ORIENTATION.OnGround)
  inst.sprite.setGround(0);
  // Lua 51: inst.AnimState:SetLayer(LAYER_WORLD_BACKGROUND)
  inst.sprite.setLayer('background');
  // Lua 52: inst.AnimState:SetSortOrder(3)
  inst.sprite.setMeshOrder(-0.5);
  // Lua 54: local scale = TUNING.QUAKE_BLOCKER_RANGE / CIRCLE_RADIUS_SCALE
  const scale = dstUnitsToWorld(40) / dstUnitsToWorld(CIRCLE_RADIUS_SCALE);
  // Lua 56: inst.AnimState:SetScale(scale, scale)
  inst.AnimState.SetScale(scale, scale);
  // Lua 58: return inst
  return inst;
}

/** Lua 61-73: OnEnableHelper. The ground ring is shown only in a cave or before TheWorld exists. */
function OnEnableHelper(inst: SupportPillarInstance, enabled: boolean): void {
  if (
    // Lua 62: enabled and (TheWorld == nil or TheWorld:HasTag("cave"))
    enabled &&
    (inst.world.isCave === undefined || inst.world.isCave)
  ) {
    if (
      // Lua 63: inst.helper == nil
      inst.helper === undefined
    ) {
      // Lua 64: inst.helper = CreateHelperRadiusCircle()
      inst.helper = inst.world.spawnPrefab(SUPPORT_PILLAR_HELPER_ID, inst.getPosition());
      // Lua 66: inst.helper.entity:SetParent(inst.entity)
      inst.helper.entityParent = inst;
    }
  } else if (
    // Lua 69: inst.helper ~= nil
    inst.helper !== undefined
  ) {
    // Lua 70: inst.helper:Remove()
    inst.helper.remove();
    // Lua 71: inst.helper = nil
    inst.helper = undefined;
  }
}

/**
 * support_pillar.lua MakePillar("support_pillar", ...) fn. Not ported, for want of what calls it: the quake watching
 * (the quaker's startquake), OnConstructed (the CONSTRUCT action), MakeReinforced (the scaffold) and onsink (the antlion sinkhole).
 */
function fn(world: SupportPillarWorld): SupportPillarInstance {
  const inst = new SupportPillarInstance(
    SUPPORT_PILLAR_ID,
    new SpriteState({ name: CLIPS[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.world = world;
  inst.AddSoundEmitter();
  inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
  // Transform:SetEightFaced, at rotation 0.
  inst.sprite.setFacingRotation(0);
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name);
  // MakeObstaclePhysics' blocker first; its body is the definition's physics.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  OnLevelDirty(inst);
  inst.DoTaskInTime(0, RegisterPathFinding);

  // Lua 570-573: the local client adds deployhelper and its radius callback.
  addComponent(inst, 'deployhelper', DeployHelper<SupportPillarInstance>).onenablehelper = OnEnableHelper;
  addComponent(inst, 'constructionsite', ConstructionSite).SetConstructionPrefab(CONFIG.constructionPrefab);
  addComponent(inst, 'inspectable', Inspectable);
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  lootdropper.SetLootSetupFn(LootSetupFn);
  lootdropper.y_speed = CONFIG.lootSpeedY;

  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback((_inst, worker, workleft, numworks) => onhit(inst, worker, workleft, numworks));
  workable.SetOnFinishCallback(() => onhammered(inst));
  workable.SetRequiresToughWork(CONFIG.workable.tough);

  inst.OnSave = OnSave;
  inst.OnLoad = (_inst, data) => OnLoad(inst, data, undefined);
  return inst;
}

/** OnDebrisFXDirty's local entity, which SetCanSleep(false) keeps awake; PushDebrisFX plays its clip. */
function MakeDebris(position: ReadonlyVector3): PrefabInstance {
  const inst = new PrefabInstance(
    SUPPORT_PILLAR_DEBRIS_ID,
    new SpriteState({ name: CONFIG.debris.hitClip, held: true, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  for (const tag of CONFIG.debris.tags) {
    inst.addTag(tag);
  }
  inst.persists = false;
  // SetFinalOffset(1).
  inst.sprite.setDepthOffset(true);
  return inst;
}

const ASSETS = { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank };

/** The support_pillar Prefab support_pillar.lua returns; the dreadstone pillar, the scaffolds and placers are not ported. */
export function supportPillarPrefabs(
  world: SupportPillarWorld,
): Readonly<
  Record<typeof SUPPORT_PILLAR_ID, PrefabEntityDefinition<SupportPillarInstance>> &
    Record<typeof SUPPORT_PILLAR_DEBRIS_ID | typeof SUPPORT_PILLAR_HELPER_ID, PrefabEntityDefinition<PrefabInstance>>
> {
  return {
    [SUPPORT_PILLAR_ID]: {
      fn: () => fn(world),
      assets: ASSETS,
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
    [SUPPORT_PILLAR_HELPER_ID]: {
      fn: CreateHelperRadiusCircle,
      assets: { animationArchive: HELPER_ARCHIVE, buildArchives: [HELPER_ARCHIVE], bank: 'firefighter_placement' },
      targetable: false,
      alwaysActive: true,
    },
    [SUPPORT_PILLAR_DEBRIS_ID]: {
      fn: position => MakeDebris(position),
      assets: ASSETS,
      targetable: false,
      alwaysActive: true,
    },
  };
}

export const supportPillarRegistration = {
  create: supportPillarPrefabs,
  families: { supportPillars: definePrefabIds([SUPPORT_PILLAR_ID], true) },
};
