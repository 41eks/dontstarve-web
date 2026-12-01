import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPlayer, playerInst, advancePlayer, type PlayerInstance } from '../../../tests/fixtures/playerVisual';
import { testItem } from '../../../tests/fixtures/testInventory';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { getHandEquipmentDefinition } from '../src/handEquipment';
import { PlaySound } from '../src/sound';
import { snapToTileCenter } from '../src/tile';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function advance(animation: PlayerInstance, frames: number) {
  for (let i = 0; i < frames; i++) {
    advancePlayer(animation, 1 / 60);
  }
}

it('pours in SGwilson pour at frame 24, facing the tile, and shows no water or sound for an empty can', async () => {
  const animation = playerInst(await createPlayer('/dst/data/anim'));
  const can = testItem({ itemId: 'wateringcan', count: 1 });
  getHandEquipmentDefinition('wateringcan')!.definition.configureEntity!(can);
  const point = new THREE.Vector3(7, 0, -3);
  const face = vi.spyOn(animation, 'ForceFacePoint');
  const hide = vi.spyOn(animation.AnimState, 'Hide');
  const pour = vi.fn(() => true);
  const push = () =>
    animation.sg.pushBufferedAction(
      new BufferedAction('POUR_WATER_GROUNDTILE', pour, undefined, { invobject: can, pos: point }),
    );

  can.components.finiteuses.setUses(5);
  expect(push()).toBe(true);
  expect(animation.sg.stateName).toBe('pour');
  const tile = snapToTileCenter(point);
  expect(face).toHaveBeenCalledWith({ x: tile.x, y: 0, z: tile.z });
  expect(hide).not.toHaveBeenCalledWith('water');
  advance(animation, 10);
  expect(PlaySound).toHaveBeenCalledWith('farming/common/watering_can/use', undefined);
  advance(animation, 37); // 23.5 source frames.
  expect(pour).not.toHaveBeenCalled();
  advance(animation, 1);
  expect(pour).toHaveBeenCalledOnce();
  advance(animation, 10);
  expect(animation.sg.stateName).toBe('idle');

  vi.mocked(PlaySound).mockClear();
  can.components.finiteuses.setUses(0);
  expect(push()).toBe(true);
  expect(hide).toHaveBeenCalledWith('water');
  advance(animation, 60);
  expect(PlaySound).not.toHaveBeenCalledWith('farming/common/watering_can/use', undefined);
  expect(pour).toHaveBeenCalledTimes(2);
});
