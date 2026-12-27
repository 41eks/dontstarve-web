import {
  CHARACTER_SKINS,
  CLOTHING,
  GetBuildForItem,
  GetSkinData,
  ITEM_DISPLAY_BLACKLIST,
  IsValidClothing,
  PLAYER_CHARACTERS,
  PREFAB_SKINS,
  SKIN_AFFINITY_INFO,
} from '../../componets/src/clothing';
import type { PlayerProfile } from './playerprofile';
import { PopupDialogScreen, type FrontEnd } from './popupdialog';
import { subfmt } from './stringutil';
import type { Subscreener } from './subscreener';
import type { ClothingExplorerPanel } from './clothingexplorerpanel';
import type { LoadoutSlot } from './loadoutselect';
import type { DialogButton } from './templates';
import strings from './skin_strings.json' with { type: 'json' };
import type { Colour } from './text';

export { GetBuildForItem, GetCharacterSkinBases, GetSkinData } from '../../componets/src/clothing';

/** strings.lua: the STRINGS tables the wardrobe and lobby screens read, from chinese_s.po. */
export const STRINGS = strings as unknown as {
  readonly NAMES: Readonly<Record<string, string>>;
  readonly SKIN_NAMES: Readonly<Record<string, string>>;
  readonly SKIN_DESCRIPTIONS: Readonly<Record<string, string>>;
  readonly SKIN_TAG_CATEGORIES: { readonly COLLECTION: Readonly<Record<string, string>> };
  readonly SKIN_QUOTES: Readonly<Record<string, string>>;
  readonly CHARACTER_QUOTES: Readonly<Record<string, string>>;
  readonly CHARACTER_TITLES: Readonly<Record<string, string>>;
  readonly CHARACTER_DESCRIPTIONS: Readonly<Record<string, string>>;
  readonly CHARACTER_SURVIVABILITY: Readonly<Record<string, string>>;
  readonly CHARACTER_NAMES: Readonly<Record<string, string>>;
  readonly CHARACTER_DETAILS: Readonly<Record<string, string>>;
  readonly UI: {
    readonly RARITY: Readonly<Record<string, string>>;
    readonly WARDROBESCREEN: Readonly<Record<string, string>>;
    readonly WARDROBE_POPUP: Readonly<Record<string, string>>;
    readonly SKINSSCREEN: Readonly<Record<string, string>>;
    readonly LOBBYSCREEN: Readonly<Record<string, string>>;
    readonly COLLECTIONSCREEN: Readonly<Record<string, string>>;
    readonly POPUPDIALOG: Readonly<Record<string, string>>;
  };
};

/**
 * TheInventory, the account's items. The user chose that every imported base skin and clothing item is owned, so
 * HasSupportForOfflineSkins answers true and the account holds no item instances to count.
 */
export const TheInventory = {
  HasSupportForOfflineSkins: (): boolean => true,
  CheckOwnership: (item_key: string): boolean => GetSkinData(item_key) !== undefined,
  GetFullInventory: (): readonly { item_type: string; modified_time: number }[] => [],
};

// Lua 1-20
const Common: Colour = [0.718, 0.824, 0.851, 1];
const HeirloomElegant: Colour = [0.933, 0.365, 0.251, 1];
const ProofOfPurchase: Colour = [0.0, 0.478, 0.302, 1];
export const SKIN_RARITY_COLORS: Readonly<Record<string, Colour>> = {
  Common,
  Classy: [0.255, 0.314, 0.471, 1],
  Spiffy: [0.408, 0.271, 0.486, 1],
  Distinguished: [0.729, 0.455, 0.647, 1],
  Elegant: [0.741, 0.275, 0.275, 1],
  HeirloomElegant,
  Character: [0.718, 0.824, 0.851, 1],
  Timeless: [0.424, 0.757, 0.482, 1],
  Loyal: [0.635, 0.769, 0.435, 1],
  ProofOfPurchase,
  Reward: [0.91, 0.592, 0.118, 1],
  Event: [0.957, 0.769, 0.188, 1],
  Lustrous: [1.0, 1.0, 0.298, 1],
  // Lua 21-25
  Complimentary: Common,
  HeirloomClassy: HeirloomElegant,
  HeirloomSpiffy: HeirloomElegant,
  HeirloomDistinguished: HeirloomElegant,
  Resurrected: ProofOfPurchase,
};
// Lua 27
const DEFAULT_SKIN_COLOR = Common;

// Lua 33-41
export const EVENT_ICONS: Readonly<Record<string, readonly string[]>> = {
  event_forge: ['LAVA'],
  event_ice: ['ICE', 'WINTER'],
  event_yotv: ['VARG'],
  event_quagmire: ['VICTORIAN'],
  event_hallowed: ['HALLOWED'],
  event_yule: ['YULE'],
};

// Lua 57-75
const RARITY_ORDER: Readonly<Record<string, number>> = {
  ProofOfPurchase: 1,
  Resurrected: 1.5,
  Timeless: 2,
  Loyal: 3,
  Reward: 4,
  Event: 5,
  Character: 6,
  HeirloomElegant: 7,
  HeirloomDistinguished: 8,
  HeirloomSpiffy: 9,
  HeirloomClassy: 10,
  Elegant: 11,
  Distinguished: 12,
  Spiffy: 13,
  Classy: 14,
  Common: 15,
  Complimentary: 16,
};

/** Lua 77-81 */
function CompareReleaseGroup(item_key_a: string, item_key_b: string): boolean {
  return GetReleaseGroup(item_key_a) > GetReleaseGroup(item_key_b);
}

/** Lua 83-88 */
function CompareRarities(item_key_a: string, item_key_b: string): boolean {
  return RARITY_ORDER[GetRarityForItem(item_key_a)] < RARITY_ORDER[GetRarityForItem(item_key_b)];
}

/** Lua 100-105 */
function IsHeirloomRarity(rarity: string): boolean {
  return (
    rarity === 'HeirloomElegant' ||
    rarity === 'HeirloomDistinguished' ||
    rarity === 'HeirloomSpiffy' ||
    rarity === 'HeirloomClassy'
  );
}

/** Lua 117-129 */
export function GetFrameSymbolForRarity(rarity: string): string {
  if (IsHeirloomRarity(rarity)) {
    return 'heirloom';
  }
  if (rarity === 'Complimentary') {
    return 'common';
  }
  if (rarity === 'Resurrected') {
    return 'proofofpurchase';
  }
  return rarity.toLowerCase();
}

/** Lua 470-473 */
function GetReleaseGroup(item_key: string): number {
  return GetSkinData(item_key)?.release_group ?? 999;
}

/** Lua 568-573 */
export function IsClothingItem(name: string): boolean {
  return CLOTHING[name] !== undefined;
}

/** Lua 606-609 */
export function GetColorForItem(item: string): Colour {
  const rarity = GetSkinData(item)?.rarity;
  return (rarity !== undefined && SKIN_RARITY_COLORS[rarity]) || DEFAULT_SKIN_COLOR;
}

/** Lua 611-620 */
export function GetModifiedRarityStringForItem(item: string): string {
  const modifier = GetSkinData(item)?.rarity_modifier;
  if (modifier !== undefined) {
    return (STRINGS.UI.RARITY[modifier] ?? '') + STRINGS.UI.RARITY[GetRarityForItem(item)];
  }
  return STRINGS.UI.RARITY[GetRarityForItem(item)];
}

/** Lua 628-637 */
export function GetRarityForItem(item: string): string {
  return GetSkinData(item)?.rarity ?? 'Common';
}

/** Lua 639-650 */
export function GetEventIconForItem(item: string): string | undefined {
  for (const [k, tags] of Object.entries(EVENT_ICONS)) {
    for (const tag of tags) {
      if (DoesItemHaveTag(item, tag)) {
        return k;
      }
    }
  }
  return undefined;
}

/** Lua 801-816: the type of a CLOTHING item or a character skin, which are the item categories ported. */
export function GetTypeForItem(item: string): string {
  return GetSkinData(item.toLowerCase())?.type ?? 'unknown';
}

/** Lua 818-850, for CLOTHING items and character skins. */
function DoesItemHaveTag(item: string, tag: string): boolean {
  return GetSkinData(item)?.skin_tags.includes(tag) ?? false;
}

/** Lua 885-893 */
function _ItemStringRedirect(item: string): string {
  if (item.endsWith('_builder')) {
    item = item.slice(0, -8);
  }
  if (item.endsWith('default1')) {
    item = 'none';
  }
  return item;
}

/** Lua 894-900 */
export function GetSkinName(item: string): string {
  return STRINGS.SKIN_NAMES[_ItemStringRedirect(item)] ?? STRINGS.SKIN_NAMES.missing;
}

/** Lua 902-905 */
export function GetSkinDescription(item: string): string {
  return STRINGS.SKIN_DESCRIPTIONS[_ItemStringRedirect(item)] ?? STRINGS.SKIN_DESCRIPTIONS.missing;
}

/** Lua 1013-1015 */
function GetLexicalSortLiteral(item_key: string): string {
  return GetSkinName(item_key) + item_key;
}

/** Lua 1020-1034 */
export function CompareItemDataForSortByRelease(item_key_a: string, item_key_b: string): boolean {
  if (item_key_a === item_key_b) {
    return false;
  } else if (IsDefaultSkin(item_key_a) && !IsDefaultSkin(item_key_b)) {
    return true;
  } else if (!IsDefaultSkin(item_key_a) && IsDefaultSkin(item_key_b)) {
    return false;
  } else if (GetReleaseGroup(item_key_a) !== GetReleaseGroup(item_key_b)) {
    return CompareReleaseGroup(item_key_a, item_key_b);
  } else if (GetRarityForItem(item_key_a) !== GetRarityForItem(item_key_b)) {
    return CompareRarities(item_key_a, item_key_b);
  } else {
    return GetLexicalSortLiteral(item_key_a) < GetLexicalSortLiteral(item_key_b);
  }
}

/** Lua 1036-1046 */
export function CompareItemDataForSortByName(item_key_a: string, item_key_b: string): boolean {
  if (item_key_a === item_key_b) {
    return false;
  } else if (IsDefaultSkin(item_key_a) && !IsDefaultSkin(item_key_b)) {
    return true;
  } else if (!IsDefaultSkin(item_key_a) && IsDefaultSkin(item_key_b)) {
    return false;
  } else {
    return GetLexicalSortLiteral(item_key_a) < GetLexicalSortLiteral(item_key_b);
  }
}

/** Lua 1048-1060 */
export function CompareItemDataForSortByRarity(item_key_a: string, item_key_b: string): boolean {
  if (item_key_a === item_key_b) {
    return false;
  } else if (IsDefaultSkin(item_key_a) && !IsDefaultSkin(item_key_b)) {
    return true;
  } else if (!IsDefaultSkin(item_key_a) && IsDefaultSkin(item_key_b)) {
    return false;
  } else if (GetRarityForItem(item_key_a) !== GetRarityForItem(item_key_b)) {
    return CompareRarities(item_key_a, item_key_b);
  } else {
    return GetLexicalSortLiteral(item_key_a) < GetLexicalSortLiteral(item_key_b);
  }
}

/** Lua 1062-1077 */
export function CompareItemDataForSortByCount(
  item_key_a: string,
  item_key_b: string,
  item_counts: Readonly<Record<string, number>>,
): boolean {
  const count_a = item_counts[item_key_a] ?? 0;
  const count_b = item_counts[item_key_b] ?? 0;
  if (item_key_a === item_key_b) {
    return false;
  } else if (IsDefaultSkin(item_key_a) && !IsDefaultSkin(item_key_b)) {
    return true;
  } else if (!IsDefaultSkin(item_key_a) && IsDefaultSkin(item_key_b)) {
    return false;
  } else if (count_a !== count_b) {
    return count_a >= count_b;
  } else {
    return GetLexicalSortLiteral(item_key_a) < GetLexicalSortLiteral(item_key_b);
  }
}

/** Lua 1125-1135: the count of each item type the account holds. */
export function GetOwnedItemCounts(): Record<string, number> {
  const item_counts: Record<string, number> = {};
  for (const item of TheInventory.GetFullInventory()) {
    item_counts[item.item_type] = (item_counts[item.item_type] ?? 0) + 1;
  }
  return item_counts;
}

/** Lua 1166-1174 */
export function GetItemCollectionName(item_type: string): string | undefined {
  for (const [k, v] of Object.entries(STRINGS.SKIN_TAG_CATEGORIES.COLLECTION)) {
    if (DoesItemHaveTag(item_type, k)) {
      return v;
    }
  }
  return undefined;
}

/** Lua 1279-1284 */
export function GetNullFilter(): (item_key: string) => boolean {
  return () => true;
}

/** Lua 1286-1295 */
export function GetAffinityFilterForHero(herocharacter: string): (item_key: string) => boolean {
  return item_key => IsDefaultSkin(item_key) || (SKIN_AFFINITY_INFO[herocharacter]?.includes(item_key) ?? false);
}

/** Lua 1297-1302 */
export function GetLockedSkinFilter(): (item_key: string) => boolean {
  return item_key => IsDefaultSkin(item_key) || TheInventory.CheckOwnership(item_key);
}

/** TheItems, the store's prices. Weaving and the store are not ported, so no item has a price. */
export const TheItems = {
  GetBarterBuyPrice: (_item_key: string): number => 0,
};

/** Lua 1304-1309 */
export function GetWeaveableSkinFilter(): (item_key: string) => boolean {
  return item_key => IsDefaultSkin(item_key) || TheItems.GetBarterBuyPrice(item_key) !== 0;
}

/** Lua 1379-1393. Not ported (Lua 1383-1387): SKINOVERRIDES, the skins no character here has. */
export function ShouldDisplayItemInCollection(item_type: string): boolean {
  if (ITEM_DISPLAY_BLACKLIST.has(item_type)) {
    return false;
  }
  const rarity = GetRarityForItem(item_type);
  if (
    rarity === 'Event' ||
    rarity === 'ProofOfPurchase' ||
    rarity === 'Resurrected' ||
    rarity === 'Loyal' ||
    rarity === 'Timeless'
  ) {
    return TheInventory.CheckOwnership(item_type);
  }
  return true;
}

/** Lua 1400-1402 */
export function IsCharacterOwned(prefab: string): boolean {
  // Lua 1401
  return IsDefaultSkinOwned(`${prefab}_none`);
}

/** Lua 1404-1413. Not ported: restricted characters (is_restricted), which no imported character is. */
export function IsDefaultSkinOwned(item_key: string): boolean {
  // Lua 1405
  if (IsDefaultCharacterSkin(item_key)) {
    // Lua 1406: GetSkinData of a default character skin, which is a base skin.
    const data = CHARACTER_SKINS[item_key];
    // random has no skin data in Lua either, and is owned.
    if (data === undefined) {
      return true;
    }
    // Not ported (Lua 1407-1409): is_restricted and TheInventory:CheckOwnership. The account owns the characters with
    // a player prefab here; the lobby shows the others behind DisplayCharacterUnownedPopup.
    //   if data.is_restricted then return TheInventory:CheckOwnership(item_key) end
    // Lua 1410
    return PLAYER_CHARACTERS.includes(data.base_prefab);
  }
  return IsDefaultClothing(item_key);
}

/** Lua 1415-1417. Not ported: beefalo clothing and MISC_ITEMS, whose tables are not imported. */
export function IsDefaultSkin(item_key: string): boolean {
  return IsDefaultClothing(item_key) || IsDefaultCharacterSkin(item_key);
}

/** Lua 1419-1421 */
export function IsPrefabSkinned(prefab: string): boolean {
  return PREFAB_SKINS[prefab] !== undefined;
}

/** Lua 1423-1425 */
/** Lua 153-160 */
export function GetPortraitNameForItem(item_key: string): string {
  // Lua 154
  if (IsDefaultCharacterSkin(item_key)) {
    // Lua 155
    return item_key;
  } else {
    // Lua 157
    const skin_data = GetSkinData(item_key);
    // Lua 158
    return skin_data?.share_bigportrait_name ?? GetBuildForItem(item_key);
  }
}

function IsDefaultCharacterSkin(item_key: string): boolean {
  return item_key.endsWith('_none');
}

/** Lua 1427-1429 */
function IsDefaultClothing(item_key: string | undefined): boolean {
  return item_key !== undefined && item_key !== '' && CLOTHING[item_key]?.is_default === true;
}

/** Lua 1476-1482. Not ported: beefalo clothing. */
export function ValidatePreviewItems(
  _currentcharacter: string,
  preview_skins: Record<string, string | undefined>,
): void {
  for (const key of Object.keys(preview_skins)) {
    if (key !== 'base' && !IsValidClothing(preview_skins[key])) {
      delete preview_skins[key];
    }
  }
}

/** Lua 1484-1499. Not ported: beefalo clothing. */
export function ValidateItemsLocal(
  _currentcharacter: string,
  selected_skins: Record<string, string | undefined>,
): void {
  for (const key of Object.keys(selected_skins)) {
    const item_key = selected_skins[key];
    if (
      item_key === undefined ||
      !TheInventory.CheckOwnership(item_key) ||
      (key !== 'base' && !IsValidClothing(item_key))
    ) {
      delete selected_skins[key];
    }
  }
}

/** Lua 1615-1617 */
export function GetMostRecentlySelectedItem(
  user_profile: PlayerProfile,
  item_type: string,
): string | boolean | undefined {
  return user_profile.GetCustomizationItemState(item_type, 'last_item_key');
}

/** One of a character's skin modes, as the wardrobe previews it. */
export interface SkinMode {
  readonly type: string;
  readonly anim_bank?: string;
  readonly idle_anim?: string;
  readonly play_emotes?: boolean;
  readonly scale?: number;
  readonly offset?: readonly [number, number];
}

// Lua 1852-1853
const ghost_preview_y_offset = -25;
const ghost_preview_scale = 0.75;
const ghost_mode: SkinMode = {
  type: 'ghost_skin',
  anim_bank: 'ghost',
  idle_anim: 'idle',
  scale: ghost_preview_scale,
  offset: [0, ghost_preview_y_offset],
};

/** Lua 1859-1864: woodie's forms and their ghosts. */
const woodie_modes: readonly SkinMode[] = [
  { type: 'normal_skin', play_emotes: true },
  ghost_mode,
  ...(['werebeaver', 'weregoose', 'weremoose'] as const).flatMap((form): SkinMode[] => [
    { type: `${form}_skin`, anim_bank: form, scale: 0.82 },
    { ...ghost_mode, type: `ghost_${form}_skin` },
  ]),
];

/** Lua 1856-1904. Not ported: the modes of wolfgang, wormwood, wurt and wanda. */
export function GetSkinModes(character: string): readonly SkinMode[] {
  if (character === 'woodie') {
    return woodie_modes;
  }
  return [{ type: 'normal_skin', play_emotes: true }, ghost_mode];
}

/** The player GetSkinModeFromBuild reads. */
export interface SkinModePlayer {
  readonly prefab: string;
  readonly AnimState: { GetBuild(): string };
}

/** Lua 1949-1964: the skin mode whose build the player's AnimState shows. */
export function GetSkinModeFromBuild(player: SkinModePlayer): string | undefined {
  // Lua 1950
  const build = player.AnimState.GetBuild();
  // Lua 1952
  const skins = PREFAB_SKINS[player.prefab];
  if (skins === undefined) {
    return undefined;
  }
  // Lua 1954-1961
  for (const skin of skins) {
    const skindata = CHARACTER_SKINS[skin];
    for (const [skintype, skinbuild] of Object.entries(skindata?.skins ?? {})) {
      if (build === skinbuild) {
        return skintype;
      }
    }
  }
  return undefined;
}

/**
 * Lua 1744-1773: tells the player they do not own the character. Lua's TheFrontEnd is `frontend`. The weave and shop
 * buttons need the barter, which is not ported: TheItems:GetBarterBuyPrice is 0, so the character cannot be bought
 * (Lua 1747), and the subscreener those buttons reach goes unused.
 */
export function DisplayCharacterUnownedPopup(
  character: string,
  _skins_subscreener: Subscreener<LoadoutSlot, ClothingExplorerPanel> | undefined,
  frontend: FrontEnd,
): void {
  // Lua 1745: PopupDialogScreen is imported.
  // Not ported (Lua 1747): local can_buy_character = TheItems:GetBarterBuyPrice(character.."_none") ~= 0, which is false.
  // Lua 1749-1752: the character cannot be bought, so the body is the offline one.
  const body_str_fmt = STRINGS.UI.LOBBYSCREEN.UNOWNED_CHARACTER_BODY_OFFLINE;
  // Lua 1753
  const body_str = subfmt(body_str_fmt, { character: STRINGS.CHARACTER_NAMES[character] });
  // Lua 1755
  const buttons: DialogButton[] = [];
  // Not ported (Lua 1756-1766): the weave and shop buttons, as the character cannot be bought.
  // Lua 1767-1769
  buttons.push({
    text: STRINGS.UI.POPUPDIALOG.OK,
    cb: () => {
      frontend.PopScreen();
    },
  });
  // Lua 1771
  const unowned_popup = new PopupDialogScreen(
    frontend,
    STRINGS.UI.LOBBYSCREEN.UNOWNED_CHARACTER_TITLE,
    body_str,
    buttons,
  );
  // Lua 1772
  frontend.PushScreen(unowned_popup);
}
