import { MERM_CONFIG } from './generated/merm.schema';

/** One line of a STRINGS table: the text, or its variants (a merm's line translated, then in its own language). */
export type StringLine = string | readonly string[];

/** strings.lua STRINGS.UI.HUD (Lua 10923-10924): the adjectives an item's displayadjectivefn answers. */
export const HUD_STRINGS = { STALE_WATER: 'Thirsty', SPOILED_WATER: 'Parched' } as const;

/** strings.lua STRINGS, for the tables of lines a creature draws from. A table is listed once something says it. */
export const STRINGS: Readonly<Record<string, readonly StringLine[] | undefined>> = {
  ...MERM_CONFIG.strings,
};
