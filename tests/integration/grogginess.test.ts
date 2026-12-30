import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ItemEntity } from '../../packages/inventory/src';
import { GetSpeedMultiplier, type PlayerInstance } from '../../packages/prefab/src/player_common';
import { OnMakePlayerGhost, OnRespawnFromGhost } from '../../packages/prefab/src/player_common_extensions';
import { doareasleep } from '../../packages/prefab/src/mandrake';
import { createEmptyEntity } from '../../packages/prefab/src/prefabInstance';
import { Update } from '../../packages/prefab/src/update';
import { DisposeSounds } from '../../packages/prefab/src/sound';
import { inventoryItemWorld } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { advancePlayer, createPlayerPrefab } from '../fixtures/playerVisual';
import { testPlayer } from '../fixtures/testPlayer';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  DisposeSounds();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function frames(inst: PlayerInstance, count: number): void {
  for (let i = 0; i < count; i++) {
    advancePlayer(inst, 1 / 30);
    Update(1 / 30);
  }
}

it('knocks out a player who eats moon caps, plays its source clips, and is cleared by the cooked cap', async () => {
  const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), {});
  const inventory = createPickupInventory();
  inventoryItemWorld(inventory);
  testPlayer({ entity: instance, inventory });
  const eat = (itemId: string) => {
    const food: ItemEntity = inventory.entities.create({ itemId, count: 1 });
    inventory.configureItem(food);
    food.components.edible!.OnEaten(instance);
  };
  const clip = () => instance.sg.animationClip.name;
  const grogginess = instance.components.grogginess!;
  expect(grogginess.GetResistance()).toBe(3);

  // One cap is 2 of the player's resistance of 3.
  eat('moon_cap');
  frames(instance, 2);
  expect([instance.sg.stateName, instance.hasTag('groggy')]).toEqual(['idle', true]);
  expect(GetSpeedMultiplier(instance)).toBeLessThan(0.5);
  eat('moon_cap_cooked');
  frames(instance, 20);
  expect([instance.hasTag('groggy'), GetSpeedMultiplier(instance)]).toEqual([false, 1]);

  eat('moon_cap');
  eat('moon_cap');
  frames(instance, 2);
  expect([instance.sg.stateName, clip()]).toEqual(['knockout', 'dozy']);
  // dozy is 40 frames.
  frames(instance, 40);
  expect([clip(), instance.sg.hasStateTag('sleeping')]).toEqual(['sleep_loop', true]);
  // The cap's 3 s, and the grogginess below the resistance: 4 loses .01 an update.
  frames(instance, 60);
  expect([instance.sg.stateName, clip()]).toEqual(['wakeup', 'wakeup']);
  frames(instance, 96);
  expect([instance.sg.stateName, instance.controllerEnabled]).toEqual(['idle', true]);
  expect(clip()).toMatch(/^idle_groggy/);
  inventory.dispose();
  instance.remove();
});

it('yawns from a mandrake before the knockout, and has no grogginess as a ghost', async () => {
  const { instance } = await createPlayerPrefab('/dst/data/anim', new World(), {});
  testPlayer({ entity: instance });
  doareasleep(instance, 30, 20);
  frames(instance, 2);
  expect([instance.sg.stateName, instance.sg.animationClip.name]).toEqual(['yawn', 'yawn']);
  // The yawn is 60 frames.
  frames(instance, 62);
  expect(instance.sg.stateName).toBe('knockout');
  expect(instance.components.grogginess!.knockoutduration).toBeGreaterThanOrEqual(20);

  OnMakePlayerGhost(instance, { loading: true });
  expect(instance.components.grogginess).toBeUndefined();
  expect([instance.hasTag('groggy'), GetSpeedMultiplier(instance)]).toEqual([false, 1]);
  // The telltale watch used on a ghost resurrects it at once.
  const source = createEmptyEntity('pocketwatch_revive_reviver').instance;
  OnRespawnFromGhost(instance, { source });
  frames(instance, 2);
  expect(instance.components.grogginess!.GetResistance()).toBe(3);
  instance.remove();
});
