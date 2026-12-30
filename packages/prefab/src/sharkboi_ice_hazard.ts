// Scaffold from prefabs/sharkboi_ice_hazard.lua.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { peekWorldContent, WorldContentKey } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '../../animation/src/units';
import type { BoatPhysics } from '../../componets/src/boatphysics';
import type { Floater } from '../../componets/src/floater';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import { SavedScale } from '../../componets/src/savedscale';
import { Timer } from '../../componets/src/timer';
import type { WaterPhysics } from '../../componets/src/watertreePillarSignatures';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import { bindFloatFx } from './float_fx';
import { ROCK_ICE_CONFIG } from './generated/rock_ice.schema';
import type * as Lua from './generated/sharkboi_ice_hazard.schema';
import { SHARKBOI_ICE_HAZARD_CONFIG as CONFIG } from './generated/sharkboi_ice_hazard.schema';
import { instLootSpawner } from './groundPrefab';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  DRYUP_CANT_FLAGS,
  spawnIceSplash,
  STAGE_INDICES,
  stageAt,
  type RockIceStage,
  type RockIceStageSource,
} from './rock_ice_stages';
import {
  ChangeToWaterObstaclePhysics,
  MakeHauntableWork,
  MakeInventoryFloatable,
  MakeLunarHailBuildup,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  MakeWaterObstaclePhysics,
  RemoveLunarHailBuildup,
  SetLunarHailBuildupAmountLarge,
  SetLunarHailBuildupAmountMedium,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import { WORLD_SCALE } from './tile';
import type { PrefabWorldContext } from './worldContext';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { SpawnPrefab } from './SpawnPrefab';

export const SHARKBOI_ICE_HAZARD_ID = CONFIG.prefab;

/** What the world gives the ice. */
export type SharkboiIceHazardWorld = Pick<PrefabWorldContext, 'spawnGroundItem'> &
  Required<Pick<PrefabWorldContext, 'isOcean'>>;

declare module './worldContext' {
  interface WorldEvents {
    /** sharkboimanager.lua, which is not ported: the arena starts to melt, and is gone. */
    ms_cleanupticksharkboiarena: undefined;
    ms_cleanedupsharkboiarena: undefined;
  }
}

/** The inst sharkboi_ice_hazard.lua's fn returns. */
export class SharkboiIceHazardInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    waterphysics: WaterPhysics;
    floater: Floater;
    lootdropper: LootDropper;
    savedscale: SavedScale;
    timer: Timer;
    workable: Workable<SharkboiIceHazardInstance>;
    inspectable: Inspectable;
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
  _shouldgrow = true;
  /** Stops listening to ms_cleanupticksharkboiarena; gone once it came. */
  _cleanupevent?: () => void;
  /** inst:SetPrefabNameOverride("rock_ice"). */
  readonly nameoverride = CONFIG.nameOverride;
  /** Lua: inst.SetStage, for what spawns the ice. */
  SetStage!: typeof SetStage;
}

/** Lua 57-59: `local function DeserializeStage`. */
const DeserializeStage: Lua.DeserializeStage = inst => inst._stage + 1; // Back to 1-based index.

/** Lua 61-81: `local function OnStageDirty`. */
const OnStageDirty: Lua.OnStageDirty = inst => {
  const ismelt = inst._ismelt;
  const stagedata = stageAt(DeserializeStage(inst));
  if (stagedata !== undefined) {
    // Not ported (Lua 66, 69): inst.name = STRINGS.NAMES.ROCK_ICE or ROCK_ICE_MELTED; there are no display names.
    inst.no_wet_prefix = !stagedata.showrock;
  }
  // Lua 74: inst._shouldlocalfx, which every game but a dedicated server sets.
  if (ismelt && !inst.IsAsleep() && stagedata && !stagedata.isdriedup) {
    spawnIceSplash(inst, stagedata.animation);
  }
};

/** Lua 83-87: `local function SerializeStage`. */
const SerializeStage: Lua.SerializeStage = (inst, stageindex, source) => {
  inst._ismelt = source === 'melt';
  inst._stage = stageindex - 1; // Convert to 0-based index.
  OnStageDirty(inst);
};

/** Lua 90-192: `local function SetStage`. */
const SetStage = (
  inst: SharkboiIceHazardInstance,
  stage: RockIceStage,
  source?: RockIceStageSource,
  snap_to_stage?: boolean,
): void => {
  // Lua 91-93
  if (stage === inst.stage) {
    return;
  }
  // Lua 95-96
  const currentstage = inst.stage && STAGE_INDICES[inst.stage];
  let targetstage = STAGE_INDICES[stage];
  // Lua 97-112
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
    // Lua 114-119
    if (inst.stage === 'dryup') {
      const { x, y, z } = inst.getPosition();
      const ents = TheSim.FindEntities(
        x,
        y,
        z,
        dstUnitsToWorld(ROCK_ICE_CONFIG.dryupClearRadius),
        undefined,
        DRYUP_CANT_FLAGS,
      );
      if (ents.length > 0) {
        return;
      }
    }
  }
  const target = stageAt(targetstage)!;
  // Lua 122
  inst.stage = target.name;
  // Lua 123-136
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
  // Lua 138-152: every prefab has its workable by the time a stage is set.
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
  // Lua 154-157
  if (!target.showrock) {
    inst.remove();
    return;
  }
  // Lua 158
  SerializeStage(inst, targetstage, source);
  // Not ported (Lua 160-173, 184-190): the branches of a stage without the rock, which the early remove above leaves
  // unreachable: CLASSIFIED with its delayed Remove, the hidden rock and "on_no_longer_landed".
  // Lua 174-183
  inst.AnimState.PlayAnimation(target.animation);
  inst.sprite.showLayer('rock');
  // Lua 178-180, 187: the display shows the snow layer by TheWorld.state.issnowcovered, unless its symbol is hidden.
  inst.sprite.setSymbolHidden(CONFIG.snow.symbol, false);
  inst.minimap.SetEnabled(true);
  ChangeToWaterObstaclePhysics(inst);
  inst.PushEvent('on_landed');
};

/** Lua 194-207: `local function OnWorked`. */
const OnWorked: Lua.OnWorked = (inst, worker, workleft, numworks) => {
  if (workleft <= 0) {
    const crit = numworks >= 1000;
    const snap_to_stage =
      crit || !(worker.hasTag?.('character') || worker.hasTag?.('shadowminion') || worker.hasTag?.('boat'));
    SetStage(inst, 'empty', 'work', snap_to_stage);
    if (inst.stage === 'empty') {
      if (inst.isValid()) {
        inst.SoundEmitter!.PlaySound(CONFIG.sounds.smash);
      } else if (worker.IsValid?.() ?? true) {
        (worker as Partial<PrefabInstance>).SoundEmitter?.PlaySound(CONFIG.sounds.smash);
      }
    }
  }
};

/** Lua 209-212: `local function _OnFireMelt`. */
const _OnFireMelt: Lua._OnFireMelt = inst => {
  inst.firemelttask = undefined;
  SetStage(inst, 'dryup', 'melt');
};

/** Lua 214-218: `local function StartFireMelt`. */
const StartFireMelt: Lua.StartFireMelt = inst => {
  if (inst.firemelttask === undefined) {
    inst.firemelttask = inst.DoTaskInTime(CONFIG.firemeltDelay, _OnFireMelt);
  }
};

/** Lua 220-225: `local function StopFireMelt`. */
const StopFireMelt: Lua.StopFireMelt = inst => {
  if (inst.firemelttask !== undefined) {
    inst.firemelttask.Cancel();
    inst.firemelttask = undefined;
  }
};

/** Lua 227-229: `local function OnSave`. */
const OnSave: Lua.OnSave = (inst, data) => {
  data.stage = inst.stage;
};

/** Lua 231-237: `local function OnLoad`. */
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data.stage !== undefined) {
    while (inst.stage !== data.stage) {
      SetStage(inst, data.stage);
    }
  }
};

/** Lua 239-241: `local function GetStatus`. */
const GetStatus: Lua.GetStatus = inst => (inst.stage === 'empty' ? 'MELTED' : undefined);

/** Lua 243-267: `local function OnTimerDone`. */
const OnTimerDone: Lua.OnTimerDone = (inst, data) => {
  if (data?.name === CONFIG.timer) {
    const shouldgrow = inst._shouldgrow;
    const offset = shouldgrow ? 1 : -1;
    const currentindex = inst.stage && STAGE_INDICES[inst.stage];
    if (currentindex !== undefined) {
      const targetstage = stageAt(currentindex + offset);
      if (targetstage !== undefined) {
        SetStage(inst, targetstage.name, shouldgrow ? 'grow' : 'melt');
      }
    }
    // Lua starts it on an ice that has just melted away too; here its component is gone with it.
    if (!inst.isRemoved) {
      inst.components.timer.StartTimer(CONFIG.timer, shouldgrow ? CONFIG.growTime : CONFIG.meltTime);
    }
  }
};

/** Lua 269-277: `local function CleanupTick`. */
const CleanupTick: Lua.CleanupTick = inst => {
  inst._cleanupevent?.();
  inst._cleanupevent = undefined;
  inst._shouldgrow = false;
  if (inst.components.timer.TimerExists(CONFIG.timer)) {
    inst.components.timer.StopTimer(CONFIG.timer);
  }
  inst.components.timer.StartTimer(CONFIG.timer, CONFIG.meltTime);
};

/** Lua 278-286: `local function CleanupForced`. */
const CleanupForced: Lua.CleanupForced = inst => {
  // Lua reads the stage without a check; the event cannot come before the time-0 task sets one.
  if (!inst.IsAsleep() && inst.stage) {
    spawnIceSplash(inst, stageAt(STAGE_INDICES[inst.stage])!.animation);
  }
  inst.remove();
};

/** Lua 288-290: `local function DoWorkedBy_GameThread`. */
const DoWorkedBy_GameThread: Lua.DoWorkedBy_GameThread = (inst, worker, numworks) => {
  inst.components.workable.WorkedBy(worker, numworks);
};

/** Lua 291-300: `local function OnCollide`. */
const OnCollide: Lua.OnCollide = (inst, data) => {
  const other = data.other as PrefabInstance;
  const boat_physics = (other.components as { readonly boatphysics?: BoatPhysics }).boatphysics;
  if (boat_physics !== undefined) {
    const damage_scale = 0.5;
    const hit_velocity = Math.floor(
      (Math.abs(boat_physics.GetVelocity() * data.hit_dot_velocity) * damage_scale) / boat_physics.max_velocity + 0.5,
    );
    if (hit_velocity > 0) {
      // Get off of physics thread.
      inst.DoTaskInTime(0, () => DoWorkedBy_GameThread(inst, other, hit_velocity * CONFIG.workable.workLeft));
    }
  }
};

/** Lua 302-409: `local function fn`. */
function fn(world: SharkboiIceHazardWorld, sprites: SpriteResources): ReturnType<Lua.fn> {
  // The bank and build are the definition's assets; no clip plays until the first stage.
  const inst = new SharkboiIceHazardInstance(
    SHARKBOI_ICE_HAZARD_ID,
    new SpriteState({ name: '', none: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  MakeWaterObstaclePhysics(inst, CONFIG.physics.radius, CONFIG.physics.height, CONFIG.restitution);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  MakeSnowCoveredPristine(inst);
  const floater = MakeInventoryFloatable(inst, 'large', undefined, 0.85);
  floater.bob_percent = 0;
  floater.BindWorld({
    isOceanAtPoint: point => world.isOcean(point),
    SpawnSplash: point => SpawnPrefab('splash', point),
  });
  bindFloatFx(inst, floater, sprites, WORLD_SCALE);
  OnStageDirty(inst);

  inst.SetStage = SetStage;
  addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
  addComponent(inst, 'savedscale', SavedScale);
  addComponent(inst, 'timer', Timer).StartTimer(CONFIG.timer, CONFIG.growTime);

  const workable = addComponent(inst, 'workable', Workable<SharkboiIceHazardInstance>);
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
  const stopTick = TheWorld.ListenForEvent('ms_cleanupticksharkboiarena', () => CleanupTick(inst));
  inst._cleanupevent = stopTick;
  inst.onRemove(stopTick);
  inst.onRemove(TheWorld.ListenForEvent('ms_cleanedupsharkboiarena', () => CleanupForced(inst)));
  inst.ListenForEvent('on_collide', (inst, data) => OnCollide(inst, data as Parameters<Lua.OnCollide>[1]));

  // Make sure we start at a good height for starting in a season when it shouldn't start as full.
  inst.DoTaskInTime(0, () => {
    const season = peekWorldContent(WorldContentKey.Season)?.season;
    if (inst.stage) {
      SetStage(inst, inst.stage);
    } else if (season === 'spring' || season === 'winter') {
      SetStage(inst, 'tall');
    } else {
      SetStage(inst, Math.random() < 0.5 ? 'medium' : 'short');
    }
  });
  return inst;
}

/** Prefab("sharkboi_ice_hazard", fn, assets, prefabs); rock_ice.ts registers the ice_splash it spawns. */
export function sharkboiIceHazardPrefabs(
  world: SharkboiIceHazardWorld,
): Readonly<Record<typeof SHARKBOI_ICE_HAZARD_ID, PrefabEntityDefinition<SharkboiIceHazardInstance>>> {
  return {
    [SHARKBOI_ICE_HAZARD_ID]: {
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

export const sharkboiIceHazardRegistration = {
  create: sharkboiIceHazardPrefabs,
  families: { sharkboiIceHazards: definePrefabIds([SHARKBOI_ICE_HAZARD_ID], true) },
};
