import { PREFAB_SKINS } from '../../componets/src/clothing';
import { TheInventory } from './skinsutils';

/** The base skin and the clothing of each slot a character wears; a missing slot wears the slot's default. */
export type CharacterSkins = Partial<Record<'base' | 'body' | 'hand' | 'legs' | 'feet', string>>;

interface PersistData {
  character_skins?: Record<string, CharacterSkins>;
  customization_filters?: Record<string, Record<string, boolean>>;
  customization_items?: Record<string, Record<string, string | boolean>>;
  item_explorer_sort_mode?: string;
  collection_timestamp?: number;
  animatedheads?: boolean;
}

const STORAGE_KEY = 'playerprofile';

/**
 * playerprofile.lua, the parts the wardrobe screens read and write. The profile is the client's, so it is kept in the
 * browser's storage rather than in the world save.
 */
export class PlayerProfile {
  private readonly persistdata: PersistData;
  private readonly storage?: Storage;

  constructor(storage: Storage | undefined = globalThis.localStorage) {
    this.storage = storage;
    const saved = storage?.getItem(STORAGE_KEY);
    this.persistdata = saved ? (JSON.parse(saved) as PersistData) : {};
  }

  private Save(): void {
    this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.persistdata));
  }

  /** Lua 269-299. Not ported (Lua 274-289): the legacy characterskins table, which this profile never wrote. */
  GetSkinsForCharacter(character: string): CharacterSkins {
    this.persistdata.character_skins ??= {};
    this.persistdata.character_skins[character] ??= { base: `${character}_none` };
    return { ...this.persistdata.character_skins[character] };
  }

  /** Lua 301-314 */
  SetSkinsForCharacter(character: string, skinList: CharacterSkins): void {
    this.persistdata.character_skins ??= {};
    this.persistdata.character_skins[character] = { ...skinList };
    this.Save();
  }

  /** Lua 337-347 */
  GetCustomizationItemState(customization_type: string, item_key: string): string | boolean | undefined {
    return this.persistdata.customization_items?.[customization_type]?.[item_key];
  }

  /** Lua 376-379 */
  SetItemSortMode(sort_mode: string): void {
    this.persistdata.item_explorer_sort_mode = sort_mode;
    this.Save();
  }

  /** Lua 381-383 */
  GetItemSortMode(): string | undefined {
    return this.persistdata.item_explorer_sort_mode;
  }

  /** Lua 395-405. As in Lua, the state is saved with the profile's next Save. */
  SetCustomizationFilterState(customize_screen: string, customize_filter: string, filter_state: boolean): void {
    this.persistdata.customization_filters ??= {};
    this.persistdata.customization_filters[customize_screen] ??= {};
    this.persistdata.customization_filters[customize_screen][customize_filter] = filter_state;
  }

  /** Lua 407-417 */
  GetCustomizationFilterState(customize_screen: string, customize_filter: string): boolean | undefined {
    return this.persistdata.customization_filters?.[customize_screen]?.[customize_filter];
  }

  /** Lua 1223-1233: the profile's branch, without the settings file. */
  GetAnimatedHeadsEnabled(): boolean {
    // Lua 1231
    return this.persistdata.animatedheads ?? true;
  }

  /** Lua 185-200 */
  GetSkinsForPrefab(prefab: string): string[] {
    // Lua 186
    const owned_skins: string[] = [];
    // everyone always has access to the nothing option
    // Lua 187
    owned_skins.push(`${prefab}_none`);
    // Lua 189
    const skins = PREFAB_SKINS[prefab];
    // Lua 190
    if (skins !== undefined) {
      // Lua 191
      for (const v of skins) {
        // Lua 192
        if (TheInventory.CheckOwnership(v)) {
          // Lua 193
          if (v !== 'backpack_mushy') {
            // Lua 194
            owned_skins.push(v);
          }
        }
      }
    }
    // Lua 199
    return owned_skins;
  }

  /** Lua 426-428 */
  GetCollectionTimestamp(): number {
    return this.persistdata.collection_timestamp ?? -10000;
  }
}

/** main.lua's global Profile, the player's profile on this client. */
export const Profile = new PlayerProfile();
