import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SpDamage } from './spdamageutil';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** What AbsorbDamage and OnResistNonPlanarAttack read of an attacker. */
type PlanarAttacker = Pick<PrefabInstance, 'getPosition'>;

/** components/planarentity.lua: dampens non-planar damage. The effects are the world's fx (SpawnPrefab). */
export class PlanarEntity {
  readonly inst: PrefabInstance;
  /** Lua 4: for centipede */
  spawn_effect_on?: (inst: PrefabInstance, attacker: PlanarAttacker | undefined) => PrefabInstance | undefined;

  constructor(inst: PrefabInstance) {
    // Lua 2
    this.inst = inst;
  }

  /** Lua 7-13 */
  AbsorbDamage(
    damage: number,
    attacker: PlanarAttacker | undefined,
    _weapon?: unknown,
    spdmg?: SpDamage,
  ): [damage: number, spdmg: SpDamage | undefined] {
    // Lua 8
    damage = (Math.sqrt(damage * 4 + 64) - 8) * 4;
    // Lua 9
    if (spdmg === undefined || spdmg.planar === undefined) {
      // Lua 10
      this.OnResistNonPlanarAttack(attacker);
    }
    // Lua 12
    return [damage, spdmg];
  }

  /** Lua 15-36 */
  OnResistNonPlanarAttack(attacker: PlanarAttacker | undefined): void {
    // Lua 16
    const inst = this.spawn_effect_on?.(this.inst, attacker) ?? this.inst;
    // Lua 19
    const radius = inst.getPhysicsRadius(0) + dstUnitsToWorld(0.2 + Math.random() * 0.5);
    // Lua 20
    const position = inst.getPosition();
    const { x, z } = position;
    // Lua 21
    let theta: number | undefined;
    // Lua 22
    if (attacker !== undefined) {
      // Lua 23
      const { x: x1, z: z1 } = attacker.getPosition();
      // Lua 24
      if (x !== x1 || z !== z1) {
        // Lua 25
        theta = Math.atan2(z - z1, x1 - x) + Math.random() * 2 - 1;
      }
    }
    // Lua 28-30
    theta ??= Math.random() * 2 * Math.PI;
    // Lua 18, 31-35
    SpawnPrefab(
      'planar_resist_fx',
      position.clone().set(x + radius * Math.cos(theta), dstUnitsToWorld(Math.random()), z - radius * Math.sin(theta)),
    );
  }

  /** Lua 38-40 */
  OnPlanarAttackUndefended(target: object): void {
    const fx = SpawnPrefab('planar_hit_fx');
    if (fx) {
      fx.entityParent = target as PrefabInstance;
    }
  }
}
