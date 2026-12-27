/** constants.lua ANIM_SORT_ORDER.OCEAN_WAVES. */
export const OCEAN_WAVES = 1;

/**
 * The mesh order of AnimState:SetLayer(LAYER_BACKGROUND) with SetSortOrder(sortOrder): background art shares one mesh
 * order band, above the ground and ocean layers (-1.75..-0.55), broken by the sort order.
 */
export const backgroundMeshOrder = (sortOrder: number): number => -0.5 + (sortOrder - 3) * 0.01;
