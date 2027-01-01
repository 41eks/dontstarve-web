import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { NIGHTSTICKFIRE_CONFIG as CONFIG, type fn as LuaFn } from './generated/nightstickfire.schema';
import type { NightstickEntity } from './nightstick';
import { PrefabInstance } from './prefabInstance';

/** nightstickfire.lua's inst: the light a held morning star puts on its wearer. */
export class NightstickFireInstance extends PrefabInstance {
  /** nightstick.lua onequip (Lua 41): the morning star it belongs to. */
  nightstick?: NightstickEntity;
}

/** Lua 1-27: `local function fn`. It draws nothing: nightstick.ts spawns it through spawnLightEntity. */
export const fn: LuaFn = () => {
  const inst = new NightstickFireInstance(CONFIG.prefab, new SpriteState({ name: '' }));
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.light.set({ ...CONFIG.light, radius: dstUnitsToWorld(CONFIG.light.radius) });
  inst.persists = false;
  return inst;
};
