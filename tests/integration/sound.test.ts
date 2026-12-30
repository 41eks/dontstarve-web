import { prefabManager } from '../fixtures/prefabManagerFixture';
import { PrefabDisplay, PrefabDisplayGroup } from '../../packages/display/src';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { staffLightPrefabs, DWARF_STAR_ID } from '../../packages/prefab/src/stafflight';
import {
  DisposeSounds,
  PlaySound,
  PreloadSounds,
  LoadPrefabSounds,
  PrewarmSounds,
  UpdateSoundListener,
  inverseSquareAttenuation,
  SOUND_MAX_DISTANCE,
} from '../../packages/prefab/src/sound';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { DynamicMusic } from '../../packages/componets/src/dynamicmusic';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { createSignal } from '../../packages/signals/src/signal';
import { SoundPresentationScheduler } from '../../packages/sound/src';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src/spriteState';
import { testItem } from '../fixtures/testInventory';

/** sound.ts event volumes, from the FEV (sound-events.py). */
const STAR_LP = 0.1258925348520279,
  STAR_CREATE = 0.5011872053146362,
  GEMSTAFF = 0.2818382978439331,
  WATERFALL = 0.07762470841407776;

afterEach(() => {
  DisposeSounds();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup() {
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  const sources: {
    buffer: AudioBuffer | null;
    loop: boolean;
    playbackRate: { value: number };
    onended: (() => void) | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const gains: {
    gain: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const context = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    close: vi.fn(async () => {
      context.state = 'closed';
    }),
    decodeAudioData: vi.fn(async (_data: ArrayBuffer) => ({}) as AudioBuffer),
    createGain: vi.fn(() => {
      const gain = {
        gain: {
          value: 1,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
    createBufferSource: vi.fn(() => {
      const source = {
        buffer: null as AudioBuffer | null,
        loop: false,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      sources.push(source);
      return source;
    }),
  };
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        return context;
      }
    },
  );
  const archive = await readFile(new URL('../../public/dst/data/anim/star_hot.zip', import.meta.url));
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('star_hot.zip')) {
      return new Response(archive);
    }
    return new Response(new Uint8Array([0, 1]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { events, sources, gains, context, fetchMock };
}

it('prewarms registered sounds while suspended, waits for decoding and reuses shared layers and variants', async () => {
  const s = await setup();
  let finish!: (buffer: AudioBuffer) => void;
  s.context.decodeAudioData.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  let ready = false;
  const loading = PrewarmSounds('forest', 'wilson').then(() => {
    ready = true;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(s.context.decodeAudioData).toHaveBeenCalled();
  expect(ready).toBe(false);
  expect(s.context.state).toBe('suspended');
  expect(s.context.resume).not.toHaveBeenCalled();
  expect(s.sources).toHaveLength(0);
  finish({} as AudioBuffer);
  await loading;
  const urls = s.fetchMock.mock.calls.map(([url]) => url);
  expect(new Set(urls).size).toBe(urls.length);
  expect(s.context.decodeAudioData).toHaveBeenCalledTimes(urls.length);
  expect(urls).toEqual(
    expect.arrayContaining([
      '/dst/data/sound/common.fsb-149.ogg',
      '/dst/data/sound/common.fsb-153.ogg',
      '/dst/data/sound/common.fsb-158.ogg',
      '/dst/data/sound/common.fsb-284.ogg',
      '/dst/data/sound/sfx.fsb-420.ogg',
      '/dst/data/sound/sfx.fsb-421.ogg',
    ]),
  );
  await PrewarmSounds('forest', 'wilson');
  await PreloadSounds('dontstarve/common/campfire', 'dontstarve/wilson/hit');
  PlaySound('dontstarve/common/campfire');
  PlaySound('dontstarve/wilson/hit');
  expect(s.sources).toHaveLength(4);
  expect(s.sources.every(source => source.start.mock.calls.length === 1)).toBe(true);
  expect(s.fetchMock).toHaveBeenCalledTimes(urls.length);
  expect(s.context.decodeAudioData).toHaveBeenCalledTimes(urls.length);
  s.events.dispatchEvent(new Event('pointerdown'));
  expect(s.context.resume).toHaveBeenCalledOnce();
});

it('prewarms only the shard world’s own sounds, and none whose bank a prefab declares', async () => {
  const s = await setup();
  const fetched = () => s.fetchMock.mock.calls.map(([url]) => String(url));
  await PrewarmSounds('forest', 'wilson');
  // SGmonkey builds its paths from inst.soundtype: monkey.lua's Asset("SOUND", "sound/monkey.fsb") owns them, as
  // dontstarve/creatures/monkey/eat's streams 21-28.
  expect(fetched().filter(url => /\/monkey\.fsb-2[1-8]\.ogg$/.test(url))).toEqual([]);
  // cave.lua alone adds grottowaterfallsoundcontroller.
  expect(fetched()).not.toContain('/dst/data/sound/grotto_sfx.fsb-557.ogg');
  DisposeSounds();
  const caves = await setup();
  await PrewarmSounds('cave', 'wilson');
  expect(caves.fetchMock.mock.calls.map(([url]) => String(url))).toContain('/dst/data/sound/grotto_sfx.fsb-557.ogg');
});

it('prewarms the player character with its dependencies, and leaves what only an item lists to that item', async () => {
  const wilson = await setup();
  await PrewarmSounds('forest', 'wilson');
  const wilsonUrls = wilson.fetchMock.mock.calls.map(([url]) => String(url));
  // wortox.lua's own talk_LP is Wortox's; wortox_reviver alone lists wortox_teleport_reviver_top, whose ttheart_in_f31
  // SGwilson plays.
  expect(wilsonUrls).not.toContain('/dst/data/sound/wortox.fsb-154.ogg');
  // SGwilson's portal_jumpout plays wortox/soul/hop_out from wortox.fsb, which only wortox.lua declares.
  expect(wilsonUrls).not.toContain('/dst/data/sound/wortox.fsb-70.ogg');
  expect(wilsonUrls).not.toContain('/dst/data/sound/meta5.fsb-446.wav');
  // Every character lists shock_fx, which plays dontstarve_DLC001/common/shocked.
  expect(wilsonUrls).toContain('/dst/data/sound/lightninggoat.fsb-46.ogg');
  DisposeSounds();
  const wortox = await setup();
  await PrewarmSounds('forest', 'wortox');
  const wortoxUrls = wortox.fetchMock.mock.calls.map(([url]) => String(url));
  expect(wortoxUrls).toContain('/dst/data/sound/wortox.fsb-154.ogg');
  expect(wortoxUrls).toContain('/dst/data/sound/wortox.fsb-70.ogg');
  expect(wortoxUrls).not.toContain('/dst/data/sound/meta5.fsb-446.wav');
  await LoadPrefabSounds('wortox_reviver');
  expect(wortox.fetchMock.mock.calls.map(([url]) => String(url))).toContain('/dst/data/sound/meta5.fsb-446.wav');
});

it('skips prewarming without Web Audio and can prepare when it becomes available', async () => {
  vi.stubGlobal('AudioContext', undefined);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await PrewarmSounds('forest', 'wilson');
  expect(fetchMock).not.toHaveBeenCalled();
  const s = await setup();
  await PrewarmSounds('forest', 'wilson');
  expect(s.context.decodeAudioData).toHaveBeenCalled();
});

describe('dwarf star source sounds', () => {
  it('mutes at and beyond the cutoff, with a configurable maximum distance', () => {
    const listener = new THREE.Vector3(),
      position = new THREE.Vector3();
    expect(inverseSquareAttenuation(position, listener)).toBe(1);
    expect(inverseSquareAttenuation(position.set(12, 0, 0), listener)).toBe(1);
    expect(inverseSquareAttenuation(position.set(SOUND_MAX_DISTANCE - 1, 0, 0), listener)).toBeGreaterThan(0);
    expect(inverseSquareAttenuation(position.set(SOUND_MAX_DISTANCE, 0, 0), listener)).toBe(0);
    expect(inverseSquareAttenuation(position.set(SOUND_MAX_DISTANCE + 1, 0, 0), listener)).toBe(0);
    expect(inverseSquareAttenuation(position.set(30, 0, 0), listener, 12, 30)).toBe(0);
    position.set(12, 0, 12);
    expect(inverseSquareAttenuation(position, listener)).toBe(0.5);
    expect(position.toArray()).toEqual([12, 0, 12]);
    expect(listener.toArray()).toEqual([0, 0, 0]);
  });

  it('attenuates independent stars as the player moves and releases their gains', async () => {
    const s = await setup();
    const manager = prefabManager(new PrefabDisplayGroup(new THREE.Scene()), '/dst/data/anim', {}, staffLightPrefabs);
    // The star's sounds load with the staff that casts it, so its loop begins when it is spawned.
    await PrewarmSounds('forest', 'wilson');
    await LoadPrefabSounds(DWARF_STAR_ID);
    UpdateSoundListener(new THREE.Vector3());
    const near = await manager.spawn(DWARF_STAR_ID, new THREE.Vector3());
    const far = await manager.spawn(DWARF_STAR_ID, new THREE.Vector3(24, 0, 0));
    // Each star plays staff_star_LP at its FEV event volume, then staff_star_create at 1, whose only layer has its own
    // gain: its volume envelope's value.
    const eventGains = [0, 1, 3, 4];
    const layerGains = [2, 5];
    const starGains = (attenuation: number[]) =>
      expect(eventGains.map(index => s.gains[index].gain.value)).toEqual(
        attenuation.map((value, index) => expect.closeTo(0.7 * [STAR_LP, 1][index % 2] * value)),
      );
    starGains([1, 1, 0.25, 0.25]);
    expect(layerGains.map(index => s.gains[index].gain.value)).toEqual([STAR_CREATE, STAR_CREATE]);
    expect(s.sources.map(source => source.connect.mock.calls[0][0])).toEqual([0, 2, 3, 5].map(index => s.gains[index]));
    UpdateSoundListener(new THREE.Vector3(48, 0, 0));
    starGains([1 / 16, 1 / 16, 0.25, 0.25]);
    far.setPosition(48, far.position.y, far.position.z);
    UpdateSoundListener(new THREE.Vector3(48, 0, 0));
    starGains([1 / 16, 1 / 16, 1, 1]);
    UpdateSoundListener(new THREE.Vector3(144, 0, 0));
    starGains([0, 0, 0, 0]);
    expect(s.sources.every(source => source.stop.mock.calls.length === 0)).toBe(true);
    UpdateSoundListener(new THREE.Vector3(48, 0, 0));
    starGains([1 / 16, 1 / 16, 1, 1]);
    expect(near.position.x).toBe(0);
    // Player-local sounds bypass distance attenuation; SetVolume scales only their own gain.
    await PreloadSounds('dontstarve/wilson/use_gemstaff');
    const local = PlaySound('dontstarve/wilson/use_gemstaff');
    expect(s.sources[4].connect).toHaveBeenCalledWith(s.gains[6]);
    expect(s.gains[6].connect).toHaveBeenCalledWith(s.context.destination);
    expect(s.gains[6].gain.value).toBeCloseTo(0.7 * GEMSTAFF);
    local.setVolume(0.5);
    UpdateSoundListener(new THREE.Vector3(144, 0, 0));
    expect(s.gains[6].gain.value).toBeCloseTo(0.35 * GEMSTAFF);
    expect(local.isPlaying()).toBe(true);
    local.stop();
    expect(local.isPlaying()).toBe(false);
    UpdateSoundListener(new THREE.Vector3(48, 0, 0));
    s.sources[0].onended!();
    manager.dispose();
    // Removal stops the loops; each staff_star_create is an unnamed one-shot, released when it ends.
    expect(s.gains[1].disconnect).not.toHaveBeenCalled();
    expect(s.gains[4].disconnect).not.toHaveBeenCalled();
    s.sources[1].onended!();
    s.sources[3].onended!();
    expect(s.gains.every(gain => gain.disconnect.mock.calls.length === 1)).toBe(true);
    UpdateSoundListener(new THREE.Vector3());
    starGains([1 / 16, 1 / 16, 1, 1]);
    expect(s.gains[6].gain.value).toBeCloseTo(0.35 * GEMSTAFF);
  });

  it('preloads all polar light layers and stops each independent summon together', async () => {
    const s = await setup();
    await PreloadSounds('dontstarve/common/staff_coldlight_LP', 'dontstarve/common/staffteleport');
    expect(s.fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/dst/data/sound/sfx.fsb-797.ogg',
      '/dst/data/sound/sfx.fsb-798.ogg',
      '/dst/data/sound/common.fsb-158.ogg',
      '/dst/data/sound/common.fsb-284.ogg',
    ]);
    const first = PlaySound('dontstarve/common/staff_coldlight_LP');
    const second = PlaySound('dontstarve/common/staff_coldlight_LP');
    expect(s.sources.map(source => source.loop)).toEqual(Array(6).fill(true));
    expect(s.sources[0].buffer).toBe(s.sources[3].buffer);
    first.stop();
    first.stop();
    expect(
      s.sources
        .slice(0, 3)
        .every(source => source.stop.mock.calls.length === 1 && source.disconnect.mock.calls.length === 1),
    ).toBe(true);
    expect(s.sources.slice(3).every(source => source.stop.mock.calls.length === 0)).toBe(true);
    second.stop();
    expect(s.sources.every(source => source.disconnect.mock.calls.length === 1)).toBe(true);
  });

  it('preloads moonstaff placement and plays wood with one source-defined rock variant', async () => {
    const s = await setup();
    const event = 'dontstarve/common/together/moonbase/moonstaff_place';
    await PreloadSounds(event);
    expect(s.fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/dst/data/sound/common.fsb-233.ogg',
      ...[881, 883, 885, 886, 887, 888, 889, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 882].map(
        stream => `/dst/data/sound/sfx.fsb-${stream}.ogg`,
      ),
    ]);
    const first = PlaySound(event);
    const second = PlaySound(event);
    expect(s.sources.map(source => source.loop)).toEqual([false, false, false, false]);
    expect(s.sources.every(source => source.start.mock.calls.length === 1)).toBe(true);
    expect(s.sources[0].buffer).toBe(s.sources[2].buffer);
    first.stop();
    expect(s.sources.slice(0, 2).every(source => source.disconnect.mock.calls.length === 1)).toBe(true);
    expect(s.sources.slice(2).every(source => source.stop.mock.calls.length === 0)).toBe(true);
    second.stop();
  });

  it('varies the pan flute notes without immediate repeats and fades them over 400 ms on stop', async () => {
    const s = await setup();
    const event = 'dontstarve/wilson/flute_LP';
    const streams = new Map<AudioBuffer, number>();
    s.fetchMock.mockImplementation(async url => {
      const stream = Number(/wilson\.fsb-(9[4-9]|100)\.ogg$/.exec(url)?.[1] ?? 0);
      return new Response(Uint8Array.of(stream));
    });
    s.context.decodeAudioData.mockImplementation(async data => {
      const buffer = {} as AudioBuffer;
      streams.set(buffer, new Uint8Array(data)[0]);
      return buffer;
    });
    await PreloadSounds(event, 'dontstarve/wilson/dig');
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    vi.useFakeTimers();
    try {
      s.context.state = 'running';
      s.context.currentTime = 12;
      const flute = PlaySound(event);
      const gain = s.gains.at(-1)!;
      expect(s.sources).toHaveLength(1);
      expect(flute.isPlaying()).toBe(true);
      vi.advanceTimersByTime(339);
      expect(s.sources).toHaveLength(1);
      vi.advanceTimersByTime(61);
      expect(s.sources).toHaveLength(2);
      // SGwilson stops the event 55 frames after it starts. The real samples all ring past that point.
      vi.advanceTimersByTime(1434);
      expect(s.sources.map(source => streams.get(source.buffer!))).toEqual([100, 99, 100, 99, 100]);
      const ringing = [...s.sources];
      flute.stop();
      expect(flute.isPlaying()).toBe(false);
      // FMOD stops the event over its 400 ms fade-out, so the ringing notes die away instead of being cut.
      expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 12.4);
      expect(ringing.every(source => source.stop.mock.calls[0]?.[0] === 12.4)).toBe(true);
      vi.advanceTimersByTime(2000);
      expect(s.sources).toHaveLength(5);
      for (const source of ringing) {
        source.onended!();
      }
      expect(gain.disconnect).toHaveBeenCalledOnce();

      random.mockReturnValue(0);
      const replay = PlaySound(event);
      expect(streams.get(s.sources.at(-1)!.buffer!)).toBe(94);
      replay.stop();
    } finally {
      vi.useRealTimers();
    }

    const dig = PlaySound('dontstarve/wilson/dig');
    const digSource = s.sources.at(-1)!;
    dig.stop();
    expect(digSource.stop).toHaveBeenCalledWith();
    expect(digSource.disconnect).toHaveBeenCalledOnce();
    expect(s.gains.at(-1)!.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it('spawns each layer of a spawning event on its own and waits at its maximum for a sound to end', async () => {
    const s = await setup();
    const event = 'grotto/creatures/light_bug/fly_LP';
    await PreloadSounds(event);
    vi.useFakeTimers();
    try {
      // Both layers' sounddefs spawn every 1 ms, one sound at a time: a chain of variants, not one looped sample.
      const fly = PlaySound(event);
      expect(s.sources.map(source => source.loop)).toEqual([false, false]);
      vi.advanceTimersByTime(50);
      expect(s.sources).toHaveLength(2);
      s.sources[1].onended!();
      vi.advanceTimersByTime(1);
      expect(s.sources).toHaveLength(3);
      expect(s.sources[2].buffer).not.toBeNull();
      expect(fly.isPlaying()).toBe(true);
      fly.stop();
      s.sources[0].onended?.();
      vi.advanceTimersByTime(50);
      expect(s.sources).toHaveLength(3);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not reject preloading on audio failure and retries the failed event', async () => {
    const s = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    s.context.decodeAudioData.mockRejectedValueOnce(new Error('decode failed'));
    await PreloadSounds('dontstarve/common/staff_star_create');
    expect(s.sources).toHaveLength(0);
    expect(warn).toHaveBeenCalledOnce();
    await PreloadSounds('dontstarve/common/staff_star_create');
    const sound = PlaySound('dontstarve/common/staff_star_create');
    expect(s.context.decodeAudioData).toHaveBeenCalledTimes(2);
    expect(s.sources.map(source => source.loop)).toEqual([false]);
    sound.stop();
    sound.stop();
    expect(s.sources[0].stop).toHaveBeenCalledOnce();
  });

  it('mixes independent beam layers and extends the player music until ten seconds after its last trigger', async () => {
    const s = await setup();
    await PreloadSounds(
      'dontstarve/common/together/moonbase/beam',
      'dontstarve/music/music_epicfight_moonbase',
      'dontstarve/music/music_epicfight_moonbase_b',
    );
    const beam = PlaySound('dontstarve/common/together/moonbase/beam');
    expect(s.sources.map(source => source.loop)).toEqual([true, true]);
    expect(s.gains[2].gain.value).toBeCloseTo(0.63589698);
    beam.setParameter?.('intensity', 0.6);
    expect(s.gains[2].gain.value).toBeGreaterThan(0.702564);
    beam.setParameter?.('intensity', 0.9);
    expect(s.gains[2].gain.value).toBe(1);
    beam.stop();
    expect(s.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
    const music = new DynamicMusic(new SoundEmitter(), undefined);
    music.TriggerMoonbase(1);
    const deadline = music.timer.value;
    scheduler.advance(5);
    music.TriggerMoonbase(1);
    expect(music.timer.value).not.toEqual(deadline);
    expect(s.sources).toHaveLength(3);
    music.TriggerMoonbase(2);
    expect(s.sources[2].stop).toHaveBeenCalledOnce();
    scheduler.advance(9.99);
    expect(s.sources[3].stop).not.toHaveBeenCalled();
    scheduler.advance(0.01);
    expect(s.sources[3].stop).toHaveBeenCalledOnce();
    expect(music.timer.value.status).toBe('expired');
    music.dispose();
  });

  it('does not start or retain sounds if disposed during loading', async () => {
    const s = await setup();
    let finish!: (buffer: AudioBuffer) => void;
    // A pending PlaySound must remain cancelled even if its decode completes later.
    const pending = new Promise<AudioBuffer>(resolve => {
      finish = resolve;
    });
    s.context.decodeAudioData.mockReturnValue(pending);
    const loading = PreloadSounds('dontstarve/common/staff_star_create');
    const sound = PlaySound('dontstarve/common/staff_star_create');
    DisposeSounds();
    finish({} as AudioBuffer);
    await loading;
    sound.stop();
    expect(s.sources).toHaveLength(0);
    expect(s.context.close).toHaveBeenCalledOnce();
    s.events.dispatchEvent(new Event('pointerdown'));
    expect(s.context.resume).not.toHaveBeenCalled();
  });
});

it('selects registered waterfall sounds by player position and releases them on removal', async () => {
  const s = await setup();
  await PreloadSounds('grotto/common/waterfall_LP');
  const playerPosition = createSignal<readonly THREE.Vector3[]>([new THREE.Vector3()]);
  const presentation = new SoundPresentationScheduler(playerPosition);
  try {
    const removePool = presentation.registerWaterfallPool(new THREE.Vector3(), 2, false);
    scheduler.advance(5 / 30);
    expect(s.sources).toHaveLength(2);
    expect(s.sources.every(source => source.loop)).toBe(true);
    expect(s.gains[0].gain.value).toBeCloseTo(0.8 * 0.7 * WATERFALL);

    playerPosition.set([new THREE.Vector3(1000, 0, 0)]);
    expect(s.gains[0].gain.value).toBe(0);
    scheduler.advance(5 / 30);
    expect(s.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);

    playerPosition.set([new THREE.Vector3()]);
    scheduler.advance(5 / 30);
    expect(s.sources).toHaveLength(4);
    removePool();
    expect(s.sources.slice(2).every(source => source.stop.mock.calls.length === 1)).toBe(true);
    scheduler.advance(5 / 30);
    expect(s.sources).toHaveLength(4);
  } finally {
    presentation.dispose();
  }
});

it('keeps three waterfall emitters and moves one through a volume fade as the nearest pools change', async () => {
  const s = await setup();
  await PreloadSounds('grotto/common/waterfall_LP');
  const playerPosition = createSignal<readonly THREE.Vector3[]>([new THREE.Vector3()]);
  const presentation = new SoundPresentationScheduler(playerPosition);
  try {
    for (const x of [0, 10, 20, 30]) {
      presentation.registerWaterfallPool(new THREE.Vector3(x, 0, 0), 2, false);
    }
    scheduler.advance(5 / 30);
    expect(s.sources).toHaveLength(6);
    playerPosition.set([new THREE.Vector3(30, 0, 0)]);
    scheduler.advance(5 / 30);
    scheduler.advance(0.4);
    expect(s.sources).toHaveLength(6);
    expect(s.sources.every(source => source.stop.mock.calls.length === 0)).toBe(true);
    expect(s.gains[2].gain.value).toBeCloseTo(0.8 * 0.7 * WATERFALL);
  } finally {
    presentation.dispose();
  }
});

it('mole sleep plays its lowered sample and keeps spawning until killed, as sniff does', async () => {
  const s = await setup();
  await PreloadSounds('dontstarve_DLC001/creatures/mole/sniff', 'dontstarve_DLC001/creatures/mole/sleep');
  const sniff = PlaySound('dontstarve_DLC001/creatures/mole/sniff');
  const sleep = PlaySound('dontstarve_DLC001/creatures/mole/sleep');
  expect(s.sources.map(source => source.loop)).toEqual([false, false]);
  expect(s.sources[0].playbackRate.value).toBe(1);
  expect(s.sources[1].playbackRate.value).toBeCloseTo(2 ** -0.25);
  expect(s.gains[1].gain.value).toBeCloseTo(0.07079457491636276 * 0.7);
  sniff.stop();
  expect(s.sources[0].stop).toHaveBeenCalledTimes(1);
  expect(s.sources[1].stop).not.toHaveBeenCalled();
  // Sounddef spawn time 700-720 ms: a finished sample does not end the event; SGmole's KillSound at frame 42 does.
  s.sources[1].onended!();
  expect(sleep.isPlaying()).toBe(true);
  sleep.stop();
  expect(sleep.isPlaying()).toBe(false);
});

describe('SoundEmitter', () => {
  const LOOP = 'dontstarve/common/staff_coldlight_LP',
    SHOT = 'dontstarve/wilson/hit';
  async function emitterSetup() {
    const s = await setup();
    await PreloadSounds(LOOP, SHOT, 'dontstarve/common/together/boat/damage');
    const inst = new PrefabInstance('test', new SpriteState({ name: 'idle' }));
    return { s, inst, emitter: inst.AddSoundEmitter() };
  }

  it('is added once and keeps one sound per name', async () => {
    const { s, inst, emitter } = await emitterSetup();
    expect(inst.AddSoundEmitter()).toBe(emitter);
    expect(emitter.PlayingSound('loop')).toBe(false);
    emitter.PlaySound(LOOP, 'loop');
    expect(emitter.PlayingSound('loop')).toBe(true);
    const layers = s.sources.length,
      first = s.sources[0];
    emitter.PlaySound(LOOP, 'loop');
    expect(first.stop).toHaveBeenCalledOnce();
    expect(s.sources).toHaveLength(layers * 2);
    expect(s.sources[layers].stop).not.toHaveBeenCalled();
    emitter.KillSound('loop');
    expect(s.sources[layers].stop).toHaveBeenCalledOnce();
    expect(emitter.PlayingSound('loop')).toBe(false);
    emitter.KillSound('never played');
    inst.remove();
  });

  it('applies volume to a slot, follows the transform and scales later sounds by the override', async () => {
    const { s, inst, emitter } = await emitterSetup();
    UpdateSoundListener(new THREE.Vector3());
    emitter.PlaySound(LOOP, 'loop', 0.5);
    const gain = s.gains.at(-1)!,
      half = gain.gain.value;
    emitter.SetVolume('loop', 1);
    expect(gain.gain.value).toBeCloseTo(half * 2);
    inst.transform.setPosition(SOUND_MAX_DISTANCE + 1, 0, 0);
    UpdateSoundListener(new THREE.Vector3());
    expect(gain.gain.value).toBe(0);
    inst.transform.setPosition(0, 0, 0);
    emitter.OverrideVolumeMultiplier(0.5);
    emitter.PlaySound(LOOP, 'quiet');
    expect(s.gains.at(-1)!.gain.value).toBeCloseTo(half);
    inst.remove();
  });

  it('keeps an already playing sound at a follower when its parent and symbol change', async () => {
    const { s, inst, emitter } = await emitterSetup();
    UpdateSoundListener(new THREE.Vector3());
    emitter.PlaySound(LOOP, 'loop');
    const gain = s.gains.at(-1)!;
    expect(gain.gain.value).toBeGreaterThan(0);
    const target = new PrefabInstance('target', new SpriteState({ name: '', none: true }));
    const display = new PrefabDisplay({
      root: target.transform.model,
      name: target.prefab,
      art: { empty: true },
      sprite: target.sprite,
    });
    let offset = SOUND_MAX_DISTANCE + 1;
    display.getSymbolPosition = (_symbol, _x, _y, point) => {
      point.set(offset, 0, 0);
      return true;
    };
    inst.sprite.clearAnimation();
    inst.Hide();
    target.AddChild(inst);
    inst.AddFollower().FollowSymbol(target, 'light');
    await Promise.resolve();
    expect(gain.gain.value).toBe(0);
    offset = 0;
    display.update(0);
    expect(gain.gain.value).toBeGreaterThan(0);
    inst.remove();
    display.dispose();
    target.remove();
  });

  it('an emitter at the listener ignores distance, as the player does while the published listener lags behind it', async () => {
    const s = await setup();
    await PreloadSounds(SHOT);
    const inst = new PrefabInstance('wilson', new SpriteState({ name: 'idle' })),
      emitter = inst.AddSoundEmitter({ atListener: true });
    UpdateSoundListener(new THREE.Vector3());
    inst.transform.setPosition(SOUND_MAX_DISTANCE * 2, 0, 0);
    emitter.PlaySound(SHOT);
    expect(s.gains.at(-1)!.gain.value).toBeGreaterThan(0);
    inst.remove();
  });

  it('passes parameters to the sound, by slot or as PlaySoundWithParams', async () => {
    const { s, inst, emitter } = await emitterSetup();
    emitter.PlaySoundWithParams('dontstarve/common/together/boat/damage', { intensity: 0.8 });
    const atEight = s.gains.map(gain => gain.gain.value);
    emitter.PlaySound('dontstarve/common/together/boat/damage', 'named');
    const named = s.gains.slice(atEight.length).map(gain => gain.gain.value);
    emitter.SetParameter('named', 'intensity', 0.8);
    expect(s.gains.slice(atEight.length).map(gain => gain.gain.value)).toEqual(atEight);
    expect(named).not.toEqual(atEight);
    inst.remove();
  });

  it('on removal stops named and looping sounds and lets an unnamed one-shot finish', async () => {
    const { s, inst, emitter } = await emitterSetup();
    emitter.PlaySound(LOOP, 'loop');
    const named = s.sources.at(-1)!;
    emitter.PlaySound(LOOP);
    const unnamedLoop = s.sources.at(-1)!;
    emitter.PlaySound(SHOT);
    const shot = s.sources.at(-1)!;
    inst.remove();
    expect(named.stop).toHaveBeenCalledOnce();
    expect(unnamedLoop.stop).toHaveBeenCalledOnce();
    expect(shot.stop).not.toHaveBeenCalled();
  });

  it('plays a held item sounds at its holder, following it, and at its own position once dropped', async () => {
    const { s } = await emitterSetup();
    const item = testItem({ itemId: 'wateringcan', count: 1 });
    const emitter = item.AddSoundEmitter();
    const far = SOUND_MAX_DISTANCE + 1;
    const holder = new THREE.Vector3();
    item.transform.setPosition(far, 0, 0);
    UpdateSoundListener(new THREE.Vector3());
    // owner:AddChild: the held inst sounds where its holder stands, not where it was picked up.
    item.components.inventoryitem.BindHolder({
      hasTag: () => false,
      getPosition: () => holder,
      PushEvent() {},
      AddChild() {},
      RemoveChild() {},
    });
    emitter.PlaySound(LOOP, 'held');
    const held = s.gains.at(-1)!;
    expect(held.gain.value).toBeGreaterThan(0);
    holder.set(far, 0, 0);
    UpdateSoundListener(new THREE.Vector3());
    expect(held.gain.value).toBe(0);
    item.components.inventoryitem.OnRemoved();
    item.transform.setPosition(far, 0, 0);
    emitter.PlaySound(LOOP, 'dropped');
    expect(s.gains.at(-1)!.gain.value).toBe(0);
    item.remove();
  });

  it('KillAllSounds stops everything, one-shots included', async () => {
    const { s, inst, emitter } = await emitterSetup();
    emitter.PlaySound(LOOP, 'loop');
    emitter.PlaySound(SHOT);
    emitter.KillAllSounds();
    for (const source of s.sources) {
      expect(source.stop).toHaveBeenCalledOnce();
    }
    expect(emitter.PlayingSound('loop')).toBe(false);
    inst.remove();
  });
});

describe('prefab sound loading', () => {
  const spiderScream = (url: string) => /\/sound\/spider\.fsb-(9[4-9]|100)\.ogg$/.test(url);

  it('plays nothing of an event whose prefab has not loaded, and loads a prefab with its dependencies once', async () => {
    const s = await setup();
    const handle = PlaySound('dontstarve/creatures/spider/scream');
    expect(s.sources).toHaveLength(0);
    expect(handle.isPlaying()).toBe(false);
    expect(s.fetchMock).not.toHaveBeenCalled();

    await LoadPrefabSounds('spider');
    const urls = s.fetchMock.mock.calls.map(([url]) => url);
    expect(urls.filter(spiderScream)).toHaveLength(7);
    await LoadPrefabSounds('spider');
    expect(s.fetchMock).toHaveBeenCalledTimes(urls.length);
    // spiderden's `prefabs` dependencies name spider: its den loads its own sounds and fetches the spider's no more.
    await LoadPrefabSounds('spiderden');
    const den = s.fetchMock.mock.calls.slice(urls.length).map(([url]) => url);
    expect(den.length).toBeGreaterThan(0);
    expect(den.some(spiderScream)).toBe(false);

    PlaySound('dontstarve/creatures/spider/scream');
    expect(s.sources).toHaveLength(1);
    expect(s.sources[0].start).toHaveBeenCalledOnce();
  });

  it('prewarms only the global events', async () => {
    const s = await setup();
    await PrewarmSounds('forest', 'wilson');
    expect(s.fetchMock.mock.calls.some(([url]) => spiderScream(url))).toBe(false);
  });

  it("asks for a prefab's sounds when the first of its entities wakes", async () => {
    const s = await setup();
    const manager = prefabManager(
      new PrefabDisplayGroup(new THREE.Scene()),
      undefined,
      { loadSounds: (prefab: string) => void LoadPrefabSounds(prefab) },
      () => ({}),
    );
    const asleep = new PrefabInstance('spider', new SpriteState({ name: 'idle' }));
    asleep.setActive(false);
    manager.track(asleep);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.fetchMock).not.toHaveBeenCalled();

    asleep.setActive(true);
    await PreloadSounds('dontstarve/creatures/spider/scream');
    const fetched = s.fetchMock.mock.calls.length;
    expect(s.fetchMock.mock.calls.filter(([url]) => spiderScream(url))).toHaveLength(7);

    const awake = new PrefabInstance('spider', new SpriteState({ name: 'idle' }));
    awake.setActive(true);
    manager.track(awake);
    asleep.setActive(false);
    asleep.setActive(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.fetchMock).toHaveBeenCalledTimes(fetched);
    manager.dispose();
  });

  it('asks for a held item’s sounds, with its fx, once its holder is active', async () => {
    const s = await setup();
    const manager = prefabManager(
      new PrefabDisplayGroup(new THREE.Scene()),
      undefined,
      { loadSounds: (prefab: string) => void LoadPrefabSounds(prefab) },
      () => ({}),
    );
    const holder = new PrefabInstance('wilson', new SpriteState({ name: 'idle' }));
    holder.setActive(false);
    manager.track(holder);
    const book = testItem({ itemId: 'book_rain', count: 1 });
    book.setActive(false);
    manager.track(book);
    book.components.inventoryitem.BindHolder(holder);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.fetchMock).not.toHaveBeenCalled();

    holder.setActive(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    // books.lua names fx_book_rain among book_rain's prefabs.
    expect(s.fetchMock.mock.calls.map(([url]) => url)).toEqual(
      expect.arrayContaining([
        '/dst/data/sound/wickerbottom_rework.fsb-10.ogg',
        '/dst/data/sound/wickerbottom_rework.fsb-11.ogg',
      ]),
    );
    manager.dispose();
  });
});

it('splits every sound event between the global group and the prefabs that own it', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('../../packages/prefab/src/prefabSounds.json', import.meta.url), 'utf8'),
  ) as { global: string[]; prefabs: Record<string, string[]> };
  const source = await readFile(new URL('../../packages/prefab/src/sound.ts', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('const sounds = {'), source.indexOf('} as const;'));
  const events = [...body.matchAll(/^ {2}'([^']+)': /gm)].map(match => match[1]);
  const owned = new Set(Object.values(manifest.prefabs).flat());
  expect(new Set([...manifest.global, ...owned])).toEqual(new Set(events));
  expect(manifest.global.filter(event => owned.has(event))).toEqual([]);
});
