import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InventoryStore } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { Combat } from '../../packages/componets/src/combat';
import { Talker } from '../../packages/componets/src/talker';
import { Update } from '../../packages/prefab/src/update';
import { playerInst, type PlayerInstance } from '../../packages/prefab/src/player_common';
import { wanda } from '../../packages/prefab/src/wanda';
import { wilson } from '../../packages/prefab/src/wilson';
import { woodie } from '../../packages/prefab/src/woodie';
import { luaStates, recorded } from '../fixtures/combatSceneReplay';
import { mockSpawnPrefab } from '../fixtures/mockSpawnPrefab';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { advancePlayer, registerPlayer } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * standard-combat of playerScenes in tools/profile/player-profile.mjs: another player strikes it, and 3 s later kills it.
 * Its standard-freeze and standard-ignite wait for a player's burnable and freezable, which player_common.ts lacks.
 */
it.each([
  ['wilson', wilson],
  ['wanda', wanda],
  ['woodie', woodie],
] as const)('a struck %s dies and its ghost rises, as the recorded one', async (name, character) => {
  const scene = await recorded(name, 'standard-combat');
  const prefab = character('/dst/data/anim', new World(), {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const inst = playerInst(prefab.model) as PlayerInstance & { readonly components: { inventory: InventoryStore } };
  const inventory = createPickupInventory();
  testPlayer({ entity: inst, inventory });
  addComponent(inst, 'talker', Talker);
  inst.deathHost = { dropEverything: vi.fn(), isPassableAtPoint: () => true };
  const attacker = testPlayer();
  addComponent(attacker, 'combat', Combat);
  const spawned: string[] = [];
  mockSpawnPrefab(prefabName => {
    spawned.push(prefabName);
    return undefined;
  });

  let tick = 0;
  const states: (readonly [tick: number, state: string])[] = [];
  const told: (readonly [tick: number, event: string])[] = [];
  inst.ListenForEvent('newstate', () => void states.push([tick, inst.sg.stateName]));
  const EVENTS = ['attacked', 'death', 'makeplayerghost'] as const;
  for (const event of EVENTS) {
    inst.ListenForEvent(event, () => void told.push([tick, event]));
  }
  const { health, combat } = inst.components;
  const run: Record<string, (value: never) => void> = {
    advance: (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        advancePlayer(inst, 1 / 30);
        Update(1 / 30);
      }
    },
    attack: () => void combat!.GetAttacked(attacker as never, 34),
    health: ([, value]: [string, number]) => health.SetVal(value),
    hit: ([, , damage]: [string, string, number]) => void combat!.GetAttacked(attacker as never, damage),
  };
  for (const step of scene.steps) {
    const [[kind, value]] = Object.entries(step);
    run[kind](value as never);
  }

  /** The ticks as recorded, where they differ by no more than one for each clip that ended: the recorded ones are left a tick late. */
  const late = (events: readonly (readonly [tick: number, name: string])[], lua: typeof events) =>
    events.map(([at, event], i) => (Math.abs(at - (lua[i]?.[0] ?? Infinity)) <= 2 ? [lua[i][0], event] : [at, event]));
  const luaEntered = luaStates(scene, 'subject');
  expect(late(states, luaEntered)).toEqual(luaEntered);
  const luaTold = scene.operations
    .filter(op => op.entity === 'subject' && op.kind === 'event' && (EVENTS as readonly string[]).includes(op.name))
    .map(op => [op.tick, op.name] as const);
  expect(late(told, luaTold)).toEqual(luaTold);
  // What its death leaves: no skeleton of Wanda.
  const left = (prefabs: readonly string[]) => prefabs.filter(id => ['skeleton_player', 'die_fx'].includes(id));
  expect(left(spawned)).toEqual(
    left(scene.operations.filter(op => op.name === 'SpawnPrefab').map(op => op.entity.split('#')[0])),
  );
  expect(inst.hasTag('playerghost')).toBe(true);
  inventory.dispose();
  inst.remove();
  prefab.display.dispose();
});
