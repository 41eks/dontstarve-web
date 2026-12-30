import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheSim } from '../src/TheSim';

afterEach(() => vi.restoreAllMocks());

function world() {
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(new PrefabDisplayGroup(new Scene()), '/anim', {});
  prefabs.register({ thing: { fn: () => new PrefabInstance('thing', new SpriteState({ name: '', none: true })) } });
  return prefabs;
}

it('spawns in the running world, at the origin without a position, and nil for an unknown prefab', () => {
  const first = world(),
    second = world();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // The world built last runs until another is bound.
  const thing = SpawnPrefab('thing', new Vector3(3, 0, -6))!;
  expect([...second.instances('thing')]).toEqual([thing]);
  expect(thing.position.toArray()).toEqual([3, 0, -6]);
  TheSim.BindEnts(first);
  expect(SpawnPrefab('thing')!.position.toArray()).toEqual([0, 0, 0]);
  expect([...first.instances('thing')]).toHaveLength(1);
  expect(SpawnPrefab('nothing')).toBeUndefined();
  expect(warn).toHaveBeenCalledExactlyOnceWith("Can't find prefab nothing");
  first.dispose();
  second.dispose();
});

it('spawns nothing for what a world removes as it goes', () => {
  const prefabs = world();
  const again = vi.fn(() => SpawnPrefab('thing'));
  prefabs.spawn('thing', new Vector3()).onRemove(() => void again());
  prefabs.dispose();
  expect(again).toHaveBeenCalledOnce();
  expect(again.mock.results[0]!.value).toBeUndefined();
});
