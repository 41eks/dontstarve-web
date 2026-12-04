/** Sprite configuration produced by the visual part of DST's skin initializers. */
export interface PrefabSkinInitialization {
  archive: string;
  /** Separate build zip when the bank zip carries no build.bin (moondial.zip + moondial_build.zip). */
  buildArchive?: string;
  skinArchive: string;
}

export type PrefabSkinInitializer = (skinId: string) => PrefabSkinInitialization;

/** SetSkin(build_name, def_build): keep the base bank and apply the skin build. */
export function basic_init_fn(buildName: string, defaultBuild: string): PrefabSkinInitialization {
  return {
    archive: `${defaultBuild}.zip`,
    skinArchive: `dynamic/${buildName}.zip`,
  };
}

export function bookstation_init_fn(skinId: string): PrefabSkinInitialization {
  return basic_init_fn(skinId, 'bookstation');
}
