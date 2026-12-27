import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { PrefabDisplayGroup } from '../../display/src';
import { createMemo, createSignal, scheduler, type TileStateQuery } from '../../signals/src';
import type { PrefabEntityDefinition, PrefabInstance } from '../src/prefabInstance';
import { TILE_SIZE } from '../src/tile';
import { WORLD_TILES } from '../src/turfMap';
import { LuaMath } from '../src/util';
import { waveShimmerPrefabs } from '../src/wave_shimmer';
import { WaveShoreInstance, waveShorePrefabs, type WaveShoreWorld } from '../src/wave_shore';

/** Every cell is ocean but those `land` names. */
function setup(land: readonly string[] = [], tickingarea?: TileStateQuery) {
  const groundMap = {
    tileCoordsAtPoint: ({ x, z }: { x: number; z: number }): [number, number] => [
      Math.floor(x / TILE_SIZE),
      Math.floor(z / TILE_SIZE),
    ],
    tileIdAtCell: (col: number, row: number) =>
      land.includes(`${col},${row}`) ? WORLD_TILES.GRASS : WORLD_TILES.OCEAN_COASTAL,
  } as WaveShoreWorld['groundMap'];
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene);
  const manager = prefabManager(
    displays,
    undefined,
    { tickingarea },
    (): Record<string, PrefabEntityDefinition<PrefabInstance>> => ({
      ...waveShimmerPrefabs(),
      ...waveShorePrefabs({ groundMap }),
    }),
  );
  return {
    scene,
    manager,
    dispose() {
      manager.dispose();
      displays.dispose();
    },
  };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('plays each wave once on game time, whether or not its art has loaded, and never saves it', () => {
  const { scene, manager, dispose } = setup();
  try {
    const at = new THREE.Vector3(18, 0, 30);
    const shimmers = (['wave_shimmer', 'wave_shimmer_med', 'wave_shimmer_deep'] as const).map(id =>
      manager.spawn(id, at),
    );
    const shore = manager.spawnAs(WaveShoreInstance, 'wave_shore', at);
    const waves = [...shimmers, shore];
    expect(scene.children).toHaveLength(4);
    for (const wave of waves) {
      expect(['CLASSIFIED', 'FX', 'NOCLICK', 'NOBLOCK', 'ignorewalkableplatforms'].every(tag => wave.hasTag(tag))).toBe(
        true,
      );
      // LAYER_BACKGROUND, ANIM_SORT_ORDER.OCEAN_WAVES: before a boat's OCEAN_BOAT (-0.51).
      expect(wave.sprite.sprite.value).toMatchObject({ meshOrder: -0.52, oceanShading: { blend: 0.8 } });
    }
    expect(shimmers[0].sprite.sprite.value).toMatchObject({ ground: { flat: false }, billboard: true });
    expect(shore.sprite.sprite.value).toMatchObject({ ground: { renderOrder: 0, flat: true } });
    expect(shore.sprite.sprite.value.billboard).toBeFalsy();
    expect(manager.exportRecords()).toEqual([]);

    // anim.bin: wave_shore's clips are 62 frames, idle is 74, and wave_shimmer_deep's 78.
    scheduler.advance(61 / 30);
    expect(waves.map(wave => wave.isRemoved)).toEqual([false, false, false, false]);
    scheduler.advance(2 / 30);
    expect(waves.map(wave => wave.isRemoved)).toEqual([false, false, false, true]);
    scheduler.advance(12 / 30);
    expect(waves.map(wave => wave.isRemoved)).toEqual([true, true, false, true]);
    scheduler.advance(4 / 30);
    expect(waves.every(wave => wave.isRemoved)).toBe(true);
    expect(scene.children).toEqual([]);
  } finally {
    dispose();
  }
});

it('picks the shore clip from the land beside the wave, shifting an edge wave half a tile', () => {
  // Rotation -90 makes the bearing 0: the wave looks along +x, its left is +z and its right -z.
  const spawn = (land: readonly string[]) => {
    const { manager, dispose } = setup(land);
    // One DST unit (3) away at 45 degrees is in cell 1,1 (or 1,-1); at 90 degrees it stays in column 0.
    const wave = manager.spawnAs(WaveShoreInstance, 'wave_shore', new THREE.Vector3(11, 0, land[0] === '1,0' ? 6 : 11));
    wave.setRotation(-90);
    wave.SetAnim();
    const result = { clip: wave.AnimState, position: wave.getPosition().clone() };
    const clip = ['idle_big', 'idle_med', 'idle_small', 'idle_small2', 'idle_small3', 'idle_small4'].find(name =>
      result.clip.IsCurrentAnimation(name),
    );
    dispose();
    return { clip, position: result.position };
  };
  expect(spawn(['1,0', '1,1']).clip).toBe('idle_big');
  const left = spawn(['1,1']);
  expect(left.clip).toBe('idle_med');
  expect(left.position.x).toBeCloseTo(11);
  expect(left.position.z).toBeCloseTo(11 + TILE_SIZE / 2);
  vi.spyOn(LuaMath, 'random').mockReturnValue(3);
  expect(spawn([]).clip).toBe('idle_small3');
});

it('removes a wave for good when its tile sleeps, and one spawned in a sleeping tile at once', async () => {
  const awake = createSignal(true);
  const { scene, manager, dispose } = setup([], () => createMemo(() => awake.get()));
  try {
    const wave = manager.spawn('wave_shimmer', new THREE.Vector3());
    expect(wave.isRemoved).toBe(false);
    awake.set(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(wave.isRemoved).toBe(true);
    expect(manager.spawn('wave_shore', new THREE.Vector3()).isRemoved).toBe(true);
    awake.set(true);
    await Promise.resolve();
    expect(scene.children).toEqual([]);
    // No clip clock of a removed wave is left to run.
    scheduler.advance(10);
  } finally {
    dispose();
  }
});
