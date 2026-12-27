import { afterEach } from 'vitest';
import { getBoundWatchWorldContent } from '../../packages/signals/src';
import { FireFxHost } from '../../packages/prefab/src/treeFire';
import type { PlantPrefabWorld } from '../../packages/prefab/src/worldContext';
import type { SpriteState } from '@dontstarve-web/display';
import type {
  PrefabEntityManager,
  PrefabEntityDefinition,
  PrefabInstance,
} from '../../packages/prefab/src/prefabInstance';
import { prefabManager } from './prefabManagerFixture';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import type { Scene } from 'three';

const plantFixtures = new Set<() => void>();
afterEach(() => {
  for (const dispose of plantFixtures) {
    dispose();
  }
  plantFixtures.clear();
});

/** Own the injected display/fire resources in tests; return the actual generic manager without adapting its API. */
export function plantManager<Id extends string, Instance extends PrefabInstance<SpriteState, object>>(
  define: (world: PlantPrefabWorld) => Readonly<Record<Id, PrefabEntityDefinition<Instance>>>,
  scene: Scene,
  options: Omit<PlantPrefabWorld, 'fire' | 'getWatchWorldContent'>,
): PrefabEntityManager<Id, Instance> {
  const displays = new PrefabDisplayGroup(scene),
    fire = FireFxHost.create('/dst/data/anim');
  const getWatchWorldContent = getBoundWatchWorldContent();
  const world = { ...options, fire, getWatchWorldContent };
  const manager = prefabManager(displays, '/dst/data/anim', world, define);
  plantFixtures.add(() => {
    manager.dispose();
    displays.dispose();
    fire.dispose();
  });
  return manager;
}
