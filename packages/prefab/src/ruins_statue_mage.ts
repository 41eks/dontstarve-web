import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Workable } from '../../componets/src/workable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import type { Hauntable } from '../../componets/src/hauntable';
import { StalkerInspectable } from '../../componets/src/stalkerinspectable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { MakeRoseTarget_CreateFuel_IncreasedHorror } from '../../componets/src/componentutil';
import type { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { fade_to, type FadingLight, type FadingLightSettings } from './fadingLight';
import { watchNightmarePhase } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { MakeHauntableWork, MakeObstaclePhysics } from './standardcomponents';
import { SpawnPrefab } from './SpawnPrefab';
import { TheWorld } from './TheWorld';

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

/** TUNING.MARBLEPILLAR_MINE */
const MARBLEPILLAR_MINE = 10;
/** TUNING.STATUERUINS_SPAWN_NIGHTMARE_CHANCE */
const STATUERUINS_SPAWN_NIGHTMARE_CHANCE = 0.3;
const LIGHT: FadingLightSettings = { onFrames: 15, offFrames: 30, colour: [1, 1, 1] };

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
  small?: true;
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
    small: true,
  },
  [RUINS_STATUE_HEAD_NOGEM_ID]: {
    archive: 'statue_ruins_small.zip',
    bank: 'statue_ruins_small',
    chanceLootTable: 'statue_ruins_no_gem',
    small: true,
  },
};
export const RUINS_STATUE_IDS = Object.keys(VARIANTS) as RuinsStatueId[];

/** statueruins.lua's inst. */
export class RuinsStatueInstance extends PrefabInstance implements FadingLight {
  declare readonly components: PrefabInstance['components'] & {
    workable: Workable;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    stalkerinspectable: StalkerInspectable;
    hauntable: Hauntable;
    roseinspectable: RoseInspectable;
  };
  /** SetPrefabNameOverride("ancient_statue"). */
  readonly nameoverride = 'ancient_statue';
  /** inst.small: a head, which hovers and hums. */
  small?: true;
  /** inst.gemmed. */
  gemmed?: RuinsStatueGem;
  /** inst._suffix: "_night" while the nightmare phase is wild. */
  _suffix?: string;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  readonly lightSettings = LIGHT;
  _lightframe = LIGHT.offFrames;
  _lightradius0 = 0;
  _lightradius1 = 0;
  _lightmaxframe = LIGHT.offFrames;
  _lighttask?: EntityTask;
  /** TheWorld.state.nightmarephase, as of the statue's last waking moment. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  declare SoundEmitter: SoundEmitter;
  /** SetGemmed's gem build for this variant. */
  readonly gemArchive?: string;

  constructor(prefab: RuinsStatueId) {
    super(prefab, new SpriteState({ name: 'idle_full', billboard: true }));
    this.gemArchive = VARIANTS[prefab].gemArchive;
  }
}

function DoFx(inst: RuinsStatueInstance): void {
  inst.SoundEmitter.PlaySound('dontstarve/common/ghost_spawn');
  SpawnPrefab('statue_transition_2', inst.position)?.setScale(1, 2, 1);
  SpawnPrefab('statue_transition', inst.position)?.setScale(1, 1.5, 1);
}

function ShowWorkState(inst: RuinsStatueInstance, workleft: number): void {
  const anim =
    workleft < MARBLEPILLAR_MINE / 3 ? 'hit_low' : workleft < (MARBLEPILLAR_MINE * 2) / 3 ? 'hit_med' : 'idle_full';
  inst.AnimState.PlayAnimation(`${anim}${inst._suffix ?? ''}`, true);
}

/** Lua 139-151. TryLuckRoll is the plain chance: the project has no luck stat. */
function OnWorkFinished(inst: RuinsStatueInstance): void {
  inst.components.lootdropper.DropLoot(inst.getPosition());

  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('rock');

  if (TheWorld.state.nightmarephase.value === 'wild' && Math.random() <= STATUERUINS_SPAWN_NIGHTMARE_CHANCE) {
    SpawnPrefab(Math.random() <= 0.5 ? 'nightmarebeak' : 'crawlingnightmare', inst.getPosition());
  }

  inst.remove();
}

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
    inst.AnimState.SetBloomEffectHandle();
  } else {
    fade_to(inst, phase === 'warn' || phase === 'dawn' ? 2 : 0, instant);
    if (inst._suffix !== undefined) {
      inst._suffix = undefined;
      if (!instant) {
        DoFx(inst);
      }
    }
    inst.AnimState.ClearBloomEffectHandle();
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
  if (inst.small) {
    inst.SoundEmitter.KillSound('hoverloop');
  }
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
}

function OnEntityWake(inst: RuinsStatueInstance): void {
  if (!inst.SoundEmitter.PlayingSound('hoverloop')) {
    inst.SoundEmitter.PlaySound('dontstarve/common/floating_statue_hum', 'hoverloop');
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
function fn(prefab: RuinsStatueId, position: ReadonlyVector3): RuinsStatueInstance {
  const { small, chanceLootTable } = VARIANTS[prefab];
  const inst = new RuinsStatueInstance(prefab);
  // Its bloom is drawn from the AnimState.
  inst.sprite.setAnimState(inst.AnimState.json);
  inst.AddSoundEmitter();
  inst.setPosition(position.x, 0, position.z);
  for (const tag of ['cavedweller', 'structure', 'statue']) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon('statue_ruins.png');
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'stalkerinspectable', StalkerInspectable).SetNameOverride(
    small ? RUINS_STATUE_HEAD_ID : RUINS_STATUE_MAGE_ID,
  );
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('MINE');
  workable.SetWorkLeft(MARBLEPILLAR_MINE);
  workable.SetOnWorkCallback((_inst, _worker, workleft) => ShowWorkState(inst, workleft));
  workable.SetOnFinishCallback(OnWorkFinished);
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper);
  inst._nightmarephase = watchNightmarePhase(inst, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  MakeHauntableWork(inst);
  MakeRoseTarget_CreateFuel_IncreasedHorror(inst);
  if (small) {
    inst.small = true;
    inst.OnEntityWake = OnEntityWake;
  }
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnLoad = onload;
  inst.OnSave = onsave;
  if (inst.gemArchive) {
    SetGemmed(inst, RUINS_STATUE_GEMS[Math.floor(Math.random() * RUINS_STATUE_GEMS.length)]);
  }
  if (chanceLootTable) {
    lootdropper.SetChanceLootTable(chanceLootTable);
  }
  return inst;
}

/** The four Prefabs statueruins.lua returns. */
export function ruinsStatuePrefabs(): Readonly<Record<RuinsStatueId, PrefabEntityDefinition<RuinsStatueInstance>>> {
  const prefabs = {} as Record<RuinsStatueId, PrefabEntityDefinition<RuinsStatueInstance>>;
  for (const prefab of RUINS_STATUE_IDS) {
    const { archive, bank, gemArchive } = VARIANTS[prefab];
    prefabs[prefab] = {
      fn: position => fn(prefab, position),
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
