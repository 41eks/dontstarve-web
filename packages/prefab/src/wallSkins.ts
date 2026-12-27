import { WALLS_CONFIG } from './generated/walls.schema';

type SkinArchives = Readonly<Record<string, string>>;

/** The walls that have skins, each with its skins' build archives. */
export const WALL_SKIN_ARCHIVES: Readonly<Record<string, SkinArchives>> = Object.fromEntries(
  Object.entries(WALLS_CONFIG.walls)
    .map(([prefab, { skins }]): [string, SkinArchives] => [prefab, skins])
    .filter(([, skins]) => Object.keys(skins).length > 0),
);

/** inst.linked_skinname: the world wall's skin of each item skin. */
const LINKED_SKINS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.values(WALLS_CONFIG.items).flatMap(({ linkedSkins }) => Object.entries<string>(linkedSkins)),
);

/** The wall a wall_*_item builds; any other ID is the wall itself. */
export function wallWorldPrefab(prefabId: string): string {
  const items: Readonly<Record<string, { readonly wall: string } | undefined>> = WALLS_CONFIG.items;
  return items[prefabId]?.wall ?? prefabId;
}

export function wallWorldSkin(prefabId: string, skinId?: string): string | undefined {
  if (skinId === undefined) {
    return undefined;
  }
  const prefab = wallWorldPrefab(prefabId);
  const worldSkin = prefab === prefabId ? skinId : (LINKED_SKINS[skinId] ?? skinId);
  if (!Object.hasOwn(WALL_SKIN_ARCHIVES[prefab] ?? {}, worldSkin)) {
    throw new Error(`Unsupported ${prefabId} skin: ${skinId}`);
  }
  return worldSkin;
}
