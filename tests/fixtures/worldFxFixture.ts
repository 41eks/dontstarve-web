import { publishTestCamera } from './worldContentFixture';
import { prefabManager } from './prefabManagerFixture';
import type * as THREE from 'three';
import { PrefabDisplayGroup } from '../../packages/display/src/prefabDisplayGroup';
import type { LightningWorld } from '../../packages/prefab/src/lightning';
import { worldFxPrefabs, worldFxSpawner } from '../../packages/prefab/src/world_fx';

/**
 * The scene's world fx as the application wires them, with what a test advances them by. `AllPlayers` are the players
 * a lightning bolt shakes; none unless given.
 */
export function createTestWorldFx(scene: THREE.Scene, AllPlayers: LightningWorld['AllPlayers'] = () => []) {
  const displays = new PrefabDisplayGroup(scene),
    manager = prefabManager(displays, undefined, { AllPlayers }, worldFxPrefabs);
  return {
    ...worldFxSpawner(manager),
    /** The effect’s art loaded, as a waking prefab that names it loads it: spawned then, it is drawn at once. */
    preload: (prefab: Parameters<typeof manager.preloadArt>[0]) => manager.preloadArt(prefab),
    get renderEntities() {
      return manager.renderEntities;
    },
    update: (dt: number, rotation: THREE.Quaternion) => {
      publishTestCamera(rotation);
      displays.update(dt);
    },
    dispose: () => {
      manager.dispose();
      displays.dispose();
    },
  };
}
