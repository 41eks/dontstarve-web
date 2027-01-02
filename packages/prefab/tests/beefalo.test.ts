import { bindWorldContent } from '@dontstarve-web/signals';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { herdPrefabs, type HerdInstance } from '../src/herds';
import { findActionEntity } from '../src/actionEntity';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEEFALO_ART,
  BEEFALO_BEHAVIOR,
  BEEFALO_HEALTH,
  BEEFALO_BUILD,
  BEEFALO_SHAVED_BUILD,
  beefaloPrefabs,
  BeefaloInstance,
  type BeefaloWorld,
} from '../src/beefalo';
import { createSignal, type WorldPhase, type WorldContentEnvironment, scheduler } from '@dontstarve-web/signals';
import { Update } from '../../prefab/src/update';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { ArchiveSpriteAssets, createArchiveSprite } from '../../animation/src/archiveSprite';
import { smallHash } from '../../animation/src/animationAssets';
import { COLLISION } from '../../componets/src/physicsState';
import { BEEFALO_CONFIG } from '../src/generated/beefalo.schema';
import { addComponent } from '../src/components';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { PrefabDisplayGroup, SpriteState } from '../../display/src';
import { updateSceneMatrices } from '../../animation/src/matrixUpdates';
import { TransformRoot } from '../../animation/src/transformRoot';
import type { EntitySaveRecord } from '../src/saveRecord';
import { cursorSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { activeItemUse } from '../../../tests/fixtures/inventoryUseFixture';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

const DAY = 480;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function serveAssets() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const file = await readFile(new URL(`../../../public/dst/data/anim/${url.split('/').at(-1)}`, import.meta.url));
      return new Response(file);
    }),
  );
}

/** beefalo as the application wires it: its world services, the shared PrefabEntityManager and the frame's component updates. */
function beefaloWorld({
  random = (): number => 0,
  physics = new PhysicsWorld(),
}: { random?: () => number; physics?: CANNON.World } = {}) {
  serveAssets();
  let poop: PrefabInstance[] = [];
  const clock = createSignal<{ phase: WorldPhase }>({ phase: 'day' }),
    cycle = createSignal<WorldPhase>('day');
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(),
    playerpositions: createSignal<THREE.Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  bindWorldContent(sources);
  const world: BeefaloWorld = {
    clock,
    random,
    secondsUntilNextDay: now => DAY - (now % DAY),
    spawnPrize: vi.fn(),
    spawnPoop: vi.fn(),
  };
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(
    displays,
    '/dst/data/anim',
    { physics },
    { ...beefaloPrefabs(world), ...herdPrefabs({ ...world, random }) },
  );
  const spawn = (position = new THREE.Vector3()) => prefabs.spawnAs(BeefaloInstance, 'beefalo', position);
  const restore = (record: EntitySaveRecord) => prefabs.restore('beefalo', record) as BeefaloInstance;
  return {
    world,
    prefabs,
    physics,
    spawn,
    restore,
    /** A player the manager tracks, as the scene tracks its player instance for TheSim. */
    addPlayer: (position: THREE.Vector3) => {
      const player = new PrefabInstance('wilson', new SpriteState({ name: 'idle_loop', billboard: true }));
      player.addTag('player');
      player.setPosition(position.x, position.y, position.z);
      prefabs.track(player);
      return player;
    },
    /** The manure on the ground, in place of what lay there. */
    setPoop: (...positions: THREE.Vector3[]) => {
      poop.forEach(inst => inst.remove());
      poop = positions.map(({ x, y, z }) => {
        const inst = new PrefabInstance('poop', new SpriteState({ name: 'idle', billboard: true }));
        inst.setPosition(x, y, z);
        prefabs.track(inst);
        return inst;
      });
    },
    setNight: (value: boolean) => {
      const phase = value ? 'night' : 'day';
      clock.set({ phase });
      cycle.set(phase);
    },
    dispose: () => {
      prefabs.dispose();
      displays.dispose();
    },
  };
}

function setup(random: () => number = () => 0) {
  const scene = beefaloWorld({ random });
  const inst = scene.spawn();
  const body = inst.physicsBody!,
    animstate = inst.animstate;
  return {
    ...scene,
    inst,
    body,
    playAnimation: vi.spyOn(animstate, 'PlayAnimation'),
    pushAnimation: vi.spyOn(animstate, 'PushAnimation'),
    clip: () => animstate.animation.value.name,
    /** AnimState:SetBuild as the entity declares it to its display. */
    build: () => {
      const build = inst.sprite.sprite.value.appearance.get('archive-build');
      return build?.kind === 'archive-build' ? build.archive : undefined;
    },
    record: () => scene.prefabs.exportRecords().find(({ record }) => record.id === inst.entityId)!.record,
    /** Advance game time to the next day boundary, running every task due on the way. */
    endDay: () => {
      scheduler.advance(scene.world.secondsUntilNextDay(scheduler.now));
    },
    /** Game time reaches the end of the current clip. */
    complete: () => {
      const timer = animstate.timer.value;
      if (timer.status === 'scheduled') {
        scheduler.advanceTo(timer.endTime);
      }
    },
    /** The frame: game time, the physics step moving the body, then the beefalo's component update. */
    tick: (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 10); i++) {
        scheduler.advance(0.1);
        scene.physics.step(0.1);
        Update(0.1);
      }
    },
  };
}

describe('wild beefalo behavior', () => {
  it('times graze_empty from entry and begins the next idle timeout during the post animation', () => {
    const s = setup();
    s.inst.StopBrain();
    scheduler.advanceTo(0.9);
    expect(s.inst.state).toBe('idle');
    scheduler.advanceTo(1);
    expect(s.inst.state).toBe('graze_empty');
    expect(s.playAnimation).toHaveBeenLastCalledWith('graze2_pre', false);
    expect(s.pushAnimation).toHaveBeenLastCalledWith('graze2_loop', false);
    // No animation completion yet: the timeout must still run during the pre animation.
    scheduler.advanceTo(1.9);
    expect(s.inst.state).toBe('graze_empty');
    scheduler.advanceTo(2);
    expect(s.inst.state).toBe('idle');
    expect(s.clip()).toBe('graze2_pst');
    expect(s.pushAnimation).toHaveBeenLastCalledWith('idle_loop', true);
    s.complete();
    expect(s.clip()).toBe('idle_loop');
    s.dispose();
  });

  it('matches the Lua graph’s grazes, walk, sleep and alert clip order on the game clock', async () => {
    type Operation = { kind: string; name: string; target: string; tick: number; args: unknown[] };
    const snapshot: {
      recordings: { scenario: { name: string; replay?: { random: number } }; replay?: { operations: Operation[] } }[];
    } = JSON.parse(await readFile(new URL('../../../tools/profile/snapshots/beefalo.json', import.meta.url), 'utf8'));
    const recording = snapshot.recordings.find(({ scenario }) => scenario.name === 'stategraph')!;
    const operations = recording.replay!.operations;
    const s = setup(() => recording.scenario.replay!.random);
    const states: string[] = [];
    const clips: { operation: string; args: unknown[] }[] = [];
    try {
      s.inst.StopBrain();
      s.inst.sg.onNewState(({ name }) => states.push(name));
      for (const operation of ['PlayAnimation', 'PushAnimation'] as const) {
        const original = s.inst.AnimState[operation].bind(s.inst.AnimState);
        vi.spyOn(s.inst.AnimState, operation).mockImplementation((clip, loop = false) => {
          clips.push({ operation, args: [clip, loop] });
          original(clip, loop);
        });
      }
      const playSound = vi.spyOn(s.inst.SoundEmitter, 'PlaySound');
      const locomotor = s.inst.components.locomotor;
      const sleeper = s.inst.components.sleeper;
      const luaWalk = operations.find(operation => operation.kind === 'transition' && operation.name === 'walk_start')!;
      scheduler.advance(luaWalk.tick * FRAMES);
      locomotor.WalkInDirection(0);
      scheduler.advance(FRAMES);
      s.complete();
      scheduler.advance(41 * FRAMES);
      locomotor.Stop();
      scheduler.advance(FRAMES);
      s.complete();
      sleeper.GoToSleep();
      scheduler.advance(FRAMES);
      s.complete();
      scheduler.advance(46 * FRAMES);
      sleeper.WakeUp();
      scheduler.advance(FRAMES);
      s.complete();
      s.inst.sg.goToState('alert');

      const luaStates = operations.filter(({ kind }) => kind === 'transition').map(({ name }) => name);
      // GoToState pushes newstate after onenter, so alert's comes after the state its onenter goes to.
      expect(states).toEqual([...luaStates.slice(2, -2), 'actual_alert', 'alert']);
      expect(clips).toEqual(
        operations
          .filter(({ target, name }) => target === 'AnimState' && /^(Play|Push)Animation$/.test(name))
          .slice(1)
          .map(({ name, args: [clip, loop] }) => ({ operation: name, args: [clip, loop ?? false] })),
      );
      expect(playSound.mock.calls).toEqual(
        operations
          .filter(({ target, name }) => target === 'SoundEmitter' && name === 'PlaySound')
          .map(({ args }) => args),
      );
    } finally {
      s.dispose();
    }
  });

  it('switches gait on locomote and finishes running with the untargeted post clip', () => {
    const s = setup();
    try {
      s.inst.StopBrain();
      const locomotor = s.inst.components.locomotor;
      locomotor.WalkInDirection(0);
      scheduler.advance(FRAMES);
      expect(s.inst.state).toBe('walk_start');
      locomotor.RunInDirection(0);
      scheduler.advance(FRAMES);
      expect(s.inst.state).toBe('run_start');
      expect(s.clip()).toBe('run2_pre');
      s.complete();
      expect(s.inst.state).toBe('run');
      expect(s.clip()).toBe('run2_loop');
      locomotor.WalkInDirection(0);
      scheduler.advance(FRAMES);
      expect(s.inst.state).toBe('walk_start');
      locomotor.RunInDirection(0);
      scheduler.advance(FRAMES);
      locomotor.Stop();
      scheduler.advance(FRAMES);
      expect(s.inst.state).toBe('run_stop');
      expect(s.clip()).toBe('run2_pst');
      s.complete();
      expect(s.inst.state).toBe('idle');
    } finally {
      s.dispose();
    }
  });

  it('cancels grazing on sleep and does not replay a cancelled pre animation after returning to the same state', () => {
    const s = setup();
    s.inst.StopBrain();
    scheduler.advanceTo(1);
    s.inst.components.sleeper.GoToSleep();
    scheduler.advance(FRAMES);
    expect(s.inst.state).toBe('sleep');
    // `nowake` keeps sleep_pre playing until animover, even if waking occurs during it.
    s.inst.components.sleeper.WakeUp();
    s.inst.StopBrain();
    scheduler.advance(FRAMES);
    expect(s.inst.state).toBe('sleep');
    s.complete();
    expect(s.inst.state).toBe('wake');
    s.complete();
    scheduler.advance(1);
    expect(s.inst.state).toBe('graze_empty');
    expect(s.clip()).toBe('graze2_pre');
    const calls = s.playAnimation.mock.calls.length;
    s.inst.remove();
    scheduler.advance(100);
    expect(s.playAnimation).toHaveBeenCalledTimes(calls);
    s.dispose();
  });

  it('uses FaceEntity alert states and keeps the target until the source keep distance is exceeded', () => {
    const s = setup();
    const playSound = vi.spyOn(s.inst.SoundEmitter, 'PlaySound');
    const player = s.addPlayer(new THREE.Vector3(10, 0, 0));
    s.tick(1);
    expect(s.inst.state).toBe('actual_alert');
    expect(s.inst.sg.hasStateTag('idle')).toBe(true);
    expect(s.inst.sg.hasStateTag('alert')).toBe(true);
    // alert_pre is three frames long, so game time has already reached the queued alert_idle.
    expect(s.playAnimation).toHaveBeenCalledWith('alert_pre', false);
    expect(s.clip()).toBe('alert_idle');
    player.setPosition(15, 0, 0);
    s.tick(3);
    expect(s.inst.state).toBe('actual_alert');
    expect(s.body.velocity.x).toBe(0);
    expect(playSound).toHaveBeenCalledExactlyOnceWith('dontstarve/beefalo/curious');
    player.setPosition(19, 0, 0);
    s.tick(2);
    // walk_pre has ended within those two seconds of game time.
    expect(s.inst.state).toBe('walk');
    expect(s.body.velocity.x).toBeGreaterThan(0);
    s.dispose();
  });

  it('walks using physics velocity and source pre/loop/post clips, then rests', () => {
    const s = setup();
    s.tick(2.1);
    expect(s.inst.state).toBe('walk_start');
    expect(s.body.velocity.x).toBe(BEEFALO_BEHAVIOR.walkSpeed);
    const startX = s.inst.position.x;
    s.tick(1);
    expect(s.inst.position.x - startX).toBeCloseTo(BEEFALO_BEHAVIOR.walkSpeed);
    expect(s.clip()).toBe('walk_loop');
    s.tick(0.4);
    expect(s.inst.state).toBe('walk_stop');
    expect(s.body.velocity.x).toBe(0);
    s.complete();
    expect(s.clip()).toBe('idle_loop');
    s.dispose();
  });

  it('plays footsteps at the walk frames and cancels pending footsteps when it stops', () => {
    const s = setup();
    try {
      const playSound = vi.spyOn(s.inst.SoundEmitter, 'PlaySound');
      s.inst.StopBrain();
      s.inst.sg.goToState('walk');
      scheduler.advanceTo(14 * FRAMES);
      expect(playSound).not.toHaveBeenCalled();
      scheduler.advanceTo(15 * FRAMES);
      expect(playSound).toHaveBeenCalledExactlyOnceWith('dontstarve/beefalo/walk');
      scheduler.advanceTo(40 * FRAMES);
      expect(playSound).toHaveBeenCalledTimes(2);
      expect(playSound).toHaveBeenLastCalledWith('dontstarve/beefalo/walk');

      scheduler.advanceTo(60 * FRAMES);
      s.inst.sg.goToState('walk_stop');
      scheduler.advanceTo(90 * FRAMES);
      expect(playSound).toHaveBeenCalledTimes(2);
    } finally {
      s.dispose();
    }
  });

  it('interrupts movement to sleep at night and wakes at dawn', async () => {
    const s = setup();
    const playSound = vi.spyOn(s.inst.SoundEmitter, 'PlaySound');
    s.tick(2.1);
    // The day/night effect reacts in a microtask without advancing game time.
    s.setNight(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    scheduler.advance(FRAMES);
    expect(s.inst.state).toBe('sleep');
    expect(s.inst.components.sleeper.IsAsleep()).toBe(true);
    expect(s.inst.physics.GetMotorSpeed()).toBe(0);
    s.complete();
    expect(s.clip()).toBe('sleep_loop');
    const sleepingSince = scheduler.now;
    scheduler.advanceTo(sleepingSince + 45 * FRAMES);
    expect(playSound).not.toHaveBeenCalled();
    scheduler.advanceTo(sleepingSince + 46 * FRAMES);
    expect(playSound).toHaveBeenCalledExactlyOnceWith('dontstarve/beefalo/sleep');
    s.setNight(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.inst.components.sleeper.IsAsleep()).toBe(false);
    scheduler.advance(FRAMES);
    expect(s.clip()).toBe('sleep_pst');
    s.complete();
    expect(s.inst.state).toBe('idle');
    s.dispose();
  });

  it('drops manure on the source 40 + random * 60 schedule, saves the timer and cancels it on removal', () => {
    const s = setup();
    s.setNight(true);
    s.tick(39.9);
    expect(s.world.spawnPoop).not.toHaveBeenCalled();
    s.tick(0.2);
    expect(s.world.spawnPoop).toHaveBeenCalledTimes(1);
    expect(vi.mocked(s.world.spawnPoop).mock.calls[0][0].toArray()).toEqual([s.inst.position.x - 3, 0, 0]);
    // GetPersistData: each component under its own name; by now its own herd has gathered it (herdmember).
    const saved = s.record();
    expect(Object.keys(saved.components).sort()).toEqual(['beard', 'health', 'knownlocations', 'periodicspawner']);
    const restored = s.restore({ ...saved, id: 'restored' });
    expect(s.prefabs.exportRecords().find(({ record }) => record.id === 'restored')!.record.components).toEqual(
      saved.components,
    );
    restored.remove();
    expect(restored.components.periodicspawner.timerState.value).toEqual({ status: 'stopped' });
    const poopCalls = vi.mocked(s.world.spawnPoop).mock.calls.length;
    s.inst.remove();
    scheduler.advance(200);
    expect(s.world.spawnPoop).toHaveBeenCalledTimes(poopCalls);
    s.dispose();
    const late = setup(() => 0.999);
    expect(late.inst.components.periodicspawner.remainingSeconds).toBeCloseTo(99.94);
    late.dispose();
  });

  it('checks periodicspawner spacing at the source origin before moving manure behind the beefalo', () => {
    const s = setup();
    const spawner = s.inst.components.periodicspawner;
    // Exactly the source spacing is allowed, even though it is closer to the final rear position.
    s.setPoop(new THREE.Vector3(-BEEFALO_BEHAVIOR.poopSpacing, 0, 0));
    expect(spawner.TrySpawn().spawned).toBe(true);
    expect(s.world.spawnPoop).toHaveBeenCalledExactlyOnceWith(new THREE.Vector3(-3, 0, 0));
    s.setPoop(new THREE.Vector3(BEEFALO_BEHAVIOR.poopSpacing - 0.01, 0, 0));
    expect(spawner.TrySpawn().spawned).toBe(false);
    s.setPoop(
      new THREE.Vector3(BEEFALO_BEHAVIOR.poopDensityRadius, 0, 0),
      new THREE.Vector3(-BEEFALO_BEHAVIOR.poopDensityRadius, 0, 0),
    );
    expect(spawner.TrySpawn().spawned).toBe(false);
    // One fewer within the range leaves room.
    s.setPoop(new THREE.Vector3(BEEFALO_BEHAVIOR.poopDensityRadius, 0, 0));
    expect(spawner.TrySpawn().spawned).toBe(true);
    expect(s.world.spawnPoop).toHaveBeenCalledTimes(2);
    s.dispose();
  });

  it('shaves only a sleeping beefalo: wool drops, the shaved build is applied, and it keeps sleeping', async () => {
    const s = setup();
    const { beard } = s.inst.components;
    s.setNight(true);
    s.tick(7.1);
    expect(s.inst.components.sleeper.IsAsleep()).toBe(true);
    s.complete();
    expect(beard.bits.value).toBe(3);
    // A cursor-held razor: USEITEM.shaver offers SHAVE and SGwilson's shave state commits it after one second.
    vi.stubGlobal('window', new EventTarget());
    const inventory = createInventoryStore([]);
    const graph = wilsonPlayer(() => 1).sg;
    const use = activeItemUse(
      { player: new THREE.Object3D(), renderer: { domElement: new EventTarget() } },
      graph,
      inventory,
    );
    inventory.add('razor', 1);
    expect(inventory.transfer(inventorySlotAddress(0), cursorSlotAddress(), 1)).toBe(true);
    const razor = inventory.GetActiveItem();
    const target = findActionEntity(s.inst.transform.model)!;
    expect(use.actions(target)).toEqual(['SHAVE']);
    expect(use.useOn(target)).toBe(true);
    use.arrive();
    expect(graph.stateName).toBe('shave');
    scheduler.advance(0.9);
    expect(beard.bits.value).toBe(3);
    scheduler.advance(0.1);
    expect(inventory.GetActiveItem()).toBe(razor);
    use.dispose();
    graph.dispose();
    inventory.dispose();
    vi.unstubAllGlobals();
    expect(s.world.spawnPrize).toHaveBeenCalledExactlyOnceWith(
      'beefalowool',
      3,
      expect.objectContaining({ x: s.inst.position.x, z: s.inst.position.z }),
    );
    expect(s.inst.state).toBe('shaved');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.build()).toBe(BEEFALO_SHAVED_BUILD);
    expect(s.clip()).toBe('shave');
    expect(s.inst.hasTag('has_beard')).toBe(false);
    expect(s.inst.hasTag('bearded')).toBe(true);
    s.complete();
    expect(s.inst.state).toBe('sleeping');
    expect(s.clip()).toBe('sleep_loop');
    expect(beard.ShouldTryToShave(undefined)).toEqual({ ok: false, reason: 'NOBITS' });
    s.dispose();
  }, 20_000);

  it('refuses to shave an awake beefalo and leaves the beard untouched', async () => {
    const s = setup();
    expect(s.inst.components.beard.Shave(undefined)).toEqual({ ok: false, reason: 'AWAKEBEEFALO' });
    expect(s.inst.components.beard.bits.value).toBe(3);
    expect(s.world.spawnPrize).not.toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.build()).toBe(BEEFALO_BUILD);
    s.dispose();
  }, 20_000);

  it('regrows hair on the third day, entering hair_growth when it next idles, and persists the beard', async () => {
    const s = setup();
    const { beard } = s.inst.components;
    s.setNight(true);
    s.tick(7.1);
    s.complete();
    beard.Shave(undefined);
    s.complete();
    const shaved = s.record();
    expect(shaved.components.beard).toMatchObject({ growth: 0, bits: 0 });
    const restored = s.restore({ ...shaved, id: 'restored' });
    await new Promise(resolve => setTimeout(resolve, 0));
    const build = restored.sprite.sprite.value.appearance.get('archive-build');
    expect(build?.kind === 'archive-build' && build.archive).toBe(BEEFALO_SHAVED_BUILD);
    expect(restored.hasTag('has_beard')).toBe(false);
    restored.remove();
    s.endDay();
    s.endDay();
    expect(beard.bits.value).toBe(0);
    s.endDay();
    expect(s.inst.hairGrowthPending).toBe(true);
    s.setNight(false);
    for (let i = 0; i < 100 && s.inst.state !== 'hair_growth'; i++) {
      s.tick(0.1);
    }
    expect(s.inst.state).toBe('hair_growth');
    expect(s.clip()).toBe('hair_growth_pre');
    s.complete();
    expect(s.inst.state).toBe('hair_growth_pop');
    expect(beard.bits.value).toBe(3);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(s.build()).toBe(BEEFALO_BUILD);
    expect(s.inst.hasTag('has_beard')).toBe(true);
    s.complete();
    expect(s.inst.state).toBe('idle');
    s.dispose();
  }, 20_000);

  it('stops its day timer and appearance effect when removed', async () => {
    const s = setup();
    const { beard } = s.inst.components;
    expect(beard.dayTimerState.value).toEqual({ status: 'scheduled', endTime: DAY });
    s.setNight(true);
    s.tick(7.1);
    s.complete();
    beard.Shave(undefined);
    s.complete();
    await new Promise(resolve => setTimeout(resolve, 0));
    s.inst.remove();
    s.endDay();
    s.endDay();
    s.endDay();
    expect(beard.dayTimerState.value).toEqual({ status: 'stopped' });
    beard.SetBits(3);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(beard.daysgrowth.value).toBe(0);
    expect(s.build()).toBe(BEEFALO_SHAVED_BUILD);
    expect(s.inst.hairGrowthPending).toBe(false);
    s.dispose();
  }, 20_000);

  it('declares a six-faced heading on the transform, which the record saves and a reload restores', () => {
    const s = setup();
    expect(s.inst.transform.facing.peek()).toEqual({ faces: 6, rotation: 0 });
    s.addPlayer(new THREE.Vector3(1, 0, -10));
    s.tick(1);
    const heading = s.inst.transform.rotation;
    expect(heading).not.toBe(0);
    expect(s.inst.transform.facing.peek()).toEqual({ faces: 6, rotation: heading });
    expect(s.inst.position.y).toBe(0);
    const restored = s.restore({ ...s.record(), id: 'restored' });
    expect(restored.transform.rotation).toBeCloseTo(heading);
    expect(restored.transform.facing.peek()).toEqual({ faces: 6, rotation: restored.transform.rotation });
    s.dispose();
  });
});

/** A recorded call, event or state of the Lua graph; the target is what it was made on. */
interface Operation {
  tick: number;
  kind: string;
  target: string;
  name: string;
  args: unknown[];
}
interface Replay {
  scenario: {
    name: string;
    queries: { freezable: { IsFrozen: boolean } };
    replay: { random: number; startTick: number; stategraphOnly?: boolean; steps: Record<string, unknown>[] };
  };
  replay: { operations: Operation[] };
}
type Call = readonly [tick: number, target: string, name: string, ...args: unknown[]];

/** The calls the replays compare, by what they are made on. */
const CALLS: Readonly<Record<string, readonly string[]>> = {
  AnimState: ['PlayAnimation', 'PushAnimation', 'OverrideSymbol', 'ClearOverrideSymbol'],
  SoundEmitter: ['PlaySound', 'KillSound'],
  'components.combat': ['SetTarget', 'ShareTarget', 'StartAttack', 'DoAttack'],
  inst: ['DropDeathLoot'],
};

describe('replays of the Lua graph in combat', () => {
  it.each(['replay-attacked', 'replay-attack', 'replay-mood', 'replay-death', 'replay-electrocute', 'replay-frozen'])(
    '%s makes the recorded calls and transitions',
    async name => {
      const { recordings } = JSON.parse(
        await readFile(new URL('../../../tools/profile/snapshots/beefalo.json', import.meta.url), 'utf8'),
      ) as { recordings: Replay[] };
      const { scenario, replay } = recordings.find(({ scenario }) => scenario.name === name)!;
      scheduler.Reset(scenario.replay.startTick * FRAMES);
      // Before the spawn, whose combat draws where its looks for a target fall.
      vi.spyOn(Math, 'random').mockReturnValue(scenario.replay.random);
      const s = setup(() => scenario.replay.random);
      const { inst } = s;
      const { combat, freezable, herdmember } = inst.components;
      const far = name === 'replay-mood' ? 40 : 3;
      const player = s.addPlayer(new THREE.Vector3(dstUnitsToWorld(far), 0, 0));
      // The recorded world has no player (`players: []`) for the brain to face; this only strikes.
      player.removeTag('player');
      addComponent(player, 'health', Health, 100);
      addComponent(player, 'combat', Combat);
      vi.spyOn(freezable, 'IsFrozen').mockReturnValue(scenario.queries.freezable.IsFrozen);
      const calls: Call[] = [];
      let tick = 0;
      let nested = 0;
      const { AnimState, SoundEmitter } = inst;
      const owners: Record<string, object> = { AnimState, SoundEmitter, 'components.combat': combat, inst };
      // The recorded ShareTarget lacks its callback, and its range is in DST units; PlayAnimation leaves `loop` out.
      const recordedArgs = (method: string, args: unknown[]): unknown[] =>
        method === 'ShareTarget'
          ? [args[0], args[1] === dstUnitsToWorld(30) ? 30 : args[1], args[3]]
          : method === 'PlayAnimation'
            ? [args[0], args[1] ?? false]
            : args;
      for (const [target, owner] of Object.entries(owners)) {
        for (const method of CALLS[target]) {
          const original = (Reflect.get(owner, method) as (...args: unknown[]) => unknown).bind(owner);
          vi.spyOn(owner as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation((...args) => {
            // PlaySound stops what its slot played by itself; the engine does that unseen.
            if (nested === 0) {
              const given = recordedArgs(method, args).map(arg => (arg === player ? 'player' : arg));
              calls.push([tick, target, method, ...given]);
            }
            nested += 1;
            const result = original(...args);
            nested -= 1;
            return result;
          });
        }
      }
      // The recorder ends a clip only when a step says so, and AnimDone() is asked only then.
      vi.spyOn(AnimState, 'AnimDone').mockReturnValue(true);
      const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
      vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
        if (event !== 'animover' && event !== 'animqueueover') {
          PushEvent(event, data);
        }
      }) as never);
      const goToState = inst.sg.goToState.bind(inst.sg) as (state: string, data?: unknown) => void;
      vi.spyOn(inst.sg, 'goToState').mockImplementation(((state: string, data?: unknown) => {
        calls.push([tick, 'sg', state]);
        goToState(state, data);
      }) as never);
      try {
        if (scenario.replay.stategraphOnly) {
          inst.StopBrain();
        }
        for (const { advance, event, animationDone, moveTarget, fixture, componentField } of scenario.replay.steps) {
          const pushed = event ?? animationDone;
          if (typeof advance === 'number') {
            for (let i = 0; i < advance; i++) {
              tick += 1;
              scheduler.advance(FRAMES);
              Update(FRAMES);
            }
          } else if (typeof pushed === 'string') {
            PushEvent(pushed, { attacker: player, target: player, damage: 34 });
          } else if (Array.isArray(moveTarget)) {
            const [, x, y, z] = moveTarget as [string, number, number, number];
            player.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
          } else if (typeof fixture === 'string') {
            // A herd in its mood. The last step leaves it behind, which the replay's combat stand-in never asks KeepTarget
            // about; beefaloScenes.test.ts has the target it drops.
            vi.spyOn(herdmember, 'GetHerd').mockReturnValue({
              components: { mood: { IsInMood: () => true } },
            } as never);
            vi.spyOn(inst, 'IsNear').mockReturnValue(true);
          } else {
            expect(componentField).toEqual(['combat', 'lastwasattackedtime', 'now']);
            combat.lastwasattackedtime = scheduler.now;
          }
        }
        const lua = replay.operations
          .filter(
            ({ tick, kind, target, name }) =>
              tick > 0 && (kind === 'transition' || (kind === 'call' && CALLS[target]?.includes(name))),
          )
          .map(({ tick, kind, target, name, args }): Call => {
            const given =
              kind !== 'call'
                ? []
                : name === 'ShareTarget'
                  ? args.slice(0, 3)
                  : name === 'PlayAnimation'
                    ? [args[0], args[1] ?? false]
                    : args;
            return [tick, target, name, ...given];
          });
        if (name === 'replay-attacked') {
          // The replay's combat stand-in strikes again within combat.lua's min_attack_period of 4 s, which holds here;
          // beefaloScenes.test.ts compares the pace of the blows with the original combat's.
          lua.splice(lua.findLastIndex(([, target, state]) => target === 'sg' && state === 'attack'));
        }

        const untimed = (list: Call[]) => list.map(([, ...call]) => call);
        expect(untimed(calls)).toEqual(untimed(lua));
        // Each state may run up to a tick shorter here, as tentacleReplay.test.ts has it, and never longer.
        let states = 0;
        calls.forEach(([tick, target, method], index) => {
          states += target === 'sg' ? 1 : 0;
          const early = lua[index][0] - tick;
          expect(early, `${method} at ${tick}`).toBeGreaterThanOrEqual(0);
          expect(early, `${method} at ${tick}`).toBeLessThanOrEqual(states);
        });
        expect(inst.persists).toBe(name !== 'replay-death');
        expect(inst.hasTag('NOCLICK')).toBe(name === 'replay-death');
      } finally {
        s.dispose();
      }
    },
  );
});

describe('beefalo health', () => {
  it('declares its Lua clip, bank, tags and inspectable status, without an aura while wild', () => {
    const s = setup();
    try {
      expect(s.inst.sprite.currentAnimation).toBe(BEEFALO_CONFIG.initialClip);
      expect(BEEFALO_ART.bank).toBe(BEEFALO_CONFIG.bank);
      for (const tag of ['beefalo', 'animal', 'largecreature', 'bearded', 'has_beard']) {
        expect(s.inst.hasTag(tag)).toBe(true);
      }
      // Only a domesticated pudgy beefalo adds sanityaura, and domestication is not ported.
      expect(s.inst.components.sanityaura).toBeUndefined();
      expect(s.inst.components.burnable!.burntime).toBe(10);
      const propagator = s.inst.components.propagator!;
      expect(propagator.AcceptsHeat()).toBe(false);
      expect(propagator.flashpoint).toBeGreaterThanOrEqual(45);
      expect(propagator.flashpoint).toBeLessThanOrEqual(55);
      const status = () => s.inst.components.inspectable!.getstatus!(s.inst);
      expect(status()).toBeUndefined();
      s.inst.components.beard.SetBits(0);
      expect(status()).toBe('NAKED');
      expect(s.inst.hasTag('has_beard')).toBe(false);
    } finally {
      s.dispose();
    }
  });

  it('has the source maximum and regenerates BEEFALO_HEALTH_REGEN every ten seconds up to it', () => {
    const s = setup();
    const { health } = s.inst.components;
    expect([health.maxhealth, health.currenthealth, health.nofadeout]).toEqual([BEEFALO_HEALTH, BEEFALO_HEALTH, true]);
    health.SetVal(900);
    scheduler.advance(10);
    // (500 * 2) / (total_day_time * 3) * 10
    expect(health.currenthealth).toBeCloseTo(900 + (1000 / (480 * 3)) * 10);
    scheduler.advance(480 * 3);
    expect(health.currenthealth).toBe(BEEFALO_HEALTH);
    s.dispose();
  });
});

describe('beefalo saves', () => {
  it('c_save()s the components through the save file and loads a record from before they saved themselves', () => {
    const s = setup();
    s.setNight(true);
    s.tick(7.1);
    s.complete();
    s.inst.components.beard.Shave(undefined);
    s.inst.components.knownlocations.RememberLocation('herd', new THREE.Vector3(5, 0, 6));
    // A hurt beefalo, as an imported source save can hold one: health saves and loads under its own name.
    s.inst.components.health.SetVal(998.9);
    const legacy = {
      id: 'legacy',
      transform: { position: [20, 0, 30] as [number, number, number], rotationY: 0 },
      components: {
        beefalo: {
          home: [21, 0, 31] as [number, number, number],
          heading: 90,
          poopRemainingSeconds: 51,
          beard: { growth: 1, growthaccumulator: 0, bits: 0 },
        },
      },
    };
    const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
    const json = serializeSave(
      template,
      {
        entities: { beefalo: [s.record(), legacy] } as never,
        inventory: createInventoryStore([]).exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
    const [current, old] = deserializeSave(json, SAVE_CATALOG).world.entities.beefalo;
    expect(current.components).toEqual(s.record().components);
    const restored = s.restore(current),
      migrated = s.restore(old);
    expect(restored.components.beard.bits.value).toBe(0);
    expect([restored.components.health.currenthealth, restored.components.health.maxhealth]).toEqual([
      998.9,
      BEEFALO_HEALTH,
    ]);
    expect(migrated.components.health.currenthealth).toBe(BEEFALO_HEALTH);
    expect(restored.components.knownlocations.GetLocation('herd')).toMatchObject({ x: 5, z: 6 });
    // The legacy fields load into the components they belong to, and the next save writes only those.
    expect(migrated.transform.rotation).toBeCloseTo(90);
    expect(migrated.components.knownlocations.GetLocation('herd')).toMatchObject({ x: 21, z: 31 });
    expect(migrated.components.periodicspawner.remainingSeconds).toBeCloseTo(51);
    expect(migrated.components.beard.OnSave()).toEqual({ growth: 1, growthaccumulator: 0, bits: 0 });
    const resaved = s.prefabs.exportRecords().find(({ record }) => record.id === 'legacy')!.record;
    expect(Object.keys(resaved.components).sort()).toEqual(['beard', 'health', 'knownlocations', 'periodicspawner']);
    expect(resaved.transform.rotationY).toBeCloseTo(Math.PI / 2);
    s.dispose();
  });

  it('keeps the mating herd’s mood, the HEAT layer and the scary tag through a save and a reload', () => {
    const s = setup();
    const heat = (inst: BeefaloInstance) => {
      const layer = inst.sprite.sprite.value.appearance.get('layer:HEAT');
      return layer?.kind === 'layer' && !layer.hidden;
    };
    expect([heat(s.inst), s.inst.hasTag('scarytoprey')]).toEqual([false, false]);
    // herdmember makes its herd, whose OnInit finds the spring on.
    s.tick(9);
    expect(s.inst.GetIsInMood()).toBe(true);
    expect([heat(s.inst), s.inst.hasTag('scarytoprey')]).toEqual([true, true]);
    const saved = s.prefabs.exportRecords().find(({ record }) => record.components.mood)!.record;
    expect(saved.components.mood).toEqual({ inmood: true, daysleft: 20 / 3, moodseasons: ['spring'], version: 2 });
    const json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: { beefalo: [s.record()], beefaloherd: [saved] } as never,
        inventory: createInventoryStore([]).exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
    const { entities } = deserializeSave(json, SAVE_CATALOG).world;
    expect(entities.beefaloherd[0].components).toEqual(saved.components);
    s.dispose();
    const loaded = beefaloWorld();
    const inst = loaded.restore(entities.beefalo[0]);
    const herd = loaded.prefabs.restore('beefaloherd', entities.beefaloherd[0]) as HerdInstance;
    herd.LoadPostPass(id => (id === inst.entityId ? inst : undefined), entities.beefaloherd[0].components);
    expect(herd.components.mood!.daystomoodchange).toBe(20);
    expect([inst.GetIsInMood(), heat(inst), inst.hasTag('scarytoprey')]).toEqual([true, true, true]);
    loaded.dispose();
  });
});

describe('original beefalo assets', () => {
  it('draws every action clip in all six facings from its shared archive, hides HEAT, and keeps one-shot completion across facing and build changes', async () => {
    serveAssets();
    const assets = new ArchiveSpriteAssets('sprite', '/dst/data/anim');
    try {
      const sprite = await createArchiveSprite(assets, { ...BEEFALO_ART, animation: 'idle_loop', loop: true });
      sprite.setBuildArchive(BEEFALO_BUILD);
      const heat = smallHash('HEAT');
      const drawn = () => sprite.getResolvedFrame();
      expect(drawn().length).toBeGreaterThan(0);
      const complete = vi.fn();
      sprite.playOnce('sleep_pre', complete);
      for (let i = 0; i < 6; i++) {
        sprite.update(0.1);
      }
      // A left-hand facing draws the right-hand clip mirrored.
      const scene = new THREE.Scene(),
        root = new TransformRoot();
      root.add(sprite.model);
      scene.add(root);
      updateSceneMatrices(scene);
      const facingRight = sprite.model.children[0].matrixWorld.elements[0];
      sprite.setFacing(32);
      sprite.update(0);
      updateSceneMatrices(scene);
      expect(Math.sign(sprite.model.children[0].matrixWorld.elements[0])).toBe(-Math.sign(facingRight));
      for (let i = 0; i < 6; i++) {
        sprite.update(0.1);
      }
      expect(complete).toHaveBeenCalledTimes(1);
      for (const clip of [
        'walk_pre',
        'walk_loop',
        'walk_pst',
        'run2_pre',
        'run2_loop',
        'run2_pst',
        'graze2_pre',
        'graze2_loop',
        'graze2_pst',
        'graze_loop',
        'alert_pre',
        'alert_idle',
        'sleep_loop',
        'sleep_pst',
        'shake',
        'bellow',
        'run_loop',
        'atk_pre',
        'atk',
        'hit',
        'death',
        'mating_taunt1',
        'mating_taunt2',
        'shock_loop',
        'frozen',
      ]) {
        sprite.start(clip);
        for (const facing of [1, 4, 16, 32, 64, 128]) {
          sprite.setFacing(facing);
          sprite.update(0.1);
          expect(drawn().length, `${clip} facing ${facing}`).toBeGreaterThan(0);
          expect(drawn().some(({ element }) => element.layerHash === heat)).toBe(false);
        }
      }
      // AnimState:SetBuild swaps the whole build and keeps the clip.
      sprite.setBuildArchive(BEEFALO_SHAVED_BUILD);
      expect(sprite.currentAnimation).toBe('frozen');
      expect(drawn().length).toBeGreaterThan(0);
      sprite.setBuildArchive(BEEFALO_BUILD);
      expect(drawn().length).toBeGreaterThan(0);
      sprite.dispose();
    } finally {
      assets.dispose();
    }
  });

  it('draws a spawned beefalo from its shared archive and releases it with the manager', async () => {
    const s = setup();
    const display = (await import('../../display/src')).prefabDisplay(s.inst.transform.model)!;
    await display.artLoaded();
    expect(s.inst.sprite.loaded).toBe(true);
    s.dispose();
    expect(s.physics.bodies).toHaveLength(0);
    expect(s.prefabs.exportRecords()).toEqual([]);
  });

  it('keeps walking over the physical ground rather than losing velocity to static friction', () => {
    const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('ground') });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    physics.addBody(floor);
    const s = beefaloWorld({ physics });
    const inst = s.spawn();
    // The actual brain, locomotor and stategraph over a deterministic two-second walk.
    inst.StopBrain();
    inst.RestartBrain();
    inst.sg.goToState('idle');
    for (let i = 0; i < 240; i++) {
      scheduler.advance(1 / 60);
      physics.step(1 / 60);
      Update(1 / 60);
    }
    expect(inst.position.x).toBeGreaterThan(4);
    s.dispose();
  });

  it('absorbs a running player collision with the Lua character damping instead of flying far', () => {
    const s = beefaloWorld();
    const body = s.spawn().physicsBody!;
    body.position.set(0, 1.5, 0);
    const radius = 1.5;
    const player = new CANNON.Body({ mass: 75, shape: new CANNON.Sphere(radius), fixedRotation: true });
    player.collisionFilterGroup = COLLISION.CHARACTERS;
    player.position.set(-2 * radius, 1.5, 0);
    s.physics.addBody(player);
    let stoppedAt = 0;
    for (let i = 0; i < 120; i++) {
      scheduler.advance(1 / 60);
      player.velocity.x = i < 10 ? 16 : 0; // player_common MakeCharacterPhysics(75, .5) at run speed
      s.physics.step(1 / 60);
      Update(1 / 60);
      if (i === 29) {
        stoppedAt = body.position.x;
      }
    }
    expect(stoppedAt).toBeGreaterThan(0);
    // After the player stops, the beefalo only slides a short way.
    expect(body.position.x - stoppedAt).toBeLessThan(1);
    s.dispose();
  });
});
