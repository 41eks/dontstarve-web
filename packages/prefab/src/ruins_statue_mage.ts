import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Workable } from '../../componets/src/workable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { watchNightmarePhase } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics, WORLD_SCALE } from './standardcomponents';
import type { WorldFx } from './world_fx';

export const RUINS_STATUE_MAGE_ID = 'ruins_statue_mage' as const;
export const RUINS_STATUE_MAGE_NOGEM_ID = 'ruins_statue_mage_nogem' as const;
export const RUINS_STATUE_HEAD_ID = 'ruins_statue_head' as const;
export const RUINS_STATUE_HEAD_NOGEM_ID = 'ruins_statue_head_nogem' as const;
export const RUINS_STATUE_GEMS = ['greengem', 'redgem', 'bluegem', 'yellowgem', 'orangegem', 'purplegem'] as const;
export type RuinsStatueGem = (typeof RUINS_STATUE_GEMS)[number];
/** onsave: data.gem = inst.gemmed. gem() statues save their gem; the save field keeps the mage's original name.
 * nogem() never calls SetGemmed, so its onsave writes `gem = nil`. */
export interface RuinsStatueSaveState {
  gem: RuinsStatueGem;
}
export type RuinsStatueId =
  | typeof RUINS_STATUE_MAGE_ID
  | typeof RUINS_STATUE_MAGE_NOGEM_ID
  | typeof RUINS_STATUE_HEAD_ID
  | typeof RUINS_STATUE_HEAD_NOGEM_ID;

export interface RuinsStatueWorld {
  readonly scheduler: GameTimeScheduler;
  /** Standalone contexts without world content have no nightmare phase. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
  readonly fx?: Pick<WorldFx, 'spawn'>;
}

/** TUNING.MARBLEPILLAR_MINE */
const MARBLEPILLAR_MINE = 10;
const FRAMES = 1 / 30;
const MAX_LIGHT_ON_FRAME = 15;
const MAX_LIGHT_OFF_FRAME = 30;

// statueruins.lua SetSharedLootTable('statue_ruins_no_gem', ...).
SetSharedLootTable('statue_ruins_no_gem', [
  ['thulecite', 1],
  ['nightmarefuel', 1],
  ['thulecite', 0.05],
]);

/**
 * The Prefab(...) list of statueruins.lua: commonfn(small) picks SetBank / SetBuild, gem() adds SetGemmed from the
 * matching gem build (`inst.small and "statue_ruins_small_gem" or "statue_ruins_gem"`), nogem() a chance loot table.
 */
interface RuinsStatueVariant {
  archive: string;
  bank: string;
  gemArchive?: string;
  chanceLootTable?: string;
}
const VARIANTS: Readonly<Record<RuinsStatueId, RuinsStatueVariant>> = {
  [RUINS_STATUE_MAGE_ID]: { archive: 'statue_ruins.zip', bank: 'statue_ruins', gemArchive: 'statue_ruins_gem.zip' },
  [RUINS_STATUE_MAGE_NOGEM_ID]: {
    archive: 'statue_ruins.zip',
    bank: 'statue_ruins',
    chanceLootTable: 'statue_ruins_no_gem',
  },
  [RUINS_STATUE_HEAD_ID]: {
    archive: 'statue_ruins_small.zip',
    bank: 'statue_ruins_small',
    gemArchive: 'statue_ruins_small_gem.zip',
  },
  [RUINS_STATUE_HEAD_NOGEM_ID]: {
    archive: 'statue_ruins_small.zip',
    bank: 'statue_ruins_small',
    chanceLootTable: 'statue_ruins_no_gem',
  },
};
export const RUINS_STATUE_IDS = Object.keys(VARIANTS) as RuinsStatueId[];

/** statueruins.lua's inst. Mining to the end (OnWorkFinished) and the small statues' hum are not ported. */
export class RuinsStatueInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    workable: Workable;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    hauntable: Hauntable;
  };
  /** inst.gemmed. */
  gemmed?: RuinsStatueGem;
  /** inst._suffix: "_night" while the nightmare phase is wild. */
  _suffix?: string;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  _lightframe = MAX_LIGHT_OFF_FRAME;
  _lightradius0 = 0;
  _lightradius1 = 0;
  _lightmaxframe = MAX_LIGHT_OFF_FRAME;
  _lighttask?: EntityTask;
  /** TheWorld.state.nightmarephase, as of the statue's last waking moment. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  declare SoundEmitter: SoundEmitter;
  readonly world: RuinsStatueWorld;
  /** SetGemmed's gem build for this variant. */
  readonly gemArchive?: string;

  constructor(prefab: RuinsStatueId, world: RuinsStatueWorld) {
    super(prefab, new SpriteState({ name: 'idle_full', billboard: true }));
    this.world = world;
    this.gemArchive = VARIANTS[prefab].gemArchive;
  }
}

function OnUpdateLight(inst: RuinsStatueInstance, dframes: number): void {
  const frame = Math.min(inst._lightframe + dframes, inst._lightmaxframe);
  inst._lightframe = frame;
  if (frame >= inst._lightmaxframe) {
    inst._lighttask?.Cancel();
    inst._lighttask = undefined;
  }
  const k = frame / inst._lightmaxframe;
  inst.light.set(
    inst._lightradius1 > 0 || frame < inst._lightmaxframe
      ? {
          radius: (inst._lightradius1 * k + inst._lightradius0 * (1 - k)) * WORLD_SCALE,
          intensity: 0.9,
          falloff: 0.9,
          colour: [1, 1, 1],
        }
      : null,
  );
}

function OnLightDirty(inst: RuinsStatueInstance): void {
  inst._lighttask ??= inst.DoPeriodicTask(FRAMES, inst => OnUpdateLight(inst, 1));
  inst._lightmaxframe = inst._lightradius1 > 0 ? MAX_LIGHT_ON_FRAME : MAX_LIGHT_OFF_FRAME;
  OnUpdateLight(inst, 0);
}

function DoFx(inst: RuinsStatueInstance): void {
  inst.SoundEmitter.PlaySound('dontstarve/common/ghost_spawn');
  inst.world.fx?.spawn('statue_transition_2', inst.position, [1, 2, 1]);
  inst.world.fx?.spawn('statue_transition', inst.position, [1, 1.5, 1]);
}

function fade_to(inst: RuinsStatueInstance, rad: number, instant: boolean): void {
  if (inst._lightradius1 === rad) {
    return;
  }
  const k = inst._lightframe / inst._lightmaxframe,
    radius = inst._lightradius1 * k + inst._lightradius0 * (1 - k),
    minradius0 = Math.min(inst._lightradius0, inst._lightradius1),
    maxradius0 = Math.max(inst._lightradius0, inst._lightradius1);
  if (radius > rad) {
    inst._lightradius0 = radius > minradius0 ? maxradius0 : minradius0;
  } else {
    inst._lightradius0 = radius < maxradius0 ? minradius0 : maxradius0;
  }
  const maxframe = rad > 0 ? MAX_LIGHT_ON_FRAME : MAX_LIGHT_OFF_FRAME;
  inst._lightradius1 = rad;
  inst._lightframe = instant
    ? maxframe
    : Math.max(0, Math.floor(((radius - inst._lightradius0) / (rad - inst._lightradius0)) * maxframe + 0.5));
  OnLightDirty(inst);
}

function ShowWorkState(inst: RuinsStatueInstance, workleft: number): void {
  const anim =
    workleft < MARBLEPILLAR_MINE / 3 ? 'hit_low' : workleft < (MARBLEPILLAR_MINE * 2) / 3 ? 'hit_med' : 'idle_full';
  inst.AnimState.PlayAnimation(`${anim}${inst._suffix ?? ''}`, true);
}

/** AnimState:SetBloomEffectHandle / ClearBloomEffectHandle: bloom of a whole entity is not rendered. */
function ShowPhaseState(inst: RuinsStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask = undefined;
  if (phase === 'wild') {
    fade_to(inst, 4, instant);
    if (inst._suffix === undefined) {
      inst._suffix = '_night';
      if (!instant) {
        DoFx(inst);
      }
    }
  } else {
    fade_to(inst, phase === 'warn' || phase === 'dawn' ? 2 : 0, instant);
    if (inst._suffix !== undefined) {
      inst._suffix = undefined;
      if (!instant) {
        DoFx(inst);
      }
    }
  }
  ShowWorkState(inst, inst.components.workable.GetWorkLeft());
}

function OnNightmarePhaseChanged(inst: RuinsStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * 2, () => ShowPhaseState(inst, phase, false));
  }
}

/** The override from the variant's gem build, SetLoot({ "thulecite", gem }) and AddChanceLoot("thulecite", .05). */
function SetGemmed(inst: RuinsStatueInstance, gem: RuinsStatueGem): void {
  if (!inst.gemArchive) {
    return;
  }
  inst.gemmed = gem;
  inst.sprite.setSymbolOverride('swap_gem', inst.gemArchive, gem);
  inst.components.lootdropper.SetLoot(['thulecite', gem]);
  inst.components.lootdropper.AddChanceLoot('thulecite', 0.05);
}

function OnEntitySleep(inst: RuinsStatueInstance): void {
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
}

function onsave(inst: RuinsStatueInstance, data: EntityPersistData): void {
  if (inst.gemmed !== undefined) {
    data.ruinsStatueMage = { gem: inst.gemmed };
  }
}

function onload(inst: RuinsStatueInstance, data: EntityPersistData): void {
  if (data.ruinsStatueMage?.gem !== undefined) {
    SetGemmed(inst, data.ruinsStatueMage.gem);
  }
}

/** commonfn(small), then gem() or nogem(). */
function fn(prefab: RuinsStatueId, world: RuinsStatueWorld, position: ReadonlyVector3): RuinsStatueInstance {
  const inst = new RuinsStatueInstance(prefab, world);
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.setPosition(position.x, 0, position.z);
  for (const tag of ['cavedweller', 'structure', 'statue']) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon('statue_ruins.png');
  addComponent(inst, 'inspectable', Inspectable);
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('MINE');
  workable.SetWorkLeft(MARBLEPILLAR_MINE);
  workable.SetOnWorkCallback((_inst, _worker, workleft) => ShowWorkState(inst, workleft));
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, () => undefined);
  inst._nightmarephase = watchNightmarePhase(inst, world.getWatchWorldContent, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetOnHauntFn(() => false);
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnLoad = onload;
  inst.OnSave = onsave;
  const { chanceLootTable } = VARIANTS[prefab];
  if (inst.gemArchive) {
    SetGemmed(inst, RUINS_STATUE_GEMS[Math.floor(Math.random() * RUINS_STATUE_GEMS.length)]);
  }
  if (chanceLootTable) {
    lootdropper.SetChanceLootTable(chanceLootTable);
  }
  return inst;
}

/** The four Prefabs statueruins.lua returns. */
export function ruinsStatuePrefabs(
  world: RuinsStatueWorld,
): Readonly<Record<RuinsStatueId, PrefabEntityDefinition<RuinsStatueInstance>>> {
  const prefabs = {} as Record<RuinsStatueId, PrefabEntityDefinition<RuinsStatueInstance>>;
  for (const prefab of RUINS_STATUE_IDS) {
    const { archive, bank, gemArchive } = VARIANTS[prefab];
    prefabs[prefab] = {
      fn: position => fn(prefab, world, position),
      assets: { animationArchive: archive, buildArchives: [archive, ...(gemArchive ? [gemArchive] : [])], bank },
      assetOptions: { instancedAnimations: 'all' },
      physics: { make: MakeObstaclePhysics, radius: 0.66 },
    };
  }
  return prefabs;
}

export const ruinsStatueRegistration = {
  create: ruinsStatuePrefabs,
  families: {
    ruinsStatueMages: definePrefabIds([RUINS_STATUE_MAGE_ID], true),
    ruinsStatueMagesNoGem: definePrefabIds([RUINS_STATUE_MAGE_NOGEM_ID], true),
    ruinsStatueHeads: definePrefabIds([RUINS_STATUE_HEAD_ID], true),
    ruinsStatueHeadsNoGem: definePrefabIds([RUINS_STATUE_HEAD_NOGEM_ID], true),
  },
};
