/** constants.lua 442-463 DST_CHARACTERLIST */
export const DST_CHARACTERLIST: readonly string[] = [
  'wilson',
  'willow',
  'wolfgang',
  'wendy',
  'wx78',
  'wickerbottom',
  'woodie',
  'wes',
  'waxwell',
  'wathgrithr',
  'webber',
  'winona',
  'warly',
  'wortox',
  'wormwood',
  'wurt',
  'walter',
  'wanda',
  'wonkey', //hidden internal char
];

/** constants.lua 465-469: used for seamless swap characters only and can not spawn in as these characters. */
export const SEAMLESSSWAP_CHARACTERLIST: readonly string[] = ['wonkey'];

/** dlcsupport.lua 105-108. Not ported: MODCHARACTERLIST, since there are no mods. */
export function GetSelectableCharacterList(): string[] {
  // Players are not allowed to pick SEAMLESSSWAP_CHARACTERLIST and must be done through in game methods.
  return DST_CHARACTERLIST.filter(hero => !SEAMLESSSWAP_CHARACTERLIST.includes(hero));
}
