import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { afterEach, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import { LootDropper, type LootEntity, type LootInst } from '../src/lootdropper';
import type { LootLaunch } from '../src/inventoryphysics';

afterEach(() => vi.restoreAllMocks());

const random = (...values: number[]) => {
  const mock = vi.spyOn(Math, 'random').mockReset().mockReturnValue(values.at(-1)!);
  values.forEach(value => mock.mockReturnValueOnce(value));
};

/** An inventory item as SpawnPrefab returns it, recording the velocity its body is given. */
function spawnedLoot() {
  const position = new Vector3();
  const launches: LootLaunch[] = [];
  const components = {
    inventoryphysics: { Launch: (launch: LootLaunch) => void launches.push(launch) },
    inventoryitem: { InheritWorldWetnessAtTarget: vi.fn() },
    burnable: { StartWildfire: vi.fn() },
  };
  const PushEvent = vi.fn();
  const loot: LootEntity = {
    isRemoved: false,
    components,
    getPosition: () => position,
    setPosition: (x, y, z) => void position.set(x, y, z),
    getPhysicsRadius: fallback => fallback,
    PushEvent,
  };
  return { loot, components, launches, position, PushEvent };
}

it('owns recipe returns, finite uses scaling and burnt charcoal probability', () => {
  let burnt = false,
    percent = 1;
  // recipes.lua icebox: goldnugget 2, gears 1, cutstone 1.
  const inst = {
    prefab: 'icebox',
    hasTag: (tag: string) => burnt && tag === 'burnt',
    components: { finiteuses: { GetPercent: () => percent } },
    getPosition: () => new Vector3(),
  };
  const loot = new LootDropper(inst);
  random(0.8);
  expect(loot.GenerateLoot().sort()).toEqual(['cutstone', 'gears', 'goldnugget']);
  percent = 0;
  expect(loot.GenerateLoot()).toEqual([]);
  burnt = true;
  random(0.39);
  expect(loot.GenerateLoot()).toEqual(['charcoal']);
  random(0.4);
  expect(loot.GenerateLoot()).toEqual([]);
});

it('spawns each piece, flings it off the dropper body and reports it with loot events', () => {
  const pieces = [spawnedLoot(), spawnedLoot()];
  const spawn = vi.fn(() => pieces[spawn.mock.calls.length - 1].loot);
  mockItemSpawner(spawn);
  const PushEvent = vi.fn();
  const origin = new Vector3(4, 0, -2);
  const inst: LootInst = { getPosition: () => origin, getPhysicsRadius: () => 0.4 * WORLD_SCALE, PushEvent };
  const lootdropper = new LootDropper(inst);
  lootdropper.SetLoot(['log', 'twigs']);
  // FlingItem draws the angle, the speed and the vertical variance.
  random(0.25, 0.5, 0.75, 0);
  lootdropper.DropLoot();
  expect(spawn.mock.calls).toEqual([
    ['log', origin],
    ['twigs', origin],
  ]);
  const [{ launches, position, loot, PushEvent: lootEvent, components }] = pieces;
  expect(position.x).toBeCloseTo(4);
  expect(position.z).toBeCloseTo(-2 - 0.9 * WORLD_SCALE);
  expect(launches).toHaveLength(1);
  expect(launches[0].angle).toBeCloseTo(-Math.PI / 2);
  expect(launches[0]).toMatchObject({ height: 0, ySpeed: { min: 10 } });
  expect(launches[0].speed.min).toBeCloseTo(1);
  expect(components.inventoryitem.InheritWorldWetnessAtTarget).toHaveBeenCalledWith(inst);
  expect(components.burnable.StartWildfire).not.toHaveBeenCalled();
  expect(lootEvent).toHaveBeenCalledWith('on_loot_dropped', { dropper: inst });
  expect(PushEvent).toHaveBeenCalledWith('loot_prefab_spawned', { loot });
  expect(PushEvent).toHaveBeenCalledTimes(2);
});

it('flings towards its target with its own speeds, from inside the dropper body', () => {
  const { loot, launches, position } = spawnedLoot();
  mockItemSpawner(() => loot);
  const lootdropper = new LootDropper({
    getPosition: () => new Vector3(),
    getPhysicsRadius: () => 0.5 * WORLD_SCALE,
    GetAngleToPoint: () => 90,
  });
  lootdropper.min_speed = 1;
  lootdropper.max_speed = 3;
  lootdropper.y_speed = 14;
  lootdropper.y_speed_variance = 0;
  lootdropper.spawn_loot_inside_prefab = true;
  lootdropper.SetFlingTarget(new Vector3(0, 0, -5), 45);
  random(0.5);
  lootdropper.SpawnLootPrefab('rocks');
  expect(position.z).toBeCloseTo(-0.5 * WORLD_SCALE);
  expect(launches[0].angle).toBeCloseTo(-Math.PI / 2);
  expect(launches[0]).toMatchObject({ height: 0.5, ySpeed: { min: 14 } });
  expect(launches[0].speed.min).toBeCloseTo(2);
});

it('cooks or burns the loot of a burning inst, and leaves it smouldering in a controlled burn', () => {
  const tags = new Set<string>();
  let controlled = false;
  const burnable = { IsBurning: () => true, GetControlledBurn: () => controlled };
  const last = spawnedLoot();
  const spawn = vi.fn((_prefab: string) => last.loot);
  mockItemSpawner(spawn);
  const lootdropper = new LootDropper({
    getPosition: () => new Vector3(),
    hasTag: tag => tags.has(tag),
    components: { burnable },
  });
  const drop = () => {
    spawn.mockClear();
    lootdropper.DropLoot(undefined, ['carrot', 'smallmeat', 'corn_seeds', 'silk']);
    return spawn.mock.calls.map(([prefab]) => prefab);
  };
  const cooked = ['carrot_cooked', 'cookedsmallmeat', 'seeds_cooked'];
  expect(drop()).toEqual([...cooked, 'ash']);
  tags.add('structure');
  expect(drop()).toEqual([...cooked, 'silk']);
  tags.add('hive');
  expect(drop()).toEqual([...cooked, 'ash']);
  controlled = true;
  expect(drop()).toEqual([...cooked, 'silk']);
  expect(last.components.burnable.StartWildfire).toHaveBeenCalled();
});

it('draws numrandomloot weighted picks, which SetLoot clears, and names the valid killer or worker as lucky user', () => {
  let haunted = false,
    killerValid = true;
  const killer = { IsValid: () => killerValid },
    worker = {};
  const inst = {
    getPosition: () => new Vector3(),
    components: {
      health: { causeofdeath: killer },
      workable: { lastworker: worker },
      hauntable: { IsHaunted: () => haunted },
    },
  };
  const loot = new LootDropper(inst);
  const generate = (value: number) => {
    random(value);
    return loot.GenerateLoot();
  };
  // rabbit.lua SetBeardlingLoot: beardhair .5, monstermeat 1, nightmarefuel 1 over a total weight of 2.5.
  loot.SetLoot(undefined);
  loot.AddRandomLoot('beardhair', 0.5);
  loot.AddRandomLoot('monstermeat', 1);
  loot.AddRandomLoot('nightmarefuel', 1);
  haunted = true;
  expect(generate(0)).toEqual([]);
  loot.numrandomloot = 1;
  // Without a haunted table the normal one is drawn from.
  expect(generate(0.2)).toEqual(['beardhair']);
  loot.AddRandomHauntedLoot('redgem', 1);
  haunted = false;
  expect(generate(0.6)).toEqual(['monstermeat']);
  expect(generate(0.61)).toEqual(['nightmarefuel']);
  loot.numrandomloot = 2;
  expect(generate(0.99)).toEqual(['nightmarefuel', 'nightmarefuel']);
  loot.chancerandomloot = 0.5;
  expect(generate(0.51)).toEqual([]);
  haunted = true;
  expect(generate(0.5)).toEqual(['redgem', 'redgem']);

  expect(loot.GetLuckyUser()).toBe(killer);
  killerValid = false;
  expect(loot.GetLuckyUser()).toBe(worker);

  loot.AddChanceLoot('gears', 1);
  loot.SetLoot(['smallmeat']);
  expect(generate(0)).toEqual(['smallmeat']);
});
