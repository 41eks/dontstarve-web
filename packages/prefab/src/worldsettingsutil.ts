import {
  CHILD_REGEN_TIMER,
  CHILD_SPAWN_TIMER,
  type ChildSpawnerSave,
  type ChildSpawnerTimerName,
} from '../../componets/src/childspawner';
import { WorldSettingsTimer, type WorldSettingsTimerSave } from '../../componets/src/worldsettingstimer';
import { addComponent } from './components';
import type { PrefabInstance } from './prefabInstance';

/** What worldsettingsutil.lua reads and sets on an inst's childspawner; its hooks get the inst back. */
export interface WorldSettingsChildSpawner<Inst> {
  useexternaltimer: boolean;
  spawntimerstart?(inst: Inst): void;
  spawntimerstop?(inst: Inst): void;
  spawntimerset?(inst: Inst, time: number): void;
  regentimerstart?(inst: Inst): void;
  regentimerstop?(inst: Inst): void;
  readonly spawning: boolean;
  readonly regening: boolean;
  readonly queued_spawn: boolean;
  readonly childreninside: number;
  GetTimeToNextSpawn(): number;
  GetTimeToNextRegen(): number;
  IsFull(): boolean;
  IsEmergencyFull(): boolean;
  CanSpawnOffscreenOrAwake(): boolean;
  SpawnChild(): unknown;
  QueueSpawnChild(): void;
  DoRegen(): void;
}

type Timers = WorldSettingsTimer<ChildSpawnerTimerName>;

/** An inst with the worldsettingstimer the helpers add. */
type TimersInst = PrefabInstance & { readonly components: { worldsettingstimer?: Timers } };

/** An inst the WorldSettings_ChildSpawner_* helpers apply to: a childspawner whose hooks get the inst. */
export type WorldSettingsChildSpawnerInst<Inst> = TimersInst & {
  readonly components: { readonly childspawner?: WorldSettingsChildSpawner<Inst> };
};

function timersOf(inst: TimersInst): Timers {
  const worldsettingstimer = inst.components.worldsettingstimer;
  if (!worldsettingstimer) {
    throw new Error(`${inst.prefab} has no worldsettingstimer`);
  }
  return worldsettingstimer;
}

//we don't need inst.components.whatever checks for any of this because all the global functions will have asserts for the required components.
//unless the component could get removed from something like burnable
/** worldsettingsutil.lua MakePauseTimerFunction (Lua 3-7). */
function MakePauseTimerFunction(timername: ChildSpawnerTimerName) {
  return (inst: TimersInst): void => {
    timersOf(inst).PauseTimer(timername);
  };
}

/** worldsettingsutil.lua MakeResumeTimerFunction (Lua 9-13). */
function MakeResumeTimerFunction(timername: ChildSpawnerTimerName) {
  return (inst: TimersInst): void => {
    timersOf(inst).ResumeTimer(timername);
  };
}

// Not ported (Lua 15-26): MakeStartTimerFunction and MakeStopTimerFunction serve the spawner, pickable and other
// helpers below the childspawner section, which are not ported.

/** Lua 34-48 */
function On_ChildSpawner_SpawnPeriod_TimerFinished<Inst extends WorldSettingsChildSpawnerInst<Inst>>(inst: Inst): void {
  // Lua 35
  const childspawner = inst.components.childspawner;

  // Lua 37
  if (childspawner) {
    // Lua 38
    const dospawn = childspawner.spawning && !childspawner.queued_spawn && childspawner.childreninside > 0;
    // Lua 39
    timersOf(inst).StartTimer(CHILD_SPAWN_TIMER, childspawner.GetTimeToNextSpawn(), !dospawn);
    // Lua 40
    if (dospawn) {
      // Lua 41
      if (childspawner.CanSpawnOffscreenOrAwake()) {
        // Lua 42
        childspawner.SpawnChild();
      } else {
        // Lua 44
        childspawner.QueueSpawnChild();
      }
    }
  }
}

/** Lua 50-60 */
function On_ChildSpawner_RegenPeriod_TimerFinished<Inst extends WorldSettingsChildSpawnerInst<Inst>>(inst: Inst): void {
  // Lua 51
  const childspawner = inst.components.childspawner;

  // Lua 53
  if (childspawner) {
    // Lua 54
    const doregen = childspawner.regening && !(childspawner.IsFull() && childspawner.IsEmergencyFull());
    // Lua 55
    timersOf(inst).StartTimer(CHILD_REGEN_TIMER, childspawner.GetTimeToNextRegen(), !doregen);
    // Lua 56
    if (doregen) {
      // Lua 57
      childspawner.DoRegen();
    }
  }
}

// Lua 62-63
const Start_ChildSpawner_SpawnPeriod_Timer = MakeResumeTimerFunction(CHILD_SPAWN_TIMER);
const Stop_ChildSpawner_SpawnPeriod_Timer = MakePauseTimerFunction(CHILD_SPAWN_TIMER);
/** Lua 64-66 */
function Set_ChildSpawner_SpawnPeriod_Timer_Time(inst: TimersInst, time: number): void {
  timersOf(inst).SetTimeLeft(CHILD_SPAWN_TIMER, time);
}

// Lua 68-69
const Start_ChildSpawner_RegenPeriod_Timer = MakeResumeTimerFunction(CHILD_REGEN_TIMER);
const Stop_ChildSpawner_RegenPeriod_Timer = MakePauseTimerFunction(CHILD_REGEN_TIMER);

/** The part of a saved entity WorldSettings_ChildSpawner_PreLoad reads and fills in. */
export interface WorldSettingsChildSpawnerData {
  childspawner?: ChildSpawnerSave;
  worldsettingstimer?: WorldSettingsTimerSave;
}

/**
 * worldsettingsutil.lua WorldSettings_ChildSpawner_PreLoad (Lua 71-85): an older save kept the timers on the
 * childspawner; they become fractions of the period maxima. A record without them, which Lua would fail on, is left
 * alone.
 */
export function WorldSettings_ChildSpawner_PreLoad(
  _inst: object,
  data: WorldSettingsChildSpawnerData | undefined,
  spawnperiod_max: number,
  regenperiod_max: number,
): void {
  // Lua 72
  const childspawner = data?.childspawner;
  if (
    data &&
    childspawner &&
    !data.worldsettingstimer &&
    childspawner.timetonextspawn !== undefined &&
    childspawner.timetonextregen !== undefined
  ) {
    // Lua 73-83
    data.worldsettingstimer = {
      timers: {
        [CHILD_SPAWN_TIMER]: {
          timeleft: Math.min(childspawner.timetonextspawn, spawnperiod_max) / spawnperiod_max,
          paused: childspawner.spawning ?? false,
          initial_time: 0,
        },
        [CHILD_REGEN_TIMER]: {
          timeleft: Math.min(childspawner.timetonextregen, regenperiod_max) / regenperiod_max,
          paused: childspawner.regening ?? false,
          initial_time: 0,
        },
      },
    };
  }
}

/** `if not worldsettingstimer then inst:AddComponent("worldsettingstimer") end`, on the inst's world scheduler. */
function ensureTimers(inst: TimersInst): Timers {
  const scheduler = inst.worldServices?.scheduler;
  if (!scheduler) {
    throw new Error(`${inst.prefab} has no world scheduler`);
  }
  return inst.components.worldsettingstimer ?? addComponent(inst, 'worldsettingstimer', WorldSettingsTimer, scheduler);
}

/** worldsettingsutil.lua WorldSettings_ChildSpawner_SpawnPeriod (Lua 87-104). */
export function WorldSettings_ChildSpawner_SpawnPeriod<Inst extends WorldSettingsChildSpawnerInst<Inst>>(
  inst: Inst,
  spawnperiod: number,
  enabled: boolean,
): void {
  // Lua 88
  const childspawner = inst.components.childspawner;
  // Lua 89-93
  const worldsettingstimer = ensureTimers(inst);

  // Lua 95
  if (!childspawner) {
    throw new Error('WorldSettings_ChildSpawner_SpawnPeriod was called without a childspawner component');
  }

  // Lua 97-100
  childspawner.useexternaltimer = true;
  childspawner.spawntimerstart = Start_ChildSpawner_SpawnPeriod_Timer;
  childspawner.spawntimerstop = Stop_ChildSpawner_SpawnPeriod_Timer;
  childspawner.spawntimerset = Set_ChildSpawner_SpawnPeriod_Timer_Time;

  // Lua 102
  worldsettingstimer.AddTimer(CHILD_SPAWN_TIMER, spawnperiod, enabled, () =>
    On_ChildSpawner_SpawnPeriod_TimerFinished(inst),
  );
  // Lua 103
  worldsettingstimer.StartTimer(
    CHILD_SPAWN_TIMER,
    childspawner.GetTimeToNextSpawn(),
    !(childspawner.spawning && !childspawner.queued_spawn && childspawner.childreninside > 0),
  );
}

/** worldsettingsutil.lua WorldSettings_ChildSpawner_RegenPeriod (Lua 106-122). */
export function WorldSettings_ChildSpawner_RegenPeriod<Inst extends WorldSettingsChildSpawnerInst<Inst>>(
  inst: Inst,
  regenperiod: number,
  enabled: boolean,
): void {
  // Lua 107
  const childspawner = inst.components.childspawner;
  // Lua 108-112
  const worldsettingstimer = ensureTimers(inst);

  // Lua 114
  if (!childspawner) {
    throw new Error('WorldSettings_ChildSpawner_RegenPeriod was called without a childspawner component');
  }

  // Lua 116-118
  childspawner.useexternaltimer = true;
  childspawner.regentimerstart = Start_ChildSpawner_RegenPeriod_Timer;
  childspawner.regentimerstop = Stop_ChildSpawner_RegenPeriod_Timer;

  // Lua 120
  worldsettingstimer.AddTimer(CHILD_REGEN_TIMER, regenperiod, enabled, () =>
    On_ChildSpawner_RegenPeriod_TimerFinished(inst),
  );
  // Lua 121
  worldsettingstimer.StartTimer(
    CHILD_REGEN_TIMER,
    childspawner.GetTimeToNextRegen(),
    !(childspawner.regening && !(childspawner.IsFull() && childspawner.IsEmergencyFull())),
  );
}
