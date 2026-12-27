import type { PlanarDamage } from './planardamage';

/**
 * components/spdamageutil.lua: damage settled apart from the regular one, by type. `planar` is the only type the source
 * defines. Not ported: DefineSpType and the mod accessors (Lua 4-10, 119-122), which only mods call, and planardefense,
 * so GetSpDefenseForType is 0 for every entity.
 */
export type SpDamageType = 'planar';
export type SpDamage = Readonly<Partial<Record<SpDamageType, number>>>;

/** What the planar type reads of an entity. */
export interface SpDamageEntity {
  readonly components: { readonly planardamage?: Pick<PlanarDamage, 'GetDamage'> };
}

const SP_TYPES: readonly SpDamageType[] = ['planar'];

/** Lua 38-41, with the planar type's GetDamage (Lua 24-26). */
export function GetSpDamageForType(ent: SpDamageEntity, _sptype: SpDamageType): number {
  return ent.components.planardamage?.GetDamage() ?? 0;
}

/** Lua 58-67. */
export function CollectSpDamage(ent: SpDamageEntity, tbl?: SpDamage): SpDamage | undefined {
  let collected = tbl;
  for (const sptype of SP_TYPES) {
    const dmg = GetSpDamageForType(ent, sptype);
    if (dmg > 0) {
      collected = { ...collected, [sptype]: (collected?.[sptype] ?? 0) + dmg };
    }
  }
  return collected;
}

/** Lua 79-87. */
export function CalcTotalDamage(tbl: SpDamage | undefined): number {
  return Object.values(tbl ?? {}).reduce((dmg, v) => dmg + v, 0);
}

/** Lua 89-99. */
export function ApplyMult(tbl: SpDamage | undefined, mult: number): SpDamage | undefined {
  if (tbl === undefined || mult === 0) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(tbl).map(([k, v]) => [k, v * mult]));
}

// Not ported (Lua 101-121): ApplySpDefense. Without planardefense every defense and bonus is 0 and every taken
// multiplier 1, so it returns the table it is given.
//   local def = SpDamageUtil.GetSpDefenseForType(ent, k)
//   ...
//   tbl[k] = v > 0 and v or nil
