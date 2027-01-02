import type { PrefabInstance } from './prefabInstance';
import { Vector3 } from 'three';
import type { ReadonlyVector3 } from './transform';
import { TheSim } from './TheSim';
import type { CollapseFxInstance, ShatterFxInstance } from './world_fx';

/** Where the engine leaves an entity that nothing positions. */
const ORIGIN: ReadonlyVector3 = Object.freeze(new Vector3());

/**
 * The Lua's global SpawnPrefab(name, skin) of mainfunctions.lua with the Transform:SetPosition that follows it, in the
 * running world. Undefined for a prefab that is not registered, as Lua's is nil.
 */
export function SpawnPrefab(
  name: `collapse_${'small' | 'big'}`,
  position?: ReadonlyVector3,
  skin?: string,
): CollapseFxInstance | undefined;
export function SpawnPrefab(name: 'shatter', position?: ReadonlyVector3, skin?: string): ShatterFxInstance | undefined;
export function SpawnPrefab(name: string, position?: ReadonlyVector3, skin?: string): PrefabInstance | undefined;
export function SpawnPrefab(
  name: string,
  position: ReadonlyVector3 = ORIGIN,
  skin?: string,
): PrefabInstance | undefined {
  return TheSim.SpawnPrefab(name, position, skin);
}

/** The Lua's global ReplacePrefab(original_inst, name), mainfunctions.lua 439-448; no ported caller passes a skin. */
export function ReplacePrefab(original_inst: PrefabInstance, name: string): PrefabInstance | undefined {
  const replacement_inst = SpawnPrefab(name, original_inst.getPosition());
  original_inst.remove();
  return replacement_inst;
}
