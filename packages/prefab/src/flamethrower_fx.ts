import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { DEGREES } from '../../behaviours/src/simutil';
import { DamageTypeBonus } from '../../componets/src/damagetypebonus';
import { PlanarDamage } from '../../componets/src/planardamage';
import { Weapon } from '../../componets/src/weapon';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';
import {
  type HitTargets,
  WARG_MUTATED_BREATH_FX_ID,
  type FadeOption,
  type WargMutatedBreathFxInstance,
  type WargMutatedEmberFxInstance,
} from './warg_mutated_fx';

/** prefabs/flamethrower_fx.lua: the lunar flame, a child of its caster that spawns the breath's flames. */
export const FLAMETHROWER_FX_ID = 'flamethrower_fx' as const;

// TUNING.WILLOW_LUNAR_FIRE_*
const WILLOW_LUNAR_FIRE_DAMAGE = 20;
const WILLOW_LUNAR_FIRE_PLANAR_DAMAGE = 30;
const WILLOW_LUNAR_FIRE_BONUS = 1.1;

export class FlamethrowerFxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    weapon: Weapon;
    planardamage: PlanarDamage;
    damagetypebonus: DamageTypeBonus;
  };
  declare SoundEmitter: SoundEmitter;
  /** The flames and embers that ended, for the next ones; undefined once the flamethrower is killed. */
  flame_pool?: WargMutatedBreathFxInstance[];
  ember_pool?: WargMutatedEmberFxInstance[];
  /** Radians. */
  angle = 0;
  tasks: EntityTask[] = [];
  flamethrower_attacker?: PrefabInstance;
  SetFlamethrowerAttacker!: (attacker: PrefabInstance) => void;
  KillFX!: () => void;
}

/** inst.entity:GetParent() or inst: a child has its parent's place and heading here. */
function placeOf(inst: FlamethrowerFxInstance): PrefabInstance {
  return (inst.entityParent as PrefabInstance | undefined) ?? inst;
}

// Lua 7-47. `dist` is in DST units.
function SpawnBreathFX(inst: FlamethrowerFxInstance, dist: number, targets: HitTargets, updateangle?: boolean): void {
  // Lua 8-15
  if (updateangle) {
    inst.angle = placeOf(inst).transform.rotation * DEGREES;

    if (!inst.SoundEmitter.PlayingSound('loop')) {
      inst.SoundEmitter.PlaySound('dontstarve/common/fireAddFuel');
      inst.SoundEmitter.PlaySound('rifts3/mutated_varg/blast_lp', 'loop');
    }
  }

  // Lua 17-21
  let fx = inst.flame_pool?.pop();
  if (fx === undefined) {
    fx = SpawnPrefab(WARG_MUTATED_BREATH_FX_ID, placeOf(inst).getPosition()) as WargMutatedBreathFxInstance;
    fx.SetFXOwner(inst, inst.flamethrower_attacker);
  }

  // Lua 23-28
  let scale = 1.4 + Math.random() * 0.25;
  if (dist < 6) {
    scale = scale * 1.2;
  } else if (dist > 7) {
    scale = scale * (1 + (dist - 7) / 6);
  }

  // Lua 30
  const fadeoption: FadeOption = dist < 6 ? 'nofade' : dist <= 7 ? 'latefade' : undefined;

  // Lua 32-39
  let { x, z } = placeOf(inst).getPosition();
  let { angle } = inst;
  x += Math.cos(angle) * dstUnitsToWorld(dist);
  z -= Math.sin(angle) * dstUnitsToWorld(dist);
  dist = dist / 20;
  angle = Math.random() * 2 * Math.PI;
  x += Math.cos(angle) * dstUnitsToWorld(dist);
  z -= Math.sin(angle) * dstUnitsToWorld(dist);

  // Lua 41-42
  fx.setPosition(x, 0, z);
  fx.RestartFX(scale, fadeoption, targets);
}

// Lua 45-47
function SetFlamethrowerAttacker(inst: FlamethrowerFxInstance, attacker: PrefabInstance): void {
  inst.flamethrower_attacker = attacker;
}

// Lua 49-62
function OnRemoveEntity(inst: FlamethrowerFxInstance): void {
  for (const v of inst.flame_pool ?? []) {
    v.remove();
  }
  inst.flame_pool = undefined;
  for (const v of inst.ember_pool ?? []) {
    v.remove();
  }
  inst.ember_pool = undefined;
}

// Lua 64-66
function KillSound(inst: FlamethrowerFxInstance): void {
  inst.SoundEmitter.KillSound('loop');
}

// Lua 68-79
function KillFX(inst: FlamethrowerFxInstance): void {
  for (const v of inst.tasks) {
    v.Cancel();
  }
  inst.OnRemoveEntity = undefined;
  OnRemoveEntity(inst);
  // Delay removal because lingering flame fx still references us for weapon damage
  inst.DoTaskInTime(1, inst => inst.remove());

  inst.SoundEmitter.PlaySound('rifts3/mutated_varg/blast_pst');
  inst.DoTaskInTime(6 * FRAMES, KillSound);
}

// Lua 81-131
function fn(): FlamethrowerFxInstance {
  const inst = new FlamethrowerFxInstance(FLAMETHROWER_FX_ID, new SpriteState({ name: '', none: true }));
  // Lua 85
  inst.AddSoundEmitter({ position: () => placeOf(inst).getPosition() });

  // Lua 88-89
  inst.addTag('CLASSIFIED');
  inst.addTag('pseudorangedweapon');

  // Lua 97-99
  inst.flame_pool = [];
  inst.ember_pool = [];
  inst.angle = 0;

  // Lua 101-109. The Lua's scheduler runs a task of 0 * FRAMES on the next tick and counts its period from there, where
  // this one would run it at once: the first of them waits that tick.
  const targets: HitTargets = new Map();
  const period = 10 * FRAMES;
  inst.tasks = [
    inst.DoPeriodicTask(period, inst => SpawnBreathFX(inst, 3, targets, true), 1 * FRAMES),
    inst.DoPeriodicTask(period, inst => SpawnBreathFX(inst, 5, targets), 3 * FRAMES),
    inst.DoPeriodicTask(period, inst => SpawnBreathFX(inst, 7, targets), 6 * FRAMES),
    inst.DoPeriodicTask(period, inst => SpawnBreathFX(inst, 9, targets), 9 * FRAMES),
  ];

  // Lua 111-112
  addComponent(inst, 'weapon', Weapon);
  inst.components.weapon.SetDamage(WILLOW_LUNAR_FIRE_DAMAGE);

  // Lua 114-115
  addComponent(inst, 'planardamage', PlanarDamage);
  inst.components.planardamage.SetBaseDamage(WILLOW_LUNAR_FIRE_PLANAR_DAMAGE);

  // Lua 117-118
  addComponent(inst, 'damagetypebonus', DamageTypeBonus);
  inst.components.damagetypebonus.AddBonus('shadow_aligned', inst, WILLOW_LUNAR_FIRE_BONUS);

  // Lua 120-122
  inst.SetFlamethrowerAttacker = attacker => SetFlamethrowerAttacker(inst, attacker);
  inst.KillFX = () => KillFX(inst);
  inst.OnRemoveEntity = OnRemoveEntity;

  // Lua 124
  inst.persists = false;

  return inst;
}

export function flamethrowerFxPrefabs(): Record<
  typeof FLAMETHROWER_FX_ID,
  PrefabEntityDefinition<FlamethrowerFxInstance>
> {
  return { [FLAMETHROWER_FX_ID]: { fn, targetable: false } };
}

/** Only willow_ember.ts spawns it, and no save holds it. */
export const flamethrowerFxRegistration = {
  create: flamethrowerFxPrefabs,
  families: { flamethrowerFx: definePrefabIds([]) },
};
