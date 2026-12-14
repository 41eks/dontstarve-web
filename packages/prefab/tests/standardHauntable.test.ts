import { Group, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Burnable } from '../../componets/src/burnable';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { HAUNT_INSTANT_REZ } from '../../componets/src/hauntable';
import { InventoryPhysics } from '../../componets/src/inventoryphysics';
import { Sleeper } from '../../componets/src/sleeper';
import { entityOf } from '../../../tests/fixtures/entityFixture';
import { testItem } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { addComponent } from '../src/components';
import {
  MakeHauntableLaunchAndIgnite,
  MakeHauntableLaunchAndPerish,
  MakeHauntablePanic,
  MakeHauntablePanicAndIgnite,
} from '../src/standardcomponents';
import { WORLD_SCALE } from '../src/tile';

afterEach(() => {
  vi.restoreAllMocks();
});

it('launches both item variants, applies the source cooldown, and reports success only for LaunchAndPerish', () => {
  const scheduler = new GameTimeScheduler();
  const updates = new ComponentUpdates();
  const ignite = testItem({ itemId: 'gunpowder', count: 1 });
  const perish = testItem({ itemId: 'rock_avocado_fruit_ripe', count: 1 });
  const igniteBody = addComponent(ignite, 'inventoryphysics', InventoryPhysics, updates, WORLD_SCALE);
  const burnable = addComponent(ignite, 'burnable', Burnable, scheduler);
  const perishBody = addComponent(perish, 'inventoryphysics', InventoryPhysics, updates, WORLD_SCALE);
  ignite.components.inventoryitem.SetLanded(true, false);
  perish.components.inventoryitem.SetLanded(true, false);
  perish.components.perishable.SetPerishTime(100);
  const before = perish.components.perishable.GetPercent();
  const ghost = {
    hasTag: (tag: string) => tag === 'playerghost',
    PushEvent: vi.fn(),
    getPosition: () => new Vector3(2, 0, 0),
  };
  const roll = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    const ignitionHaunt = MakeHauntableLaunchAndIgnite(ignite, scheduler, { cooldown: 4, value: HAUNT_INSTANT_REZ });
    ignitionHaunt.DoHaunt(ghost);
    expect(igniteBody.flying).toBe(true);
    expect(burnable.IsBurning()).toBe(false);
    expect(ignite.components.inventoryitem.isLanded).toBe(false);
    expect(ignitionHaunt.cooldownState.value).toEqual({ status: 'scheduled', endTime: 4 });
    expect(ghost.PushEvent).not.toHaveBeenCalled();

    const perishHaunt = MakeHauntableLaunchAndPerish(perish, scheduler, {
      chance: 0.25,
      cooldown: 7,
      value: HAUNT_INSTANT_REZ,
    });
    perishHaunt.DoHaunt(ghost);
    expect(perishBody.flying).toBe(false);
    expect(perishHaunt.cooldownState.value).toEqual({ status: 'scheduled', endTime: 3 });
    scheduler.advance(3);
    roll.mockReturnValue(0.2);
    perishHaunt.DoHaunt(ghost);
    expect(perishBody.flying).toBe(true);
    expect(perish.components.inventoryitem.isLanded).toBe(false);
    expect(perishHaunt.cooldownState.value).toEqual({ status: 'scheduled', endTime: 10 });
    expect(perish.components.perishable.GetPercent()).toBe(before);
    expect(ghost.PushEvent).toHaveBeenCalledExactlyOnceWith('respawnfromghost', { source: perish });

    // Lua clears a value assigned inside a successful callback after applying its haunter effect.
    scheduler.advance(7);
    perishHaunt.SetOnHauntFn(() => true);
    perishHaunt.DoHaunt(ghost);
    expect(ghost.PushEvent).toHaveBeenCalledOnce();
  } finally {
    ignite.destroy();
    perish.destroy();
    updates.dispose();
    scheduler.dispose();
  }
});

it('wakes the sleeper before rolling for panic and keeps the combo panic on its own timer', () => {
  const scheduler = new GameTimeScheduler();
  const world = bindTestWorld(scheduler);
  const inst = entityOf(new Group(), 'rabbit');
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent);
  sleeper.SetWakeTest(() => false);
  const ghost = { hasTag: () => true, PushEvent: vi.fn() };
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    sleeper.GoToSleep();
    expect(sleeper.IsAsleep()).toBe(true);
    const hauntable = MakeHauntablePanic(inst, scheduler, { chance: 0.25 });
    hauntable.DoHaunt(ghost);
    expect(sleeper.IsAsleep()).toBe(false);
    expect(hauntable.panic).toBe(false);

    scheduler.advance(5);
    sleeper.GoToSleep();
    expect(MakeHauntablePanicAndIgnite(inst, scheduler)).toBe(hauntable);
    hauntable.DoHaunt(ghost);
    expect(sleeper.IsAsleep()).toBe(true);
    expect(hauntable.panicTimer.value).toEqual({ status: 'scheduled', endTime: 8 });
    scheduler.advance(3);
    expect(hauntable.panic).toBe(false);
    expect(hauntable.IsHaunted()).toBe(true);
  } finally {
    inst.remove();
    world.unbind();
    scheduler.dispose();
  }
});
