// Scaffold from prefabs/tent.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { GetEntityTemperature, SetEntityTemperature } from '../../componets/src/componentutil';
import { FiniteUses } from '../../componets/src/finiteuses';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { SleepingBag } from '../../componets/src/sleepingbag';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/tent.schema';
import { TENT_CONFIG as CONFIG } from './generated/tent.schema';
import { PrefabInstance, type EntityTask } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeHauntableWork,
  MakeLargeBurnable,
  MakeMediumPropagator,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  onloadBurnt,
  onsaveBurnt,
  SetLunarHailBuildupAmountLarge,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';

export const TENT_ID = CONFIG.prefab;
/** TUNING.TENT_USES. */
export const TENT_USES = CONFIG.maxUses;

const CLIPS = CONFIG.clips;
const CLIP_LENGTHS: ReadonlyMap<string, number> = new Map(Object.entries(CONFIG.clipSeconds));
const { sounds, tuning } = CONFIG;
const declaration: BuildingDeclaration = definitions.animatedBuildings.tent;

/** Lua 246: MakePlacer("tent_placer", "tent", "tent", "idle"). */
export const TENT_PLACER = buildingPlacer(declaration, CONFIG.placer.bank);

/** The inst tent.lua's common_fn makes. */
export class TentInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] & { finiteuses: FiniteUses };
  sleep_tasks?: EntityTask[];
  /** The clip a tent loops while it is slept in; the siesta hut sets none. */
  sleep_anim?: string;
}

/** Lua 16-18: `local function PlaySleepLoopSoundTask`. */
const PlaySleepLoopSoundTask: Lua.PlaySleepLoopSoundTask = inst => {
  // Lua 17
  inst.SoundEmitter.PlaySound(sounds.sleeping);
};

/** Lua 20-27: `local function stopsleepsound`. */
const stopsleepsound: Lua.stopsleepsound = inst => {
  // Lua 21
  if (inst.sleep_tasks !== undefined) {
    // Lua 22-24
    for (const v of inst.sleep_tasks) {
      v.Cancel();
    }
    // Lua 25
    inst.sleep_tasks = undefined;
  }
};

/** Lua 29-36: `local function startsleepsound`. */
const startsleepsound: Lua.startsleepsound = (inst, len) => {
  // Lua 30
  stopsleepsound(inst);
  // Lua 31-35
  inst.sleep_tasks = [
    inst.DoPeriodicTask(len, () => PlaySleepLoopSoundTask(inst, undefined), 33 * FRAMES),
    inst.DoPeriodicTask(len, () => PlaySleepLoopSoundTask(inst, undefined), 47 * FRAMES),
  ];
};

/** Lua 40-49: `local function onhammered`. */
const onhammered: Lua.onhammered = inst => {
  // Lua 41-43
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  // Lua 44
  inst.components.lootdropper!.DropLoot();
  // Lua 45-47: SpawnPrefab("collapse_big") at its position, SetMaterial("wood")
  inst.worldServices?.fx?.collapse?.('big', inst.position, CONFIG.collapse.material);
  // Lua 48
  inst.remove();
};

/** Lua 51-60: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  // Lua 52
  if (!inst.hasTag('burnt')) {
    // Lua 53-55
    stopsleepsound(inst);
    inst.AnimState.PlayAnimation(CLIPS.hit.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, true);
  }
  // Lua 57-59
  if (inst.components.sleepingbag !== undefined && inst.components.sleepingbag.sleeper.value !== undefined) {
    inst.components.sleepingbag.DoWakeUp();
  }
};

/** Lua 62-64: `local function onfinishedsound`. */
const onfinishedsound: Lua.onfinishedsound = inst => {
  // Lua 63
  inst.SoundEmitter.PlaySound(sounds.twirl);
};

/** Lua 66-75: `local function onfinished`. */
const onfinished: Lua.onfinished = inst => {
  // Lua 67
  if (!inst.hasTag('burnt')) {
    // Lua 68-69
    stopsleepsound(inst);
    inst.AnimState.PlayAnimation(CLIPS.destroy.name);
    // Lua 70: inst:ListenForEvent("animover", inst.Remove)
    inst.ListenForEvent('animover', () => inst.remove());
    // Lua 71-73
    inst.SoundEmitter.PlaySound(sounds.collapsing);
    inst.persists = false;
    inst.DoTaskInTime(16 * FRAMES, onfinishedsound);
  }
};

/** Lua 77-81: `local function onbuilt_tent`. */
const onbuilt_tent: Lua.onbuilt_tent = inst => {
  // Lua 78-80
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, true);
  inst.SoundEmitter.PlaySound(sounds.place);
};

// Not ported (Lua 83-87): the siesta hut's onbuilt; that prefab is not ported.
// export const onbuilt_siestahut: LuaSignature = inst => {
//   void [inst];
//   // Lua 84: inst.AnimState:PlayAnimation("place")
//   TODO<void>(84);
//   // Lua 85: inst.AnimState:PushAnimation("idle", true)
//   TODO<void>(85);
//   // Lua 86: inst.SoundEmitter:PlaySound("dontstarve/common/lean_to_craft")
//   TODO<void>(86);
// };

/** Lua 89-91: `local function onignite`. */
const onignite: Lua.onignite = inst => {
  // Lua 90
  inst.components.sleepingbag!.DoWakeUp();
};

/** Lua 93-102: `local function onwake`. */
const onwake: Lua.onwake = (inst, sleeper) => {
  // Lua 94: the project's component passes the sleeper's sleepingbaguser.
  (sleeper.inst as PrefabInstance).RemoveEventCallback('onignite', onignite, inst);
  // Lua 96
  if (inst.sleep_anim !== undefined) {
    // Lua 97-98
    inst.AnimState.PushAnimation(CLIPS.idle.name, true);
    stopsleepsound(inst);
  }
  // Lua 101
  inst.components.finiteuses.Use();
};

/** Lua 104-111: `local function onsleep`. */
const onsleep: Lua.onsleep = (inst, sleeper) => {
  // Lua 105
  (sleeper.inst as PrefabInstance).ListenForEvent('onignite', onignite, inst);
  // Lua 107
  if (inst.sleep_anim !== undefined) {
    // Lua 108-109
    inst.AnimState.PlayAnimation(inst.sleep_anim, true);
    startsleepsound(inst, inst.AnimState.GetCurrentAnimationLength());
  }
};

/** Lua 113-117: `local function onsave`; the building save shape keeps data.burnt as building.burnt. */
const onsave: Lua.onsave = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 114-116
  onsaveBurnt(inst, data);
};

/** Lua 119-123: `local function onload`. */
const onload: Lua.onload = (inst, data) => {
  // Lua 120-122
  onloadBurnt(inst, data);
};

/** Lua 125-136: `local function temperaturetick`. */
const temperaturetick: Lua.temperaturetick = (_inst, sleeper) => {
  // Lua 126
  const ent_temp = GetEntityTemperature(sleeper.inst);
  // Lua 127
  if (ent_temp !== undefined) {
    // Not ported (Lua 128-131): inst.is_cooling, which only the siesta hut sets.
    //   if inst.is_cooling then
    //     if ent_temp > TUNING.SLEEP_TARGET_TEMP_TENT then
    //       SetEntityTemperature(sleeper, ent_temp - TUNING.SLEEP_TEMP_PER_TICK)
    //     end
    // Lua 132-133
    if (ent_temp < tuning.SLEEP_TARGET_TEMP_TENT) {
      SetEntityTemperature(sleeper.inst, ent_temp + tuning.SLEEP_TEMP_PER_TICK);
    }
  }
};

/** Lua 138-203: `local function common_fn`. `world` is TheWorld, a global in the Lua. */
function common_fn(
  world: PrefabWorldContext,
  ...[_bank, _build, icon, tag, onbuiltfn]: Parameters<Lua.common_fn>
): TentInstance {
  // Lua 139-142
  const inst = new TentInstance(TENT_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.BindWorld(world);
  const playback = new AnimPlayback(CLIP_LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 143
  inst.AddSoundEmitter();
  // Not ported (Lua 145, 164-168): single simulation.

  // Lua 147: inst:SetDeploySmartRadius(1.6)
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  // Lua 148: MakeObstaclePhysics(inst, 1), and Lua 156-157 the bank and build, are buildingPrefab's below.
  // Lua 150-151
  for (const name of CONFIG.tags) {
    inst.addTag(name);
  }
  // Lua 152-154
  if (tag !== undefined) {
    inst.addTag(tag);
  }
  // Lua 158
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name, CONFIG.loop);
  // Lua 160
  inst.minimap.SetIcon(icon);
  // Lua 162
  MakeSnowCoveredPristine(inst);

  // Lua 170-172
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 173-177
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback((_inst, worker) => onhammered(inst, worker));
  workable.SetOnWorkCallback((_inst, worker) => onhit(inst, worker));

  // Lua 179-180
  addComponent(inst, 'finiteuses', FiniteUses).SetOnFinished(() => onfinished(inst));

  // Lua 182-188
  const sleepingbag = addComponent(inst, 'sleepingbag', SleepingBag);
  sleepingbag.onsleep = (_inst, sleeper) => onsleep(inst, sleeper);
  sleepingbag.onwake = (_inst, sleeper, nostatechange) => onwake(inst, sleeper, nostatechange);
  sleepingbag.health_tick = CONFIG.sleepingbag.health_tick;
  sleepingbag.dryingrate = CONFIG.sleepingbag.dryingrate;
  sleepingbag.SetTemperatureTickFn((_inst, sleeper) => temperaturetick(inst, sleeper));

  // Lua 190-191
  MakeSnowCovered(inst);
  SetLunarHailBuildupAmountLarge(inst);
  // Lua 192
  inst.ListenForEvent('onbuilt', () => onbuiltfn(inst));

  // Lua 194-195
  MakeLargeBurnable(inst, undefined, undefined, true);
  MakeMediumPropagator(inst);

  // Lua 197-198
  inst.OnSave = (_inst, data) => onsave(inst, data);
  inst.OnLoad = (_inst, data) => onload(inst, data);

  // Lua 200
  MakeHauntableWork(inst);

  // Lua 202
  return inst;
}

/** Lua 205-220: `local function tent`. */
function tent(world: PrefabWorldContext): TentInstance {
  // Lua 206
  const inst = common_fn(world, CONFIG.bank, CONFIG.build, CONFIG.minimapIcon, undefined, onbuilt_tent);
  // Lua 212-213
  inst.sleep_anim = CONFIG.sleepAnim;
  inst.components.sleepingbag!.hunger_tick = CONFIG.sleepingbag.hunger_tick;
  // Lua 214 is a comment: --inst.is_cooling = false
  // Lua 216-217
  inst.components.finiteuses.SetMaxUses(CONFIG.maxUses);
  inst.components.finiteuses.SetUses(CONFIG.maxUses);
  // Lua 219
  return inst;
}

// Not ported (Lua 222-238): the siesta hut, another prefab.
// export const siestahut: LuaSignature = () => {
//   // Lua 223: local inst = common_fn("siesta_canopy", "siesta_canopy", "siestahut.png", "siestahut", onbuilt_siestahut)
//   TODO<void>(223);
//   if (
//     // Lua 225: not TheWorld.ismastersim
//     TODO<boolean>(225)
//   ) {
//     // Lua 226: return inst
//     return TODO<ReturnType<LuaSignature>>(226);
//   }
//   // Lua 229: inst.components.sleepingbag:SetSleepPhase("day")
//   TODO<void>(229);
//   // Lua 231: inst.components.sleepingbag.hunger_tick = TUNING.SLEEP_HUNGER_PER_TICK / 3
//   TODO<void>(231);
//   // Lua 232: inst.is_cooling = true
//   TODO<void>(232);
//   // Lua 234: inst.components.finiteuses:SetMaxUses(TUNING.SIESTA_CANOPY_USES)
//   TODO<void>(234);
//   // Lua 235: inst.components.finiteuses:SetUses(TUNING.SIESTA_CANOPY_USES)
//   TODO<void>(235);
//   // Lua 237: return inst
//   return TODO<ReturnType<LuaSignature>>(237);
// };

/** Lua 245: Prefab("tent", tent, assets). */
export function tentPrefabs(world: PrefabWorldContext) {
  return {
    [TENT_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, CONFIG.physics.radius, () => {
        if (!world.fire) {
          throw new Error("A tent needs the world's fire effects");
        }
        return tent(world);
      }),
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
    },
  };
}
