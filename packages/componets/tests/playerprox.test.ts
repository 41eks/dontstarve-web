import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { PlayerProx } from '../src/playerprox';
import { scheduler } from '../src/gameTimeScheduler';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { movePlayers } from '../../../tests/fixtures/movePlayers';
import * as tileManager from '../src/tileManager';

it('shares tile-pair distances across prefabs, reversed pairs and snapshots while keeping exact entity distances', async () => {
  const { playerpositions, unbind } = bindTestWorld();
  // Unique out-of-map tiles keep this cache assertion independent of other tests.
  const origin = new THREE.Vector3(1200.1, 0, 2400.1),
    otherOrigin = new THREE.Vector3(1211.9, 0, 2400.1);
  const first = new PlayerProx({ isValid: () => true, getPosition: () => origin });
  const second = new PlayerProx({ isValid: () => true, getPosition: () => otherOrigin });
  first.SetDist(3, 15);
  second.SetDist(3, 15);
  const max = vi.spyOn(Math, 'max');
  const computations = (x: number, z: number) =>
    max.mock.calls.filter(args => args.length === 2 && args[0] === x && args[1] === z).length;
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    movePlayers(playerpositions, new THREE.Vector3(1213, 0, 2400.1));
    await settle();
    expect(computations(1, 0)).toBe(1);
    expect(first.IsPlayerClose()).toBe(false);
    expect(second.IsPlayerClose()).toBe(true); // Same tile and radius, different precise distance.
    first.ForceUpdate();
    second.ForceUpdate();
    expect(computations(1, 0)).toBe(1); // The far radius reuses the same tile distance too.

    origin.set(1213, 0, 2400.1);
    movePlayers(playerpositions, new THREE.Vector3(1200.1, 0, 2400.1));
    await settle();
    expect(computations(1, 0)).toBe(1); // New snapshot, same unordered pair in reverse.
    expect(first.IsPlayerClose()).toBe(false);
    expect(second.IsPlayerClose()).toBe(true);

    movePlayers(playerpositions, new THREE.Vector3(1224.1, 0, 2400.1));
    await settle();
    expect(computations(1, 0)).toBe(2); // New tile pair, despite the same grid distance.
    expect(computations(2, 0)).toBe(1);
    second.SetDist(3, 4);
    second.ForceUpdate();
    expect(second.IsPlayerClose()).toBe(false);
    expect(computations(2, 0)).toBe(1);
  } finally {
    max.mockRestore();
    first.dispose();
    second.dispose();
    unbind();
  }
});

it('caches player tiles between position snapshots and skips far players without missing adjacent players or the far transition', async () => {
  const { playerpositions, unbind } = bindTestWorld();
  const origin = new THREE.Vector3(11.9, 0, -0.1),
    onnear = vi.fn(),
    onfar = vi.fn();
  const farX = new THREE.Vector3(48, 0, -0.1),
    farZ = new THREE.Vector3(11.9, 0, 48);
  const distanceX = vi.spyOn(farX, 'distanceToSquared'),
    distanceZ = vi.spyOn(farZ, 'distanceToSquared');
  const tiles = vi.spyOn(tileManager, 'GetTileCoordsAtPoint');
  const prox = new PlayerProx({ isValid: () => true, getPosition: () => origin });
  prox.SetDist(3, 15);
  prox.SetOnPlayerNear(onnear);
  prox.SetOnPlayerFar(onfar);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    movePlayers(playerpositions, farX, farZ);
    await settle();
    const playerTileReads = () => tiles.mock.calls.filter(([point]) => point === farX || point === farZ).length;
    expect(playerTileReads()).toBe(2);
    for (let poll = 0; poll < 5; poll++) {
      prox.ForceUpdate();
    }
    scheduler.advance(1);
    expect(playerTileReads()).toBe(2);
    expect(distanceX).not.toHaveBeenCalled();
    expect(distanceZ).not.toHaveBeenCalled();

    const adjacent = new THREE.Vector3(12.1, 0, -0.1);
    movePlayers(playerpositions, farX, adjacent);
    await settle();
    expect(prox.IsPlayerClose()).toBe(true);
    expect(onnear).toHaveBeenCalledOnce();
    movePlayers(playerpositions, farX, farZ);
    await settle();
    expect(prox.IsPlayerClose()).toBe(false);
    expect(onfar).toHaveBeenCalledOnce();
    expect(distanceX).not.toHaveBeenCalled();
    expect(distanceZ).not.toHaveBeenCalled();
  } finally {
    prox.dispose();
    unbind();
    tiles.mockRestore();
    distanceX.mockRestore();
    distanceZ.mockRestore();
  }
});

it('keeps large radii, negative and out-of-map coordinates, and strict 3D distance boundaries', async () => {
  const { playerpositions, unbind } = bindTestWorld();
  const origin = new THREE.Vector3(-0.1, 0, -0.1);
  const prox = new PlayerProx({ isValid: () => true, getPosition: () => origin });
  prox.SetDist(24, 30);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    movePlayers(playerpositions, new THREE.Vector3(12.1, 0, -0.1));
    await settle();
    expect(prox.IsPlayerClose()).toBe(true); // Two cells apart but inside the configured near radius.
    movePlayers(playerpositions, new THREE.Vector3(-0.1, 30, -0.1));
    await settle();
    expect(prox.IsPlayerClose()).toBe(false); // Same tile, exactly at the full 3D far boundary.
    origin.set(600, 0, -0.1);
    movePlayers(playerpositions, new THREE.Vector3(600.1, 0, -0.1));
    await settle();
    expect(prox.IsPlayerClose()).toBe(true); // Packed keys are invalid outside the bounded tickingarea grid.
    prox.dispose();
    const reads = vi.spyOn(playerpositions, 'get');
    movePlayers(playerpositions, new THREE.Vector3());
    await settle();
    expect(reads).not.toHaveBeenCalled();
    reads.mockRestore();
  } finally {
    prox.dispose();
    unbind();
  }
});

it('suspends detection outside the tickingarea and resyncs when it becomes active again', async () => {
  const awake = createSignal(true),
    area = createMemo(() => awake.get());
  const { playerpositions, unbind } = bindTestWorld(() => area);
  const origin = new THREE.Vector3(0, 0, 0),
    near = vi_fn(),
    far = vi_fn();
  const prox = new PlayerProx({ isValid: () => true, getPosition: () => origin });
  prox.SetDist(2, 3);
  prox.SetOnPlayerNear(near.fn);
  prox.SetOnPlayerFar(far.fn);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    movePlayers(playerpositions, new THREE.Vector3(1, 0, 0));
    await settle();
    expect(prox.IsPlayerClose()).toBe(true);
    const update = vi.spyOn(prox, 'ForceUpdate');
    scheduler.advance(30);
    await settle();
    expect(update).not.toHaveBeenCalled();

    awake.set(false);
    await settle();

    movePlayers(playerpositions, new THREE.Vector3(40, 0, 0));
    await settle();
    scheduler.advance(5);
    expect(prox.IsPlayerClose()).toBe(true); // the gated positions kept their last value, and nothing polled

    awake.set(true);
    await settle();

    expect(prox.IsPlayerClose()).toBe(false);
    expect(far.calls).toBe(1);
  } finally {
    prox.dispose();
    unbind();
  }
});

it("gates the player positions by the tile of an inst that moves, as its transform's tracker follows it", async () => {
  const awakeTile = 2;
  const { playerpositions, unbind } = bindTestWorld(tile => createMemo(() => tile.get() === awakeTile));
  const tile = createSignal(1);
  const origin = new THREE.Vector3();
  const prox = new PlayerProx({ isValid: () => true, getPosition: () => origin, tileTracker: { tile } });
  prox.SetDist(3, 5);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    movePlayers(playerpositions, new THREE.Vector3(1, 0, 0));
    await settle();
    expect(prox.IsPlayerClose()).toBe(false); // Its tile is asleep: the positions do not reach it.
    tile.set(awakeTile);
    await settle();
    expect(prox.IsPlayerClose()).toBe(true);
  } finally {
    prox.dispose();
    unbind();
  }
});

it('looks again for a player in range who was hidden or dead, though no position is published', async () => {
  const { playerpositions, unbind } = bindTestWorld();
  const onnear = vi.fn();
  const inst = { isValid: () => true, getPosition: () => new THREE.Vector3() };
  const prox = new PlayerProx(inst);
  prox.SetDist(3, 5);
  prox.SetPlayerAliveMode('AliveOnly');
  prox.SetOnPlayerNear(onnear);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    const [player] = movePlayers(playerpositions, new THREE.Vector3(40, 0, 0));
    player.Hide();
    player.addTag('playerghost');
    movePlayers(playerpositions, new THREE.Vector3(1, 0, 0));
    await settle();
    expect(prox.IsPlayerClose()).toBe(false);
    player.Show();
    scheduler.advance(0.4);
    expect(prox.IsPlayerClose()).toBe(false); // Shown, but still a ghost.
    player.removeTag('playerghost');
    scheduler.advance(0.4);
    expect(prox.IsPlayerClose()).toBe(true);
    expect(onnear).toHaveBeenCalledExactlyOnceWith(inst, player);

    // Stop() also cancels the next look.
    player.Hide();
    prox.ForceUpdate();
    expect(prox.IsPlayerClose()).toBe(false);
    prox.Stop();
    player.Show();
    const update = vi.spyOn(prox, 'ForceUpdate');
    scheduler.advance(5);
    expect(update).not.toHaveBeenCalled();
  } finally {
    prox.dispose();
    unbind();
  }
});

function vi_fn() {
  const state = {
    calls: 0,
    fn: () => {
      state.calls++;
    },
  };
  return state;
}
