// Scaffold from prefabs/rock_ice.lua.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { GetTime, peekWorldContent, WorldContentKey } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '../../animation/src/units';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import type * as Lua from './generated/rock_ice.schema';
import { ROCK_ICE_CONFIG as CONFIG } from './generated/rock_ice.schema';
import { instLootSpawner } from './groundPrefab';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  DRYUP_CANT_FLAGS,
  iceSplashPrefab,
  spawnIcePuddle,
  spawnIceSplash,
  STAGE_INDICES,
  stageAt,
  STAGES,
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

export const ROCK_ICE_ID = CONFIG.prefab;

/** What the world gives the ice. */
export type RockIceWorld = Pick<PrefabWorldContext, 'spawnGroundItem' | 'spawnPrefab'> & {
  /** The delay of the next WatchWorldState("cycles"). */
  secondsUntilNextDay(now: number): number;
};

/** The inst rock_ice.lua's fn returns. */
export class RockIceInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    workable: Workable<RockIceInstance>;
    inspectable: Inspectable;
    timer: Timer;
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
  threshold1 = 0;
  threshold2 = 0;
  threshold3 = 0;
  /** What drops the ice sets it: the boulder is gone for good once it dries up. */
  remove_on_dryup?: boolean;
  scrapbook_anim = CONFIG.clips.full.name;
}

/** Lua 14-21: `local function SetLoot`. The tables it names are defined nowhere, so they drop nothing. */
const SetLoot: Lua.SetLoot = (inst, size) => {
  inst.components.lootdropper.SetLoot(undefined);
  inst.components.lootdropper.SetChanceLootTable(
    size === 'short' ? 'rock_ice_short' : size === 'medium' ? 'rock_ice_medium' : 'rock_ice_tall',
  );
};

/** Lua 65-67: `local function DeserializeStage`. */
const DeserializeStage: Lua.DeserializeStage = inst => inst._stage + 1; // Back to 1-based index.

/** Lua 69-93: `local function OnStageDirty`. */
const OnStageDirty: Lua.OnStageDirty = inst => {
  const ismelt = inst._ismelt;
  const stagedata = stageAt(DeserializeStage(inst));
  if (stagedata !== undefined) {
    // Not ported (Lua 74, 77): inst.name = STRINGS.NAMES.ROCK_ICE or ROCK_ICE_MELTED; there are no display names.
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

/** Lua 95-99: `local function SerializeStage`. */
const SerializeStage: Lua.SerializeStage = (inst, stageindex, source) => {
  inst._ismelt = source === 'melt';
  inst._stage = stageindex - 1; // Convert to 0-based index.
  OnStageDirty(inst);
};

/** Lua 102-199: `local function SetStage`. */
export const SetStage = (
  inst: RockIceInstance,
  stage: RockIceStage,
  source?: RockIceStageSource,
  snap_to_stage?: boolean,
): void => {
  // Lua 103-105
  if (stage === inst.stage) {
    return;
  }
  // Lua 107-108
  const currentstage = inst.stage && STAGE_INDICES[inst.stage];
  let targetstage = STAGE_INDICES[stage];
  // Lua 109-124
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
    // Lua 126-131
    if (inst.stage === 'dryup') {
      const { x, y, z } = inst.getPosition();
      const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(CONFIG.dryupClearRadius), undefined, DRYUP_CANT_FLAGS);
      if (ents.length > 0) {
        return;
      }
    }
  }
  const target = stageAt(targetstage)!;
  // Lua 135-136
  inst.stage = target.name;
  SerializeStage(inst, targetstage, source);
  // Lua 138-151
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
  // Lua 153-166
  if (target.isdriedup) {
    if (inst.remove_on_dryup) {
      inst.persists = false;
      if (inst.IsAsleep()) {
        inst.remove();
      } else {
        inst.DoTaskInTime(CONFIG.dryupRemoveDelay, inst => inst.remove());
      }
    }
    inst.addTag('CLASSIFIED');
  } else if (currentstage !== undefined && stageAt(currentstage)!.isdriedup) {
    inst.removeTag('CLASSIFIED');
  }
  // Lua 168-182
  if (target.showrock) {
    inst.AnimState.PlayAnimation(target.animation);
    inst.sprite.showLayer('rock');
    // Lua 172-174, 179: the display shows the snow layer by TheWorld.state.issnowcovered, unless its symbol is hidden.
    inst.sprite.setSymbolHidden(CONFIG.snow.symbol, false);
    inst.minimap.SetEnabled(true);
    ChangeToObstaclePhysics(inst);
  } else {
    inst.sprite.hideLayer('rock');
    inst.sprite.setSymbolHidden(CONFIG.snow.symbol, true);
    inst.minimap.SetEnabled(false);
    RemovePhysicsColliders(inst);
  }
  // Lua 184-198: every prefab has its workable by the time a stage is set.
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

/** Lua 201-210: `local function OnWorked`. */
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

/** Lua 212-216: `local function RescheduleTimer`. */
const RescheduleTimer: Lua.RescheduleTimer = inst => {
  if (!inst.components.timer.TimerExists(CONFIG.timer)) {
    inst.components.timer.StartTimer(CONFIG.timer, CONFIG.reschedule.delay);
  }
};

/** Lua 218-257: `local function TryStageChange`. */
const TryStageChange: Lua.TryStageChange = inst => {
  // Lua 219-227
  const lastworktime = inst.components.workable.lastworktime.value;
  if (lastworktime !== undefined && GetTime() - lastworktime < CONFIG.reschedule.recentWork) {
    inst.DoTaskInTime(0, RescheduleTimer);
    return;
  }
  const state = peekWorldContent(WorldContentKey.Season);
  // Lua 229. A loaded season that only kept its temperature is taken at its midpoint, as worldtemperature.ts does.
  const pct = state && 'progress' in state ? state.progress : 0.5;
  const season = state?.season;
  if (season === 'spring') {
    // Lua 231-238
    SetStage(
      inst,
      pct < inst.threshold1 ? 'tall' : pct < inst.threshold2 ? 'medium' : pct < inst.threshold3 ? 'short' : 'empty',
      'melt',
    );
  } else if (season === 'summer') {
    // Lua 241
    SetStage(inst, 'dryup', 'melt');
  } else if (season === 'autumn') {
    // Lua 244-251
    SetStage(
      inst,
      pct < inst.threshold1 ? 'empty' : pct < inst.threshold2 ? 'short' : pct < inst.threshold3 ? 'medium' : 'tall',
      'grow',
    );
  } else if (season === 'winter') {
    // Lua 254
    SetStage(inst, 'tall', 'grow');
  }
};

/** Lua 259-263: `local function DayEnd`. */
const DayEnd: Lua.DayEnd = inst => {
  if (!inst.components.timer.TimerExists(CONFIG.timer)) {
    const { min, max } = CONFIG.changeDelay;
    inst.components.timer.StartTimer(CONFIG.timer, min + Math.floor(Math.random() * (max - min + 1)));
  }
};

/** Lua 265-268: `local function _OnFireMelt`. */
const _OnFireMelt: Lua._OnFireMelt = inst => {
  inst.firemelttask = undefined;
  SetStage(inst, 'dryup', 'melt');
};

/** Lua 270-274: `local function StartFireMelt`. */
const StartFireMelt: Lua.StartFireMelt = inst => {
  if (inst.firemelttask === undefined) {
    inst.firemelttask = inst.DoTaskInTime(CONFIG.firemeltDelay, _OnFireMelt);
  }
};

/** Lua 276-281: `local function StopFireMelt`. */
const StopFireMelt: Lua.StopFireMelt = inst => {
  if (inst.firemelttask !== undefined) {
    inst.firemelttask.Cancel();
    inst.firemelttask = undefined;
  }
};

/** Lua 283-286: `local function onsave`. */
const onsave: Lua.onsave = (inst, data) => {
  data.stage = inst.stage;
  data.remove_on_dryup = inst.remove_on_dryup;
};

/** Lua 288-296: `local function onload`. */
const onload: Lua.onload = (inst, data) => {
  inst.remove_on_dryup = data.remove_on_dryup;
  if (data.stage !== undefined) {
    while (inst.stage !== data.stage) {
      SetStage(inst, data.stage);
    }
  }
};

/** Lua 298-302: `local function ontimerdone`. */
const ontimerdone: Lua.ontimerdone = (inst, data) => {
  if (data.name === CONFIG.timer) {
    TryStageChange(inst);
  }
};

/** Lua 304-306: `local function GetStatus`. */
const GetStatus: Lua.GetStatus = inst => (inst.stage === 'empty' ? 'MELTED' : undefined);

/** Lua 308-320: `local function Sink`. */
const Sink: Lua.Sink = inst => {
  for (const stage of STAGES) {
    if (stage.name === inst.stage && stage.icecount !== undefined && stage.icecount > 0) {
      const pt = inst.getPosition();
      for (let i = 1; i <= stage.icecount; i++) {
        inst.components.lootdropper.SpawnLootPrefab(CONFIG.loot, pt);
      }
    }
  }
  inst.remove();
};

/** Lerp(a, b, math.random()). */
const between = ([a, b]: readonly [number, number]): number => a + (b - a) * Math.random();

/** Lua 322-421: `local function rock_ice_fn`. */
function rock_ice_fn(world: RockIceWorld, sprites: SpriteResources): ReturnType<Lua.rock_ice_fn> {
  // Lua 323-332: the bank and build are the definition's assets; no clip plays until the first stage.
  const inst = new RockIceInstance(ROCK_ICE_ID, new SpriteState({ name: '', none: true, billboard: true }));
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // Lua 336: MakeObstaclePhysics(inst, 1)
  MakeObstaclePhysics(inst, CONFIG.physics.radius);
  // Lua 338: the icon is the definition's.
  // Lua 340-342
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  MakeSnowCoveredPristine(inst);
  // Lua 353-354
  inst._puddle = spawnIcePuddle(inst, sprites);
  // Lua 361
  OnStageDirty(inst);

  // Lua 369-379
  addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
  SetLoot(inst, 'tall');
  const workable = addComponent(inst, 'workable', Workable<RockIceInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback(OnWorked);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  // Lua 381-382
  addComponent(inst, 'timer', Timer);
  inst.ListenForEvent('timerdone', ontimerdone);

  // Lua 384-395: make sure we start at a good height for starting in a season when it shouldn't start as full.
  inst.DoTaskInTime(0, () => {
    const season = peekWorldContent(WorldContentKey.Season)?.season;
    if (inst.stage) {
      SetStage(inst, inst.stage);
    } else if (season === 'spring' || season === 'winter') {
      SetStage(inst, 'tall');
    } else if (season === 'summer') {
      SetStage(inst, 'dryup');
    } else {
      SetStage(inst, 'empty');
    }
  });

  // Lua 398-402
  [inst.threshold1, inst.threshold2, inst.threshold3] = CONFIG.thresholds.map(between) as [number, number, number];

  // Lua 404-406
  inst.ListenForEvent('firemelt', StartFireMelt);
  inst.ListenForEvent('stopfiremelt', StopFireMelt);
  inst.ListenForEvent('abandon_ship', Sink);

  // Lua 410: inst:WatchWorldState("cycles", DayEnd)
  const watchCycles = (): void => {
    inst.DoTaskInTime(world.secondsUntilNextDay(GetTime()), () => {
      DayEnd(inst);
      watchCycles();
    });
  };
  watchCycles();

  // Lua 412-418
  inst.OnSave = onsave;
  inst.OnLoad = onload;
  MakeSnowCovered(inst);
  MakeHauntableWork(inst);
  return inst;
}

/** Lua 423: Prefab("rock_ice", rock_ice_fn, rock_ice_assets, prefabs), and the ice_splash its Lua names. */
export function rockIcePrefabs(world: RockIceWorld): Readonly<Record<string, PrefabEntityDefinition<PrefabInstance>>> {
  return {
    [ROCK_ICE_ID]: {
      fn: (_position, sprites) => rock_ice_fn(world, sprites),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
      physics: { declared: true },
      minimapIcon: CONFIG.minimapIcon,
    } satisfies PrefabEntityDefinition<RockIceInstance>,
    [CONFIG.splash.prefab]: iceSplashPrefab,
  };
}

export const rockIceRegistration = {
  create: rockIcePrefabs,
  families: { rockIces: definePrefabIds([ROCK_ICE_ID], true) },
};
