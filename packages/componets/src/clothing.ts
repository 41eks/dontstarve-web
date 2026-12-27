import data from './clothing.json' with { type: 'json' };

/** A clothing slot: the CLOTHING entry's `type`. */
export type ClothingType = 'body' | 'hand' | 'legs' | 'feet';
/** One worn name per slot; "" is bare. */
export type ClothingNames = Readonly<Record<ClothingType, string>>;
type SymbolMap = Readonly<Record<string, string>>;

/** The fields of an inventory skin that clothing.lua and the character skin prefabs share. */
export interface SkinData {
  readonly type: string;
  readonly skin_tags: readonly string[];
  readonly release_group: number;
  readonly rarity?: string;
  readonly rarity_modifier?: string;
  readonly build_name_override?: string;
  /** The skin whose big portrait this one shows. */
  readonly share_bigportrait_name?: string;
  /** misc_items.lua: the bare choice of a clothing slot. */
  readonly is_default?: boolean;
}

/** clothing.lua CLOTHING[name]. */
export interface ClothingData extends SkinData {
  readonly type: ClothingType;
  readonly symbol_overrides?: readonly string[];
  /** Worn by an old_skin base: the clothing's symbols for an old Wanda. */
  readonly symbol_overrides_old?: SymbolMap;
  readonly symbol_overrides_by_character?: Readonly<Record<string, SymbolMap>>;
  readonly symbol_hides?: readonly string[];
  readonly symbol_in_base_hides?: readonly string[];
  readonly symbol_shows?: readonly string[];
  readonly base_fallbacks?: readonly string[];
  readonly torso_tuck?: string;
  readonly legs_cuff_size?: number;
  readonly feet_cuff_size?: number;
  readonly has_leg_boot?: boolean;
  readonly has_nub?: boolean;
  readonly spinnable_tail?: boolean;
}

/** A CreatePrefabSkin of a playable character: its base builds by skin mode, and how its torso is tucked. */
export interface CharacterSkinData extends SkinData {
  readonly base_prefab: string;
  readonly skins: SymbolMap;
  readonly torso_tuck_builds?: readonly string[];
  readonly torso_untuck_builds?: readonly string[];
  readonly torso_untuck_wide_builds?: readonly string[];
  readonly has_alternate_for_body?: readonly string[];
  readonly has_alternate_for_skirt?: readonly string[];
  readonly one_piece_skirt_builds?: readonly string[];
  readonly legs_cuff_size?: SizeByBuild;
  readonly feet_cuff_size?: SizeByBuild;
}
type SizeByBuild = Readonly<Record<string, number>>;
type Table<T> = Readonly<Partial<Record<string, T>>>;

// The JSON is what import-clothing.mjs writes from the Lua tables; its literal types are wider than the tables above.
const tables = data as unknown as {
  readonly CLOTHING: Table<ClothingData>;
  readonly PREFAB_SKINS: Table<readonly string[]>;
  readonly SKINS: Table<CharacterSkinData>;
  readonly SKIN_AFFINITY_INFO: Table<readonly string[]>;
  readonly ITEM_DISPLAY_BLACKLIST: readonly string[];
  readonly PLAYER_CHARACTERS: readonly string[];
};

export const { CLOTHING, PREFAB_SKINS, SKIN_AFFINITY_INFO } = tables;
/** The characters this project has player prefabs for, whose skins are all imported. */
export const PLAYER_CHARACTERS: readonly string[] = tables.PLAYER_CHARACTERS;
/** misc_items.lua ITEM_DISPLAY_BLACKLIST: the items collection screens never list. */
export const ITEM_DISPLAY_BLACKLIST: ReadonlySet<string> = new Set(tables.ITEM_DISPLAY_BLACKLIST);
/** Prefabs[<skin name>] of the playable characters' skins. */
export const CHARACTER_SKINS = tables.SKINS;

const symbolsOf = (...fields: ('symbol_overrides' | 'symbol_hides' | 'symbol_in_base_hides')[]): readonly string[] => [
  ...new Set(Object.values(CLOTHING).flatMap(clothing => fields.flatMap(field => clothing![field] ?? []))),
];
/** clothing.lua CLOTHING_SYMBOLS: every symbol clothing overrides. */
export const CLOTHING_SYMBOLS = symbolsOf('symbol_overrides');
/** clothing.lua HIDE_SYMBOLS: every symbol clothing hides. */
export const HIDE_SYMBOLS = symbolsOf('symbol_hides', 'symbol_in_base_hides');

/** constants.lua SKIN_TYPES_THAT_RECEIVE_CLOTHING. */
export const SKIN_TYPES_THAT_RECEIVE_CLOTHING: readonly string[] = [
  'normal_skin',
  'wimpy_skin',
  'mighty_skin',
  'stage_2',
  'stage_3',
  'stage_4',
  'young_skin',
  'old_skin',
  'powerup',
  'NO_BASE',
];

const characterSkins = Object.values(CHARACTER_SKINS).map(skin => skin!);
const buildSet = (
  field: 'has_alternate_for_body' | 'has_alternate_for_skirt' | 'one_piece_skirt_builds',
): ReadonlySet<string> => new Set(characterSkins.flatMap(skin => skin[field] ?? []));
const sizes = (field: 'legs_cuff_size' | 'feet_cuff_size'): ReadonlyMap<string, number> =>
  new Map(characterSkins.flatMap(skin => Object.entries(skin[field] ?? {})));

/** prefabskin.lua CreatePrefabSkin: BASE_TORSO_TUCK by build, a later field winning. */
export const BASE_TORSO_TUCK: ReadonlyMap<string, string> = new Map(
  characterSkins.flatMap(skin => [
    ...(skin.torso_tuck_builds ?? []).map(build => [build, 'full'] as const),
    ...(skin.torso_untuck_builds ?? []).map(build => [build, 'untucked'] as const),
    ...(skin.torso_untuck_wide_builds ?? []).map(build => [build, 'untucked_wide'] as const),
  ]),
);
export const BASE_ALTERNATE_FOR_BODY = buildSet('has_alternate_for_body');
export const BASE_ALTERNATE_FOR_SKIRT = buildSet('has_alternate_for_skirt');
export const ONE_PIECE_SKIRT = buildSet('one_piece_skirt_builds');
export const BASE_LEGS_SIZE = sizes('legs_cuff_size');
export const BASE_FEET_SIZE = sizes('feet_cuff_size');

/** skinsutils.lua IsValidClothing. */
export function IsValidClothing(name: string | undefined): name is string {
  return name !== undefined && name !== '' && CLOTHING[name] !== undefined && !CLOTHING[name].is_default;
}

/** skinsutils.lua GetSkinData: the CLOTHING entry or the character skin. */
export function GetSkinData(item: string): ClothingData | CharacterSkinData | undefined {
  return CLOTHING[item] ?? CHARACTER_SKINS[item];
}

/** skinsutils.lua GetBuildForItem. */
export function GetBuildForItem(item: string): string {
  return GetSkinData(item)?.build_name_override ?? item;
}

/** skinsutils.lua GetCharacterSkinBases: the character's own base skins. */
export function GetCharacterSkinBases(hero: string): readonly string[] {
  return PREFAB_SKINS[hero] ?? [];
}
