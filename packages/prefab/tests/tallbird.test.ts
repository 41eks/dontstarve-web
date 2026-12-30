import * as THREE from 'three';
import { afterEach, expect, it } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { Combat } from '../../componets/src/combat';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { addComponent } from '../src/components';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { CanMakeNewHome, type TallbirdInstance } from '../src/tallbird';
import { WORLD_TILES } from '../src/turfMap';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach(cleanup => cleanup()));

/** Lua 126-132 needs the inst's combat and tag only: the rest of tallbird.lua's fn is not ported. */
function tallbirdFn() {
  const inst = new PrefabInstance('tallbird', new SpriteState({ name: '' })) as TallbirdInstance;
  inst.addTag('tallbird');
  addComponent(inst, 'combat', Combat);
  inst.CanMakeNewHome = CanMakeNewHome;
  return inst;
}

function setup(tile: number) {
  worldMap({ GetTileAtPoint: () => tile });
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(
    displays,
    undefined,
    {},
    {
      tallbird: { fn: tallbirdFn },
      thing: { fn: () => new PrefabInstance('thing', new SpriteState({ name: '' })) },
    },
  );
  cleanups.push(() => {
    prefabs.dispose();
    displays.dispose();
  });
  const spawn = (id: string, x: number) => prefabs.spawn(id, new THREE.Vector3(dstUnitsToWorld(x), 0, 0));
  return { spawn, bird: spawn('tallbird', 0) as TallbirdInstance };
}

it('makes a new home on rocky ground or dirt with nothing but tallbirds within 2 units', () => {
  for (const [tile, expected] of [
    [WORLD_TILES.ROCKY, true],
    [WORLD_TILES.DIRT, true],
    [WORLD_TILES.GRASS, false],
  ] as const) {
    const { bird } = setup(tile);
    expect(bird.CanMakeNewHome!(bird)).toBe(expected);
  }
  const { bird, spawn } = setup(WORLD_TILES.ROCKY);
  spawn('tallbird', 1);
  spawn('thing', 2.5);
  expect(bird.CanMakeNewHome!(bird)).toBe(true);
  const near = spawn('thing', 1.5);
  expect(bird.CanMakeNewHome!(bird)).toBe(false);
  near.remove();
  expect(bird.CanMakeNewHome!(bird)).toBe(true);
});

it('makes none while it has a target or a home to seek', () => {
  const { bird, spawn } = setup(WORLD_TILES.ROCKY);
  const { combat } = bird.components;
  const enemy = spawn('thing', 10);
  (combat as { target?: unknown }).target = enemy;
  expect(combat.HasTarget()).toBe(true);
  expect(bird.CanMakeNewHome!(bird)).toBeUndefined();
  (combat as { target?: unknown }).target = undefined;
  addComponent(bird, 'homeseeker', HomeSeeker<PrefabInstance>);
  expect(bird.CanMakeNewHome!(bird)).toBeUndefined();
});
