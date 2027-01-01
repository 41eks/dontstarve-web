import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { GetTick } from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { GetEntityTemperature, SetEntityTemperature } from '../../componets/src/componentutil';
import { PlanarDamage } from '../../componets/src/planardamage';
import { UpdateLooper } from '../../componets/src/updatelooper';
import type { Weapon } from '../../componets/src/weapon';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { SpawnPrefab } from './SpawnPrefab';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { LuaMath } from './util';

/**
 * prefabs/warg_mutated_fx.lua: the flames of a flamethrower and the embers they leave. Not ported: PVP, the tall flames
 * and iced embers of the lunar buzzard, and its ConfigureDamage and ExtendFx.
 */
export const WARG_MUTATED_BREATH_FX_ID = 'warg_mutated_breath_fx' as const;
export const WARG_MUTATED_EMBER_FX_ID = 'warg_mutated_ember_fx' as const;

// Lua 1-4: one archive holds the bank and the build.
const ARCHIVE = 'warg_mutated_breath_fx.zip';
const ART = { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'warg_mutated_breath_fx' };

// TUNING.MUTATED_WARG_*
const MUTATED_WARG_COLDFIRE_TEMPERATURE = -2;
const MUTATED_WARG_PLANAR_DAMAGE = 30;
const MUTATED_WARG_FLAMETHROWER_DAMAGE = 20;

/** How the flame and its embers fade; `undefined` fades from the start. */
export type FadeOption = 'nofade' | 'latefade' | undefined;
/** What the flames that share it have touched: the last tick each target was in one and the last it was hit. */
export type HitTargets = Map<object, { tick?: number; hit_tick?: number }>;
/** What spawns the flames: its weapon deals their damage, and its pools take the ended ones back. */
export interface BreathFxOwner extends PrefabInstance {
  readonly components: PrefabInstance['components'] & { readonly weapon?: Weapon };
  flame_pool?: WargMutatedBreathFxInstance[];
  ember_pool?: WargMutatedEmberFxInstance[];
}

export class WargMutatedBreathFxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    updatelooper: UpdateLooper;
    combat: Combat;
    planardamage: PlanarDamage;
  };
  owner?: BreathFxOwner;
  attacker?: PrefabInstance;
  targets?: HitTargets;
  embers?: WargMutatedEmberFxInstance;
  /** inst.scale of the source, which PrefabInstance's Transform scale is not. */
  flamescale = 1;
  fadeoption: FadeOption;
  spawn_embers_task?: EntityTask;
  kill_fx_task?: EntityTask;
  SetFXOwner!: (owner: BreathFxOwner, attacker?: PrefabInstance) => void;
  RestartFX!: (scale?: number, fadeoption?: FadeOption, targets?: HitTargets) => void;
}

export class WargMutatedEmberFxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { updatelooper: UpdateLooper };
  owner?: BreathFxOwner;
  /** 0 is hidden, 2 to 0 fades in and 3 to 63 fades out. */
  fade = 0;
  updating?: boolean;
  SetFXOwner!: (owner: BreathFxOwner | undefined) => void;
  RestartFX!: (scale?: number, fadeoption?: FadeOption) => void;
  KillFX!: () => void;
}

/** inst.AnimState's clip clock, which the clip events and SetFrame run on. */
function bindPlayback(inst: PrefabInstance): void {
  const playback = new AnimPlayback(
    animationLengths(ARCHIVE),
    name => inst.PushEvent(name),
    animationFrameRates(ARCHIVE),
  );
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
}

// Lua 13-40
const AOE_RANGE = 0.9;
const AOE_RANGE_PADDING = 3;
const AOE_TARGET_TAGS = ['_combat'];
const AOE_TARGET_CANT_TAGS = ['INLIMBO', 'flight', 'invisible', 'playerghost', 'lunar_aligned'];
const AOE_TARGET_CANT_TAGS_PVE = ['INLIMBO', 'flight', 'invisible', 'player', 'wall'];

// Lua 42
const MULTIHIT_FRAMES = 10;

// Lua 49-118
function OnUpdateHitbox(inst: WargMutatedBreathFxInstance): void {
  // Lua 50
  const { attacker, owner, targets } = inst;
  const combat =
    (attacker?.isValid() ? (attacker.components as { combat?: Combat }).combat : undefined) ?? inst.components.combat;

  // Lua 52-59
  let weapon: (BreathFxOwner & { components: { weapon: Weapon } }) | undefined;
  if (owner !== attacker) {
    if (owner === undefined || !owner.isValid()) {
      return;
    } else if (owner.components.weapon !== undefined) {
      weapon = owner as typeof weapon;
    }
  }

  // Lua 61
  const notplayer = attacker === undefined || !attacker.hasTag('player');

  // Lua 63-64
  combat.ignorehitrange = true;
  combat.ignoredamagereflect = true;

  // Lua 76-80
  const tick = GetTick();
  const { x, z } = inst.getPosition();
  const radius = dstUnitsToWorld(AOE_RANGE * inst.flamescale);
  for (const v of TheSim.FindEntities(
    x,
    0,
    z,
    radius + dstUnitsToWorld(AOE_RANGE_PADDING),
    AOE_TARGET_TAGS,
    notplayer ? AOE_TARGET_CANT_TAGS : AOE_TARGET_CANT_TAGS_PVE,
  )) {
    // Lua 82-83
    if (
      v !== attacker &&
      v.isValid() &&
      !v.inlimbo &&
      !(v.components.health !== undefined && v.components.health.IsDead()) &&
      (notplayer || !combat.IsAlly(v as CombatInst))
    ) {
      // Lua 85-86
      const range = radius + v.getPhysicsRadius(0);
      if (v.GetDistanceSqToPoint(inst.getPosition()) < range * range) {
        // Lua 87-91
        let target_data = targets!.get(v);
        if (target_data === undefined) {
          target_data = {};
          targets!.set(v, target_data);
        }
        // Lua 92
        if (target_data.tick !== tick) {
          target_data.tick = tick;
          // Lua 94-98: supercool
          const ent_temp = GetEntityTemperature(v);
          if (ent_temp !== undefined && MUTATED_WARG_COLDFIRE_TEMPERATURE < ent_temp) {
            SetEntityTemperature(v, MUTATED_WARG_COLDFIRE_TEMPERATURE);
          }
          // Lua 100-103
          if (
            (target_data.hit_tick === undefined || target_data.hit_tick + MULTIHIT_FRAMES < tick) &&
            combat.CanTarget(v as CombatInst)
          ) {
            target_data.hit_tick = tick;
            combat.DoAttack(v as CombatInst, weapon);
          }
        }
      }
    }
  }

  // Lua 116-117
  combat.ignorehitrange = false;
  combat.ignoredamagereflect = false;
}

// Not ported (Lua 120-155): `brightness`, which only drives AnimState:OverrideBrightness, a glow that is not drawn.

// Lua 157-169
function OnAnimQueueOver(inst: WargMutatedBreathFxInstance): void {
  if (inst.owner?.flame_pool !== undefined) {
    inst.components.updatelooper.RemoveOnUpdateFn(OnUpdateHitbox);
    inst.targets = undefined;
    inst.RemoveFromScene();
    inst.owner.flame_pool.push(inst);
  } else {
    inst.remove();
  }
}

/** Lua 184-189 and 285-290: the embers of the last flame go out. */
function killEmbers(inst: WargMutatedBreathFxInstance): void {
  if (inst.embers?.isValid()) {
    inst.embers.KillFX();
  }
  inst.embers = undefined;
}

// Lua 171-192
function KillFX(inst: WargMutatedBreathFxInstance): void {
  inst.AnimState.PlayAnimation(`flame${LuaMath.random(3)}_pst`);
  inst.components.updatelooper.RemoveOnUpdateFn(OnUpdateHitbox);
  inst.targets = undefined;
  inst.fadeoption = undefined;

  killEmbers(inst);

  inst.kill_fx_task = undefined;
}

// Lua 194-197
function SetFXOwner(inst: WargMutatedBreathFxInstance, owner: BreathFxOwner, attacker?: PrefabInstance): void {
  inst.owner = owner;
  inst.attacker = attacker ?? owner;
}

// Lua 199-220
function SpawnEmbers(inst: WargMutatedBreathFxInstance, scale: number, fadeoption: FadeOption): void {
  const { x, z } = inst.getPosition();
  if (!TheWorld.Map.IsPassableAtPoint(x, 0, z)) {
    return;
  } else if (inst.embers?.isValid()) {
    inst.embers.KillFX();
  }

  inst.embers = inst.owner?.ember_pool?.pop();
  if (inst.embers === undefined) {
    inst.embers = SpawnPrefab(WARG_MUTATED_EMBER_FX_ID, inst.getPosition()) as WargMutatedEmberFxInstance;
    inst.embers.SetFXOwner(inst.owner);
  }

  inst.embers.setPosition(x, 0, z);
  inst.embers.RestartFX(scale, fadeoption);

  inst.spawn_embers_task = undefined;
}

// Lua 222-231
function ClearTasks(inst: WargMutatedBreathFxInstance): void {
  inst.spawn_embers_task?.Cancel();
  inst.spawn_embers_task = undefined;
  inst.kill_fx_task?.Cancel();
  inst.kill_fx_task = undefined;
}

// Lua 233-236
function GetFlameTime(): number {
  return LuaMath.random(18, 22) * FRAMES;
}

// Lua 238-296
function RestartFX(
  inst: WargMutatedBreathFxInstance,
  scale?: number,
  fadeoption?: FadeOption,
  targets?: HitTargets,
): void {
  // Lua 239-242
  if (inst.inlimbo) {
    inst.ReturnToScene();
  }
  ClearTasks(inst);

  // Lua 244-254
  const anim = `flame${LuaMath.random(3)}`;
  if (!inst.AnimState.IsCurrentAnimation(`${anim}_pre`)) {
    inst.AnimState.PlayAnimation(`${anim}_pre`);
    inst.AnimState.PushAnimation(`${anim}_loop`, true);
  }

  // Lua 258-260
  inst.flamescale = scale ?? 1;
  inst.fadeoption = fadeoption;
  inst.AnimState.SetScale(Math.random() < 0.5 ? -inst.flamescale : inst.flamescale, inst.flamescale);

  // Lua 267-269
  const emberscale = inst.flamescale * 1.1;
  inst.spawn_embers_task = inst.DoTaskInTime(2 * FRAMES, inst => SpawnEmbers(inst, emberscale, fadeoption));
  inst.kill_fx_task = inst.DoTaskInTime(GetFlameTime(), KillFX);

  // Lua 271-276
  killEmbers(inst);

  // Lua 278-281
  if (inst.owner !== undefined) {
    inst.targets = targets ?? new Map();
    inst.components.updatelooper.AddOnUpdateFn(OnUpdateHitbox);
  }
}

// Lua 297-299
function KeepTargetFn(): boolean {
  return false;
}

// Lua 301-354. SetBank / SetBuild are the definition's assets.
function fn(): WargMutatedBreathFxInstance {
  const inst = new WargMutatedBreathFxInstance(
    WARG_MUTATED_BREATH_FX_ID,
    new SpriteState({ name: 'flame1_pre', billboard: true }),
  );
  bindPlayback(inst);
  inst.AnimState.PlayAnimation('flame1_pre');
  inst.sprite.setAnimState(inst.AnimState.json);
  inst.AnimState.SetBloomEffectHandle();
  inst.sprite.setLightOverride(0.1);

  inst.addTag('FX');
  inst.addTag('NOCLICK');

  addComponent(inst, 'updatelooper', UpdateLooper);

  addComponent(inst, 'combat', Combat);
  inst.components.combat.SetDefaultDamage(MUTATED_WARG_FLAMETHROWER_DAMAGE);
  inst.components.combat.SetKeepTargetFunction(KeepTargetFn);

  addComponent(inst, 'planardamage', PlanarDamage);
  inst.components.planardamage.SetBaseDamage(MUTATED_WARG_PLANAR_DAMAGE);

  inst.ListenForEvent('animqueueover', OnAnimQueueOver);
  inst.persists = false;
  inst.SetFXOwner = (owner, attacker) => SetFXOwner(inst, owner, attacker);
  inst.RestartFX = (scale, fadeoption, targets) => RestartFX(inst, scale, fadeoption, targets);

  inst.AnimState.PushAnimation('flame1_loop', true);
  RestartFX(inst);

  return inst;
}

// Not ported (Lua 358-405): ember_OnFizzle, the spark that floats off some embers.

// Lua 407-434
function ember_RefreshFade(inst: WargMutatedEmberFxInstance): void {
  const k = inst.fade;
  const track = (alpha: number): void => inst.AnimState.SetSymbolMultColour('track', 1, 1, 1, alpha);
  if (k < 3) {
    const k1 = 1 - k / 3;
    inst.AnimState.OverrideMultColour(1, 1, 1, k1);
    track(0);
  } else {
    if (k < 33) {
      inst.AnimState.OverrideMultColour(1, 1, 1, 1);
    } else {
      const k1 = (k - 33) / 30;
      inst.AnimState.OverrideMultColour(1, 1, 1, 1 - k1 * k1);
    }
    if (k < 8) {
      const k1 = 1 - (k - 2) / 6;
      track(1 - k1 * k1);
    } else if (k < 18) {
      track(1);
    } else if (k < 38) {
      const k1 = (k - 18) / 20;
      track(1 - k1 * k1);
    } else {
      track(0);
    }
  }
}

// Lua 436-464
function ember_OnUpdate(inst: WargMutatedEmberFxInstance): void {
  if (inst.fade <= 1) {
    inst.fade = 0;
    inst.updating = false;
    inst.components.updatelooper.RemoveOnUpdateFn(ember_OnUpdate);
  } else if (inst.fade < 3) {
    inst.fade -= 1;
  } else if (inst.fade < 63) {
    inst.fade += 1;
  } else if (inst.owner?.ember_pool !== undefined) {
    inst.updating = false;
    inst.components.updatelooper.RemoveOnUpdateFn(ember_OnUpdate);
    inst.RemoveFromScene();
    inst.owner.ember_pool.push(inst);
    return;
  } else {
    inst.remove();
    return;
  }
  ember_RefreshFade(inst);
}

// Lua 466-477
function ember_OnFadeDirty(inst: WargMutatedEmberFxInstance): void {
  ember_RefreshFade(inst);
  if (inst.fade > 0) {
    if (!inst.updating) {
      inst.updating = true;
      inst.components.updatelooper.AddOnUpdateFn(ember_OnUpdate);
    }
  } else if (inst.updating) {
    inst.updating = false;
    inst.components.updatelooper.RemoveOnUpdateFn(ember_OnUpdate);
  }
}

// Lua 479-481
function ember_SetFXOwner(inst: WargMutatedEmberFxInstance, owner: BreathFxOwner | undefined): void {
  inst.owner = owner;
}

// Lua 483-526
function ember_RestartFX(inst: WargMutatedEmberFxInstance, scale = 1, fadeoption?: FadeOption): void {
  if (inst.inlimbo) {
    inst.ReturnToScene();
  }

  inst.AnimState.SetScale(Math.random() < 0.5 ? -scale : scale, scale);
  inst.setRotation(Math.random() * 360);
  const [low, spread] = fadeoption === 'nofade' ? [0.9, 0.1] : fadeoption === 'latefade' ? [0.7, 0.15] : [0.45, 0.15];
  inst.AnimState.SetSymbolMultColour('hash', 1, 1, 1, low + Math.random() * spread);

  const anim = `ember${LuaMath.random(4)}_ground`;
  if (!inst.AnimState.IsCurrentAnimation(anim)) {
    inst.AnimState.PlayAnimation(anim, true);
  }
  inst.AnimState.SetFrame(LuaMath.random(inst.AnimState.GetCurrentAnimationNumFrames()) - 1);

  const rnd = LuaMath.random(4);
  if (rnd === 2 || rnd === 4) {
    inst.AnimState.Hide('ember1');
  } else {
    inst.AnimState.Show('ember1');
  }
  if (rnd === 3 || rnd === 4) {
    inst.AnimState.Hide('ember2');
  } else {
    inst.AnimState.Show('ember2');
  }

  inst.fade = 2;
  ember_OnFadeDirty(inst);
}

// Lua 528-537
function ember_DoFade(inst: WargMutatedEmberFxInstance): void {
  if (inst.fade < 3) {
    inst.fade = 3;
    ember_OnFadeDirty(inst);
  }
}

// Lua 539-545
function ember_KillFX(inst: WargMutatedEmberFxInstance): void {
  ember_DoFade(inst);
}

// Lua 573-622. SetBank / SetBuild are the definition's assets.
function emberfn(sprites: SpriteResources): WargMutatedEmberFxInstance {
  const inst = new WargMutatedEmberFxInstance(WARG_MUTATED_EMBER_FX_ID, new SpriteState({ name: 'ember1_ground' }));
  bindPlayback(inst);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.PlayAnimation('ember1_ground', true);
  inst.AnimState.SetSymbolBloom('track');
  inst.AnimState.SetSymbolLightOverride('track', 0.1);
  inst.AnimState.Hide('iced');
  // SetOrientation(OnGround), SetLayer(LAYER_BACKGROUND), SetSortOrder(3).
  inst.sprite.setGround(0);
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(-0.5);

  inst.addTag('FX');
  inst.addTag('NOCLICK');

  addComponent(inst, 'updatelooper', UpdateLooper);

  inst.persists = false;
  inst.SetFXOwner = owner => ember_SetFXOwner(inst, owner);
  inst.RestartFX = (scale, fadeoption) => ember_RestartFX(inst, scale, fadeoption);
  inst.KillFX = () => ember_KillFX(inst);

  ember_RestartFX(inst);

  return inst;
}

export function wargMutatedFxPrefabs(): {
  [WARG_MUTATED_BREATH_FX_ID]: PrefabEntityDefinition<WargMutatedBreathFxInstance>;
  [WARG_MUTATED_EMBER_FX_ID]: PrefabEntityDefinition<WargMutatedEmberFxInstance>;
} {
  // Each flame and ember has its own scale and colour.
  const art = { assets: ART, assetOptions: { colour: [1, 1, 1], opacity: 1 }, targetable: false } as const;
  return {
    [WARG_MUTATED_BREATH_FX_ID]: { fn, ...art, loadsWithDependents: true },
    [WARG_MUTATED_EMBER_FX_ID]: { fn: (_position, sprites) => emberfn(sprites), ...art, loadsWithDependents: true },
  };
}

/** Only a flamethrower spawns them, and no save holds them. */
export const wargMutatedFxRegistration = {
  create: wargMutatedFxPrefabs,
  families: { wargMutatedFx: definePrefabIds([]) },
};
