import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BatteryUser } from '../../packages/componets/src/batteryuser';
import { PrefabDisplayGroup } from '../../packages/display/src';
import type { ItemEntity } from '../../packages/inventory/src';
import { addComponent, removeComponent } from '../../packages/prefab/src/components';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import * as sound from '../../packages/prefab/src/sound';
import {
  WINONA_BATTERY_LOW_ID,
  winonaBatteryLowPrefabs,
  type WinonaBatteryLowInstance,
} from '../../packages/prefab/src/winona_battery_low';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { GetActionFailString } from '../../packages/componets/src/stringutil';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { getActionString } from '../../packages/stategraphs/src/actions';
import {
  collectEquippedItemActions,
  collectSceneActions,
  collectUseItemActions,
} from '../../packages/stategraphs/src/componentactions';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { Update } from '../../packages/prefab/src/update';
import { createEmptyEntity } from '../../packages/prefab/src/prefabInstance';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
  const world = bindTestWorld();
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
  prefabs.register(winonaBatteryLowPrefabs({} as WorldContext) as never);
  cleanups.push(
    world.unbind,
    () => displays.dispose(),
    () => prefabs.dispose(),
  );
  const cell = prefabs.spawn(WINONA_BATTERY_LOW_ID, new THREE.Vector3()) as WinonaBatteryLowInstance;
  const player = wilsonPlayer();
  const failures: (string | undefined)[] = [];
  player.ListenForEvent('actionfailed', (_, { reason }) => failures.push(reason));
  const fuel = () => cell.components.fueled!.currentfuel;
  return {
    cell,
    player,
    failures,
    fuel,
    ticks(count: number) {
      for (let i = 0; i < count; i++) {
        scheduler.advance(FRAMES);
        Update(FRAMES);
      }
    },
  };
}

it('an item charges at the 13th frame with a right click, and its failure is explained', () => {
  const s = setup();
  // The component and the action alone: nightstick.test.ts charges the real morning star.
  const item = createEmptyEntity('nightstick').instance as unknown as ItemEntity;
  const batteryuser = addComponent(item, 'batteryuser', BatteryUser<ItemEntity>);
  let full = false;
  batteryuser.SetOnBatteryUsedFn(() => (full ? [false, 'CHARGE_FULL'] : [true]));
  const target = s.cell as never;
  for (const collect of [collectUseItemActions, collectEquippedItemActions]) {
    expect(collect(item, s.player as never, target, true)).toEqual(['CHARGE_FROM']);
    expect(collect(item, s.player as never, target, false)).not.toContain('CHARGE_FROM');
  }
  expect(collectSceneActions(target, s.player, false)).not.toContain('CHARGE_FROM');

  const charge = () => {
    const act = createBufferedAction('CHARGE_FROM', { doer: s.player as never, target, invobject: item });
    expect(getActionString(act)).toBe('充能物品');
    expect(s.player.sg.pushBufferedAction(act)).toBe(true);
    s.ticks(1);
    expect(s.player.sg.stateName).toBe('catchonfire');
  };
  const before = s.fuel();
  charge();
  s.ticks(11);
  expect(s.fuel()).toBeCloseTo(before, 0);
  s.ticks(3);
  const paid = before - s.fuel();
  expect(paid).toBeGreaterThan(50);
  expect(s.failures).toEqual([]);

  s.ticks(90);
  full = true;
  charge();
  s.ticks(14);
  expect(before - s.fuel()).toBeLessThan(paid + 1);
  expect(s.failures).toEqual(['CHARGE_FULL']);
  expect(GetActionFailString(s.player, 'CHARGE_FROM', 'CHARGE_FULL')).toBe('满电状态！');

  removeComponent(item, 'batteryuser');
  expect(item.hasTag('batteryuser')).toBe(false);
  expect(collectUseItemActions(item, s.player as never, target, true)).toEqual([]);
});

it('a character with a batteryuser charges itself, and an empty generator refuses', () => {
  const s = setup();
  addComponent(s.player as unknown as PrefabInstance, 'batteryuser', BatteryUser);
  const target = s.cell as never;
  expect(collectSceneActions(target, s.player, false)).toContain('CHARGE_FROM');
  const charge = () => {
    const act = createBufferedAction('CHARGE_FROM', { doer: s.player as never, target });
    expect(getActionString(act)).toBe('充电');
    expect(s.player.sg.pushBufferedAction(act)).toBe(true);
    s.ticks(1);
    expect(s.player.sg.stateName).toBe('doshortaction');
    s.ticks(60);
  };
  const before = s.fuel();
  charge();
  expect(before - s.fuel()).toBeGreaterThan(50);
  s.cell.components.fueled!.MakeEmpty();
  charge();
  expect(s.failures).toEqual(['NOT_ENOUGH_CHARGE']);
});
