import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { TileStateQuery } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { addComponent } from './components';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable, type ChanceLootTable } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { DAYWALKER_PILLAR_CONFIG as CONFIG } from './generated/daywalker_pillar.schema';
import { createArchiveEntity, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeObstaclePhysics } from './standardcomponents';
import { groundLootSpawner } from './groundPrefab';
import { TheSim } from './TheSim';

export const DAYWALKER_PILLAR_ID = CONFIG.prefab;
const { clips } = CONFIG;
const DAYWALKER_HOLE_ARCHIVE = 'daywalker_hole.zip';

SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.entries as unknown as ChanceLootTable);

/** What the scene injects into the pillar. */
export interface DaywalkerPillarWorld {
  tickingarea?: TileStateQuery;
  spawnGroundItem: import('./groundPrefab').SpawnGroundItem;
  spawnPrefab?: (prefab: string, position: Vector3) => PrefabInstance | undefined;
  /** TheWorld.Map:IsAboveGroundAtPoint, for ClearNearbyColliders. */
  isAboveGroundAtPoint?: (position: Vector3) => boolean;
}

type PillarLevel = 'full' | 'med' | 'low' | 'lowest';

/** prefabs/daywalker_pillar.lua fn's inst fields. */
export class DaywalkerPillarInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    workable: Workable<DaywalkerPillarInstance>;
    lootdropper: LootDropper;
    entitytracker: EntityTracker<PrefabInstance>;
  };
  world!: DaywalkerPillarWorld;
  /** inst.level: the drawn build level. */
  level: PillarLevel = 'full';
  /** inst.base / inst.hole: the FX children. */
  base?: PrefabInstance;
  hole?: PrefabInstance;
  /** The net fields, plain here: the chains are not ported. */
  enablechains = false;
  debris = 0;
  prisoner?: PrefabInstance;
  restartvibrate = false;
  vibrateamp = 0;
  vibratetime = 0;
  vibratespike = false;
  t = 0;
  sleeptask?: import('./prefabInstance').EntityTask;
  vibrate_task?: import('./prefabInstance').EntityTask;
  fadelight = 0;
  fadelighttask?: import('./prefabInstance').EntityTask;
  brightness?: number;
  scrapbook_specialinfo?: string;
  sprites!: SpriteResources;
  _stopChainBreak?: () => void;
  _stopPrisonerRemove?: () => void;
  SetPrisoner!: (prisoner?: PrefabInstance) => void;
  GetPrisoner!: () => PrefabInstance | undefined;
  IsResonating!: () => boolean;
  OnCollided!: (other: unknown) => void;
  ClearNearbyColliders!: () => void;
}

/** Pillar_PlayAnimation: the pillar and its base. */
function Pillar_PlayAnimation(inst: DaywalkerPillarInstance, anim: string, loop = false): void {
  inst.AnimState.PlayAnimation(anim, loop);
  inst.base?.AnimState.PlayAnimation(anim, loop);
}

/** Pillar_PushAnimation: the pillar and its base. */
function Pillar_PushAnimation(inst: DaywalkerPillarInstance, anim: string, loop = false): void {
  inst.AnimState.PushAnimation(anim, loop);
  inst.base?.AnimState.PushAnimation(anim, loop);
}

/** IsResonating. */
function IsResonating(inst: DaywalkerPillarInstance): boolean {
  return inst.sprite.currentAnimation === clips.pillar_shake.name;
}

/** SpawnChains: the chain bracket and links. Not ported: the chain child entities and the update looper. */
function SpawnChains(inst: DaywalkerPillarInstance): void {
  if (inst.enablechains) {
    inst.t = GetTime();
    inst.vibratetime = 0;
    inst.vibrateamp = 0;
    inst.vibratespike = false;
    // Not ported (Lua 206-223): CreateChainBracket / CreateChainLink children, the Follower and updatelooper.
  }
}

/** RemoveChains. */
function RemoveChains(inst: DaywalkerPillarInstance, _broken?: boolean): void {
  // Not ported (Lua 225-260): the chain and bracket children and the updatelooper.
  inst.enablechains = false;
}

/** OnSleepTask. */
function OnSleepTask(inst: DaywalkerPillarInstance): void {
  inst.sleeptask = undefined;
  RemoveChains(inst);
}

/** OnEntitySleep. */
function OnEntitySleep(inst: DaywalkerPillarInstance): void {
  if (inst.enablechains && inst.sleeptask === undefined) {
    inst.sleeptask = inst.DoTaskInTime(1, () => OnSleepTask(inst));
  }
}

/** OnEntityWake. */
function OnEntityWake(inst: DaywalkerPillarInstance): void {
  if (inst.sleeptask !== undefined) {
    inst.sleeptask.Cancel();
    inst.sleeptask = undefined;
  } else {
    SpawnChains(inst);
  }
}

/** OnChainsDirty. */
function OnChainsDirty(inst: DaywalkerPillarInstance): void {
  if (inst.enablechains) {
    inst.OnEntitySleep = () => OnEntitySleep(inst);
    inst.OnEntityWake = () => OnEntityWake(inst);
    if (!inst.IsAsleep()) {
      SpawnChains(inst);
    }
  } else {
    RemoveChains(inst, true);
    inst.OnEntitySleep = undefined;
    inst.OnEntityWake = undefined;
    if (inst.sleeptask !== undefined) {
      inst.sleeptask.Cancel();
      inst.sleeptask = undefined;
    }
  }
}

/** EnableChains. */
function EnableChains(inst: DaywalkerPillarInstance, enable = true): void {
  if (enable !== inst.enablechains) {
    inst.enablechains = enable;
    OnChainsDirty(inst);
  }
}

/** SetPrisoner. */
function SetPrisoner(inst: DaywalkerPillarInstance, prisoner?: PrefabInstance): void {
  const old = inst.prisoner;
  if (prisoner !== old) {
    if (old !== undefined) {
      inst.components.entitytracker.ForgetEntity('prisoner');
      inst._stopChainBreak?.();
      inst._stopPrisonerRemove?.();
    }
    inst.prisoner = prisoner;
    EnableChains(inst, prisoner !== undefined);
    if (prisoner !== undefined) {
      inst.components.entitytracker.TrackEntity('prisoner', prisoner);
      inst._stopChainBreak = inst.ListenForEvent('daywalkerchainbreak', () => OnChainBreak(inst, prisoner), prisoner);
      inst._stopPrisonerRemove = inst.ListenForEvent('onremove', () => OnRemovePrisoner(inst), prisoner);
      // prisoner:MakeChained() is the Daywalker's own method, which the unported creature does not have.
    }
  }
}

/** GetPrisoner. */
function GetPrisoner(inst: DaywalkerPillarInstance): PrefabInstance | undefined {
  return inst.prisoner;
}

/** PushEvent on a tracked entity that has one. */
function pushTrackedEvent(entity: PrefabInstance, name: string, data: unknown): void {
  if (typeof entity.PushEvent === 'function') {
    entity.PushEvent(name, data);
  }
}

/** NotifyPrisonerOnPillarRemoved. */
function NotifyPrisonerOnPillarRemoved(inst: DaywalkerPillarInstance): void {
  const prisoner =
    inst.components.entitytracker.GetEntity('freed') ?? inst.components.entitytracker.GetEntity('prisoner');
  if (prisoner !== undefined) {
    pushTrackedEvent(prisoner, 'pillarremoved', inst);
  }
}

/** OnRemoveEntity. */
function OnRemoveEntity(inst: DaywalkerPillarInstance): void {
  RemoveChains(inst);
  inst.addTag('NOCLICK');
  NotifyPrisonerOnPillarRemoved(inst);
}

/** _onchainbreak. */
function OnChainBreak(inst: DaywalkerPillarInstance, daywalker: PrefabInstance): void {
  SetPrisoner(inst);
  Pillar_PlayAnimation(inst, 'hit');
  Pillar_PushAnimation(inst, 'idle');
  if (inst.vibrate_task !== undefined) {
    inst.vibrate_task.Cancel();
    inst.vibrate_task = undefined;
  }
  inst.components.entitytracker.TrackEntity('freed', daywalker);
  inst.ListenForEvent('onremove', () => OnRemovePrisoner(inst), daywalker);
}

/** _onremoveprisoner: the pillar erodes away when its prisoner disappears. */
function OnRemovePrisoner(inst: DaywalkerPillarInstance): void {
  if (!inst.persists) {
    return;
  }
  if (inst.IsAsleep()) {
    inst.remove();
    return;
  }
  inst.persists = false;
  inst.components.workable.SetWorkable(false);
  inst.addTag('NOCLICK');
  FadeOutHole(inst);
  if (inst.base !== undefined) {
    inst.base.sprite.playOnce('pillar_stump');
  }
  inst.DoPeriodicTask(0, () => Darken(inst));
  Darken(inst);
  inst.world.spawnPrefab?.('shadow_despawn', new Vector3(inst.position.x, 0, inst.position.z));
}

/** Darken. */
function Darken(inst: DaywalkerPillarInstance): void {
  inst.brightness = (inst.brightness ?? 1) * 0.6;
  // Not ported: AnimState:SetBrightness; the sprite state has no brightness write.
}

/** SpawnDebris: one FX child of the pillar's bank that plays a debris clip and removes itself. */
function SpawnDebris(inst: DaywalkerPillarInstance, anim: string, layer: number, sprites: SpriteResources): void {
  const clip = { name: anim, billboard: true };
  const child = new PrefabInstance('daywalker_pillar_debris', new SpriteState(clip), undefined, inst.status);
  child.addTag('FX');
  child.addTag('NOCLICK');
  child.persists = false;
  const source = sprites.archive(
    { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    { dynamicParent: true, pickable: false },
  );
  createArchiveEntity(
    'daywalker_pillar_debris',
    source,
    { ...clip, instance: child },
    'daywalker_pillar_debris',
    debris => {
      if (layer > 0) {
        debris.sprite.setDepthOffset(true);
      } else {
        debris.sprite.setBehindFoot(true);
      }
      debris.ListenForEvent('animover', () => debris.remove());
    },
  );
  child.setPosition(inst.position.x, 0, inst.position.z);
}

/** OnDebrisDirty: the hit debris, or the rolling small pieces after a finished level. */
function OnDebrisDirty(inst: DaywalkerPillarInstance, sprites: SpriteResources): void {
  if (inst.debris === 0) {
    const rnd = 1 + Math.floor(Math.random() * 2);
    SpawnDebris(inst, `debris_small_${rnd === 1 ? 'a' : 'b'}`, -1, sprites);
    inst.DoTaskInTime((2 + Math.floor(Math.random() * 3)) / 30, () =>
      SpawnDebris(inst, `debris_small_${rnd === 2 ? 'a' : 'b'}`, -1, sprites),
    );
  } else {
    const anim = inst.debris === 1 ? 'debris_low' : inst.debris === 2 ? 'debris_med' : undefined;
    if (anim !== undefined) {
      SpawnDebris(inst, anim, 1, sprites);
    }
  }
}

/** UpdateBuild: the level override, workable recoil and the number of marble pieces to drop. */
function UpdateBuild(inst: DaywalkerPillarInstance, workleft: number): [boolean, number] {
  const setLevel = (level: PillarLevel, source: string, dlevel: number): [boolean, number] => {
    inst.level = level;
    inst.sprite.setSymbolOverride('pillar_full', CONFIG.archive, source);
    inst.base?.sprite.setSymbolOverride('pillar_full', CONFIG.archive, `${source}_base`);
    // Not ported: workable:SetShouldRecoilFn(AlwaysRecoil) at the lowest level; the TS Workable has no override setter.
    return [true, dlevel];
  };
  if (Math.floor(workleft) <= 1) {
    if (inst.level !== 'lowest') {
      const dlevel = inst.level === 'full' ? 3 : inst.level === 'med' ? 2 : inst.level === 'low' ? 1 : 0;
      return setLevel('lowest', 'pillar_lowest', dlevel);
    }
  } else if (workleft <= 4) {
    if (inst.level !== 'low') {
      const dlevel = inst.level === 'full' ? 2 : inst.level === 'med' ? 1 : 0;
      return setLevel('low', 'pillar_low', dlevel);
    }
  } else if (workleft <= 7) {
    if (inst.level !== 'med') {
      return setLevel('med', 'pillar_med', inst.level === 'full' ? 1 : 0);
    }
  }
  return [false, 0];
}

/** OnWorked. */
function OnWorked(inst: DaywalkerPillarInstance, worker: unknown, workleft: number, _numworks: number): void {
  const prefab = (worker as { prefab?: string } | undefined)?.prefab;
  if (workleft <= 0 && prefab === 'daywalker_sinkhole') {
    return;
  }
  Pillar_PlayAnimation(inst, 'hit');
  Pillar_PushAnimation(inst, 'idle');
  if (workleft < 1) {
    workleft = 1;
    inst.components.workable.SetWorkLeft(1);
  }
  const [changed, dlevel] = UpdateBuild(inst, workleft);
  if (changed) {
    for (let i = 0; i < dlevel; i++) {
      inst.components.lootdropper.SpawnLootPrefab('marble');
    }
    inst.debris = inst.level === 'med' ? 2 : 1;
  } else {
    inst.debris = 0;
  }
  if (!inst.IsAsleep()) {
    OnDebrisDirty(inst, inst.sprites);
  }
}

/** FadeOutHole: detach the hole and play its fade before removing it. */
function FadeOutHole(inst: DaywalkerPillarInstance): void {
  const hole = inst.hole;
  if (hole === undefined) {
    return;
  }
  hole.sprite.playOnce('fadeout');
  hole.ListenForEvent('animover', () => hole.remove());
}

/** OnDestroyed: the hole fades and the entity erodes. */
function OnDestroyed(inst: DaywalkerPillarInstance): void {
  FadeOutHole(inst);
  inst.sprite.playOnce('pillar_fall');
  inst.remove();
}

/** OnWorkFinished: drop the loot, play the fall and let animover destroy it. */
function OnWorkFinished(inst: DaywalkerPillarInstance): void {
  if (inst.persists) {
    inst.persists = false;
    inst.components.lootdropper.DropLoot(inst.position);
    inst.base?.remove();
    inst.base = undefined;
    inst.AnimState.PlayAnimation('pillar_fall');
    inst.ListenForEvent('animover', () => OnDestroyed(inst));
    inst.addTag('NOCLICK');
    NotifyPrisonerOnPillarRemoved(inst);
  }
}

/** OnWorkLoad: a loaded pillar keeps at least one work and redraws its level. */
function OnWorkLoad(inst: DaywalkerPillarInstance): void {
  if ((inst.components.workable.workleft?.value ?? 0) < 1) {
    inst.components.workable.SetWorkLeft(1);
  }
  UpdateBuild(inst, inst.components.workable.workleft!.value);
}

/** OnCollided. */
function OnCollided(inst: DaywalkerPillarInstance, other: unknown): void {
  OnWorked(inst, other, inst.components.workable.workleft!.value, 0);
}

// Lua 590
const BLOCKERS_RADIUS_CLEAR = dstUnitsToWorld(3);
/** ClearNearbyColliders: move off a blocker by three units on land. */
function ClearNearbyColliders(inst: DaywalkerPillarInstance): void {
  const ents = TheSim.FindEntities(inst.position.x, inst.position.y, inst.position.z, BLOCKERS_RADIUS_CLEAR, [
    'blocker',
  ]);
  const ent = ents.find(entity => entity !== inst);
  if (ent === undefined) {
    return;
  }
  const dx = inst.position.x - ent.position.x;
  const dz = inst.position.z - ent.position.z;
  const d = Math.sqrt(dx * dx + dz * dz) + 0.001;
  for (let theta = 0; theta <= 2 * Math.PI; theta += Math.PI / 8) {
    const px = inst.position.x + (BLOCKERS_RADIUS_CLEAR * dx) / d;
    const pz = inst.position.z + (BLOCKERS_RADIUS_CLEAR * dz) / d;
    if (inst.world.isAboveGroundAtPoint?.(new Vector3(px, 0, pz)) ?? true) {
      inst.setPosition(px, 0, pz);
      break;
    }
  }
}

/** GetStatus: the exposed name when the pillar is nearly broken. */
function GetStatus(inst: DaywalkerPillarInstance): string | undefined {
  return inst.level === 'lowest' ? 'EXPOSED' : undefined;
}

/** OnLoadPostPass: a saved pillar without a prisoner or freed Daywalker is removed. */
function OnLoadPostPass(inst: DaywalkerPillarInstance): void {
  const prisoner = inst.components.entitytracker.GetEntity('prisoner');
  if (prisoner !== undefined) {
    SetPrisoner(inst, prisoner);
    return;
  }
  const freed = inst.components.entitytracker.GetEntity('freed');
  if (freed !== undefined) {
    inst.ListenForEvent('onremove', () => OnRemovePrisoner(inst), freed);
    return;
  }
  inst.remove();
}

/** The hole child: the cave floor under the pillar. */
function createHole(inst: DaywalkerPillarInstance, sprites: SpriteResources): PrefabInstance {
  const clip = { name: 'ground_1', billboard: false };
  const child = new PrefabInstance('daywalker_pillar_hole', new SpriteState(clip), undefined, inst.status);
  child.addTag('decor');
  child.addTag('NOCLICK');
  child.persists = false;
  const source = sprites.archive(
    { animationArchive: DAYWALKER_HOLE_ARCHIVE, buildArchives: [DAYWALKER_HOLE_ARCHIVE], bank: 'daywalker_hole' },
    { dynamicParent: true, pickable: false },
  );
  createArchiveEntity('daywalker_pillar_hole', source, { ...clip, instance: child }, 'daywalker_pillar_hole', hole => {
    hole.sprite.setGround(0);
    hole.sprite.setMeshOrder(-0.5);
    hole.AnimState.SetSymbolLightOverride('pillar_crack_red', 1);
  });
  inst.AddChild(child);
  return child;
}

/** The base child: the pillar's own art drawn behind it. */
function createBase(inst: DaywalkerPillarInstance, sprites: SpriteResources): PrefabInstance {
  const clip = { name: 'idle', billboard: true };
  const child = new PrefabInstance('daywalker_pillar_base_fx', new SpriteState(clip), undefined, inst.status);
  child.addTag('FX');
  child.addTag('NOCLICK');
  child.persists = false;
  const source = sprites.archive(
    { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    { dynamicParent: true, pickable: false },
  );
  createArchiveEntity(
    'daywalker_pillar_base_fx',
    source,
    { ...clip, instance: child },
    'daywalker_pillar_base_fx',
    base => {
      base.sprite.setDepthOffset(true);
      base.sprite.setSymbolOverride('pillar_full', CONFIG.archive, 'pillar_full_base');
      base.sprite.setSymbolHidden('fx_vibration', true);
      base.sprite.setLightOverride(1);
    },
  );
  inst.AddChild(child);
  return child;
}

/** prefabs/daywalker_pillar.lua fn. */
function fn(world: DaywalkerPillarWorld, sprites: SpriteResources): DaywalkerPillarInstance {
  const inst = new DaywalkerPillarInstance(
    DAYWALKER_PILLAR_ID,
    new SpriteState({ name: clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.world = world;
  inst.sprites = sprites;
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  for (const symbol of CONFIG.symbolLightOverrides) {
    inst.AnimState.SetSymbolLightOverride(symbol, 1);
  }
  inst.minimap.SetPriority(CONFIG.minimapPriority);
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;
  inst.OnRemoveEntity = () => OnRemoveEntity(inst);

  inst.hole = createHole(inst, sprites);
  inst.base = createBase(inst, sprites);
  inst.level = 'full';

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = () => GetStatus(inst);
  const workable = addComponent(inst, 'workable', Workable<DaywalkerPillarInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback((_inst, worker, workleft, numworks) => OnWorked(inst, worker, workleft, numworks));
  workable.SetOnFinishCallback(() => OnWorkFinished(inst));
  workable.SetOnLoadFn(() => OnWorkLoad(inst));
  workable.savestate = CONFIG.workable.savestate;
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  lootdropper.SetChanceLootTable(CONFIG.loot.table);
  const Tracker: new (home: DaywalkerPillarInstance) => EntityTracker<PrefabInstance> = EntityTracker;
  addComponent(inst, 'entitytracker', Tracker);

  inst.SetPrisoner = prisoner => SetPrisoner(inst, prisoner);
  inst.GetPrisoner = () => GetPrisoner(inst);
  inst.IsResonating = () => IsResonating(inst);
  inst.OnCollided = other => OnCollided(inst, other);
  inst.OnLoadPostPass = () => OnLoadPostPass(inst);
  inst.ClearNearbyColliders = () => ClearNearbyColliders(inst);
  inst.DoTaskInTime((1 + Math.random()) * 0.2, () => inst.ClearNearbyColliders());
  // Not ported (Lua 768): MakeRoseTarget_CreateFuel_IncreasedHorror(inst).
  return inst;
}

/** The daywalker_pillar Prefab daywalker_pillar.lua returns. */
export function daywalkerPillarPrefabs(
  world: DaywalkerPillarWorld,
): Readonly<Record<typeof DAYWALKER_PILLAR_ID, PrefabEntityDefinition<DaywalkerPillarInstance>>> {
  return {
    [DAYWALKER_PILLAR_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakeObstaclePhysics, radius: 0.95 },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const daywalkerPillarRegistration = {
  create: daywalkerPillarPrefabs,
  families: { daywalkerPillars: definePrefabIds([DAYWALKER_PILLAR_ID], true) },
};
