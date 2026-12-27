import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Combat } from '../../componets/src/combat';
import { IsEntityElectricImmune } from '../../componets/src/componentutil';
import { luaFunction } from '../../componets/src/luaTrace';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { FindAOETargetsAtXZ, type ClockworkAttacker } from './clockwork_common';
import { addComponent } from './components';
import { BISHOP_CHARGE2_FX_CONFIG as CONFIG } from './generated/bishop_charge2_fx.schema';
import type * as Lua from './generated/bishop_charge2_fx.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';

/**
 * prefabs/bishop_charge.lua: bishop_charge2_fx, where a bishop's attack lands. Not ported: bishop_charge and
 * bishop_charge_hit (Lua 19-106), which the source marks deprecated, and the client's ShowBase_Client (Lua 146-155).
 */
export const BISHOP_CHARGE2_FX_ID = CONFIG.prefab;
/** ShowBase's entity, which has no prefab name in Lua; it is neither saved nor spawned by c_spawn. */
export const BISHOP_CHARGE2_FX_BASE_ID = 'bishop_charge2_fx_base';

/** SpawnPrefab, for the child that lies on the ground. */
export interface BishopChargeWorld {
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
}

/** fx2fn's inst. */
export class BishopCharge2FxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { updatelooper: UpdateLooper; combat: Combat };
  declare SoundEmitter: SoundEmitter;
  nameoverride?: string;
  caster?: PrefabInstance;
  /** What was hit already; nil once the hits are over. */
  targets?: Set<object> = new Set();
  fadet = 0;
  fadeflicker = 0;
  _soundplayed?: boolean;
  SetupCaster!: Lua.SetupCaster;
}

/** LAYER_BACKGROUND always draws over LAYER_GROUND; SetSortOrder only orders it among background art. */
const BASE_MESH_ORDER = -0.5 + (CONFIG.base.sortOrder - 3) * 0.01;

/**
 * ShowBase's fx, Lua 117-144, up to its parent. SetBank / SetBuild are the definition's assets. Not ported (Lua 132): the bloom effect,
 * which no whole sprite draws here.
 */
function MakeBase(): PrefabInstance {
  const fx = new PrefabInstance(BISHOP_CHARGE2_FX_BASE_ID, new SpriteState({ name: CONFIG.base.clip }));
  fx.persists = false;
  fx.addTag('FX');
  fx.addTag('NOCLICK');
  fx.sprite.playOnce(CONFIG.base.clip, () => fx.PushEvent('animover'));
  fx.sprite.setLightOverride(CONFIG.lightOverride);
  fx.sprite.setGround(0);
  fx.sprite.setMeshOrder(BASE_MESH_ORDER);
  fx.AnimState.SetScale(CONFIG.base.scale, CONFIG.base.scale);
  fx.ListenForEvent('animover', () => fx.remove());
  return fx;
}

// Lua 157-159
const RADIUS = dstUnitsToWorld(2.5 - 0.5);
const PADDING = dstUnitsToWorld(3);
const HIT_DURATION = CONFIG.hitDuration;

/** easing.lua inQuad(t, b, c, d). */
const inQuad = (t: number, b: number, c: number, d: number): number => c * (t / d) ** 2 + b;

const playExplosion = (inst: BishopCharge2FxInstance): void => {
  if (!inst._soundplayed) {
    inst._soundplayed = true;
    inst.SoundEmitter.PlaySound('dontstarve/creatures/bishop/shotexplo');
  }
};

/** Light:SetIntensity on fx2fn's light. */
const setIntensity = (inst: BishopCharge2FxInstance, intensity: number): void =>
  inst.light.set({ ...CONFIG.light, radius: dstUnitsToWorld(CONFIG.light.radius), intensity });

// Lua 161-203
const OnUpdate: Lua.OnUpdate = luaFunction('OnUpdate', (inst: BishopCharge2FxInstance, dt: number): void => {
  playExplosion(inst);
  if (dt > 0) {
    inst.fadet = inst.fadet + dt;
    inst.fadeflicker = (inst.fadeflicker + 1) % 4;
  }
  const light = inQuad(inst.fadet, CONFIG.light.intensity, -CONFIG.light.intensity, HIT_DURATION);
  setIntensity(inst, inst.fadeflicker < 2 ? light : light * 0.65);

  // combat.inst: the caster while it is valid, else this fx.
  const attacker = (inst.caster?.isValid() && inst.caster.components.combat ? inst.caster : inst) as ClockworkAttacker;
  const { combat } = attacker.components;
  const dmg = combat.defaultdamage;
  if (attacker !== inst) {
    combat.ignorehitrange = true;
  }

  const position = inst.getPosition();
  FindAOETargetsAtXZ(attacker, position, RADIUS + PADDING, v => {
    if (!inst.targets!.has(v)) {
      const range = RADIUS + v.getPhysicsRadius(0);
      if (v.GetDistanceSqToPoint(position) < range * range) {
        if (IsEntityElectricImmune(v)) {
          combat.SetDefaultDamage(dmg * CONFIG.insulatedDamageMult);
          combat.DoAttack(v, undefined, undefined, 'electric');
          combat.SetDefaultDamage(dmg);
        } else {
          combat.DoAttack(v, undefined, undefined, 'electric');
        }
        // "electrocute" immediately with no data to prevent forking from "electric" stimuli attack.
        v.PushEventImmediate('electrocute', { attacker, stimuli: 'electric', numforks: 0 });
        inst.targets!.add(v);
      }
    }
  });

  if (attacker !== inst) {
    combat.ignorehitrange = false;
  }
});

// Lua 205-209
const DisableHits: Lua.DisableHits = luaFunction('DisableHits', (inst: BishopCharge2FxInstance): void => {
  inst.components.updatelooper.RemoveOnUpdateFn(OnUpdate);
  inst.light.set(null);
  inst.targets = undefined;
});

// Lua 211-213
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', () => false);

// Lua 215-225
const SetupCaster: Lua.SetupCaster = luaFunction(
  'SetupCaster',
  (inst: BishopCharge2FxInstance, caster: PrefabInstance): void => {
    inst.caster = caster;
    inst.nameoverride = caster.prefab; // for death announce
    playExplosion(inst);
    if (inst.targets) {
      OnUpdate(inst, 0);
    }
  },
);

/** Lua 117-144: the light on the ground. entity:SetParent, so it retires with the hit. */
const ShowBase = luaFunction('ShowBase', (inst: BishopCharge2FxInstance, world: BishopChargeWorld): PrefabInstance => {
  const fx = world.spawnPrefab(BISHOP_CHARGE2_FX_BASE_ID, inst.getPosition());
  fx.entityParent = inst;
  return fx;
});

/** Lua 227-292. SetBank / SetBuild are the definition's assets. Not ported (Lua 239): the bloom effect. */
const fx2fn = luaFunction('fx2fn', (world: BishopChargeWorld, position: ReadonlyVector3): BishopCharge2FxInstance => {
  const inst = new BishopCharge2FxInstance(
    BISHOP_CHARGE2_FX_ID,
    new SpriteState({ name: CONFIG.clips.crackle_hit.name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.AddSoundEmitter();

  inst.AnimState.PlayAnimation(CONFIG.clips.crackle_hit.name);
  inst.sprite.setLightOverride(CONFIG.lightOverride);
  inst.AnimState.SetScale(CONFIG.scale, CONFIG.scale);

  setIntensity(inst, CONFIG.light.intensity);

  inst.nameoverride = CONFIG.prefabNameOverride; // for death announce

  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  addComponent(inst, 'updatelooper', UpdateLooper);

  // Lua 269-271
  ShowBase(inst, world);

  inst.components.updatelooper.AddOnUpdateFn(OnUpdate);

  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.damage);
  combat.SetKeepTargetFunction(() => KeepTargetFn(inst));
  combat.ignorehitrange = true;

  inst.DoTaskInTime(HIT_DURATION, DisableHits);
  inst.DoTaskInTime(CONFIG.clipSeconds.crackle_hit + 2 * FRAMES, inst => inst.remove());

  inst.persists = false;

  inst.SetupCaster = SetupCaster;

  return inst;
});

const ASSETS = { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank };

/** The Prefab bishop_charge.lua returns at Lua 298, and its ground child. */
export function bishopChargePrefabs(
  world: BishopChargeWorld,
): Record<typeof BISHOP_CHARGE2_FX_ID, PrefabEntityDefinition<BishopCharge2FxInstance>> &
  Record<typeof BISHOP_CHARGE2_FX_BASE_ID, PrefabEntityDefinition<PrefabInstance>> {
  return {
    [BISHOP_CHARGE2_FX_ID]: {
      fn: position => fx2fn(world, position),
      assets: ASSETS,
      targetable: false,
      alwaysActive: true,
    },
    [BISHOP_CHARGE2_FX_BASE_ID]: { fn: MakeBase, assets: ASSETS, targetable: false, alwaysActive: true },
  };
}
