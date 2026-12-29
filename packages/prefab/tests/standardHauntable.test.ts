import { Group, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Burnable } from '../../componets/src/burnable';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { HAUNT_COOLDOWN_MEDIUM, HAUNT_INSTANT_REZ } from '../../componets/src/hauntable';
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
  const ignite = testItem({ itemId: 'gunpowder', count: 1 });
  const perish = testItem({ itemId: 'rock_avocado_fruit_ripe', count: 1 });
  const igniteBody = addComponent(ignite, 'inventoryphysics', InventoryPhysics, WORLD_SCALE);
  const burnable = addComponent(ignite, 'burnable', Burnable);
  const perishBody = addComponent(perish, 'inventoryphysics', InventoryPhysics, WORLD_SCALE);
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
    MakeHauntableLaunchAndIgnite(ignite, undefined, undefined, undefined, 4, HAUNT_INSTANT_REZ);
    const ignitionHaunt = ignite.components.hauntable!;
    ignitionHaunt.DoHaunt(ghost);
    expect(igniteBody.flying).toBe(true);
    expect(burnable.IsBurning()).toBe(false);
    expect(ignite.components.inventoryitem.isLanded).toBe(false);
    expect(ignitionHaunt.cooldownState.value).toEqual({ status: 'scheduled', endTime: 4 });
    expect(ghost.PushEvent).not.toHaveBeenCalled();

    // It always launches, sets no cooldown of its own and leaves the freshness.
    MakeHauntableLaunchAndPerish(perish);
    const perishHaunt = perish.components.hauntable!;
    perishHaunt.DoHaunt(ghost);
    expect(perishBody.flying).toBe(true);
    expect(perish.components.inventoryitem.isLanded).toBe(false);
    expect(perishHaunt.cooldownState.value).toEqual({ status: 'scheduled', endTime: HAUNT_COOLDOWN_MEDIUM });
    expect(perish.components.perishable.GetPercent()).toBe(before);

    // Lua clears a value assigned inside a successful callback after applying its haunter effect.
    scheduler.advance(HAUNT_COOLDOWN_MEDIUM);
    perishHaunt.SetOnHauntFn(() => (perishHaunt.SetHauntValueForHaunt(HAUNT_INSTANT_REZ), true));
    perishHaunt.DoHaunt(ghost);
    expect(ghost.PushEvent).toHaveBeenCalledExactlyOnceWith('respawnfromghost', { source: perish });
    scheduler.advance(HAUNT_COOLDOWN_MEDIUM);
    perishHaunt.SetOnHauntFn(() => true);
    perishHaunt.DoHaunt(ghost);
    expect(ghost.PushEvent).toHaveBeenCalledOnce();
  } finally {
    ignite.destroy();
    perish.destroy();
  }
});

it('wakes the sleeper before rolling for panic and keeps the combo panic on its own timer', () => {
  const world = bindTestWorld();
  const inst = entityOf(new Group(), 'rabbit');
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent);
  sleeper.SetWakeTest(() => false);
  const ghost = { hasTag: () => true, PushEvent: vi.fn() };
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    sleeper.GoToSleep();
    expect(sleeper.IsAsleep()).toBe(true);
    MakeHauntablePanic(inst, undefined, 0.25);
    const hauntable = inst.components.hauntable!;
    hauntable.DoHaunt(ghost);
    expect(sleeper.IsAsleep()).toBe(false);
    expect(hauntable.panic).toBe(false);

    scheduler.advance(5);
    sleeper.GoToSleep();
    // `if not inst.components.hauntable`: the combo reuses the component.
    MakeHauntablePanicAndIgnite(inst);
    expect(inst.components.hauntable).toBe(hauntable);
    hauntable.DoHaunt(ghost);
    expect(sleeper.IsAsleep()).toBe(true);
    expect(hauntable.panicTimer.value).toEqual({ status: 'scheduled', endTime: 8 });
    scheduler.advance(3);
    expect(hauntable.panic).toBe(false);
    expect(hauntable.IsHaunted()).toBe(true);
  } finally {
    inst.remove();
    world.unbind();
  }
});
