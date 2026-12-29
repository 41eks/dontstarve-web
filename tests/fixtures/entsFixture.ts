import * as THREE from 'three';
import { PrefabDisplayGroup, type SpriteState } from '@dontstarve-web/display';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';

type Ents = PrefabEntityManager<string, PrefabInstance<SpriteState, object>>;

/** The Ents TheSim searches, or new ones when the test has no running world. */
export function worldEnts(): Ents {
  const { ents } = TheSim as unknown as { ents?: object };
  return ents instanceof PrefabEntityManager && !(ents as unknown as { disposed: boolean }).disposed
    ? (ents as Ents)
    : testEnts().prefabs;
}

/** Tracks an entity in the Ents TheSim searches. */
export function trackInWorld<T extends PrefabInstance<SpriteState, object>>(inst: T): T {
  worldEnts().track(inst);
  return inst;
}

/**
 * New Ents, which TheSim searches from now on, for a test that builds its entities by hand: `track` puts each one in
 * them. `dispose` releases the index; the test still removes its own entities.
 */
export function testEnts() {
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance<SpriteState, object>>(displays, undefined, {});
  return {
    prefabs,
    track<T extends PrefabInstance<SpriteState, object>>(inst: T): T {
      prefabs.track(inst);
      return inst;
    },
    dispose() {
      prefabs.dispose();
      displays.dispose();
    },
  };
}
