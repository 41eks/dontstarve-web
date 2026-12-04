import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import {
  createMemo,
  createSignal,
  getWatchWorldContent,
  type GetWatchWorldContent,
  type WorldContentEnvironment,
  type WorldNightmarePhase,
} from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { atriumStatuePrefabs, AtriumStatueInstance } from '../src/atrium_statue';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { ruinsStatuePrefabs, RuinsStatueInstance } from '../src/ruins_statue_mage';
import { WORLD_SCALE } from '../src/standardcomponents';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(initial: WorldNightmarePhase) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => undefined)),
  );
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const scheduler = new GameTimeScheduler(),
    awake = createSignal(true),
    phase = createSignal<WorldNightmarePhase>(initial),
    spawn = vi.fn(),
    displays = new PrefabDisplayGroup(new THREE.Scene()),
    prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
      tickingarea: () => createMemo(() => awake.get()),
    });
  const sources = { scheduler, nightmarephase: phase } as unknown as WorldContentEnvironment;
  const watch: GetWatchWorldContent = (key, stop, options) => getWatchWorldContent(key, stop, sources, options);
  const world = { scheduler, getWatchWorldContent: watch, fx: { spawn } };
  prefabs.register(ruinsStatuePrefabs(world));
  prefabs.register(atriumStatuePrefabs(world));
  const position = new THREE.Vector3(1, 0, 2);
  return {
    scheduler,
    awake,
    phase,
    spawn,
    ruins: prefabs.spawnAs(RuinsStatueInstance, 'ruins_statue_mage', position),
    atrium: prefabs.spawnAs(AtriumStatueInstance, 'atrium_statue', position),
    dispose: () => {
      prefabs.dispose();
      displays.dispose();
      scheduler.dispose();
    },
  };
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
const radius = (inst: PrefabInstance) => (inst.light.peek()?.radius ?? 0) / WORLD_SCALE;

it('changes awake statues after the random delay, with the effects and the ruins light fading', async () => {
  const s = setup('warn');
  try {
    expect(radius(s.ruins)).toBe(2);
    s.phase.set('wild');
    await settle();
    s.scheduler.advance(0.9);
    expect([clip(s.ruins).name, clip(s.atrium).name]).toEqual(['idle_full', 'idle_full']);
    expect(s.spawn).not.toHaveBeenCalled();
    s.scheduler.advance(0.1);
    expect(clip(s.ruins)).toMatchObject({ name: 'idle_full_night', loop: true });
    expect(clip(s.atrium)).toMatchObject({ name: 'idle_full_night', loop: true });
    expect(s.spawn.mock.calls.map(([prefab, , scale]) => [prefab, scale])).toEqual([
      ['statue_transition_2', [1, 2, 1]],
      ['statue_transition', [1, 1.5, 1]],
      ['statue_transition_2', [1, 2, 1]],
      ['statue_transition', [1, 1.5, 1]],
    ]);
    s.scheduler.advance(0.2);
    expect(radius(s.ruins)).toBeGreaterThan(2);
    expect(radius(s.ruins)).toBeLessThan(4);
    s.scheduler.advance(1);
    expect(radius(s.ruins)).toBe(4);
    // Back to calm: the suffix goes and the light ends disabled.
    s.phase.set('calm');
    await settle();
    s.scheduler.advance(3);
    expect([clip(s.ruins).name, clip(s.atrium).name]).toEqual(['idle_full', 'idle_full']);
    expect(s.ruins.light.peek()).toBeUndefined();
  } finally {
    s.dispose();
  }
});

it('settles a pending change on sleeping, and wakes into a phase it slept through without effects', async () => {
  const s = setup('calm');
  try {
    s.phase.set('wild');
    await settle();
    s.awake.set(false);
    await settle();
    expect([clip(s.ruins).name, clip(s.atrium).name]).toEqual(['idle_full_night', 'idle_full_night']);
    s.phase.set('dawn');
    await settle();
    s.awake.set(true);
    await settle();
    expect([clip(s.ruins).name, clip(s.atrium).name]).toEqual(['idle_full', 'idle_full']);
    expect(radius(s.ruins)).toBe(2);
    s.scheduler.advance(3);
    expect(s.spawn).not.toHaveBeenCalled();
  } finally {
    s.dispose();
  }
});

it('builds a statue in the wild phase with its night clip, full light and no effects', () => {
  const s = setup('wild');
  try {
    expect([clip(s.ruins).name, clip(s.atrium).name]).toEqual(['idle_full_night', 'idle_full_night']);
    expect(radius(s.ruins)).toBe(4);
    expect(s.spawn).not.toHaveBeenCalled();
  } finally {
    s.dispose();
  }
});
