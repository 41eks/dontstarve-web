import { ItemEntity } from '@dontstarve-web/inventory';
import type { NightstickFireInstance } from './nightstickfire';

/** nightstick.lua's inst. Its functions are not ported yet: generated/nightstick.schema.ts has their signatures. */
export class NightstickEntity extends ItemEntity {
  /** inst.fire: the light on its wearer while it is held. */
  fire?: NightstickFireInstance;
}
