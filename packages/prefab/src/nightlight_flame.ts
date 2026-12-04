import type { FireFXLevel } from '../../componets/src/firefx';
import { CAMPFIREFIRE_ART, type CampfireFireKind } from './campfirefire';

export const NIGHTLIGHT_FLAME_ID = 'nightlight_flame';

/** campfire_fire's bank and build under AnimState:SetMultColour(0, 0, 0, .6). */
export const NIGHTLIGHT_FLAME_ART = { ...CAMPFIREFIRE_ART, multColour: [0, 0, 0, 0.6] as const };

const LIGHT_COLOUR = [253 / 255, 179 / 255, 179 / 255] as const;
/** nightlight_flame.lua firelevels. */
const FIRE_LEVELS: readonly FireFXLevel[] = [0.1, 0.3, 0.6, 1].map((soundintensity, i) => ({
  anim: `level${i + 1}`,
  sound: 'dontstarve/common/nightlight',
  radius: i + 2,
  intensity: 0.8,
  falloff: 0.33,
  colour: LIGHT_COLOUR,
  soundintensity,
}));

export const NIGHTLIGHT_FLAME: CampfireFireKind = {
  prefab: NIGHTLIGHT_FLAME_ID,
  levels: FIRE_LEVELS,
  tags: ['FX'],
  finalOffset: 3,
};
