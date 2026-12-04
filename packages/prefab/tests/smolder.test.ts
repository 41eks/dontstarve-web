import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Burnable } from '../../componets/src/burnable';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Propagator } from '../../componets/src/propagator';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { addComponent } from '../src/components';
import { prefabInstance, type PrefabInstance } from '../src/prefabInstance';
import { PlaySound } from '../src/sound';
import { FireFxHost } from '../src/treeFire';

const stop = vi.hoisted(() => vi.fn());
vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop, isPlaying: () => true })),
}));

function setup() {
  const scheduler = new GameTimeScheduler(),
    fire = FireFxHost.create();
  const inst = prefabInstance(withEntity(new THREE.Group(), 'treasurechest')) as PrefabInstance;
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  burnable.SetSmokeSpawner(data => fire.spawnSmoke(inst, data));
  const propagator = addComponent(inst, 'propagator', Propagator, 'small', () => [], 1, scheduler);
  const heat = () => {
    for (let i = 0; i < 400 && !burnable.IsSmoldering(); i++) {
      propagator.AddHeat(100);
      scheduler.advance(0.5);
    }
  };
  return { scheduler, fire, inst, burnable, propagator, heat };
}

it('smokes audibly while smoldering, until it ignites', () => {
  const { scheduler, fire, inst, burnable, propagator, heat } = setup();
  const attach = vi.spyOn(inst.sprite, 'attachFx'),
    detach = vi.spyOn(inst.sprite, 'detachFx');
  heat();
  expect(attach).toHaveBeenCalledOnce();
  expect(PlaySound).toHaveBeenCalledWith('dontstarve_DLC001/summer/smolder', expect.anything());
  expect(detach).not.toHaveBeenCalled();
  scheduler.advance(30);
  expect(burnable.IsBurning()).toBe(true);
  expect(burnable.phase.value).toBe('burning');
  expect(propagator.spreading.value).toBe(true);
  expect(detach).toHaveBeenCalledExactlyOnceWith(attach.mock.calls[0][0]);
  expect(stop).toHaveBeenCalledOnce();
  inst.remove();
  fire.dispose();
  scheduler.dispose();
});

it('starts below zero heat after being smothered, then can smolder again', () => {
  const { scheduler, fire, inst, burnable, propagator, heat } = setup();
  heat();
  burnable.SmotherSmolder();
  expect(inst.hasTag('smolder')).toBe(false);
  expect(propagator.currentheat.value).toBeLessThan(0);
  expect(propagator.AcceptsHeat()).toBe(true);
  scheduler.advance(60);
  expect(propagator.currentheat.value).toBe(0);
  expect(propagator.timer.value.status).not.toBe('scheduled');
  heat();
  expect(burnable.IsSmoldering()).toBe(true);
  const detach = vi.spyOn(inst.sprite, 'detachFx');
  inst.remove();
  expect(detach).toHaveBeenCalledOnce();
  fire.dispose();
  scheduler.dispose();
});
