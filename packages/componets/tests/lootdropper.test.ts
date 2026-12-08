import { expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { LootDropper, type LootRecipe } from '../src/lootdropper';

const recipes = new Map<string, LootRecipe>([
  [
    'structure',
    {
      ingredients: [
        { type: 'boards', amount: 4 },
        { type: 'goldnugget', amount: 2 },
      ],
    },
  ],
]);

it('owns recipe returns, finite uses scaling and burnt charcoal probability', () => {
  let burnt = false,
    percent = 1;
  const inst = {
    prefab: 'structure',
    hasTag: (tag: string) => burnt && tag === 'burnt',
    components: { finiteuses: { GetPercent: () => percent } },
    getPosition: () => new Vector3(),
  };
  const loot = new LootDropper(inst, () => undefined, recipes);
  expect(loot.GenerateLoot(() => 0.8)).toEqual(['boards', 'boards', 'goldnugget']);
  percent = 0.5;
  expect(loot.GenerateLoot(() => 0.8)).toEqual(['boards', 'goldnugget']);
  burnt = true;
  percent = 1;
  expect(loot.GenerateLoot(() => 0.8)).toEqual(['boards', 'goldnugget']);
  expect(loot.GenerateLoot(() => 0.39)).toEqual(['boards', 'goldnugget', 'charcoal']);
  expect(loot.GenerateLoot(() => 0.4)).toEqual(['boards', 'goldnugget']);
});

it('drops through the owning component and keeps source loot events on the spawned entities', () => {
  const position = new Vector3(4, 0, -2),
    PushEvent = vi.fn(),
    lootEvent = vi.fn();
  const inst = { prefab: 'structure', getPosition: () => position, PushEvent };
  const spawn = vi.fn(() => ({ PushEvent: lootEvent }));
  const loot = new LootDropper(inst, spawn, recipes);
  loot.DropLoot();
  expect(spawn.mock.calls).toEqual([
    ['boards', position, undefined],
    ['boards', position, undefined],
    ['goldnugget', position, undefined],
  ]);
  expect(lootEvent).toHaveBeenCalledTimes(3);
  expect(lootEvent).toHaveBeenCalledWith('on_loot_dropped', { dropper: inst });
  expect(PushEvent).toHaveBeenCalledTimes(3);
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
  const loot = new LootDropper(inst, () => undefined);
  // rabbit.lua SetBeardlingLoot: beardhair .5, monstermeat 1, nightmarefuel 1 over a total weight of 2.5.
  loot.SetLoot(undefined);
  loot.AddRandomLoot('beardhair', 0.5);
  loot.AddRandomLoot('monstermeat', 1);
  loot.AddRandomLoot('nightmarefuel', 1);
  loot.AddRandomHauntedLoot('redgem', 1);
  expect(loot.GenerateLoot(() => 0)).toEqual([]);
  loot.numrandomloot = 1;
  expect(loot.GenerateLoot(() => 0.2)).toEqual(['beardhair']);
  expect(loot.GenerateLoot(() => 0.6)).toEqual(['monstermeat']);
  expect(loot.GenerateLoot(() => 0.61)).toEqual(['nightmarefuel']);
  loot.numrandomloot = 2;
  expect(loot.GenerateLoot(() => 0.99)).toEqual(['nightmarefuel', 'nightmarefuel']);
  loot.chancerandomloot = 0.5;
  expect(loot.GenerateLoot(() => 0.51)).toEqual([]);
  haunted = true;
  expect(loot.GenerateLoot(() => 0.5)).toEqual(['redgem', 'redgem']);

  expect(loot.GetLuckyUser()).toBe(killer);
  killerValid = false;
  expect(loot.GetLuckyUser()).toBe(worker);

  loot.AddChanceLoot('gears', 1);
  loot.SetLoot(['smallmeat']);
  expect(loot.GenerateLoot(() => 0)).toEqual(['smallmeat']);
});
