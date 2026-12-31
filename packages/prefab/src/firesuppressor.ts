import type { PrefabInstance } from './prefabInstance';

/** prefabs/firesuppressor.lua `inst`. */
export interface FireSuppressorInstance extends PrefabInstance {
  on?: boolean;
}

/** prefabs/firesuppressor.lua glow_fn's `inst`. */
export type FireSuppressorGlowInstance = PrefabInstance;
