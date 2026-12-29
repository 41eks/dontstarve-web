import { SpriteState } from '@dontstarve-web/display';
import {
  createMemo,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { FindValidPositionByFan } from '../../behaviours/src/simutil';
import { Bedazzlement } from '../../componets/src/bedazzlement';
import type { Burnable } from '../../componets/src/burnable';
import { ChildSpawner, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { Combat, SpringCombatMod } from '../../componets/src/combat';
import { GetEntityTemperature, SetEntityTemperature } from '../../componets/src/componentutil';
import type { Freezable } from '../../componets/src/freezable';
import { GroundCreepEntity, type GroundCreep } from '../../componets/src/groundcreep';
import { Growable, type GrowthStage } from '../../componets/src/growable';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { Shaveable } from '../../componets/src/shaveable';
import { SleepingBag } from '../../componets/src/sleepingbag';
import { UPGRADETYPES, Upgradeable } from '../../componets/src/upgradeable';
import { Workable } from '../../componets/src/workable';
import type { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { loadHiveHealth, saveHiveHealth } from './beehive';
import { addComponent, removeComponent } from './components';
import { AddDebuff } from './debuffs';
import { SPIDERDEN_CONFIG as CONFIG } from './generated/spiderden.schema';
import type * as Lua from './generated/spiderden.schema';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import { addHiveHealth } from './hive';
import { POPULATING, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { FindClosestPlayerToInst } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import { GoToState, SpiderInstance } from './spider';
import { SPIDER_SUMMONED_BUFF_ID } from './spider_buffs';
import {
  DefaultBurnFn,
  MakeMediumBurnable,
  MakeMediumFreezableCharacter,
  MakeMediumPropagator,
  MakeObstaclePhysics,
  RemovePhysicsColliders,
} from './standardcomponents';
import { WORLD_SCALE } from './tile';
import type { FireFxHost } from './treeFire';
import type { PrefabWorldContext } from './worldContext';
import type { WorldFx } from './world_fx';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';
import { TheSim } from './TheSim';

export const SPIDERDEN_ID = 'spiderden' as const;
export const SPIDERDEN_ARCHIVES = [CONFIG.archive, `${CONFIG.frozen.build}.zip`];
export const SPIDERDEN_HEALTH = CONFIG.tuning.SPIDERDEN_HEALTH;
/** The most spiders a den holds: stage 3's in spring, floor(SpringCombatMod(9)). */
export const SPIDERDEN_MAX_SPIDERS = Math.floor(CONFIG.tuning.SPIDERDEN_SPIDERS[2] * CONFIG.tuning.SPRING_COMBAT_MOD);
export const SPIDERDEN_MAX_EMERGENCY_WARRIORS = CONFIG.tuning.SPIDERDEN_EMERGENCY_WARRIORS[2];

const { clips, sounds, tuning } = CONFIG;
/** TUNING.SPAWN_SPIDER_WARRIORS and SPIDERDEN_ENABLED, which the default world settings leave true. */
const SPAWN_SPIDER_WARRIORS = true;
const SPIDERDEN_ENABLED = true;
const SPIDERQUEEN_ID = 'spiderqueen';

/** Lua 23-59 ANIM_DATA and 61-66 LOOT_DATA: SMALL, MEDIUM and LARGE are the recorded stages. */
const [SMALL, MEDIUM, LARGE] = CONFIG.stages;
type SpiderdenAnims = (typeof CONFIG.stages)[number]['anims'];
type SpiderdenStage = 1 | 2 | 3;

/** What the scene injects into every spider den. */
export interface SpiderdenWorld {
  getWatchWorldContent?: GetWatchWorldContent;
  /** TheWorld.GroundCreep, which the den's GroundCreepEntity feeds. */
  groundCreep?: GroundCreep;
  spawnGroundItem?: SpawnGroundItem;
  fire?: FireFxHost;
  fx?: WorldFx;
  /** ThePlayer, for IsNearPlayer. */
  player?: PrefabWorldContext['player'];
  isOcean?(position: { readonly x: number; readonly y: number; readonly z: number }): boolean;
  /** SpawnPrefab of a spider that leaves the den. */
  spawnChild?(prefab: string, position: Vector3): SpiderInstance | undefined;
  /** FindWalkableOffset's test, and SpawnQueen's Map:IsPassableAtPoint. */
  isWalkable?(position: Vector3): boolean;
  /**
   * SpawnPrefab("spiderqueen") (Lua 247). Only a world that has the prefab gives it; a den without it runs with
   * TUNING.SPAWN_SPIDERQUEEN false, the source's own branch for worlds without queens (Lua 269-272).
   */
  spawnQueen?(prefab: typeof SPIDERQUEEN_ID, position: Vector3): PrefabInstance | undefined;
}

/** prefabs/spiderden.lua MakeSpiderDenFn: the components and fields of a den. */
export class SpiderdenInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: Omit<PrefabInstance['components'], 'childspawner'> & {
    health: Health;
    childspawner: ChildSpawner<SpiderdenInstance, SpiderInstance>;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    lootdropper: LootDropper;
    burnable: Burnable;
    freezable: Freezable;
    combat: Combat;
    upgradeable: Upgradeable<SpiderdenInstance>;
    propagator: Propagator;
    growable: Growable;
    inspectable: Inspectable;
    workable: Workable<SpiderdenInstance>;
    hauntable: Hauntable;
    shaveable: Shaveable<SpiderdenInstance>;
    bedazzlement: Bedazzlement;
    sleepingbag?: SleepingBag;
  };
  den!: SpiderdenWorld;
  /** inst.data: its stage is kept here, as the queen stage of growable shares stage 3's state. */
  readonly data: { stage: SpiderdenStage } = { stage: 1 };
  /** inst.anims: the clips of the current growth stage. */
  anims: SpiderdenAnims = SMALL.anims;
  /** OnShaved sets it, which lets a bedazzled den change its upgradeable stage; Bedazzlement:Stop clears it. */
  shaving?: boolean;
  sleep_tasks?: EntityTask[];
  /** SetStage's deferred SetRadius while a load populates. */
  loadtask?: EntityTask;
  scrapbook_anim = CONFIG.scrapbookAnim;
  scrapbook_hidesymbol = [CONFIG.hiddenSymbol];
  /** inst.entity:AddGroundCreepEntity(), when the world has a GroundCreep. */
  GroundCreepEntity?: GroundCreepEntity;
  /** TheWorld.state.iscaveday: the clock's day phase, the cave clock not being separate. */
  iscaveday?: ReadonlySignal<boolean>;
  SummonChildren!: Lua.SummonChildren;
}

/** TUNING.SPAWN_SPIDERQUEEN. */
const SPAWN_SPIDERQUEEN = (inst: SpiderdenInstance): boolean => inst.den.spawnQueen !== undefined;

/** GroundCreepEntity:SetRadius(TUNING.SPIDERDEN_CREEP_RADIUS[inst.data.stage]). */
function SetCreepRadius(inst: SpiderdenInstance): void {
  inst.GroundCreepEntity?.SetRadius(tuning.SPIDERDEN_CREEP_RADIUS[inst.data.stage - 1]! * WORLD_SCALE);
}

/** inst.AnimState:OverrideSymbol("swap_frozen", "frozen", "frozen"). */
function OverrideFrozen(inst: SpiderdenInstance): void {
  const { symbol, build, source } = CONFIG.frozen;
  inst.sprite.setSymbolOverride(symbol, `${build}.zip`, source);
}

// Lua 68-70: the tent_sleep sound is commented out in the source, so the task plays nothing.
const PlaySleepLoopSoundTask: Lua.PlaySleepLoopSoundTask = () => {};

// Lua 72-79
const stopsleepsound: Lua.stopsleepsound = inst => {
  if (inst.sleep_tasks !== undefined) {
    for (const task of inst.sleep_tasks) {
      task.Cancel();
    }
    inst.sleep_tasks = undefined;
  }
};

// Lua 81-88
const startsleepsound: Lua.startsleepsound = (inst, len) => {
  stopsleepsound(inst);
  inst.sleep_tasks = [
    inst.DoPeriodicTask(len, () => PlaySleepLoopSoundTask(inst, undefined), 33 * FRAMES),
    inst.DoPeriodicTask(len, () => PlaySleepLoopSoundTask(inst, undefined), 47 * FRAMES),
  ];
};

// Lua 90-101
const temperaturetick: Lua.temperaturetick = (_inst, sleeper) => {
  // Lua 91
  const ent_temp = GetEntityTemperature(sleeper.inst);
  // Lua 92
  if (ent_temp !== undefined) {
    // Not ported (Lua 93-96): the inst.is_cooling branch; nothing in the scripts sets is_cooling on a den.
    // Lua 97-99
    if (ent_temp < tuning.SLEEP_TARGET_TEMP_TENT) {
      SetEntityTemperature(sleeper.inst, ent_temp + tuning.SLEEP_TEMP_PER_TICK);
    }
  }
};

// Lua 103-108
const onwake: Lua.onwake = inst => {
  inst.AnimState.PlayAnimation(clips.cocoon_enter.name);
  inst.AnimState.PushAnimation(inst.anims.idle, true);
  inst.SoundEmitter.PlaySound(sounds.out.event);
  stopsleepsound(inst);
};

// Lua 110-115
const onsleep: Lua.onsleep = inst => {
  inst.AnimState.PlayAnimation(clips.cocoon_enter.name);
  inst.AnimState.PushAnimation(clips.cocoon_sleep_loop.name, true);
  inst.SoundEmitter.PlaySound(sounds.in.event);
  startsleepsound(inst, CONFIG.cocoonEnterSeconds);
};

// Lua 117-132
const AddSleepingBag: Lua.AddSleepingBag = inst => {
  // Lua 118-120
  const sleepingbag = inst.components.sleepingbag ?? addComponent(inst, 'sleepingbag', SleepingBag);

  // Lua 122-123
  sleepingbag.onsleep = (_bag, sleeper) => onsleep(inst, sleeper);
  sleepingbag.onwake = (_bag, sleeper, nostatechange) => onwake(inst, sleeper, nostatechange);

  // Lua 125-127
  sleepingbag.health_tick = CONFIG.sleepingbag.health_tick;
  sleepingbag.hunger_tick = CONFIG.sleepingbag.hunger_tick;
  sleepingbag.dryingrate = CONFIG.sleepingbag.dryingrate;

  // Lua 129
  sleepingbag.SetTemperatureTickFn((_bag, sleeper) => temperaturetick(inst, sleeper));

  // Lua 131
  inst.addTag('tent');
};

// Lua 134-140
const RemoveSleepingBag: Lua.RemoveSleepingBag = inst => {
  if (inst.components.sleepingbag !== undefined) {
    inst.components.sleepingbag.DoWakeUp();
    removeComponent(inst, 'sleepingbag');
    inst.removeTag('tent');
  }
};

// Lua 142-176
const SetStage: Lua.SetStage = (inst, stage, skip_anim) => {
  // Lua 144-157. The queen's stage 4 never reaches here: AttemptMakeQueen configures stage 3 itself.
  if (stage <= 3 && inst.components.childspawner !== undefined) {
    const { childspawner, health } = inst.components;
    inst.SoundEmitter.PlaySound(sounds.spiderLair_grow.event);
    childspawner.SetMaxChildren(Math.floor(SpringCombatMod(tuning.SPIDERDEN_SPIDERS[stage - 1]!)));
    childspawner.SetMaxEmergencyChildren(tuning.SPIDERDEN_EMERGENCY_WARRIORS[stage - 1]!);
    childspawner.SetEmergencyRadius(tuning.SPIDERDEN_EMERGENCY_RADIUS[stage - 1]!);
    health.SetMaxHealth(tuning.SPIDERDEN_HEALTH[stage - 1]!);

    inst.minimap.SetIcon(CONFIG.stages[stage - 1]!.minimapIcon);

    if (!skip_anim) {
      inst.AnimState.PlayAnimation(inst.anims.init);
      inst.AnimState.PushAnimation(inst.anims.idle, true);
    }
  }

  // Lua 159-160
  inst.components.upgradeable.SetStage(stage);
  inst.data.stage = stage as SpiderdenStage;

  // Lua 162-175
  if (POPULATING) {
    inst.loadtask ??= inst.DoTaskInTime(0, () => {
      if (inst.GetCurrentPlatform() === undefined) {
        SetCreepRadius(inst);
      }
      inst.loadtask = undefined;
    });
  } else if (inst.GetCurrentPlatform() === undefined) {
    SetCreepRadius(inst);
  }
};

/** What SetSmall, SetMedium and SetLarge (Lua 178-226) share; their numbers are the recorded stage's. */
function ConfigureStage(inst: SpiderdenInstance, stage: SpiderdenStage, config: (typeof CONFIG.stages)[number]): void {
  inst.anims = config.anims;
  SetStage(inst, stage, undefined);
  inst.components.lootdropper.SetLoot(config.loot);

  if (inst.components.burnable !== undefined) {
    inst.components.burnable.SetFXLevel(config.burnable.level);
    inst.components.burnable.SetBurnTime(config.burnable.time);
  }

  if (inst.components.freezable !== undefined) {
    inst.components.freezable.SetShatterFXLevel(config.freezable.level);
    inst.components.freezable.SetResistance(config.freezable.resistance);
  }
}

// Lua 178-192
const SetSmall: Lua.SetSmall = inst => ConfigureStage(inst, 1, SMALL);

// Lua 194-208
const SetMedium: Lua.SetMedium = inst => ConfigureStage(inst, 2, MEDIUM);

// Lua 210-226
const SetLarge: Lua.SetLarge = inst => {
  ConfigureStage(inst, 3, LARGE);
  AddSleepingBag(inst);
};

// Lua 228-230
const PlayLegBurstSound: Lua.PlayLegBurstSound = inst => {
  inst.SoundEmitter.PlaySound(sounds.legburst.event);
};

// Lua 232-254
const SpawnQueen: Lua.SpawnQueen = (inst, should_duplicate) => {
  // Lua 233-240. Not ported: Map:IsPointNearHole; the project's map has no holes.
  const { x, z } = inst.getPosition();
  const at = (offset: { x: number; z: number }) => new Vector3(x + offset.x, 0, z + offset.z);
  const offs = FindValidPositionByFan(
    Math.random() * 2 * Math.PI,
    1.25 * WORLD_SCALE,
    5,
    offset => inst.den.isWalkable?.(at(offset)) ?? true,
  );

  // Lua 242-248
  const queen = inst.den.spawnQueen?.(SPIDERQUEEN_ID, at(offs?.offset ?? { x: 0, z: 0 }));
  // Lua 249
  queen?.sg?.goToState('birth');

  // Lua 251-253
  if (!should_duplicate) {
    inst.remove();
  }
};

// Lua 256-260
const RescheduleGrowth: Lua.RescheduleGrowth = (inst, checkstage, time) => {
  if (inst.components.growable.GetStage() === checkstage) {
    inst.components.growable.StartGrowing(time);
  }
};

// Lua 263-316
const AttemptMakeQueen: Lua.AttemptMakeQueen = inst => {
  // Lua 264-267: a failsafe after burning
  if (inst.components.growable === undefined) {
    return undefined;
  }

  // Lua 269-272
  if (!SPAWN_SPIDERQUEEN(inst)) {
    SetLarge(inst);
    return undefined;
  }

  // Lua 274-277: got here directly (probably by loading), so reconfigure to the level 3 state.
  if (inst.data.stage !== 3) {
    SetLarge(inst);
  }

  // Lua 279-281
  if (inst.hasTag('bedazzled')) {
    return undefined;
  }

  // Lua 283-285
  if (inst.components.sleepingbag?.InUse()) {
    return undefined;
  }

  // Lua 287-291: inst:IsNearPlayer(30)
  if (FindClosestPlayerToInst(inst, 30 * WORLD_SCALE) === undefined) {
    inst.components.growable.SetStage(3);
    const time = 60 + Math.floor(Math.random() * 60) + 1;
    inst.DoTaskInTime(0, () => RescheduleGrowth(inst, 3, time));
    return undefined;
  }

  // Lua 293-297
  const num_dens = TheSim.FindEntities(
    inst.position.x,
    inst.position.y,
    inst.position.z,
    tuning.SPIDERDEN_QUEEN_RANGE_CHECK * WORLD_SCALE,
    undefined,
    undefined,
    CONFIG.denCheck.oneOf,
  ).length;

  // Lua 299-300
  inst.components.growable.SetStage(1);
  RemoveSleepingBag(inst);

  // Lua 302-304: burst_pst's omitted loop does not loop, since cocoon_small follows it.
  inst.AnimState.PlayAnimation(clips.cocoon_large_burst.name);
  inst.AnimState.PushAnimation(clips.cocoon_large_burst_pst.name, false);
  inst.AnimState.PushAnimation(clips.cocoon_small.name, true);

  // Lua 306-309
  PlayLegBurstSound(inst);
  inst.DoTaskInTime(5 * FRAMES, PlayLegBurstSound);
  inst.DoTaskInTime(15 * FRAMES, PlayLegBurstSound);
  inst.DoTaskInTime(35 * FRAMES, () => SpawnQueen(inst, num_dens < tuning.SPIDERDEN_QUEEN_CAP));

  // Lua 315
  return true;
};

// Lua 318-325
const onspawnspider: Lua.onspawnspider = (inst, spider) => {
  // Lua 319-321: every ported spider graph has a taunt state.
  GoToState(spider, 'taunt');
  if (inst.hasTag('bedazzled')) {
    inst.components.bedazzlement.PacifySpiders();
  }
};

// Lua 327-338
const OnKilled: Lua.OnKilled = inst => {
  inst.AnimState.PlayAnimation(clips.cocoon_dead.name);
  if (inst.components.childspawner !== undefined) {
    inst.components.childspawner.ReleaseAllChildren();
  }
  RemovePhysicsColliders(inst);

  inst.SoundEmitter.KillSound(sounds.spidernest_LP.handle);

  inst.SoundEmitter.PlaySound(sounds.spiderLair_destroy.event);
  inst.components.lootdropper.DropLoot(inst.getPosition());
};

// Lua 340-342
const IsDefender: Lua.IsDefender = child => child.prefab === 'spider_warrior';

// Lua 344-379
const SpawnDefenders: Lua.SpawnDefenders = (inst, attacker) => {
  if (!inst.components.health.IsDead()) {
    // Lua 346-348: the idle's omitted loop shows its single frame either way; the den's idle loops everywhere else.
    inst.SoundEmitter.PlaySound(sounds.spiderLair_hit.event);
    inst.AnimState.PlayAnimation(inst.anims.hit_combat);
    inst.AnimState.PushAnimation(inst.anims.idle, true);

    const { childspawner } = inst.components;
    if (childspawner !== undefined) {
      // Lua 351-357
      const max_release_per_stage = [2, 4, 6];
      let num_to_release = Math.min(max_release_per_stage[inst.data.stage - 1] ?? 1, childspawner.childreninside);
      let num_warriors = Math.min(num_to_release, tuning.SPIDERDEN_WARRIORS[inst.data.stage - 1]!);

      num_to_release = Math.floor(SpringCombatMod(num_to_release));
      num_warriors = Math.floor(SpringCombatMod(num_warriors));
      num_warriors = num_warriors - childspawner.CountChildrenOutside(IsDefender);

      // Lua 359-368
      for (let k = 1; k <= num_to_release; k++) {
        childspawner.childname =
          SPAWN_SPIDER_WARRIORS && k <= num_warriors && !inst.hasTag('bedazzled') ? 'spider_warrior' : 'spider';

        const spider = childspawner.SpawnChild(attacker);
        if (spider !== undefined && attacker !== undefined && spider.components.combat !== undefined) {
          spider.components.combat.BlankOutAttacks(1.5 + Math.random() * 2);
        }
      }

      // Lua 370-376
      childspawner.childname = 'spider';
      if (!inst.hasTag('bedazzled')) {
        const emergencyspider = childspawner.TrySpawnEmergencyChild(attacker);
        if (emergencyspider !== undefined) {
          emergencyspider.components.combat.BlankOutAttacks(1.5 + Math.random() * 2);
        }
      }
    }
  }
};

// Lua 381-392
const OnHit: Lua.OnHit = (inst, attacker) => {
  SpawnDefenders(inst, attacker);
  if (inst.components.sleepingbag) {
    inst.components.sleepingbag.DoWakeUp();
  }

  if (inst.hasTag('bedazzled')) {
    inst.DoTaskInTime(inst.anims.bedazzle_drop_timing * FRAMES, () => inst.components.bedazzlement.Stop());
  }
};

// Lua 394-396
const IsInvestigator: Lua.IsInvestigator = child =>
  child.components.knownlocations.GetLocation('investigate') !== undefined;

// Lua 398-425
const SpawnInvestigators: Lua.SpawnInvestigators = (inst, data) => {
  if (
    !inst.components.health.IsDead() &&
    !(inst.components.freezable !== undefined && inst.components.freezable.IsFrozen())
  ) {
    // Lua 400-401
    inst.AnimState.PlayAnimation(inst.anims.hit);
    inst.AnimState.PushAnimation(inst.anims.idle, true);

    const { childspawner } = inst.components;
    if (childspawner !== undefined) {
      // Lua 404-409
      const max_release_per_stage = [1, 2, 3];
      let num_to_release = Math.min(max_release_per_stage[inst.data.stage - 1] ?? 1, childspawner.childreninside);
      num_to_release = Math.floor(SpringCombatMod(num_to_release));

      const num_investigators = childspawner.CountChildrenOutside(IsInvestigator);
      num_to_release = num_to_release - num_investigators;

      // Lua 411
      const targetpos = data?.target?.getPosition().clone();

      // Lua 413-418
      for (let i = 1; i <= num_to_release; i++) {
        const spider = childspawner.SpawnChild();
        if (spider !== undefined && targetpos !== undefined && spider.components.knownlocations !== undefined) {
          spider.components.knownlocations.RememberLocation('investigate', targetpos);
        }
      }

      // Lua 420-422
      if (inst.hasTag('bedazzled')) {
        inst.components.bedazzlement.PacifySpiders();
      }
    }
  }
};

// Lua 427-447
const SummonChildren: Lua.SummonChildren = inst => {
  if (
    !inst.components.health.IsDead() &&
    !(inst.components.freezable !== undefined && inst.components.freezable.IsFrozen())
  ) {
    inst.AnimState.PlayAnimation(inst.anims.hit);
    inst.AnimState.PushAnimation(inst.anims.idle, true);

    if (inst.components.childspawner !== undefined) {
      // Lua 434-440
      for (const child_released of inst.components.childspawner.ReleaseAllChildren()) {
        AddDebuff(child_released, SPIDER_SUMMONED_BUFF_ID, SPIDER_SUMMONED_BUFF_ID);
      }

      // Lua 442-444
      if (inst.hasTag('bedazzled')) {
        inst.components.bedazzlement.PacifySpiders();
      }
    }
  }
};

// Lua 449-456
const StartSpawning: Lua.StartSpawning = inst => {
  if (
    inst.components.childspawner !== undefined &&
    !(inst.components.freezable !== undefined && inst.components.freezable.IsFrozen()) &&
    !inst.iscaveday?.value
  ) {
    inst.components.childspawner.StartSpawning();
  }
};

// Lua 458-462
const StopSpawning: Lua.StopSpawning = inst => {
  if (inst.components.childspawner !== undefined) {
    inst.components.childspawner.StopSpawning();
  }
};

// Lua 464-466
const OnExtinguish: Lua.OnExtinguish = inst => {
  inst.SoundEmitter.PlaySound(sounds.spidernest_LP.event, sounds.spidernest_LP.handle);
};

// Lua 468-479
const OnIgnite: Lua.OnIgnite = inst => {
  if (inst.components.childspawner !== undefined) {
    SpawnDefenders(inst, undefined);
  }

  if (inst.components.sleepingbag) {
    inst.components.sleepingbag.DoWakeUp();
  }

  inst.SoundEmitter.KillSound(sounds.spidernest_LP.handle);
  DefaultBurnFn(inst);
};

// Lua 481-495
const OnFreeze: Lua.OnFreeze = inst => {
  inst.SoundEmitter.PlaySound(sounds.freezecreature.event);
  inst.AnimState.PlayAnimation(inst.anims.freeze, true);
  OverrideFrozen(inst);

  StopSpawning(inst);

  if (inst.components.sleepingbag) {
    inst.components.sleepingbag.DoWakeUp();
  }

  if (inst.components.growable !== undefined) {
    inst.components.growable.Pause();
  }
};

// Lua 497-501
const OnThaw: Lua.OnThaw = inst => {
  inst.AnimState.PlayAnimation(inst.anims.thaw, true);
  inst.SoundEmitter.PlaySound(sounds.freezethaw.event, sounds.freezethaw.handle);
  OverrideFrozen(inst);
};

// Lua 503-513
const OnUnFreeze: Lua.OnUnFreeze = inst => {
  inst.AnimState.PlayAnimation(inst.anims.idle, true);
  inst.SoundEmitter.KillSound(sounds.freezethaw.handle);
  inst.sprite.setSymbolOverride(CONFIG.frozen.symbol);

  StartSpawning(inst);

  if (inst.components.growable !== undefined) {
    inst.components.growable.Resume();
  }
};

// Lua 515-525
const GetSmallGrowTime: Lua.GetSmallGrowTime = () => tuning.SPIDERDEN_GROW_TIME[0] * (1 + Math.random());
const GetMedGrowTime: Lua.GetMedGrowTime = () => tuning.SPIDERDEN_GROW_TIME[1] * (1 + Math.random());
const GetLargeGrowTime: Lua.GetLargeGrowTime = () => tuning.SPIDERDEN_GROW_TIME_QUEEN * (1 + Math.random());

// Lua 527-529
const OnEntityWake: Lua.OnEntityWake = inst => {
  inst.SoundEmitter.PlaySound(sounds.spidernest_LP.event, sounds.spidernest_LP.handle);
};

// Lua 531-533
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter.KillSound(sounds.spidernest_LP.handle);
};

// Lua 535-541
const OnIsCaveDay: Lua.OnIsCaveDay = (inst, iscaveday) => {
  if (iscaveday) {
    StopSpawning(inst);
  } else {
    StartSpawning(inst);
  }
};

// Lua 543-546
const OnInit: Lua.OnInit = inst => {
  const { iscaveday } = inst;
  if (iscaveday) {
    let last = iscaveday.value;
    inst.onRemove(
      createRenderEffect(() => {
        const next = iscaveday.get();
        if (next !== last) {
          last = next;
          untrack(() => OnIsCaveDay(inst, next));
        }
      }),
    );
  }
  OnIsCaveDay(inst, iscaveday?.value ?? false);
};

// Lua 548-551
const OnStageAdvance: Lua.OnStageAdvance = inst => {
  inst.components.growable.DoGrowth();
  return true;
};

// Lua 553-558
const OnUpgrade: Lua.OnUpgrade = inst => {
  inst.AnimState.PlayAnimation(inst.anims.hit);
  inst.AnimState.PushAnimation(inst.anims.idle, true);
  inst.SoundEmitter.PlaySound(sounds.spiderden_upgrade.event);
};

// Lua 560-566
const CanUpgrade: Lua.CanUpgrade = inst => {
  if (inst.hasTag('bedazzled') && !inst.shaving) {
    return [false, 'BEDAZZLED'];
  }

  return [inst.GetCurrentPlatform() === undefined];
};

/** Lua 568-574, bound to the den the growable passes back. */
const growth_stages = (inst: SpiderdenInstance): readonly GrowthStage[] => [
  { name: 'small', time: () => GetSmallGrowTime(inst), fn: () => SetSmall(inst) },
  { name: 'med', time: () => GetMedGrowTime(inst), fn: () => SetMedium(inst) },
  {
    name: 'large',
    time: () => GetLargeGrowTime(inst),
    fn: () => SetLarge(inst),
    multiplier: tuning.SPIDERDEN_GROW_TIME_QUEEN * 2,
  },
  { name: 'queen', fn: () => void AttemptMakeQueen(inst) },
];

// Lua 576-578
const CanTarget: Lua.CanTarget = guy => !guy.components.health!.IsDead();

// Lua 582-606
const OnHaunt: Lua.OnHaunt = inst => {
  // Lua 583-596
  if (Math.random() <= tuning.HAUNT_CHANCE_HALF) {
    const { radius, must, cant } = CONFIG.hauntTarget;
    // simutil.lua FindEntity: the nearest visible one that passes the test, other than the den
    const target = TheSim.FindEntities(
      inst.position.x,
      inst.position.y,
      inst.position.z,
      radius * WORLD_SCALE,
      must,
      cant,
    ).find(guy => guy !== inst && guy.IsVisible() && CanTarget(guy));
    if (target !== undefined) {
      SpawnDefenders(inst, target);
      inst.components.hauntable.SetHauntValueForHaunt(tuning.HAUNT_MEDIUM);
      return true;
    }
  }

  // Lua 598-603
  if (inst.data.stage === 3 && Math.random() <= tuning.HAUNT_CHANCE_RARE && AttemptMakeQueen(inst)) {
    inst.components.hauntable.SetHauntValueForHaunt(tuning.HAUNT_LARGE);
    return true;
  }

  // Lua 605
  return false;
};

// Lua 608-626
const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  const { growable, childspawner, upgradeable } = inst.components;
  if (inst.GetCurrentPlatform()) {
    if (growable) {
      growable.StopGrowing();
    }

    if (childspawner) {
      childspawner.StopRegen();
    }

    inst.GroundCreepEntity?.SetRadius(0);

    upgradeable.SetStage(1); // Force update upgradeable tags.
  } else if (childspawner) {
    childspawner.StartRegen();
  }
};

// Lua 628-630
const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  WorldSettings_ChildSpawner_PreLoad(inst, data, tuning.SPIDERDEN_RELEASE_TIME, tuning.SPIDERDEN_REGEN_TIME);
};

// Lua 632-635
const CanShave: Lua.CanShave = (inst, shaver) => ({
  ok:
    shaver.hasTag('spiderwhisperer') &&
    !inst.components.health.IsDead() &&
    !inst.components.burnable.IsBurning() &&
    !inst.components.freezable.IsFrozen(),
});

// Lua 637-662
const OnShaved: Lua.OnShaved = (inst, shaver) => {
  const stage = inst.data.stage;
  if (stage === 1) {
    // Lua 640-641
    SpawnDefenders(inst, shaver instanceof PrefabInstance ? shaver : undefined);
    inst.components.health.Kill();
  } else {
    // Lua 643-648
    inst.shaving = true;
    const downgraded_stage = stage - 1;

    if (downgraded_stage < 3) {
      RemoveSleepingBag(inst);
    }

    // Lua 650-652
    inst.components.growable.SetStage(downgraded_stage);
    SetStage(inst, downgraded_stage, true);
    inst.components.upgradeable.numupgrades = 0;

    // Lua 654-657
    const anim = downgraded_stage === 2 ? clips.shave_large_to_medium.name : clips.shave_medium_to_small.name;
    inst.AnimState.PlayAnimation(anim);
    inst.AnimState.PushAnimation(inst.anims.idle, true);
    inst.SoundEmitter.PlaySound(sounds.downgrade.event);
    // Lua 658-660
    if (inst.hasTag('bedazzled')) {
      inst.DoTaskInTime(15 * FRAMES, () => inst.components.bedazzlement.Stop());
    }
  }
};

// Lua 664-670
const OnGoHome: Lua.OnGoHome = (_, child) => {
  // Drops the hat before it goes home if it has any
  const hat = child.components.inventory.GetEquippedItem('head');
  if (hat !== null) {
    child.components.inventory.DropItem(hat);
  }
};

// Lua 672-685
const OnWork: Lua.OnWork = (inst, worker, _workleft, numworks) => {
  if (!inst.components.health.IsDead()) {
    const hp = inst.components.health.currenthealth;
    let delta: number = tuning.SPIDERDEN_HEALTH[0];
    if (numworks <= 0 && delta >= hp) {
      delta = hp - 1;
    }
    inst.components.workable.SetWorkLeft(10);
    inst.components.health.DoDelta(-delta);
    if (!inst.components.health.IsDead()) {
      OnHit(inst, worker);
    }
  }
};

/**
 * childspawner.lua DoSpawnChild (Lua 532-577): SpawnPrefab(prefab) at a walkable point 0.5 past the den's physics
 * radius, in one of 8 directions from a random start, targeting the release's target. Not ported: allowboats, as the
 * walkable test takes land alone, and InheritWorldWetnessAtTarget (Lua 562-564).
 */
function SpawnChild(inst: SpiderdenInstance, prefab: string, target: unknown): SpiderInstance | undefined {
  const { x, z } = inst.getPosition();
  const at = (offset: { x: number; z: number }) => new Vector3(x + offset.x, 0, z + offset.z);
  const found = FindValidPositionByFan(
    Math.random() * 2 * Math.PI,
    (0.5 + CONFIG.physics.radius) * WORLD_SCALE,
    8,
    offset => inst.den.isWalkable?.(at(offset)) ?? true,
  );
  if (!found) {
    return undefined;
  }
  const child = inst.den.spawnChild?.(prefab, at(found.offset));
  if (target instanceof PrefabInstance) {
    child?.components.combat.SetTarget(target);
  }
  return child;
}

/** Lua 687-837: the constructor of spiderden (den_level 1), spiderden_2 and spiderden_3. */
const MakeSpiderDenFn =
  (den_level: SpiderdenStage) =>
  (world: SpiderdenWorld): ReturnType<ReturnType<Lua.MakeSpiderDenFn>> => {
    const inst = new SpiderdenInstance(SPIDERDEN_ID, new SpriteState({ name: CONFIG.idleAnimation, billboard: true }));
    inst.den = world;
    inst.BindWorld({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: world.fx,
      fire: world.fire,
      player: world.player,
      spawnGroundItem: world.spawnGroundItem,
      isOcean: world.isOcean,
    });
    // Lua 693-696
    if (world.groundCreep) {
      const creep = new GroundCreepEntity(inst, world.groundCreep);
      inst.GroundCreepEntity = creep;
      inst.onRemove(() => creep.OnRemoveFromEntity());
    }
    inst.AddSoundEmitter();

    // Lua 698-700: MakeObstaclePhysics's blocker tag is the first of the recorded tags; the body is the definition's.
    // Not ported (Lua 698): SetDeploySmartRadius(1); the placement test takes the physics radius.
    inst.physicsRadiusOverride = CONFIG.physics.radius;

    // Lua 702-707: the bank and build are the definition's assets.
    inst.minimap.SetIcon(CONFIG.stages[den_level - 1]!.minimapIcon);
    inst.AnimState.PlayAnimation(CONFIG.idleAnimation, true);
    inst.sprite.setSymbolHidden(CONFIG.hiddenSymbol, true);

    // Lua 700, 709-717
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }

    // Lua 733-734
    addHiveHealth(inst, CONFIG.health);

    // Lua 737-757
    const childspawner = addComponent(inst, 'childspawner', ChildSpawner<SpiderdenInstance, SpiderInstance>);
    childspawner.childname = 'spider';
    childspawner.SetRegenPeriod(tuning.SPIDERDEN_REGEN_TIME);
    childspawner.SetSpawnPeriod(tuning.SPIDERDEN_RELEASE_TIME);
    childspawner.SetGoHomeFn(OnGoHome);
    childspawner.ConfigureRelease({
      valid: () => inst.isValid() && !inst.components.health.IsDead(),
      nearbyPlayers: radius =>
        TheSim.FindEntities(
          inst.position.x,
          inst.position.y,
          inst.position.z,
          radius * WORLD_SCALE,
          ['player'],
          ['playerghost'],
        ).length,
      spawn: (prefab, target) => SpawnChild(inst, prefab, target),
      resolve: child => (child instanceof SpiderInstance ? child : undefined),
    });

    const { ChildSpawner_SpawnPeriod, ChildSpawner_RegenPeriod } = CONFIG.timers;
    WorldSettings_ChildSpawner_SpawnPeriod(inst, ChildSpawner_SpawnPeriod.duration, ChildSpawner_SpawnPeriod.enabled);
    WorldSettings_ChildSpawner_RegenPeriod(inst, ChildSpawner_RegenPeriod.duration, ChildSpawner_RegenPeriod.enabled);
    if (!SPIDERDEN_ENABLED) {
      childspawner.childreninside = 0;
    }

    childspawner.allowboats = true;

    childspawner.emergencychildname = SPAWN_SPIDER_WARRIORS ? 'spider_warrior' : 'spider';
    childspawner.emergencychildrenperplayer = 1;
    childspawner.canemergencyspawn = SPIDERDEN_ENABLED;

    childspawner.SetSpawnedFn(onspawnspider);
    inst.ListenForEvent('creepactivate', SpawnInvestigators);
    inst.SummonChildren = SummonChildren;

    // Lua 760
    addComponent(
      inst,
      'lootdropper',
      LootDropper,
      world.spawnGroundItem ? groundLootSpawner({ spawnGroundItem: world.spawnGroundItem }) : () => undefined,
    );

    // Lua 764-766
    MakeMediumBurnable(inst);
    inst.components.burnable.SetOnIgniteFn(() => OnIgnite(inst));
    inst.components.burnable.SetOnExtinguishFn(() => OnExtinguish(inst));

    // Lua 770-773
    MakeMediumFreezableCharacter(inst);
    inst.ListenForEvent('freeze', OnFreeze);
    inst.ListenForEvent('onthaw', OnThaw);
    inst.ListenForEvent('unfreeze', OnUnFreeze);

    // Lua 776
    const cycle = world.getWatchWorldContent?.(WorldContentKey.Cycle, stop => inst.onRemove(stop));
    if (cycle) {
      const iscaveday = createMemo(() => cycle.get() === 'day');
      inst.onRemove(() => iscaveday.dispose());
      inst.iscaveday = iscaveday;
    }
    inst.DoTaskInTime(0, OnInit);

    // Lua 780-782
    addComponent(inst, 'combat', Combat).SetOnHit((_owner, attacker) =>
      OnHit(inst, attacker instanceof PrefabInstance ? attacker : undefined),
    );
    inst.ListenForEvent('death', OnKilled);

    // Lua 786-790
    const upgradeable = addComponent(inst, 'upgradeable', Upgradeable);
    upgradeable.upgradetype = UPGRADETYPES.SPIDER;
    upgradeable.onupgradefn = OnUpgrade;
    upgradeable.onstageadvancefn = OnStageAdvance;
    upgradeable.SetCanUpgradeFn(CanUpgrade);

    // Lua 793
    MakeMediumPropagator(inst);

    // Lua 796-800
    const growable = addComponent(inst, 'growable', Growable, world.getWatchWorldContent);
    growable.springgrowth = true;
    growable.stages = growth_stages(inst);
    growable.SetStage(den_level);
    growable.StartGrowing();

    // Lua 803
    addComponent(inst, 'inspectable', Inspectable);

    // Lua 805-807
    const workable = addComponent(inst, 'workable', Workable<SpiderdenInstance>);
    workable.SetWorkAction(undefined);
    workable.SetOnWorkCallback((_inst, worker, workleft, numworks) =>
      OnWork(inst, worker instanceof PrefabInstance ? worker : undefined, workleft, numworks),
    );

    // Lua 809-811
    const hauntable = addComponent(inst, 'hauntable', Hauntable);
    hauntable.SetCooldown(CONFIG.hauntCooldown);
    hauntable.SetOnHauntFn(() => OnHaunt(inst));

    // Lua 813-816
    const shaveable = addComponent(inst, 'shaveable', Shaveable<SpiderdenInstance>, (prefab, position, fling) =>
      world.spawnGroundItem?.({ ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1 }, position, { fling }),
    );
    shaveable.SetPrize('silk', 1);
    shaveable.can_shave_test = CanShave;
    shaveable.on_shaved = OnShaved;

    // Lua 818
    addComponent(inst, 'bedazzlement', Bedazzlement);

    // Lua 820-824
    inst.DoTaskInTime(0, () => {
      if (inst.components.growable.GetStage() >= 3) {
        AddSleepingBag(inst);
      }
    });

    // Lua 826-829
    inst.OnEntitySleep = OnEntitySleep;
    inst.OnEntityWake = OnEntityWake;
    inst.OnLoadPostPass = OnLoadPostPass;
    inst.OnPreLoad = OnPreLoad;
    // health:OnSave, kept as the record's `{ current, maximum }` like the other structures; the source has no OnSave.
    inst.OnSave = saveHiveHealth;
    inst.OnLoad = loadHiveHealth;

    // Lua 831-833
    if (!POPULATING) {
      inst.DoTaskInTime(0, OnLoadPostPass);
    }

    return inst;
  };

/**
 * Lua 840-842. Only `spiderden` is registered: SetPrefabName (Lua 719) saves every level under it, and spiderden_2 and
 * spiderden_3 only start at another den_level.
 */
export function spiderdenPrefabs(
  world: SpiderdenWorld,
): Readonly<Record<typeof SPIDERDEN_ID, PrefabEntityDefinition<SpiderdenInstance>>> {
  const fn = MakeSpiderDenFn(1);
  return {
    [SPIDERDEN_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: SPIDERDEN_ARCHIVES,
        bank: CONFIG.bank,
      },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const spiderdenRegistration = {
  create: spiderdenPrefabs,
  families: { spiderDens: definePrefabIds([SPIDERDEN_ID], true) },
};
