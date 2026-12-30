// Scaffold from prefabs/tent.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createRenderEffect, untrack } from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { GetEntityTemperature, SetEntityTemperature } from '../../componets/src/componentutil';
import { FiniteUses } from '../../componets/src/finiteuses';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { SleepingBag } from '../../componets/src/sleepingbag';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { spawnCarnivalSparkleBush } from './carnival_sparkle_bush';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { SIESTAHUT_CONFIG } from './generated/siestahut.schema';
import type * as Lua from './generated/tent.schema';
import { TENT_CONFIG } from './generated/tent.schema';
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
import { SpawnPrefab } from './SpawnPrefab';

/** What tent() and siestahut() give common_fn, and what they set after it. */
const CONFIGS = { tent: TENT_CONFIG, siestahut: SIESTAHUT_CONFIG } as const;
type TentId = keyof typeof CONFIGS;
export const TENT_ID = TENT_CONFIG.prefab;
export const SIESTAHUT_ID = SIESTAHUT_CONFIG.prefab;
/** TUNING.TENT_USES and TUNING.SIESTA_CANOPY_USES. */
export const TENT_USES = TENT_CONFIG.maxUses;
export const SIESTA_CANOPY_USES = SIESTAHUT_CONFIG.maxUses;

const CLIP_LENGTHS: Readonly<Record<TentId, ReadonlyMap<string, number>>> = {
  tent: new Map(Object.entries(TENT_CONFIG.clipSeconds)),
  siestahut: new Map(Object.entries(SIESTAHUT_CONFIG.clipSeconds)),
};
const DECLARATIONS: Readonly<Record<TentId, BuildingDeclaration>> = definitions.animatedBuildings;

/** Lua 246 and 248: MakePlacer("tent_placer", ...) and MakePlacer("siestahut_placer", ...). */
export const TENT_PLACER = buildingPlacer(DECLARATIONS.tent, TENT_CONFIG.placer.bank);
export const SIESTAHUT_PLACER = buildingPlacer(DECLARATIONS.siestahut, SIESTAHUT_CONFIG.placer.bank);

/** The inst tent.lua's common_fn makes. */
export class TentInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] & { finiteuses: FiniteUses };
  readonly config: (typeof CONFIGS)[TentId];
  sleep_tasks?: EntityTask[];
  /** The clip a tent loops while it is slept in; the siesta hut sets none. */
  sleep_anim?: string;
  /** The siesta hut cools its sleeper; the tent leaves it unset and warms them. */
  is_cooling?: boolean;
  /** prefabskin.lua siestahut_init_fn: the skin's fx prefab, and the child it spawned. */
  vfx_fx?: string;
  _vfx_fx_inst?: PrefabInstance;

  constructor(id: TentId) {
    super(id, new SpriteState({ name: CONFIGS[id].initialClip, billboard: true }));
    this.config = CONFIGS[id];
  }
}

/** Lua 16-18: `local function PlaySleepLoopSoundTask`. */
const PlaySleepLoopSoundTask: Lua.PlaySleepLoopSoundTask = inst => {
  // Lua 17
  inst.SoundEmitter.PlaySound(TENT_CONFIG.sounds.sleeping);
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
  SpawnPrefab('collapse_big', inst.position)?.SetMaterial(inst.config.collapse.material);
  // Lua 48
  inst.remove();
};

/** Lua 51-60: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  // Lua 52
  if (!inst.hasTag('burnt')) {
    // Lua 53-55
    stopsleepsound(inst);
    inst.AnimState.PlayAnimation(inst.config.clips.hit.name);
    inst.AnimState.PushAnimation(inst.config.clips.idle.name, true);
  }
  // Lua 57-59
  if (inst.components.sleepingbag !== undefined && inst.components.sleepingbag.sleeper.value !== undefined) {
    inst.components.sleepingbag.DoWakeUp();
  }
};

/** Lua 62-64: `local function onfinishedsound`. */
const onfinishedsound: Lua.onfinishedsound = inst => {
  // Lua 63
  inst.SoundEmitter.PlaySound(inst.config.sounds.twirl);
};

/** Lua 66-75: `local function onfinished`. */
const onfinished: Lua.onfinished = inst => {
  // Lua 67
  if (!inst.hasTag('burnt')) {
    // Lua 68-69
    stopsleepsound(inst);
    inst.AnimState.PlayAnimation(inst.config.clips.destroy.name);
    // Lua 70: inst:ListenForEvent("animover", inst.Remove)
    inst.ListenForEvent('animover', () => inst.remove());
    // Lua 71-73
    inst.SoundEmitter.PlaySound(inst.config.sounds.collapsing);
    inst.persists = false;
    inst.DoTaskInTime(16 * FRAMES, onfinishedsound);
  }
};

/** Lua 77-81: `local function onbuilt_tent`. */
const onbuilt_tent: Lua.onbuilt_tent = inst => {
  // Lua 78-80
  inst.AnimState.PlayAnimation(inst.config.clips.place.name);
  inst.AnimState.PushAnimation(inst.config.clips.idle.name, true);
  inst.SoundEmitter.PlaySound(inst.config.sounds.place);
};

/** Lua 83-87: `local function onbuilt_siestahut`. */
const onbuilt_siestahut: Lua.onbuilt_siestahut = inst => {
  // Lua 84-86
  inst.AnimState.PlayAnimation(inst.config.clips.place.name);
  inst.AnimState.PushAnimation(inst.config.clips.idle.name, true);
  inst.SoundEmitter.PlaySound(inst.config.sounds.place);
};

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
    inst.AnimState.PushAnimation(inst.config.clips.idle.name, true);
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
const temperaturetick: Lua.temperaturetick = (inst, sleeper) => {
  const { tuning } = inst.config;
  // Lua 126
  const ent_temp = GetEntityTemperature(sleeper.inst);
  // Lua 127
  if (ent_temp !== undefined) {
    // Lua 128
    if (inst.is_cooling) {
      // Lua 129-131
      if (ent_temp > tuning.SLEEP_TARGET_TEMP_TENT) {
        SetEntityTemperature(sleeper.inst, ent_temp - tuning.SLEEP_TEMP_PER_TICK);
      }
    } else if (ent_temp < tuning.SLEEP_TARGET_TEMP_TENT) {
      // Lua 132-133
      SetEntityTemperature(sleeper.inst, ent_temp + tuning.SLEEP_TEMP_PER_TICK);
    }
  }
};

/** Lua 138-203: `local function common_fn`. `world` is TheWorld, a global in the Lua; `id` is the prefab's name. */
function common_fn(
  world: PrefabWorldContext,
  id: TentId,
  ...[_bank, _build, icon, tag, onbuiltfn]: Parameters<Lua.common_fn>
): TentInstance {
  // Lua 139-142
  const inst = new TentInstance(id);
  const CONFIG = inst.config;
  inst.BindWorld(world);
  const playback = new AnimPlayback(CLIP_LENGTHS[id], event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 143
  inst.AddSoundEmitter();
  // Not ported (Lua 145, 164-168): single simulation.

  // Lua 147: inst:SetDeploySmartRadius(1.6)
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  // Lua 148: MakeObstaclePhysics(inst, 1), and Lua 156-157 the bank and build, are buildingPrefab's below.
  // Lua 150-151
  inst.addTag('tent');
  inst.addTag('structure');
  // Lua 152-154
  if (tag !== undefined) {
    inst.addTag(tag);
  }
  // Lua 158
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.loop);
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
  const inst = common_fn(
    world,
    TENT_ID,
    TENT_CONFIG.bank,
    TENT_CONFIG.build,
    TENT_CONFIG.minimapIcon,
    undefined,
    onbuilt_tent,
  );
  // Lua 212-213
  inst.sleep_anim = TENT_CONFIG.sleepAnim;
  inst.components.sleepingbag!.hunger_tick = TENT_CONFIG.sleepingbag.hunger_tick;
  // Lua 214 is a comment: --inst.is_cooling = false
  // Lua 216-217
  inst.components.finiteuses.SetMaxUses(TENT_CONFIG.maxUses);
  inst.components.finiteuses.SetUses(TENT_CONFIG.maxUses);
  // Lua 219
  return inst;
}

/** Lua 222-238: `local function siestahut`. */
function siestahut(world: PrefabWorldContext, sprites: SpriteResources): TentInstance {
  const CONFIG = SIESTAHUT_CONFIG;
  // Lua 223
  const inst = common_fn(
    world,
    SIESTAHUT_ID,
    CONFIG.bank,
    CONFIG.build,
    CONFIG.minimapIcon,
    SIESTAHUT_ID, // the tag, which is the prefab's name
    onbuilt_siestahut,
  );
  // Not ported (Lua 225-227): single simulation.

  // Lua 229
  inst.components.sleepingbag!.SetSleepPhase(CONFIG.sleepPhase);
  // Lua 230 is a comment: --inst.sleep_anim = nil
  // Lua 231-232
  inst.components.sleepingbag!.hunger_tick = CONFIG.sleepingbag.hunger_tick;
  inst.is_cooling = CONFIG.isCooling;
  // Lua 234-235
  inst.components.finiteuses.SetMaxUses(CONFIG.maxUses);
  inst.components.finiteuses.SetUses(CONFIG.maxUses);

  // The engine runs the skin's clear_fn and init_fn when the skin is set after fn.
  let skin: string | undefined;
  inst.onRemove(
    createRenderEffect(() => {
      const next = inst.sprite.skinId.get();
      if (next === skin) {
        return;
      }
      untrack(() => {
        if (skin !== undefined) {
          siestahut_clear_fn(inst);
        }
        skin = next;
        if (next !== undefined) {
          siestahut_init_fn(inst, next, sprites);
        }
      });
    }),
  );
  // Lua 237
  return inst;
}

/** prefabskin.lua 1919-1936: `siestahut_init_fn`. basic_init_fn's SetSkin is the hut's skinId; the placer is no instance. */
function siestahut_init_fn(inst: TentInstance, build_name: string, sprites: SpriteResources): void {
  const { skinFx } = SIESTAHUT_CONFIG;
  // Lua 1923-1924: SKIN_FX_PREFAB[build_name]
  if (build_name === skinFx.skin) {
    // Lua 1925
    inst.vfx_fx = skinFx.prefab;
    // Lua 1927: 1 + math.random() * 1.2
    inst.DoTaskInTime(skinFx.delay.low + Math.random() * skinFx.delay.span, () => {
      // Lua 1928-1931
      const fx = spawnCarnivalSparkleBush(inst, sprites);
      inst._vfx_fx_inst = fx;
      inst.AddChild(fx);
      fx.AddFollower().FollowSymbol(inst, skinFx.follow.symbol, ...skinFx.follow.offset);
    });
  }
}

/** prefabskin.lua 1937-1944: `siestahut_clear_fn`. A task siestahut_init_fn left pending still runs, as in the Lua. */
function siestahut_clear_fn(inst: TentInstance): void {
  // Lua 1940-1943
  if (inst._vfx_fx_inst !== undefined) {
    inst._vfx_fx_inst.remove();
    inst._vfx_fx_inst = undefined;
  }
}

/** Lua 245 and 247: Prefab("tent", tent, assets) and Prefab("siestahut", siestahut, assets). */
export function tentPrefabs(world: PrefabWorldContext) {
  const prefab = (id: TentId, fn: (world: PrefabWorldContext, sprites: SpriteResources) => TentInstance) => {
    const { archive, bank, physics, snow } = CONFIGS[id];
    return {
      ...buildingPrefab(DECLARATIONS[id], bank, physics.radius, (_position, sprites) => {
        if (!world.fire) {
          throw new Error(`A ${id} needs the world's fire effects`);
        }
        return fn(world, sprites);
      }),
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: { animationArchive: archive, buildArchives: [archive, `${snow.build}.zip`], bank },
    };
  };
  return { [TENT_ID]: prefab(TENT_ID, tent), [SIESTAHUT_ID]: prefab(SIESTAHUT_ID, siestahut) };
}
