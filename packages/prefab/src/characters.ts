import { wilson, WILSON_STATS } from './wilson';
import { wanda, WANDA_STATS, WANDA_STARTING_INVENTORY } from './wanda';
import { woodie, WOODIE_STATS, WOODIE_STARTING_INVENTORY } from './woodie';
import { wortox, WORTOX_STATS, WORTOX_STARTING_INVENTORY } from './wortox';

// GetSelectableCharacterList: only survivor prefabs with a player factory and both builds.
export const CHARACTERS = {
  wilson: { create: wilson, stats: WILSON_STATS },
  wortox: { create: wortox, stats: WORTOX_STATS, startingItems: WORTOX_STARTING_INVENTORY },
  woodie: { create: woodie, stats: WOODIE_STATS, startingItems: WOODIE_STARTING_INVENTORY },
  wanda: { create: wanda, stats: WANDA_STATS, startingItems: WANDA_STARTING_INVENTORY },
} as const;
export type CharacterId = keyof typeof CHARACTERS;
export function isCharacterId(id: string): id is CharacterId {
  return Object.hasOwn(CHARACTERS, id);
}
