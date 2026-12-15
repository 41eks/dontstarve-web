import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Burnable } from '../../componets/src/burnable';
import { Health } from '../../componets/src/health';
import { InventoryItem } from '../../componets/src/inventoryitem';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Propagator } from '../../componets/src/propagator';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { addComponent } from '../src/components';
import { createEmptyEntity, prefabInstance, type PrefabInstance } from '../src/prefabInstance';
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

it('burns whoever picks up a smoldering item, and holds off heat for 5 s once it is dropped', () => {
  const { scheduler, fire, inst, burnable, propagator, heat } = setup();
  const item = new InventoryItem(inst);
  const player = createEmptyEntity('wilson').instance;
  player.BindScheduler(scheduler);
  const health = addComponent(player, 'health', Health, 100);
  const burnt = vi.fn();
  player.ListenForEvent('burnt', burnt);
  heat();
  expect(item.OnPickup(player)).toBe(false);
  expect(burnable.IsSmoldering()).toBe(false);
  expect(health.currenthealth).toBe(97);
  expect(burnt).toHaveBeenCalledOnce();
  // Nothing smolders any more, so the next pickup is harmless.
  item.OnPickup(player);
  expect(health.currenthealth).toBe(97);

  player.setPosition(7, 0, 9);
  item.OnPutInInventory(player);
  expect(inst.parent).toBe(player);
  expect(inst.inlimbo).toBe(true);
  // Dropped straight from its holder, it lies where the holder stands.
  item.OnDropped();
  expect(inst.parent).toBeUndefined();
  expect(inst.inlimbo).toBe(false);
  expect(inst.getPosition()).toMatchObject({ x: 7, y: 0, z: 9 });
  expect(propagator.delay.value.status).toBe('scheduled');
  scheduler.advance(5);
  expect(propagator.delay.value.status).not.toBe('scheduled');
  item.dispose();
  inst.remove();
  player.remove();
  fire.dispose();
  scheduler.dispose();
});
