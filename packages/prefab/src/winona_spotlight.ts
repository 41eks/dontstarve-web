import type { PrefabInstance } from './prefabInstance';

/** prefabs/winona_spotlight.lua CreateLight's `inst`. */
export interface WinonaSpotlightLightInstance extends PrefabInstance {
  _heated: boolean;
}

/** prefabs/winona_spotlight.lua headfn's `inst`. */
export interface WinonaSpotlightHeadInstance extends PrefabInstance {
  _tilt: number;
  lightshaft: PrefabInstance;
}

/** prefabs/winona_spotlight.lua `inst`. */
export interface WinonaSpotlightInstance extends PrefabInstance {
  RADIUS: number;
  MIN_RANGE: number;
  MAX_RANGE: number;
  _lightinst: WinonaSpotlightLightInstance;
  _headinst: WinonaSpotlightHeadInstance;
}
