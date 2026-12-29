import { TheSim } from '../../prefab/src/TheSim';
import { GetTileInfo, GROUND_TILE_DEFINITIONS } from '../../prefab/src/groundTiles';
import { prefabInstance } from '../../prefab/src/prefabInstance';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { getBoundWatchWorldContent } from '../../signals/src';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { scheduler } from '../src/gameTimeScheduler';
import { Propagator } from '../src/propagator';
import { registerActionEntity } from '../../prefab/src/actionEntity';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { configureBurnableItemEntity, type BurnableItemController } from '../../prefab/src/burnableItems';
import { testEnts } from '../../../tests/fixtures/entsFixture';
import { testItem } from '../../../tests/fixtures/testInventory';

afterEach(() => vi.restoreAllMocks());

it('uses the current spring radius for neighbour queries and heat falloff without restarting the timer', () => {
  const { season, unbind } = bindTestWorld();
  const source = registerActionEntity(prefabInstance(withEntity(new THREE.Group(), 'stafflight'))!);
  const near = registerActionEntity(prefabInstance(withEntity(new THREE.Group(), 'log'))!),
    far = registerActionEntity(prefabInstance(withEntity(new THREE.Group(), 'cutgrass'))!);
  near.setPosition(6, 0, 0);
  far.setPosition(7.5, 0, 0);
  const nearHeat = vi.fn(),
    farHeat = vi.fn();
  for (const [target, receive] of [
    [near, nearHeat],
    [far, farHeat],
  ] as const) {
    target.components.propagator = new Propagator(target, 'small', getBoundWatchWorldContent());
    vi.spyOn(target.components.propagator, 'AddHeat').mockImplementation(receive);
  }
  const ents = testEnts();
  for (const inst of [source, near, far]) {
    ents.track(inst as never);
  }
  const query = vi.spyOn(TheSim, 'FindEntities');
  const radius = () => query.mock.lastCall![3];
  const propagator = new Propagator(source, 'default', getBoundWatchWorldContent());
  source.components.propagator = propagator;
  propagator.heatoutput = 15;
  vi.spyOn(Math, 'random').mockReturnValue(0);
  propagator.spreading.set(true);
  scheduler.advance(0.5);
  expect(radius()).toBe(9);
  expect(nearHeat).toHaveBeenLastCalledWith(15 * (1 - 36 / 81) * 0.5, source);
  expect(farHeat).toHaveBeenCalledOnce();

  const deadline = propagator.timer.value;
  season.set({ season: 'spring', progress: 0 });
  expect(propagator.propagationRange.value).toBeCloseTo(3 * 0.67);
  expect(propagator.timer.value).toBe(deadline);
  expect(nearHeat).toHaveBeenCalledOnce();
  scheduler.advance(0.5);
  expect(radius()).toBeCloseTo(9 * 0.67);
  expect(nearHeat.mock.calls.at(-1)![0]).toBeCloseTo(15 * Math.max(0.1, 1 - 36 / (9 * 0.67) ** 2) * 0.5);
  expect(farHeat).toHaveBeenCalledOnce();

  season.set({ season: 'summer', progress: 0 });
  scheduler.advance(0.5);
  expect(propagator.propagationRange.value).toBe(3);
  expect(radius()).toBe(9);
  expect(farHeat).toHaveBeenCalledTimes(2);
  propagator.dispose();
  near.components.propagator!.dispose();
  far.components.propagator!.dispose();
  const calls = query.mock.calls.length;
  season.set({ season: 'spring', progress: 0 });
  scheduler.advance(1);
  expect(propagator.propagationRange.value).toBe(3);
  expect(propagator.timer.value).toEqual({ status: 'stopped' });
  expect(query).toHaveBeenCalledTimes(calls);
  ents.dispose();
  unbind();
});

it('binds a persistent inventory propagator to world season and releases the previous dependency on rebinding', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const entity = testItem({ itemId: 'log', count: 1 });
  configureBurnableItemEntity(entity);
  const controller = entity.getComponent<BurnableItemController>('burnable_item')!;
  const propagator = controller.propagator!;
  const worldA = bindTestWorld(),
    first = worldA.season;
  first.set({ season: 'spring', progress: 0 });
  // The worlds DefaultBurntFn spawns ash into.
  const firstArt = { spawnGroundItem: vi.fn() },
    nextArt = { spawnGroundItem: vi.fn() };
  expect(propagator.propagationRange.value).toBe(4);
  controller.bind(firstArt);
  expect(propagator.propagationRange.value).toBeCloseTo(4 * 0.67);
  const worldB = bindTestWorld(),
    next = worldB.season;
  next.set({ season: 'winter', progress: 0 });
  controller.bind(nextArt);
  expect(propagator.propagationRange.value).toBe(4);
  const readFirst = vi.spyOn(first, 'get');
  first.set({ season: 'autumn', progress: 0 });
  expect(readFirst).not.toHaveBeenCalled();
  expect(propagator.propagationRange.value).toBe(4);
  next.set({ season: 'spring', progress: 0 });
  expect(propagator.propagationRange.value).toBeCloseTo(4 * 0.67);
  entity.destroy();
  next.set({ season: 'summer', progress: 0 });
  expect(propagator.propagationRange.value).toBeCloseTo(4 * 0.67);
});

it('spreads an item fire through TheSim to the propagators in range, leaving out INLIMBO ones as propagator.lua does', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const ents = testEnts();
  const log = (x: number) => {
    const entity = ents.track(testItem({ itemId: 'log', count: 1 }));
    configureBurnableItemEntity(entity);
    entity.setPosition(x, 0, 0);
    return { entity, propagator: entity.getComponent<BurnableItemController>('burnable_item')!.propagator! };
  };
  const source = log(0),
    near = log(6),
    held = log(6),
    far = log(30);
  held.entity.RemoveFromScene();
  const heated = [near, held, far].map(({ propagator }) =>
    vi.spyOn(propagator, 'AddHeat').mockImplementation(() => {}),
  );
  source.propagator.heatoutput = 15;
  source.propagator.spreading.set(true);
  scheduler.advance(0.835);
  // MakeSmallPropagator's range is 4 units (12 here): only the log on the ground within it is heated.
  expect(heated.map(spy => spy.mock.calls.length > 0)).toEqual([true, false, false]);
  for (const { entity } of [source, near, held, far]) {
    entity.destroy();
  }
  ents.dispose();
});

it('damages health with heat inside its damage range, including its own burning entity, as Make*Propagator sets', () => {
  const { unbind } = bindTestWorld();
  const entity = (prefab: string, x: number) => {
    const inst = registerActionEntity(prefabInstance(withEntity(new THREE.Group(), prefab))!);
    inst.setPosition(x, 0, 0);
    return inst;
  };
  const source = entity('grassgekko', 0),
    near = entity('grassgekko', 4),
    far = entity('grassgekko', 7),
    unburnable = entity('pigman', 1),
    immune = entity('grassgekko', 2);
  const fireDamage = new Map<object, ReturnType<typeof vi.fn>>();
  for (const [inst, vulnerable] of [
    [source, undefined],
    [near, undefined],
    [far, undefined],
    [unburnable, undefined],
    [immune, false],
  ] as const) {
    const DoFireDamage = vi.fn();
    fireDamage.set(inst, DoFireDamage);
    Reflect.set(inst.components, 'health', { DoFireDamage, vulnerabletoheatdamage: vulnerable });
    if (inst !== unburnable) {
      inst.components.propagator = new Propagator(inst, 'small');
    }
  }
  const all = [source, near, far, unburnable, immune];
  const ents = testEnts();
  for (const inst of all) {
    ents.track(inst as never);
  }
  const propagator = new Propagator(source, 'small', getBoundWatchWorldContent(), { propagaterange: 3, heatoutput: 4 });
  source.components.propagator!.dispose();
  source.components.propagator = propagator;
  expect([propagator.damages, propagator.damagerange]).toEqual([true, 2]);
  vi.spyOn(Math, 'random').mockReturnValue(0);
  propagator.spreading.set(true);
  scheduler.advance(0.5);
  // damagerange 2 at 3 units per meter: within 6 units, heatoutput * dt.
  expect(fireDamage.get(source)).toHaveBeenCalledExactlyOnceWith(2);
  expect(fireDamage.get(near)).toHaveBeenCalledExactlyOnceWith(2);
  for (const untouched of [far, unburnable, immune]) {
    expect(fireDamage.get(untouched)).not.toHaveBeenCalled();
  }

  // A bare propagator does not damage.
  const bare = new Propagator(source, 'default');
  expect([bare.damages, bare.damagerange]).toEqual([false, 3]);
  bare.dispose();
  for (const inst of all) {
    inst.components.propagator?.dispose();
  }
  ents.dispose();
  unbind();
});

it('blocks heat on scale turf while melt events still end when the fire stops', () => {
  const ents = testEnts();
  const source = ents.track(testItem({ itemId: 'log', count: 1 }));
  const target = ents.track(testItem({ itemId: 'cutgrass', count: 1 }));
  configureBurnableItemEntity(source);
  configureBurnableItemEntity(target);
  const from = source.components.propagator!,
    to = target.components.propagator!;
  const tile = GROUND_TILE_DEFINITIONS.SCALE.tileId;
  vi.spyOn(target, 'GetCurrentTileType').mockReturnValue([tile, GetTileInfo(tile)]);
  target.addTag('meltable');
  const stop = vi.fn();
  target.ListenForEvent('stopfiremelt', stop);
  from.StartSpreading();
  from.OnUpdate(0.5);
  expect(to.CanSpreadHeat()).toBe(false);
  expect(to.currentheat.value).toBe(0);
  expect(target.hasTag('firemelt')).toBe(true);
  from.StopSpreading();
  from.OnUpdate(0.5);
  expect(target.hasTag('firemelt')).toBe(false);
  expect(stop).toHaveBeenCalledOnce();
  source.destroy();
  target.destroy();
  ents.dispose();
});
