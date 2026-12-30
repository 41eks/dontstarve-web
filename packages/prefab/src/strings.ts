import { MERM_CONFIG } from './generated/merm.schema';

/** One line of a STRINGS table: the text, or its variants (a merm's line translated, then in its own language). */
export type StringLine = string | readonly string[];

/** strings.lua STRINGS, for the tables of lines a creature draws from. A table is listed once something says it. */
export const STRINGS: Readonly<Record<string, readonly StringLine[] | undefined>> = {
  ...MERM_CONFIG.strings,
};
