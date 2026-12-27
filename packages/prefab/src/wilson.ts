import { MakePlayerCharacter, type PlayerInstance, WILSON_HEALTH, WILSON_HUNGER, WILSON_SANITY } from './player_common';

// wilson.lua 69-91, default survival mode
function common_postinit(inst: PlayerInstance): void {
  inst.addTag('scientist');
  inst.addTag('bearded');
  // Not ported (Lua 81-90): torch skill reticule. inst:AddComponent("reticule")
}
export const WILSON_STATS = { health: WILSON_HEALTH, hunger: WILSON_HUNGER, sanity: WILSON_SANITY } as const;
// Not ported (Lua 153-179): Wilson-specific beard growth and skills. inst:AddComponent("beard")
export const wilson = MakePlayerCharacter('wilson', undefined, [], common_postinit);
