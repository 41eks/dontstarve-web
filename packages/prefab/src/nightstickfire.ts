import type { NightstickEntity } from './nightstick';
import { PrefabInstance } from './prefabInstance';

/** nightstickfire.lua's inst: the light a held morning star puts on its wearer. */
export class NightstickFireInstance extends PrefabInstance {
  /** nightstick.lua onequip (Lua 41): the morning star it belongs to. */
  nightstick?: NightstickEntity;
}
