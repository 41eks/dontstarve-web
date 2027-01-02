import { mockSpawnPrefab, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { bindWorldContent } from '@dontstarve-web/signals';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, type WorldNightmarePhase } from '@dontstarve-web/signals';
import {
  FISSURE_CONFIG,
  FissureInstance,
  fissurePrefabs,
  type FissureChild,
  type FissureId,
  type FissurePhase,
  type FissureWorld,
} from '../src/nightmarefissure';
import { NightmareLightInstance, nightmareLightPrefabs } from '../src/nightmarelight';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { WORLD_SCALE } from '../src/standardcomponents';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { KnownLocations } from '../../componets/src/knownlocations';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { TheWorld } from '../src/TheWorld';

useTestTileMap();

/** Every file fetched so far: the archives stay cached from test to test. */
const requested = new Set<string>();

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(initial: WorldNightmarePhase, services: Partial<FissureWorld> = {}, active = true) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requested.add(url.split('/').pop()!);
      return new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)));
    }),
  );
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const awake = createSignal(active),
    phase = createSignal<WorldNightmarePhase>(initial),
    physics = new CANNON.World(),
    position = new THREE.Vector3(3, 0, 6),
    displays = new PrefabDisplayGroup(new THREE.Scene()),
    prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
      physics,
      tickingarea: () => createMemo(() => awake.get()),
    });
  bindWorldContent({ ...createTestWorldSources(), nightmarephase: phase });
  const world = {};
  prefabs.register(nightmareLightPrefabs(world));
  prefabs.register(fissurePrefabs({ ...world, ...services }));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.nightmareLights);
  registry.registerPrefabs(PREFAB_DEFINITIONS.fissures);
  return {
    awake,
    phase,
    physics,
    prefabs,
    registry,
    lamp: () => prefabs.spawnAs(NightmareLightInstance, 'nightmarelight', position),
    fissure: (id: FissureId = 'fissure') => prefabs.spawnAs(FissureInstance, id, position),
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip.name;
const queue = (inst: PrefabInstance) => inst.sprite.sprite.value.queue.map(({ name }) => name);
const radius = (inst: PrefabInstance) => (inst.light.peek()?.radius ?? 0) / WORLD_SCALE;

it('opens and closes with the phase: clips on both parts, light, aura, collider and the spawner', async () => {
  const s = setup('calm');
  try {
    const lamp = s.lamp(),
      fissure = s.fissure();
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
    }
    expect(lamp.components.sanityaura.aura).toBe(0);
    expect(fissure.physics.json.value?.mask).toBe(0);
    expect(lamp.physics.json.value?.mask).not.toBe(0);
    s.phase.set('warn');
    await settle();
    expect(clip(lamp)).toBe('idle_closed');
    scheduler.advance(1);
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      expect(clip(inst)).toBe('open_1');
    }
    expect(lamp.components.sanityaura.aura).toBe(-10);
    scheduler.advance(1);
    expect([radius(lamp), radius(fissure)]).toEqual([3, 2]);
    expect(fissure.physics.json.value?.mask).not.toBe(0);
    s.phase.set('wild');
    await settle();
    scheduler.advance(1);
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      expect([clip(inst), queue(inst)]).toEqual(['open_2', ['idle_open']]);
    }
    expect(lamp.components.sanityaura.aura).toBe(-15);
    scheduler.advance(2);
    expect([radius(lamp), radius(fissure)]).toEqual([6, 5]);
    s.phase.set('calm');
    await settle();
    scheduler.advance(4);
    expect([clip(fissure), queue(fissure)]).toEqual(['close_2', ['idle_closed']]);
    expect([lamp.light.peek(), fissure.light.peek()]).toEqual([undefined, undefined]);
    expect(fissure.physics.json.value?.mask).toBe(0);
    // The dreadstone is shadowthrallmanager's to grow, so the fissure cannot be mined.
    expect(fissure.components.workable!.CanBeWorked()).toBe(false);
  } finally {
    s.dispose();
  }
});

it('releases the art while asleep, follows the phase there and wakes in it', async () => {
  const s = setup('calm');
  try {
    const fissure = s.fissure();
    await prefabDisplay(fissure.transform.model)!.artLoaded();
    s.awake.set(false);
    await settle();
    expect(fissure.sprite.loaded).toBe(false);
    expect(fissure.fx.IsAsleep()).toBe(true);
    s.phase.set('wild');
    expect([clip(fissure), clip(fissure.fx), radius(fissure)]).toEqual(['idle_open', 'idle_open', 5]);
    s.awake.set(true);
    await settle();
    await prefabDisplay(fissure.transform.model)!.artLoaded();
    expect(fissure.sprite.currentAnimation).toBe('idle_open');
    expect(fissure.fx.IsAsleep()).toBe(false);
    fissure.remove();
    expect(fissure.fx.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }
});

it('keeps c_spawn entities and imported state through c_save and a reload', async () => {
  const first = setup('wild'),
    inventory = createInventoryStore([]);
  let json = '';
  try {
    for (const id of ['nightmarelight', 'fissure', 'fissure_lower', 'fissure_grottowar']) {
      expect((await executeDebugCommand(`c_spawn("${id}")`, inventory, spawn => first.registry.spawn(spawn))).ok).toBe(
        true,
      );
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
    }
    // A fissure shadowthrallmanager made for one fight stays closed whatever the phase.
    const made = [...first.prefabs.instances('fissure')][0] as FissureInstance;
    made.MakeTempFissure(made);
    const save = () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: first.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 1,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
  } finally {
    first.dispose();
    inventory.dispose();
  }
  const { entities } = deserializeSave(json, SAVE_CATALOG).world;
  // The records of a mined fissure and an emptied lamp, as the importer writes them.
  const { childspawner, worldsettingstimer } = entities.fissure_lower![0].components;
  expect(childspawner).toMatchObject({ childreninside: 1, childrenoutside: [], spawning: true, regening: false });
  entities.fissure_lower![0].components = {
    childspawner: { ...childspawner!, childreninside: 0, timetonextspawn: 12 },
    worldsettingstimer: {
      timers: {
        ...worldsettingstimer!.timers,
        // Nobody is inside to wait for.
        ChildSpawner_SpawnPeriod: { ...worldsettingstimer!.timers.ChildSpawner_SpawnPeriod!, paused: true },
      },
    },
    workable: { workleft: 0, maxwork: 6 },
  };
  const war_home = { name: 'war_home', x: 12, y: 0, z: -8 };
  entities.fissure_grottowar![0].components.knownlocations = { locations: [war_home] };
  expect(entities.fissure![0].components.temp).toBe(true);
  const records = {
    nightmarelight: entities.nightmarelight!,
    fissure: entities.fissure!,
    fissure_lower: entities.fissure_lower!,
    fissure_grottowar: entities.fissure_grottowar!,
  };
  // Its nightmare was outside, and is found by the id it loaded with; the lamp stands in for the entity.
  records.fissure_grottowar[0].components.childspawner = {
    ...records.fissure_grottowar[0].components.childspawner!,
    childreninside: 0,
    childrenoutside: [records.nightmarelight[0].id],
  };
  records.fissure_grottowar[0].components.worldsettingstimer = records.fissure_lower[0].components.worldsettingstimer;
  const resolved: unknown[] = [];
  const second = setup('wild', {
    resolveChild: entity => {
      resolved.push(entity);
      return {
        id: records.nightmarelight[0].id,
        components: {},
        setHome() {},
        ListenForEvent: () => () => {},
        remove() {},
      } as unknown as FissureChild;
    },
  });
  try {
    await second.registry.restoreAll(records);
    expect(second.registry.exportRecords()).toEqual(records);
    const [temp, lower, grotto] = (['fissure', 'fissure_lower', 'fissure_grottowar'] as const).map(
      id => second.prefabs.get(records[id][0].id) as FissureInstance,
    );
    expect([temp, lower, grotto].map(clip)).toEqual(['idle_closed', 'idle_open', 'idle_open']);
    expect(lower.physics.json.value?.mask).not.toBe(0);
    expect(lower.components.childspawner.childreninside).toBe(0);
    expect(grotto.components.knownlocations!.GetLocation('war_home')).toEqual({ x: 12, y: 0, z: -8 });
    expect([temp.temp, lower.temp]).toEqual([true, undefined]);
    expect(resolved).toEqual([second.prefabs.get(records.nightmarelight[0].id)]);
    expect(grotto.components.childspawner.numchildrenoutside).toBe(1);
  } finally {
    second.dispose();
  }
});

it('declares the tags, art and settings of each prefab, and loads its art', async () => {
  const s = setup('dawn');
  try {
    for (const id of ['fissure', 'fissure_lower', 'fissure_grottowar'] as const) {
      const { bank, archive, archives, components, dreadstone, fx } = FISSURE_CONFIG.prefabs[id];
      const inst = s.fissure(id);
      expect(inst.listTags()).toEqual(FISSURE_CONFIG.tags);
      expect(Object.keys(inst.components)).toEqual(components);
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: 'close_1', loop: false },
        depthOffset: true,
        source: { animationArchives: archives, bank, buildArchive: archive },
      });
      expect([inst.fx.prefab, clip(inst.fx), inst.fx.persists]).toEqual([fx.prefab, 'close_1', false]);
      expect(inst.fx.listTags()).toEqual(fx.tags);
      expect(inst.light.peek()?.colour).toEqual(FISSURE_CONFIG.prefabs[id].light.colour);
      expect(inst.components.workable?.tough).toBe(dreadstone ? true : undefined);
      await prefabDisplay(inst.transform.model)!.artLoaded();
      await prefabDisplay(inst.fx.transform.model)!.artLoaded();
      expect([...requested]).toEqual(expect.arrayContaining([archive, fx.archive]));
      inst.remove();
    }
  } finally {
    s.dispose();
  }
});

it('releases one child of the kind its draws pick, and gives a grotto child its war home', () => {
  const spawned: string[] = [];
  const s = setup('wild');
  mockSpawnPrefab(prefab => {
    spawned.push(prefab);
    // A SpawnPrefab that answers nil leaves the child inside.
    return prefab === 'ruinsnightmare'
      ? undefined
      : ({
          id: `child-${spawned.length}`,
          components: { knownlocations: new KnownLocations() },
          prefab,
          setHome() {},
          ListenForEvent: () => () => {},
          PushEvent() {},
          remove() {},
        } as FissureChild);
  });
  try {
    const random = vi.mocked(Math.random);
    const inst = s.fissure('fissure_grottowar');
    const { childspawner, knownlocations } = inst.components;
    knownlocations!.RememberLocation('war_home', { x: 1, y: 0, z: 2 });
    // The rare draw (.35), the kind (.4) and the direction.
    random.mockReturnValueOnce(0.35).mockReturnValueOnce(0.4);
    expect(childspawner.SpawnChild()).toBeUndefined();
    expect([spawned, childspawner.childreninside]).toEqual([['ruinsnightmare'], 1]);
    random.mockReturnValueOnce(0.35).mockReturnValueOnce(0.41);
    const child = childspawner.SpawnChild();
    expect([spawned[1], childspawner.childreninside, childspawner.numchildrenoutside]).toEqual(['nightmarebeak', 0, 1]);
    expect(
      (child as unknown as { components: { knownlocations: KnownLocations } }).components.knownlocations.GetLocation(
        'war_home',
      ),
    ).toEqual({ x: 1, y: 0, z: 2 });
    const plain = s.fissure();
    random.mockReturnValueOnce(0.36);
    plain.components.childspawner.SpawnChild();
    expect(spawned[2]).toBe('crawlingnightmare');
  } finally {
    s.dispose();
  }
});

/** The Lua recordings of tools/profile/fissure-config.mjs. */
interface Operation {
  readonly entity: number;
  readonly target: string;
  readonly name: string;
  readonly kind: string;
  readonly args: readonly unknown[];
}
interface Recording {
  readonly entity: number;
  readonly operations: readonly Operation[];
  readonly scenario: {
    readonly name: string;
    readonly state: { readonly nightmarephase: WorldNightmarePhase };
    readonly steps: readonly {
      readonly call?: readonly [string, ...unknown[]];
      readonly watch?: readonly [string, WorldNightmarePhase];
      readonly task?: true;
      readonly currentAnimation?: string;
      readonly work?: readonly string[];
    }[];
    readonly asleep?: boolean;
    readonly worldComponents: { readonly shadowthrallmanager?: readonly string[] };
    readonly worldReturns?: { readonly GetControlledFissure?: 'self' };
  };
}

const ANIM_CALLS = ['PlayAnimation', 'PushAnimation', 'SetBank', 'SetBuild', 'HideSymbol', 'ShowSymbol'] as const;
const LOOK_CALLS = [...ANIM_CALLS, 'SetSymbolLightOverride', 'SetMultColour'] as const;
const SPAWNER_CALLS = ['StartSpawning', 'StopSpawning', 'StartRegen', 'StopRegen'] as const;
const MANAGER_CALLS = [
  'RegisterFissure',
  'UnregisterFissure',
  'OnFissureAnimationsFinished',
  'OnFissureMinedFinished',
] as const;

/** What the callbacks after the constructor did, in order, as `target.Method args`. */
function luaCalls({ entity, operations }: Recording): string[] {
  const constructed = operations.findLastIndex(
    op => op.entity === entity && op.kind === 'write' && op.name === 'OnSave',
  );
  const fx = (operations.find(op => op.name === 'SpawnPrefab')!.args[1] as { entity: number }).entity;
  const line = (target: string, name: string, args: readonly unknown[]) => `${target}.${name} ${JSON.stringify(args)}`;
  return operations.slice(constructed + 1).flatMap(({ entity: on, target, name, args }) => {
    if (target === 'AnimState' && (on === entity || on === fx)) {
      const part = on === fx ? 'fx' : 'inst';
      if (name === 'SetBankAndPlayAnimation') {
        return [line(part, 'SetBank', [args[0]]), line(part, 'PlayAnimation', [args[1], false])];
      }
      // An omitted loop: PlayAnimation plays once, and what is queued after a pushed clip ends it either way.
      return (LOOK_CALLS as readonly string[]).includes(name)
        ? [line(part, name, name.endsWith('Animation') ? [args[0], args[1] === true] : args)]
        : [];
    }
    if (on === entity && target === 'components.childspawner' && (SPAWNER_CALLS as readonly string[]).includes(name)) {
      return [line('childspawner', name, [])];
    }
    if (on === entity && target === 'components.workable' && ['SetWorkable', 'SetWorkLeft'].includes(name)) {
      return [line('workable', name, args)];
    }
    if (target === 'components.lootdropper' && name === 'SpawnLootPrefab') {
      return [line('lootdropper', name, [args[0]])];
    }
    if (target === 'SoundEmitter') {
      return [line('sound', name, args)];
    }
    if (target === 'TheWorld.components.shadowthrallmanager' && name !== 'GetControlledFissure') {
      return [line('manager', name, [])];
    }
    return target === 'global' && name === 'SpawnPrefab' ? [line('SpawnPrefab', String(args[0]), [])] : [];
  });
}

it('does what the recorded Lua does in every state, in the same order', async () => {
  const { recordings } = JSON.parse(
    await readFile(new URL('../../../tools/profile/snapshots/fissure.json', import.meta.url), 'utf8'),
  ) as { recordings: Recording[] };
  const replayed = recordings.filter(
    ({ scenario }) =>
      ['master', 'fissure_lower-master'].some(name => scenario.name === name) ||
      /^master-(replaced|wild|dawn|asleep|sleep|controlled|temp)/.test(scenario.name),
  );
  expect(replayed).toHaveLength(14);
  for (const recording of replayed) {
    const { scenario } = recording;
    const calls: string[] = [];
    const log = (target: string, name: string, args: readonly unknown[]) => {
      calls.push(`${target}.${name} ${JSON.stringify(args)}`);
    };
    let inst: FissureInstance | undefined;
    const manager = {
      GetControlledFissure: () => (scenario.worldReturns?.GetControlledFissure ? inst : undefined),
      ...(Object.fromEntries(MANAGER_CALLS.map(name => [name, () => log('manager', name, [])])) as Record<
        (typeof MANAGER_CALLS)[number],
        () => void
      >),
    };
    mockWorldFx({ spawn: prefab => log('SpawnPrefab', prefab, []) });
    TheWorld.Reset();
    if (scenario.worldComponents.shadowthrallmanager) {
      TheWorld.AddComponent('shadowthrallmanager', manager);
    }
    const s = setup(scenario.state.nightmarephase, {}, !scenario.asleep);
    try {
      inst = s.fissure(scenario.name.startsWith('fissure_lower') ? 'fissure_lower' : 'fissure');
      await settle();
      expect(inst.IsAsleep()).toBe(scenario.asleep === true);
      const spy = <T extends object>(target: string, object: T, names: readonly (keyof T & string)[]) => {
        for (const name of names) {
          const method = (object[name] as (...args: unknown[]) => unknown).bind(object);
          vi.spyOn(object, name as never).mockImplementation(((...args: unknown[]) => {
            const shown = name.startsWith('Set') && name === 'SetBuild' ? [String(args[0]).replace('.zip', '')] : args;
            log(target, name, target === 'lootdropper' ? [args[0]] : shown);
            return method(...args);
          }) as never);
        }
      };
      spy('inst', inst.AnimState, LOOK_CALLS);
      spy('fx', inst.fx.AnimState, LOOK_CALLS);
      spy('childspawner', inst.components.childspawner, SPAWNER_CALLS);
      spy('workable', inst.components.workable!, ['SetWorkable', 'SetWorkLeft']);
      spy('lootdropper', inst.components.lootdropper!, ['SpawnLootPrefab']);
      // The recorder's SoundEmitter: no audio, so only the names tell what plays.
      const playing = new Set(scenario.asleep || scenario.state.nightmarephase === 'calm' ? [] : ['loop']);
      vi.spyOn(inst.SoundEmitter, 'PlayingSound').mockImplementation(name => playing.has(name));
      vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation((...args) => {
        log('sound', 'PlaySound', args);
        if (args[1]) {
          playing.add(args[1]);
        }
      });
      vi.spyOn(inst.SoundEmitter, 'KillSound').mockImplementation(name => {
        log('sound', 'KillSound', [name]);
        playing.delete(name);
      });
      calls.length = 0;
      for (const step of scenario.steps) {
        if (step.watch) {
          if (s.phase.value === step.watch[1]) {
            // The recording repeats the phase, which the world state itself never announces.
            inst.OnNightmarePhaseChanged(inst, step.watch[1], undefined, undefined);
          }
          s.phase.set(step.watch[1]);
        } else if (step.call) {
          const [name, ...args] = step.call;
          const fn = inst[name as keyof FissureInstance] as ((...args: unknown[]) => unknown) | undefined;
          // DisableTempFissure and a sleeping scenario leave no later callback uncalled.
          fn!.call(inst, inst, ...args);
        } else if (step.task) {
          // Math.random() is .5: ShowPhaseState after 1 s; the dreadstone's task after 7 frames.
          scheduler.advance(inst._phasetask ? 1 : 0.25);
        } else if (step.currentAnimation) {
          // The queue reaches idle_open_rift by itself, whose first animover is the one that counts.
          scheduler.advance(2.5);
          expect(inst.AnimState.IsCurrentAnimation(step.currentAnimation)).toBe(true);
        } else if (step.work) {
          inst.components.workable!.WorkedBy({ hasTag: tag => tag === 'toughworker' }, 6);
        }
      }
      expect.soft(calls, scenario.name).toEqual(luaCalls(recording));
    } finally {
      s.dispose();
      vi.restoreAllMocks();
    }
  }
});

it('shows the controlled rift, its dreadstone and a temp fissure that erodes when released', async () => {
  const manager = {
    GetControlledFissure: () => undefined,
    RegisterFissure: vi.fn(),
    UnregisterFissure: vi.fn(),
    OnFissureAnimationsFinished: vi.fn(),
    OnFissureMinedFinished: vi.fn(),
  };
  TheWorld.AddComponent('shadowthrallmanager', manager);
  const s = setup('calm');
  const show = (inst: FissureInstance, phase: FissurePhase) => {
    inst.OnNightmarePhaseChanged(inst, phase, false, undefined);
    scheduler.advance(1);
  };
  const hidden = (inst: FissureInstance) =>
    FISSURE_CONFIG.controlled.hiddenSymbols.every(symbol =>
      inst.AnimState.json.value.hiddenSymbols.has(smallHash(symbol)),
    );
  try {
    const inst = s.fissure('fissure_lower');
    await prefabDisplay(inst.transform.model)!.artLoaded();
    show(inst, 'controlled');
    expect(inst.sprite.sprite.value.source).toMatchObject({ bank: 'nightmare_crack_upper' });
    expect(inst.fx.sprite.sprite.value.colour).toEqual([1, 0.7, 0.7]);
    expect(manager.OnFissureAnimationsFinished).not.toHaveBeenCalled();
    scheduler.advance(2.5);
    expect(manager.OnFissureAnimationsFinished).toHaveBeenCalledOnce();
    expect([radius(inst), inst.light.peek()?.colour, hidden(inst)]).toEqual([3, [1, 0.3, 0.15], true]);

    inst.OnDreadstoneMineCooldown!(inst, undefined);
    expect(inst.components.workable!.CanBeWorked()).toBe(true);
    expect(inst.displaynamefn!(inst)).toBeUndefined();
    scheduler.advance(0.25);
    expect([hidden(inst), inst.nameoverride]).toEqual([false, 'dreadstone_stack']);
    expect(inst.displaynamefn!(inst)).toEqual(expect.any(String));
    // It takes a tough tool: anything else recoils.
    inst.components.workable!.WorkedBy({}, 6);
    expect(inst.components.workable!.workleft.value).toBe(6);
    inst.components.workable!.WorkedBy({ hasTag: tag => tag === 'toughworker' }, 6);
    expect(manager.OnFissureMinedFinished).toHaveBeenCalledOnce();
    expect([hidden(inst), inst.nameoverride, inst.hasTag('inspectable')]).toEqual([true, undefined, false]);

    inst.OnReleasedFromControl!(inst);
    expect(inst.sprite.sprite.value.source).toMatchObject({ bank: 'nightmare_crack_ruins' });
    expect(inst.light.peek()?.colour).toEqual([1, 1, 1]);

    const temp = s.fissure();
    await prefabDisplay(temp.transform.model)!.artLoaded();
    temp.MakeTempFissure(temp);
    show(temp, 'wild');
    expect(clip(temp)).toBe('close_2');
    show(temp, 'controlled');
    temp.OnReleasedFromControl!(temp);
    expect([temp.persists, temp.OnEntityWake, temp.OnEntitySleep]).toEqual([false, undefined, undefined]);
    s.phase.set('wild');
    expect(temp._oldfissurestate).toBe('controlled');
    scheduler.advance(3);
    expect(temp.isRemoved).toBe(true);
    expect(inst.isRemoved).toBe(false);
  } finally {
    s.dispose();
  }
});
