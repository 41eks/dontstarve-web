import type { Armor } from '../../componets/src/armor';
import type { ItemEntity } from './entity';

/** The attacker or its weapon, as an armor's weakness reads it. */
export type ArmorTagged = { hasTag(tag: string): boolean };

/**
 * inventory.lua ApplyDamage (Lua 408-494) over the equipped items: the best absorption protects the wearer; every armor
 * shares the absorbed damage by its absorption, plus its weakness, and loses that much condition. Not ported: resistance,
 * damagetyperesist and the defense against special damage (Lua 415-420, 424-426, 455-488).
 */
export function ApplyArmorDamage(
  equipped: Iterable<ItemEntity>,
  damage: number,
  attacker?: ArmorTagged,
  weapon?: ArmorTagged,
): number {
  // Lua 409-428
  const absorbers = new Map<Armor, number>();
  for (const { components } of equipped) {
    const absorption = components.armor?.GetAbsorption();
    if (components.armor && absorption !== undefined) {
      absorbers.set(components.armor, absorption);
    }
  }
  // Lua 433-439
  let absorbed_percent = 0,
    total_absorption = 0;
  for (const amt of absorbers.values()) {
    absorbed_percent = Math.max(amt, absorbed_percent);
    total_absorption += amt;
  }
  // Lua 441-442
  const absorbed_damage = damage * absorbed_percent;
  // Lua 446-453, 490-492
  if (total_absorption > 0) {
    const armor_damage = [...absorbers].map(
      ([armor, amt]) =>
        [armor, (absorbed_damage * amt) / total_absorption + armor.GetBonusDamage(attacker, weapon)] as const,
    );
    for (const [armor, dmg] of armor_damage) {
      armor.TakeDamage(dmg);
    }
  }
  // Lua 494
  return damage - absorbed_damage;
}
