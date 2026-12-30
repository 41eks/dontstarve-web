import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import { fixedCamera } from '../src/followcamera';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ItemEntity, inventorySlotAddress } from '@dontstarve-web/inventory';
import * as CANNON from 'cannon-es';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { pigKingPrefabs, PIGKING_ID, PigKingInstance } from '../src/pigking';
import { configureTradableEntity, hasTradableGoldValue } from '../src/tradable';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { testItem } from '../../../tests/fixtures/testInventory';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const bytes = await readFile(new URL(`../../../public${url}`, import.meta.url));
      return new Response(bytes);
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const item = (itemId: string, tradable = true) => {
  const entity = testItem({ itemId, count: 1 });
  if (tradable) {
    configureTradableEntity(entity);
  }
  return entity;
};

async function setup() {
  const world = bindTestWorld();
  /** launchitem's nuggets: where each was spawned and how it was thrown. */
  const tosses: { prefab: string; position: THREE.Vector3; launch: LootLaunch }[] = [];
  mockItemSpawner((prefab, position) => ({
    components: {
      inventoryphysics: { Launch: (launch: LootLaunch) => tosses.push({ prefab, position: position.clone(), launch }) },
    },
  }));
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics: new CANNON.World(),
  });
  prefabs.register(
    pigKingPrefabs({
      TheCamera: fixedCamera(45),
    }),
  );
  const instance = prefabs.spawnAs(PigKingInstance, PIGKING_ID, new THREE.Vector3(6, 0, 6));
  // The stategraph's animover follows the drawn clips; a clip with nothing drawn completes at once.
  await prefabDisplay(instance.transform.model)!.artLoaded();
  // The tests read the king's trader and stategraph by their source names.
  const king = { trader: instance.components.trader, sg: instance.sg };
  // WatchWorldState("isnight") reads the world's day phase.
  const setNight = (night: boolean) => world.cycle.set(night ? 'night' : 'day');
  const run = (seconds: number) => {
    for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 30) {
      scheduler.advance(1 / 30);
      displays.update(1 / 30);
    }
  };
  const dispose = () => {
    prefabs.dispose();
    displays.dispose();
    world.unbind();
  };
  return { king, instance, setNight, tosses, run, dispose };
}

const give = (
  king: { trader: { AcceptGift(item: ItemEntity, take: () => boolean, giver?: unknown): boolean } },
  entity: ItemEntity,
  giver?: unknown,
) => {
  const take = vi.fn(() => true);
  return { accepted: king.trader.AcceptGift(entity, take, giver), take };
};

describe('Pig King trading and sleeping', () => {
  it('pays its goldvalue in gold thrown toward the giver two thirds of a second after the toss', async () => {
    const { king, tosses, run, dispose } = await setup();
    const { accepted, take } = give(king, item('meat'), { position: new THREE.Vector3(26, 0, 6) });
    expect(accepted).toBe(true);
    expect(take).toHaveBeenCalledWith(true);
    expect(king.sg.stateName).toBe('cointoss');
    run(0.5);
    expect(tosses).toEqual([]);
    run(0.25);
    expect(tosses).toHaveLength(1);
    const [{ prefab, position, launch: toss }] = tosses;
    expect(prefab).toBe('goldnugget');
    expect(position.toArray()).toEqual([6, 0, 6]);
    expect(Math.abs(toss.angle)).toBeLessThanOrEqual(Math.PI / 6);
    expect(toss).toMatchObject({ height: 4.5, speed: { min: 2, range: 4 }, ySpeed: { min: 8, range: 2 } });
    run(6);
    expect(king.sg.stateName).toBe('idle');
    dispose();
  });

  it('trades trinkets for their GOLD_VALUES.TRINKETS entry, or 3 past the table', async () => {
    const { king, tosses, run, dispose } = await setup();
    expect(hasTradableGoldValue('trinket_1')).toBe(true);
    expect(give(king, item('trinket_1')).accepted).toBe(true);
    run(6);
    expect(tosses).toHaveLength(4);
    expect(give(king, item('trinket_46')).accepted).toBe(true);
    run(6);
    expect(tosses.map(({ prefab }) => prefab)).toEqual(Array(4 + 3).fill('goldnugget'));
    dispose();
  });

  it('refuses items without gold value, and non-tradable items cannot be given at all', async () => {
    const { king, tosses, run, dispose } = await setup();
    const inventory = createPickupInventory();
    try {
      inventory.add('bonestew', 1);
      const stew = inventory.getEntity(inventorySlotAddress(0))!;
      expect(stew.components.tradable?.goldvalue).toBe(0);
      expect(king.trader.AbleToAccept(stew).ok).toBe(true);
      const trade = give(king, stew);
      expect(trade.accepted).toBe(false);
      expect(trade.take).not.toHaveBeenCalled();
      expect(king.sg.stateName).toBe('unimpressed');
      run(2);
      expect(king.sg.stateName).toBe('idle');
      expect(king.trader.AbleToAccept(item('axe', false)).ok).toBe(false);
      run(1);
      expect(tosses).toEqual([]);
    } finally {
      inventory.dispose();
      dispose();
    }
  });

  it('sleeps at night without trading, then wakes at day and trades again', async () => {
    const { king, instance, setNight, run, dispose } = await setup();
    setNight(true);
    await Promise.resolve();
    expect(king.sg.stateName).toBe('sleep');
    expect(instance.listTags()).not.toContain('trader');
    expect(king.trader.AbleToAccept(item('goldnugget')).ok).toBe(false);
    expect(give(king, item('goldnugget')).accepted).toBe(false);
    run(3);
    expect(king.sg.stateName).toBe('sleep');
    setNight(false);
    await Promise.resolve();
    expect(king.sg.stateName).toBe('wake');
    expect(instance.listTags()).toContain('trader');
    run(5);
    expect(king.sg.stateName).toBe('idle');
    expect(give(king, item('goldnugget')).accepted).toBe(true);
    dispose();
    expect(instance.listTags()).not.toContain('trader');
  });

  it('finishes a toss before sleeping when night falls mid-trade', async () => {
    const { king, setNight, run, dispose } = await setup();
    give(king, item('goldnugget'));
    setNight(true);
    await Promise.resolve();
    expect(king.sg.stateName).toBe('cointoss');
    run(5);
    expect(king.sg.stateName).toBe('sleep');
    dispose();
  });
});
