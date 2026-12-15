import { LunarHailBuildup } from '../src/lunarhailbuildup';
import { Group } from 'three';
import { it, expect, vi, afterEach } from 'vitest';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { prefabInstance } from '../../prefab/src/prefabInstance';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { bindWorldContent, createSignal } from '../../signals/src';
import { GameTimeScheduler } from '../src/gameTimeScheduler';
import { Burnable } from '../src/burnable';
import { Propagator } from '../src/propagator';
import { Health } from '../src/health';

afterEach(() => vi.restoreAllMocks());
function setup() {
  const scheduler = new GameTimeScheduler();
  const inst = prefabInstance(withEntity(new Group(), 'log'))!;
  const burn = addComponent(inst, 'burnable', Burnable, scheduler);
  const prop = addComponent(inst, 'propagator', Propagator, 'small', () => [], 1, scheduler, undefined, {
    flashpoint: 10,
  });
  return { inst, burn, prop, scheduler };
}

it('replaces heat delays and lets rain put out the first smolder tick without starting a fire', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { inst, burn, prop, scheduler } = setup();
  const unbind = bindWorldContent({ ...createTestWorldSources(scheduler), rainRate: createSignal(0.5) });
  try {
    const start = vi.fn(),
      stop = vi.fn();
    burn.SetOnSmolderingFn(start);
    burn.SetOnStopSmolderingFn(stop);
    prop.Delay(1);
    prop.Delay(2);
    scheduler.advance(1);
    prop.Flash();
    expect(prop.currentheat.value).toBe(0);
    scheduler.advance(1);
    expect(prop.delay.value.status).toBe('expired');
    prop.Flash();
    expect(start).toHaveBeenCalledWith(inst);
    expect(prop.AcceptsHeat()).toBe(false);
    scheduler.advance(1);
    expect(stop).toHaveBeenCalledWith(inst);
    expect(burn.phase.value).toBe('idle');
    expect(prop.AcceptsHeat()).toBe(true);
    prop.Delay(5);
    inst.remove();
    expect(prop.delay.value.status).toBe('stopped');
  } finally {
    unbind();
    scheduler.dispose();
  }
});

it('applies creature duration and damage, suppresses the flash callback, then clears control on stoking', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const { inst, burn, scheduler } = setup();
  const health = addComponent(inst, 'health', Health, 100, scheduler);
  const target = setup();
  const flash = vi.fn();
  target.prop.SetOnFlashPoint(flash);
  burn.SetBurnTime(2);
  burn.Ignite(false, undefined, {
    hasTag: (tag: string) => tag === 'controlled_burner',
    components: { skilltreeupdater: { IsActivated: () => true } },
  });
  expect(burn.timer.value).toEqual({ status: 'scheduled', endTime: 6 });
  expect(health.GetFireDamageScale()).toBe(1.5);
  expect(burn.stokeablefire).toBe(false);
  for (let i = 0; i < 3; i++) {
    target.prop.AddHeat(10, inst);
    target.prop.OnUpdate(0.5);
  }
  expect(target.prop.AcceptsHeat()).toBe(false);
  expect(flash).not.toHaveBeenCalled();
  burn.StokeControlledBurn();
  expect(health.GetFireDamageScale()).toBe(1);
  const burnt = vi.fn();
  burn.SetOnBurntFn(burnt);
  burn.LongUpdate(1);
  scheduler.advance(10);
  expect(burnt).toHaveBeenCalledOnce();
  expect(burn.IsBurning()).toBe(false);
  inst.remove();
  target.inst.remove();
  target.scheduler.dispose();
  scheduler.dispose();
});

it('charges only the first available smothering cost and cancels pending ignition', () => {
  const { burn, inst, scheduler } = setup();
  const Use = vi.fn(),
    Get = vi.fn();
  burn.StartWildfire();
  burn.SmotherSmolder({ components: { finiteuses: { Use }, stackable: { Get } } });
  expect(Use).toHaveBeenCalledOnce();
  expect(Get).not.toHaveBeenCalled();
  expect(burn.smolderTimer.value.status).toBe('stopped');
  scheduler.advance(40);
  expect(burn.IsBurning()).toBe(false);
  inst.remove();
  scheduler.dispose();
});

it('removes hail after the prefab callback even when onburnt is called directly on load', () => {
  const { inst, burn, scheduler } = setup();
  const hail = addComponent(inst, 'lunarhailbuildup', LunarHailBuildup, scheduler, 4.5, 1 / 480);
  burn.SetOnBurntFn(() => expect(inst.components.lunarhailbuildup).toBe(hail));
  burn.onburnt?.(inst);
  expect(inst.components.lunarhailbuildup).toBeUndefined();
  inst.remove();
  scheduler.dispose();
});

it('derives its tags from the fire, canlight and ignorefuel, and takes them along on removal', () => {
  const { inst, burn, scheduler } = setup();
  const tags = () =>
    ['fire', 'canlight', 'nolight', 'smolder', 'burnableignorefuel', 'stokeablefire'].filter(tag => inst.hasTag(tag));
  try {
    expect(tags()).toEqual(['canlight']);
    burn.canlight = false;
    burn.ignorefuel = true;
    expect(tags()).toEqual(['nolight', 'burnableignorefuel']);
    burn.canlight = true;
    burn.ignorefuel = false;
    burn.StartWildfire();
    expect(tags()).toEqual(['canlight', 'smolder']);
    burn.Ignite();
    expect(tags()).toEqual(['fire', 'nolight']);
    burn.Extinguish();
    expect(tags()).toEqual(['canlight']);
    burn.Ignite();
    removeComponent(inst, 'burnable');
    expect(tags()).toEqual([]);
  } finally {
    scheduler.dispose();
  }
});
