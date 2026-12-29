import * as THREE from 'three';
import { expect, it } from 'vitest';
import { batch, createRenderEffect, createSignal } from '@dontstarve-web/signals';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';

function world() {
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(
    displays,
    undefined,
    {},
    {
      thing: { fn: () => new PrefabInstance('thing', new SpriteState({ name: '' })) },
    },
  );
  const spawn = (x: number, ...tags: string[]) => {
    const inst = prefabs.spawn('thing', new THREE.Vector3(x, 0, 0));
    for (const tag of tags) {
      inst.addTag(tag);
    }
    return inst;
  };
  return {
    prefabs,
    spawn,
    dispose: () => {
      prefabs.dispose();
      displays.dispose();
    },
  };
}

const origin = new THREE.Vector3(0, 0, 0);

it('finds every valid entity in range nearest first, asleep or in limbo, leaving exclusion to the tags', () => {
  const { prefabs, spawn, dispose } = world();
  const far = spawn(3, 'a'),
    self = spawn(0, 'a'),
    near = spawn(1, 'a', 'b'),
    edge = spawn(4),
    outside = spawn(5, 'a');
  far.setActive(false);
  near.RemoveFromScene();

  // Spawned far first, but returned by distance; the querier, the asleep and the INLIMBO entities are included.
  expect(far.status.value).toBe('asleep');
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 4)).toEqual([self, near, far, edge]);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 4, [], ['INLIMBO'])).toEqual([self, far, edge]);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 4, ['a', 'b'])).toEqual([near]);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 10, [], [], ['b', 'missing'])).toEqual([near]);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 10)).toContain(outside);
  for (const radius of [-1, NaN, Infinity]) {
    expect(() => prefabs.FindEntities(origin.x, origin.y, origin.z, radius)).toThrow(RangeError);
  }
  expect(prefabs.FindEntities(NaN, 0, 0, 4)).toEqual([]);

  // A removed entity leaves the query.
  near.remove();
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 4)).toEqual([self, far, edge]);
  dispose();
});

it('follows position writes across the spatial index, including negative and map-wide queries', () => {
  const { prefabs, spawn, dispose } = world();
  const walker = spawn(0),
    stay = spawn(-40);
  const there = new THREE.Vector3(-1000, 0, 700);

  // Moved within its cell and then across many cells: found only where it now stands.
  walker.setPosition(1, 0, 1);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 2)).toEqual([walker]);
  walker.setPosition(there.x + 1, 0, there.z);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 2)).toEqual([]);
  expect(prefabs.FindEntities(there.x, there.y, there.z, 2)).toEqual([walker]);
  expect(prefabs.FindEntities(-39, 0, 0, 2)).toEqual([stay]);
  // A radius wider than the occupied cells still reads every entity, nearest first.
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 1e6)).toEqual([stay, walker]);

  walker.remove();
  expect(prefabs.FindEntities(there.x, there.y, there.z, 2)).toEqual([]);
  dispose();
});

it('searches a tracked entity it did not spawn without saving it, until the entity is removed', () => {
  const { prefabs, spawn, dispose } = world();
  const thing = spawn(2);
  const player = new PrefabInstance('wilson', new SpriteState({ name: '' }));
  player.setPosition(1, 0, 0);
  player.addTag('player');
  prefabs.track(player);
  prefabs.track(player);

  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 3)).toEqual([player, thing]);
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 3, ['player'])).toEqual([player]);
  expect(prefabs.exportRecords().map(({ prefabId }) => prefabId)).toEqual(['thing']);

  player.remove();
  expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 3)).toEqual([thing]);
  dispose();
});

it('keeps tag observers across the first and last component-derived tags', () => {
  const { prefabs, spawn, dispose } = world();
  const entity = spawn(0, 'own');
  const derivedTags = createSignal<readonly string[]>(['component']);
  const tags: string[][] = [];
  const stop = createRenderEffect(() => tags.push([...entity.tags.get()]));
  try {
    const detach = entity.addTagSource({ derivedTags });
    expect(prefabs.FindEntities(origin.x, origin.y, origin.z, 1, ['component'])).toEqual([entity]);
    batch(() => {
      derivedTags.set(['updated']);
      entity.addTag('second');
      expect(entity.listTags()).toEqual(['own', 'second', 'updated']);
    });
    detach();
    derivedTags.set(['unused']);
    entity.removeTag('own');
    expect(tags).toEqual([['own'], ['own', 'component'], ['own', 'second', 'updated'], ['own', 'second'], ['second']]);
  } finally {
    stop();
    dispose();
  }
});
