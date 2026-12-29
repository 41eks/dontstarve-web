// Scaffold from prefabs/rock_ice_temperature.lua.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '../../animation/src/units';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import { SavedScale } from '../../componets/src/savedscale';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import type * as Lua from './generated/rock_ice_temperature.schema';
import { ROCK_ICE_TEMPERATURE_CONFIG as CONFIG } from './generated/rock_ice_temperature.schema';
import { instLootSpawner } from './groundPrefab';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  DRYUP_CANT_FLAGS,
  spawnIcePuddle,
  spawnIceSplash,
  STAGE_INDICES,
  stageAt,
  type RockIceStage,
  type RockIceStageSource,
} from './rock_ice_stages';
import {
  ChangeToObstaclePhysics,
  MakeHauntableWork,
  MakeLunarHailBuildup,
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemoveLunarHailBuildup,
  RemovePhysicsColliders,
  SetLunarHailBuildupAmountLarge,
  SetLunarHailBuildupAmountMedium,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';
import { TheSim } from './TheSim';

export const ROCK_ICE_TEMPERATURE_ID = CONFIG.prefab;

/** What the world gives the ice. */
export type RockIceTemperatureWorld = Pick<PrefabWorldContext, 'spawnGroundItem' | 'spawnPrefab'> &
  Required<Pick<PrefabWorldContext, 'getLocalTemperature'>>;

/** The inst rock_ice_temperature.lua's fn returns. It has no stage, and draws no rock, until its spawner calls SetStage. */
export class RockIceTemperatureInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    savedscale: SavedScale;
    timer: Timer;
    workable: Workable<RockIceTemperatureInstance>;
    inspectable: Inspectable;
    /** Only while the rock shows. */
    lunarhailbuildup?: LunarHailBuildup;
    hauntable: Hauntable;
  };
  /** The stage's name; undefined until SetStage first runs. */
  stage?: RockIceStage;
  /** The netvars _ismelt and _stage (its 0-based index); STAGE_INDICES["tall"], one past the last, names no stage. */
  _ismelt = false;
  _stage = STAGE_INDICES.tall;
  no_wet_prefix = false;
  firemelttask?: EntityTask;
  _puddle!: PrefabInstance;
  /** inst:SetPrefabNameOverride("rock_ice"). */
  readonly nameoverride = CONFIG.nameOverride;
  /** Lua: inst.SetStage, for what spawns the ice. */
  SetStage!: typeof SetStage;
}

/** Lua 58-60: `local function DeserializeStage`. */
const DeserializeStage: Lua.DeserializeStage = inst => inst._stage + 1; // Back to 1-based index.

/** Lua 62-86: `local function OnStageDirty`. */
const OnStageDirty: Lua.OnStageDirty = inst => {
  const ismelt = inst._ismelt;
  const stagedata = stageAt(DeserializeStage(inst));
  if (stagedata !== undefined) {
    // Not ported (Lua 67, 70): inst.name = STRINGS.NAMES.ROCK_ICE or ROCK_ICE_MELTED; there are no display names.
    inst.no_wet_prefix = !stagedata.showrock;
    inst._puddle.AnimState.PlayAnimation(stagedata.animation);
    if (stagedata.name === 'empty') {
      inst._puddle.AnimState.PushAnimation(CONFIG.puddle.clips.idle.name, true);
    }
    if (ismelt && !inst.IsAsleep() && !stagedata.isdriedup) {
      spawnIceSplash(inst, stagedata.animation);
    }
  }
};

/** Lua 88-92: `local function SerializeStage`. */
const SerializeStage: Lua.SerializeStage = (inst, stageindex, source) => {
  inst._ismelt = source === 'melt';
  inst._stage = stageindex - 1; // Convert to 0-based index.
  OnStageDirty(inst);
};

/** Lua 95-191: `local function SetStage`. */
const SetStage = (
  inst: RockIceTemperatureInstance,
  stage: RockIceStage,
  source?: RockIceStageSource,
  snap_to_stage?: boolean,
): void => {
  // Lua 96-98
  if (stage === inst.stage) {
    return;
  }
  // Lua 100-101
  const currentstage = inst.stage && STAGE_INDICES[inst.stage];
  let targetstage = STAGE_INDICES[stage];
  // Lua 102-117
  if (source === 'melt' || source === 'work') {
    if (currentstage !== undefined && currentstage > targetstage) {
      if (!snap_to_stage) {
        targetstage = currentstage - 1;
      }
    } else {
      return;
    }
  } else if (source === 'grow') {
    if (currentstage !== undefined && currentstage < targetstage) {
      if (!snap_to_stage) {
        targetstage = currentstage + 1;
      }
    } else {
      return;
    }
    // Lua 119-124
    if (inst.stage === 'dryup') {
      const { x, y, z } = inst.getPosition();
      const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(CONFIG.dryupClearRadius), undefined, DRYUP_CANT_FLAGS);
      if (ents.length > 0) {
        return;
      }
    }
  }
  const target = stageAt(targetstage)!;
  // Lua 128-129
  inst.stage = target.name;
  SerializeStage(inst, targetstage, source);
  // Lua 131-144
  if (inst.stage === 'dryup' || inst.stage === 'empty') {
    RemoveLunarHailBuildup(inst);
  } else {
    if (inst.components.lunarhailbuildup === undefined) {
      MakeLunarHailBuildup(inst);
    }
    if (inst.stage === 'short') {
      SetLunarHailBuildupAmountSmall(inst);
    } else if (inst.stage === 'medium') {
      SetLunarHailBuildupAmountMedium(inst);
    } else if (inst.stage === 'tall') {
      SetLunarHailBuildupAmountLarge(inst);
    }
  }
  // Lua 146-159
  if (target.isdriedup) {
    inst.addTag('CLASSIFIED');
    inst.persists = false;
    if (inst.IsAsleep()) {
      inst.remove();
    } else {
      inst.DoTaskInTime(CONFIG.dryupRemoveDelay, inst => inst.remove());
    }
  } else if (currentstage !== undefined && stageAt(currentstage)!.isdriedup) {
    inst.removeTag('CLASSIFIED');
  }
  // Lua 161-175
  if (target.showrock) {
    inst.AnimState.PlayAnimation(target.animation);
    inst.sprite.showLayer('rock');
    // Lua 164-166, 171: the display shows the snow layer by TheWorld.state.issnowcovered, unless its symbol is hidden.
    inst.sprite.setSymbolHidden(CONFIG.snow.symbol, false);
    inst.minimap.SetEnabled(true);
    ChangeToObstaclePhysics(inst);
  } else {
    inst.sprite.hideLayer('rock');
    inst.sprite.setSymbolHidden(CONFIG.snow.symbol, true);
    inst.minimap.SetEnabled(false);
    RemovePhysicsColliders(inst);
  }
  // Lua 176-190: every prefab has its workable by the time a stage is set.
  if (source === 'work') {
    for (let i = currentstage!; i >= targetstage + 1; i--) {
      const pt = inst.getPosition();
      const count = 1 + Math.floor(Math.random() * stageAt(i)!.icecount!);
      for (let n = 1; n <= count; n++) {
        inst.components.lootdropper.SpawnLootPrefab(CONFIG.loot, pt);
      }
    }
  }
  if (target.work < 0) {
    inst.components.workable.SetWorkable(false);
  } else {
    inst.components.workable.SetWorkLeft(target.work);
  }
};

/** Lua 193-202: `local function OnWorked`. */
const OnWorked: Lua.OnWorked = (inst, worker, workleft, numworks) => {
  if (workleft <= 0) {
    const crit = numworks >= 1000;
    const snap_to_stage = crit || !(worker.hasTag?.('character') || worker.hasTag?.('shadowminion'));
    SetStage(inst, 'empty', 'work', snap_to_stage);
    if (inst.stage === 'empty') {
      inst.SoundEmitter!.PlaySound(CONFIG.sounds.smash);
    }
  }
};

/** Lua 204-207: `local function _OnFireMelt`. */
const _OnFireMelt: Lua._OnFireMelt = inst => {
  inst.firemelttask = undefined;
  SetStage(inst, 'dryup', 'melt');
};

/** Lua 209-213: `local function StartFireMelt`. */
const StartFireMelt: Lua.StartFireMelt = inst => {
  if (inst.firemelttask === undefined) {
    inst.firemelttask = inst.DoTaskInTime(CONFIG.firemeltDelay, _OnFireMelt);
  }
};

/** Lua 215-220: `local function StopFireMelt`. */
const StopFireMelt: Lua.StopFireMelt = inst => {
  if (inst.firemelttask !== undefined) {
    inst.firemelttask.Cancel();
    inst.firemelttask = undefined;
  }
};

/** Lua 222-224: `local function OnSave`. */
const OnSave: Lua.OnSave = (inst, data) => {
  data.stage = inst.stage;
};

/** Lua 226-232: `local function OnLoad`. */
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data.stage !== undefined) {
    while (inst.stage !== data.stage) {
      SetStage(inst, data.stage);
    }
  }
};

/** Lua 234-236: `local function GetStatus`. */
const GetStatus: Lua.GetStatus = inst => (inst.stage === 'empty' ? 'MELTED' : undefined);

/** Lua 238-258: `local function OnTimerDone`. */
const OnTimerDone: Lua.OnTimerDone = (inst, data) => {
  if (data?.name === CONFIG.timer) {
    const { x, z } = inst.getPosition();
    const shouldgrow = (inst.worldServices as RockIceTemperatureWorld).getLocalTemperature(x, z) <= 0;
    const offset = shouldgrow ? 1 : -1;
    const currentindex = inst.stage && STAGE_INDICES[inst.stage];
    if (currentindex !== undefined) {
      const targetstage = stageAt(currentindex + offset);
      if (targetstage !== undefined) {
        SetStage(inst, targetstage.name, shouldgrow ? 'grow' : 'melt');
      }
    }
    // Lua starts it on an ice that has just dried up and gone too; here its component is gone with it.
    if (!inst.isRemoved) {
      inst.components.timer.StartTimer(CONFIG.timer, CONFIG.changeTime);
    }
  }
};

/** Lua 260-343: `local function fn`. */
function fn(world: RockIceTemperatureWorld, sprites: SpriteResources): ReturnType<Lua.fn> {
  // Lua 261-271: the bank and build are the definition's assets; no clip plays until the first stage.
  const inst = new RockIceTemperatureInstance(
    ROCK_ICE_TEMPERATURE_ID,
    new SpriteState({ name: '', none: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  MakeObstaclePhysics(inst, CONFIG.physics.radius);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  MakeSnowCoveredPristine(inst);
  inst._puddle = spawnIcePuddle(inst, sprites);
  OnStageDirty(inst);

  inst.SetStage = SetStage;
  addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
  addComponent(inst, 'savedscale', SavedScale);
  addComponent(inst, 'timer', Timer).StartTimer(CONFIG.timer, CONFIG.changeTime);

  const workable = addComponent(inst, 'workable', Workable<RockIceTemperatureInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback(OnWorked);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  inst.ListenForEvent('firemelt', StartFireMelt);
  inst.ListenForEvent('stopfiremelt', StopFireMelt);
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  MakeSnowCovered(inst);
  MakeHauntableWork(inst);
  inst.ListenForEvent('timerdone', OnTimerDone);
  return inst;
}

/** Prefab("rock_ice_temperature", fn, assets, prefabs); rock_ice.ts registers the ice_splash both spawn. */
export function rockIceTemperaturePrefabs(
  world: RockIceTemperatureWorld,
): Readonly<Record<typeof ROCK_ICE_TEMPERATURE_ID, PrefabEntityDefinition<RockIceTemperatureInstance>>> {
  return {
    [ROCK_ICE_TEMPERATURE_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
      physics: { declared: true },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const rockIceTemperatureRegistration = {
  create: rockIceTemperaturePrefabs,
  families: { rockIceTemperatures: definePrefabIds([ROCK_ICE_TEMPERATURE_ID], true) },
};
