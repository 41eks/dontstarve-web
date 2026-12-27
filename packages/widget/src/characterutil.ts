import { hasImageAtlas } from '@dontstarve-web/animation/atlasImage';
import type { Image } from './image';
import { GetPortraitNameForItem, IsPrefabSkinned, STRINGS } from './skinsutils';

// characterutil.lua: loading character portraits and names.

/**
 * The TUNING a character's details show: its stats (TUNING.<CHARACTER>_HEALTH, _HUNGER, _SANITY) and starting items
 * (TUNING.GAMEMODE_STARTING_ITEMS.DEFAULT.<CHARACTER>), each with its inventory image. The game owns these; the
 * screens that show them receive them.
 */
export interface CharacterTuning {
  readonly health: number;
  readonly hunger: number;
  readonly sanity: number;
  readonly starting_items: readonly { readonly item: string; readonly atlas: string; readonly image: string }[];
}
export type CharacterTunings = Readonly<Record<string, CharacterTuning>>;

/**
 * Lua 127-165. Not ported (Lua 136-153): with_bonus_items, the seasonal extra items, which only the starting item
 * skins screen asks for.
 */
export function GetUniquePotentialCharacterStartingInventoryItems(
  tuning: CharacterTunings,
  character: string,
): CharacterTuning['starting_items'][number][] {
  // Lua 128
  let inv_item_list = tuning[character.toLowerCase()]?.starting_items;
  // Lua 129
  if (inv_item_list) {
    // NOTES(JBK): Do a shallowcopy to not edit the base starting items tables from TUNING.
    // Lua 131
    inv_item_list = [...inv_item_list];
  } else {
    // Lua 133
    inv_item_list = [];
  }
  // NOTES(JBK): Remove duplicates we only want single instances.
  // Lua 155
  const inv_item_list_no_dupes: CharacterTuning['starting_items'][number][] = [];
  const inv_item_list_unique = new Set<string>();
  // Lua 156
  for (const v of inv_item_list) {
    // Lua 157
    if (!inv_item_list_unique.has(v.item)) {
      // Lua 158
      inv_item_list_unique.add(v.item);
      // Lua 159
      inv_item_list_no_dupes.push(v);
    }
  }
  // Lua 164
  return inv_item_list_no_dupes;
}

/**
 * stringutil.lua 416-430. Not ported (Lua 417-428): woodie's regional descriptions and the event game modes'.
 */
export function GetCharacterDescription(herocharacter: string): string | undefined {
  // Lua 429
  return STRINGS.CHARACTER_DESCRIPTIONS[herocharacter];
}

/**
 * Load the oval portrait for input character into the input widget. Returns whether the oval portrait atlas was found.
 * character is something like 'wilson'; skin is something like 'wilson_formal'.
 */
export function SetSkinnedOvalPortraitTexture(image_widget: Image, character: string, skin: string): boolean {
  // Lua 12
  if (IsPrefabSkinned(character) || character === 'random') {
    // Lua 13
    const portrait_name = GetPortraitNameForItem(skin);
    // Lua 14
    if (hasImageAtlas(`bigportraits/${portrait_name}.xml`)) {
      // Try to load the oval and fall back to the unskinned shield if it's stored here.
      // Lua 16. Not ported: the shield as the fallback texture, which Image:SetTexture here does not take.
      image_widget.SetTexture(`bigportraits/${portrait_name}.xml`, `${portrait_name}_oval.tex`);
      // Lua 17
      return true;
    } else {
      // Lua 19
      console.error('ERROR! ', portrait_name, 'is not a valid portrait file for', character, skin);
    }
  } else {
    // No skinnable oval portrait. Load the shield portrait instead.
    // Lua 23
    image_widget.SetTexture(`bigportraits/${character}.xml`, `${character}.tex`);
    // Lua 24
    return false;
  }
  return false;
}

/** Like SetSkinnedOvalPortraitTexture but with default skin. */
export function SetOvalPortraitTexture(image_widget: Image, character: string): boolean {
  // Lua 32
  if (IsPrefabSkinned(character) || character === 'random') {
    // Lua 33
    return SetSkinnedOvalPortraitTexture(image_widget, character, `${character}_none`);
  } else {
    // Lua 35
    image_widget.SetTexture(`bigportraits/${character}.xml`, `${character}.tex`);
    // Lua 36
    return false;
  }
}

/** Load the gold name for input character into the input widget. Returns whether the atlas was found. */
export function SetHeroNameTexture_Gold(image_widget: Image, character: string): boolean {
  // Lua 54. LOC.GetNamesImageSuffix() is "_cn" for the Chinese strings.
  const loc_suffix = '_cn';
  // Lua 55
  const hero_atlas = `images/names_gold${loc_suffix}_${character}.xml`;
  // Lua 56
  if (hasImageAtlas(hero_atlas)) {
    // Lua 57
    image_widget.SetTexture(hero_atlas, `${character}.tex`);
    // Lua 59
    return true;
  }
  // Not ported (Lua 60-63): the grey names of mod characters.
  return false;
}
