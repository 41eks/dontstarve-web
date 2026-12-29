import { TheSim } from '../../packages/prefab/src/TheSim';
import { expect, it } from 'vitest';
import { CaveUIClock, type CaveClockAssets } from '../../packages/ui/src/world-clock';
import { createMemo, createSignal } from '../../packages/signals/src';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src';
import { dstUnitsToWorld } from '../../packages/animation/src/units';

const image = { width: 100, height: 100 } as HTMLCanvasElement;
const assets = {
  face: image,
  hand: image,
  wedges: [image, image, image, image],
  rim: {},
} as unknown as CaveClockAssets;

function entity(x: number): PrefabInstance {
  const inst = new PrefabInstance('test', new SpriteState({ name: '' }));
  inst.setPosition(dstUnitsToWorld(x), 0, 0);
  return inst;
}

function setup(x: number) {
  const state = createMemo(() => ({
    cycles: 3,
    phase: 'day' as const,
    time: 0.25,
    daySegments: 10,
    duskSegments: 4,
    moonPhase: 'new' as const,
    waxing: true,
  }));
  const clock = new CaveUIClock(assets, state, createSignal(false));
  const owner = entity(x);
  const sinkhole = entity(0);
  sinkhole.addTag('sinkhole');
  // cavelight.lua by day: 5 * sqrt(1 - .3) is 4.18 units, so it opens within 3.18 and closes beyond 5.18.
  sinkhole.light.set({ radius: dstUnitsToWorld(5), intensity: 0.85, falloff: 0.3, colour: [1, 1, 1] });
  const searches: (readonly string[] | undefined)[] = [];
  TheSim.BindEnts({
    FindEntities: (_x, _y, _z, _radius, mustTags) => {
      searches.push(mustTags);
      return [sinkhole];
    },
    FindFirstEntityWithTag: () => undefined,
  });
  const clips = () => {
    const { clip, queue } = clock.rim.playback.value!;
    return [clip.name, ...queue.map(({ name }) => name)];
  };
  return {
    clock,
    sinkhole,
    searches,
    clips,
    walk(to: number) {
      owner.setPosition(dstUnitsToWorld(to), 0, 0);
      clock.UpdateCaveClock(owner);
    },
  };
}

it('starts closed away from the light, opens inside it and keeps open to the wider edge', () => {
  const { clock, clips, walk, searches } = setup(10);
  walk(10);
  expect(clips()).toEqual(['off']);
  expect(clock.handScale.value).toBeUndefined();
  walk(4);
  expect(clips()).toEqual(['off']);
  walk(3);
  expect(clips()).toEqual(['open', 'on']);
  // OnUpdate: the hand waits 10 frames, overshoots over 5 and settles over 3.
  clock.OnUpdate(9 / 30);
  expect(clock.handScale.value).toBeUndefined();
  clock.OnUpdate(3 / 30);
  expect(clock.handScale.value![1]).toBeCloseTo(clock.handScale.value![0] * 1.15);
  clock.OnUpdate(7 / 30);
  expect(clock.handScale.value).toEqual([1, 1]);
  const searched = searches.length;
  walk(5);
  expect(clips()).toEqual(['open', 'on']);
  expect(searches).toHaveLength(searched);
  expect(searches[0]).toEqual(['sinkhole']);
  walk(6);
  expect(clips()).toEqual(['close', 'off']);
  clock.OnUpdate(10 / 30);
  expect(clock.handScale.value).toBeUndefined();
  clock.dispose();
});

it('starts open in the light without a transition, and closes when the light goes out', () => {
  const { clock, clips, walk, sinkhole } = setup(0);
  walk(0);
  expect(clips()).toEqual(['on']);
  expect(clock.handScale.value).toEqual([1, 1]);
  sinkhole.light.set(null);
  walk(0);
  expect(clips()).toEqual(['close', 'off']);
  clock.dispose();
});
