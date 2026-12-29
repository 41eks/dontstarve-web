import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { PlayerInstance } from './player_common';
import { TheSim } from './TheSim';

// wortox_soul_common.lua 3-60. Default character inclinations, without skill modifiers.
export function DoHeal(inst: ItemEntity) {
  const healtargets: PlayerInstance[] = [];
  const sanitytargets: PlayerInstance[] = [];
  const range = dstUnitsToWorld(8);
  function ProcessHealTarget(v: PlayerInstance) {
    if (
      !v.stats.health.IsDead() &&
      !v.hasTag('playerghost') &&
      v.IsVisible() &&
      v.position.distanceToSquared(inst.position) < range * range
    ) {
      if (v.stats.health.IsHurt() && !v.hasTag('health_as_oldage')) {
        healtargets.push(v);
      }
      if (v.hasTag('soulstealer')) {
        sanitytargets.push(v);
      }
    }
  }
  for (const v of TheSim.FindEntities(inst.position.x, inst.position.y, inst.position.z, range, ['player'])) {
    if (v instanceof PlayerInstance) {
      ProcessHealTarget(v);
    }
  }
  if (healtargets.length) {
    // Lua 32-41
    const amt = Math.max(5, 20 - 2 * (healtargets.length - 1));
    for (const v of healtargets) {
      v.stats.health.DoDelta(amt, undefined, inst.prefab);
      // Not ported (Lua 42-46): local fx = SpawnPrefab("wortox_soul_heal_fx")
    }
  }
  if (sanitytargets.length) {
    const amt = 5 * 0.5;
    for (const v of sanitytargets) {
      v.stats.sanity.DoDelta(amt);
    }
  }
}
