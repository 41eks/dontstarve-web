import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { testPicker } from '../../../tests/fixtures/pickerFixture';
import { Vector3 } from 'three';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { afterEach, expect, it, vi } from 'vitest';
import { grassPrefabs, GRASS_REGROW_TIME } from '../src/grass';
import { rockAvocadoBushPrefabs } from '../src/rock_avocado_bush';
import { FireFxHost } from '../src/treeFire';
import type { PlantPrefabWorld } from '../src/worldContext';
import type { SpriteResources, SpriteState } from '@dontstarve-web/display';
import type { PrefabEntityDefinition, PrefabInstance } from '../src/prefabInstance';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';

vi.mock('../src/sound', () => ({ PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })) }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const fetch = vi.fn(() => {
    throw new Error('Logical plants must not load art');
  });
  vi.stubGlobal('fetch', fetch);
  const fire = FireFxHost.create('/dst/data/anim');
  const { season, unbind } = bindTestWorld();
  const spawnGroundItem = vi.fn();
  mockItemSpawner(spawnGroundItem);
  const world: PlantPrefabWorld = { fire };
  const position = new Vector3(3, 0, 6);
  /** The prefab's fn, then SpawnPrefab's SetPosition, without a manager or display. */
  const spawn = <T extends PrefabInstance<SpriteState, object>>(definition: PrefabEntityDefinition<T>): T => {
    const inst: T = definition.fn(position, undefined as unknown as SpriteResources);
    inst.setPosition(position.x, position.y, position.z);
    return inst;
  };
  return {
    world,
    spawn,
    season,
    fetch,
    spawnGroundItem,
    dispose: () => {
      fire.dispose();
      unbind();
    },
  };
}

it('registers grass callbacks without a manager or display, including winter pause, transplant and removal cancellation', () => {
  const s = setup(),
    grass = s.spawn(grassPrefabs(s.world).grass);
  const pickable = grass.components.pickable;
  try {
    expect(pickable.Pick(testPicker())).toBe(true);
    expect(grass.sprite.currentAnimation).toBe('picking');
    s.season.set({ season: 'winter', progress: 0 });
    scheduler.advance(GRASS_REGROW_TIME);
    expect(pickable.canbepicked).toBe(false);
    s.season.set({ season: 'autumn', progress: 0 });
    scheduler.advance(GRASS_REGROW_TIME);
    expect(pickable.canbepicked).toBe(true);
    expect(grass.sprite.currentAnimation).toBe('grow');
    expect(grass.position.toArray()).toEqual([3, 0, 6]);

    pickable.OnTransplant();
    expect(pickable.IsBarren()).toBe(true);
    expect(grass.sprite.currentAnimation).toBe('idle_dead');
    expect(pickable.Fertilize({ components: { fertilizer: { withered_cycles: 0 } } })).toBe(true);
    expect(grass.sprite.currentAnimation).toBe('dead_to_empty');
    const workable = grass.components.workable!;
    expect(workable.WorkedBy(testPlayer())).toBe(true);
    expect(grass.isRemoved).toBe(true);
    expect(s.spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(['cutgrass', 'dug_grass']);
    scheduler.advance(GRASS_REGROW_TIME * 2);
    expect(pickable.task.snapshot.value).toEqual({ status: 'stopped' });
    expect(s.fetch).not.toHaveBeenCalled();
  } finally {
    grass.remove();
    s.dispose();
  }
});

it('keeps the rock avocado burning callback on its inst and restores a burning mature bush without art', () => {
  const s = setup();
  const bush = s.spawn(rockAvocadoBushPrefabs(s.world).rock_avocado_bush);
  bush.entityId = 'burning-bush';
  try {
    bush.SetPersistData({ burning: true, growable: { stage: 3 } });
    expect(bush.entityId).toBe('burning-bush');
    expect(bush.isRemoved).toBe(true);
    expect(s.spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual([
      'rock_avocado_fruit',
      'rock_avocado_fruit',
      'rock_avocado_fruit',
      'ash',
    ]);
    scheduler.advance(2000);
    expect(s.spawnGroundItem).toHaveBeenCalledTimes(4);
    expect(s.fetch).not.toHaveBeenCalled();
  } finally {
    bush.remove();
    s.dispose();
  }
});
