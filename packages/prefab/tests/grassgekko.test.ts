import { burnFxPrefabs } from '../src/burnFx';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { GRASSGEKKOHERD_ID, HerdInstance, herdPrefabs } from '../src/herds';
import { PrefabDisplayGroup, SpriteState, prefabDisplay } from '@dontstarve-web/display';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Update } from '../../prefab/src/update';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { Burnable } from '../../componets/src/burnable';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { Brain } from '../../brains/src/brain';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { GRASSGEKKO_CONFIG as CONFIG } from '../src/generated/grassgekko.schema';
import { GRASSGEKKO_ART, GRASSGEKKO_ID as ID, GrassGekkoInstance, grassGekkoPrefabs } from '../src/grassgekko';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { InstanceAnimState } from '../src/instanceAnimState';
import { WORLD_SCALE } from '../src/tile';
import { importedSave } from '../../../tests/fixtures/importedSave';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const readSave = async (file: string) =>
  JSON.parse(await readFile(new URL(`../../../public/saves/${file}`, import.meta.url), 'utf8'));
const IDLE = { name: CONFIG.clips.idle_loop.name, loop: false };
const TAIL = smallHash('tail');
const tailHidden = (inst: GrassGekkoInstance) => inst.AnimState.json.value.hiddenLayers.has(TAIL);

function setup(position: Vector3) {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);

  const unbindGrid = BindTileMapSize(8192);
  const tile = new TileTracker(() => position).tile.value;
  const awake = createSignal(true);
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);
  const world = bindTestWorld();
  const spawnLoot = vi.fn(() => undefined);
  mockItemSpawner(spawnLoot);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
  });
  prefabs.register(burnFxPrefabs());
  prefabs.register(grassGekkoPrefabs({}));
  prefabs.register(herdPrefabs({ secondsUntilNextDay: () => 480 }));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.grassGekkos);
  registry.registerPrefabs(PREFAB_DEFINITIONS.herds);
  const gekko = () => {
    const [inst] = prefabs.instances(ID);
    if (!(inst instanceof GrassGekkoInstance)) {
      throw new Error('Expected a grassgekko in the shared manager');
    }
    return inst;
  };
  return {
    registry,
    prefabs,
    update(dt: number) {
      scheduler.advance(dt);
      Update(dt);
    },
    gekko,
    awake,
    spawnLoot,
    fetch,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      world.unbind();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const isRegrowing = (record: EntitySaveRecord) => record.components?.timer?.timers.growTail !== undefined;

it('loads imported gekkos with their clip, tags, hidden tail and the bank and build they request', async () => {
  const records = importedSave('Master').world.entities[ID];
  const regrowing = records.find(isRegrowing)!;
  const tailed = records.find(record => !isRegrowing(record))!;
  const context = setup(new Vector3(...regrowing.transform.position));
  try {
    await context.registry.restoreAll({ [ID]: [regrowing, { ...tailed, transform: regrowing.transform }] });
    const [first, second] = context.prefabs.instances(ID);
    if (!(first instanceof GrassGekkoInstance) || !(second instanceof GrassGekkoInstance)) {
      throw new Error('Expected two grassgekkos in the shared manager');
    }
    for (const inst of [first, second]) {
      expect(inst.status.value).toBe('active');
      expect(inst.sg.stateName).toBe('idle');
      expect(inst.sprite.sprite.value).toMatchObject({ clip: IDLE });
      expect(inst.transform.facing.peek()).toMatchObject({ faces: CONFIG.facings });
      expect(inst.sprite.sprite.value.appearance.get('anim-state')).toMatchObject({ kind: 'anim-state' });
      expect([...inst.listTags()]).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.physics.json.value).toMatchObject({ mass: CONFIG.physics.mass });
    }
    // OnLoad: a running growTail timer means the tail is off and its layer hidden.
    expect(first.hasTail).toBe(false);
    expect(tailHidden(first)).toBe(true);
    expect(first.components.timer.OnSave()).toEqual(regrowing.components!.timer);
    expect(second.hasTail).toBe(true);
    expect(tailHidden(second)).toBe(false);
    expect(second.components.health.OnSave()).toEqual(tailed.components!.health);
    expect(second.components.knownlocations.OnSave()).toEqual(tailed.components!.knownlocations);
    expect(GRASSGEKKO_ART.bank).toBe(CONFIG.bank);

    await prefabDisplay(first.transform.model)!.artLoaded();
    for (const archive of GRASSGEKKO_ART.buildArchives) {
      expect(context.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
  } finally {
    context.dispose();
  }
});

it('keeps its clip, appearance, drawn catnap times and saved fields across tile sleep', async () => {
  const position = new Vector3(8, 0, -12);
  const context = setup(position);
  const record: EntitySaveRecord = {
    id: 'gekko_sleeper',
    transform: { position: [position.x, 0, position.z], rotationY: Math.PI / 2 },
    components: {
      health: { health: 120, maxhealth: CONFIG.health },
      knownlocations: { locations: [{ name: 'herd', x: position.x, y: 0, z: position.z }] },
      timer: { timers: { growTail: { timeleft: 400, paused: false, initial_time: CONFIG.tailRegrowTime } } },
    },
  };
  try {
    await context.registry.restoreAll({ [ID]: [record] });
    const inst = context.gekko();
    const { sleeper } = inst.components;
    const { base, variance } = CONFIG.sleepTestPeriod;
    expect(sleeper.testperiod).toBeGreaterThanOrEqual(base - variance);
    expect(sleeper.testperiod).toBeLessThanOrEqual(base + variance);
    for (const [value, [min, max]] of [
      [inst.nap_interval, CONFIG.catnap.interval],
      [inst.nap_length, CONFIG.catnap.length],
    ] as const) {
      expect(Number.isInteger(value) && value >= min && value <= max).toBe(true);
    }
    const display = prefabDisplay(inst.transform.model)!;
    await display.artLoaded();
    inst.sg.goToState('sleep');
    const clip = inst.sprite.sprite.value.clip;
    const appearance = inst.sprite.sprite.value.appearance;
    expect(clip).toMatchObject({ name: CONFIG.clips.sleep_pre.name });

    context.awake.set(false);
    await Promise.resolve();
    expect(inst.status.value).toBe('asleep');
    scheduler.advance(100);
    context.awake.set(true);
    await Promise.resolve();
    await display.artLoaded();
    expect(inst.status.value).toBe('active');
    expect(inst.sg.stateName).toBe('sleep');
    expect(inst.sprite.sprite.value.clip).toEqual(clip);
    expect(inst.sprite.sprite.value.appearance).toEqual(appearance);
    expect(tailHidden(inst)).toBe(true);
    // timer.lua's task is game time and keeps running while the entity sleeps; everything else keeps its values.
    expect(context.registry.exportRecords()[ID]).toEqual([
      {
        ...record,
        components: {
          ...record.components,
          timer: { timers: { growTail: { timeleft: 300, paused: false, initial_time: CONFIG.tailRegrowTime } } },
        },
      },
    ]);
  } finally {
    context.dispose();
  }
});

it('round-trips the real c_spawn and c_save path with the dropped tail, and refuses c_give', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  let records;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, id => first.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const spawned = first.gekko();
    expect(spawned.sprite.sprite.value.clip).toMatchObject(IDLE);
    // scare: frame 4 drops the tail as cutgrass loot and starts the regrow timer; leaving hides the tail.
    spawned.sg.goToState('scare');
    scheduler.advance(5 / 30);
    expect(first.spawnLoot).toHaveBeenCalledWith('cutgrass', spawned.getPosition());
    expect(spawned.hasTail).toBe(false);
    spawned.sg.goToState('idle');
    expect(tailHidden(spawned)).toBe(true);
    spawned.components.health.SetVal(100);
    scheduler.advance(10);

    let exported = '';
    const template = await readSave('initial-world.json');
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          exported = serializeSave(
            template,
            {
              entities: { [ID]: first.registry.exportRecords()[ID] },
              inventory: inventory.exportSaved(),
              playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
              elapsedSeconds: scheduler.now,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    records = deserializeSave(exported, SAVE_CATALOG).world.entities[ID];
    expect(records).toEqual([
      {
        id: String(spawned.entityId),
        transform: { position: [position.x, 0, position.z], rotationY: 0 },
        components: {
          health: { health: 100, maxhealth: CONFIG.health },
          // herdmember made its herd 8.1 s in, which gathered it.
          knownlocations: { locations: [{ name: 'herd', x: expect.any(Number), y: 0, z: expect.any(Number) }] },
          timer: {
            timers: {
              // Started on scare's frame 4, one frame before the 5 frames the test advanced, then 10 s.
              growTail: {
                timeleft: expect.closeTo(CONFIG.tailRegrowTime - 10 - 1 / 30, 9),
                paused: false,
                initial_time: CONFIG.tailRegrowTime,
              },
            },
          },
        },
      },
    ]);
  } finally {
    first.dispose();
    inventory.dispose();
  }

  const second = setup(position);
  try {
    await second.registry.restoreAll({ [ID]: records! });
    const restored = second.gekko();
    expect(restored.hasTail).toBe(false);
    expect(tailHidden(restored)).toBe(true);
    expect(restored.components.health.currenthealth).toBe(100);
    expect(second.registry.exportRecords()[ID]).toEqual(records);
  } finally {
    second.dispose();
  }
});

type ReplayStep =
  | { advance: number }
  | { animationDone: 'animover' }
  | { event: string; data?: Record<string, unknown> }
  | { goToState: string }
  | { removeTarget: string };
type LuaValue = Record<string, unknown> | number | string | boolean;
interface LuaOperation {
  tick: number;
  kind: string;
  entity?: number;
  target: string;
  name: string;
  args: LuaValue[];
  returns?: LuaValue[];
  function?: { file: string; startLine: number };
  /** The Lua file and line that made a call. */
  source?: { file: string; line: number };
}
interface LuaReplayRecording {
  scenario: {
    name: string;
    queries?: { freezable?: { IsFrozen: boolean; IsThawing: boolean } };
    replay?: {
      startTick: number;
      entities?: { id: string; position: [number, number, number]; tags: string[] }[];
      locations?: Record<string, [number, number, number]>;
      nearestPlayer?: string;
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: LuaOperation[] };
}
interface Snapshot {
  recordings: LuaReplayRecording[];
  declarations: { functions: { file: string; name: string; startLine: number }[] };
  localFunctions: { file: string; name: string; startLine: number }[];
}

const snapshot: Snapshot = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/grassgekko.json', import.meta.url), 'utf8'),
);
const REPLAYS = snapshot.recordings.filter(({ replay }) => replay).map(({ scenario }) => scenario.name);

/**
 * The declared name of a recorded Lua call: the SG, brain and prefab functions the port declares with luaFunction
 * under the same name. Behaviour internals and class constructors are compared by what they do, not call by call.
 */
function luaFunctionName({ function: fn, name }: LuaOperation): string | undefined {
  if (!fn || name === '_ctor' || fn.file.startsWith('behaviours/')) {
    return undefined;
  }
  const declared = [...snapshot.declarations.functions, ...snapshot.localFunctions].find(
    d => d.file === fn.file && d.startLine === fn.startLine,
  );
  return declared?.name ?? `function@${fn.startLine}`;
}
const RECORDED_NAMES = new Set(
  snapshot.recordings.flatMap(({ replay }) =>
    (replay?.operations ?? []).filter(op => op.kind === 'functionCall').map(op => luaFunctionName(op)),
  ),
);
RECORDED_NAMES.delete(undefined);

/** A recorded argument or return as the port passes it: the gekko, a world distance, a table without SG fields. */
/** The gekko's own number in the recording: a scenario's players are created before it. */
let instEntity = 1;
function expectedValue(value: LuaValue | undefined, inst: PrefabInstance): unknown {
  if (value === undefined || (typeof value === 'object' && value.kind === 'nil')) {
    return undefined;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value.kind === 'reference' && value.entity === instEntity) {
    return inst;
  }
  if (value.kind === 'reference' || value.kind === 'object') {
    return expect.any(Object);
  }
  if (value.kind === 'Vector3') {
    // Lua positions are in game units; the port's are scaled by WORLD_SCALE.
    const { x, y, z } = value as { x: number; y: number; z: number };
    return expect.objectContaining({
      x: expect.closeTo(x * WORLD_SCALE, 9),
      y: expect.closeTo(y * WORLD_SCALE, 9),
      z: expect.closeTo(z * WORLD_SCALE, 9),
    });
  }
  // SGManager adds the current state's name to an event's data table as it delivers the event.
  const { state: _state, ...fields } = value;
  return expect.objectContaining(fields);
}
/** Declared functions that return a distance, which the port gives in WORLD_SCALE units. */
const DISTANCE_RETURNS = new Set(['GetWanderDistFn']);

/**
 * A recorded return as the port gives it: Lua's `a and b or c` yields nil where the port's predicate yields false, so a
 * nil return is any falsy value. spawn_electrocute_fx's fx entity is not ported, so it returns nothing.
 */
function expectedReturn(op: LuaOperation, inst: PrefabInstance): unknown {
  const [value] = op.returns ?? [];
  if (luaFunctionName(op) === 'spawn_electrocute_fx') {
    return undefined;
  }
  if (typeof value === 'object' && value.kind === 'nil') {
    return expect.toSatisfy(returned => !returned);
  }
  if (typeof value === 'number' && DISTANCE_RETURNS.has(luaFunctionName(op)!)) {
    return expect.closeTo(value * WORLD_SCALE, 9);
  }
  return expectedValue(value, inst);
}
const trimmed = (values: readonly unknown[]) => {
  const out = [...values];
  while (out.length && out[out.length - 1] === undefined) {
    out.pop();
  }
  return out;
};

/**
 * The component and entity calls a replay records, as `target.name`: what the brain's behaviours and the stategraph's
 * timelines ask of the locomotor, the loot, the timers and the entity. Positions are compared in WORLD_SCALE units;
 * the frozen override's build and the electrocute fx (SpawnPrefab, SetFxTarget) are left out, as they are not ported.
 */
const COMPARED_CALLS: Record<string, { prototype: object; methods: string[]; args?: boolean }> = {
  'components.locomotor': {
    prototype: LocoMotor.prototype,
    methods: ['StopMoving', 'Stop', 'GoToPoint', 'WalkForward', 'RunForward', 'RunInDirection'],
    args: true,
  },
  'components.lootdropper': { prototype: LootDropper.prototype, methods: ['SpawnLootPrefab'], args: true },
  'components.timer': { prototype: Timer.prototype, methods: ['StartTimer'], args: true },
  'components.sleeper': { prototype: Sleeper.prototype, methods: ['WakeUp'], args: true },
  'components.burnable': { prototype: Burnable.prototype, methods: ['Ignite'] },
  inst: { prototype: GrassGekkoInstance.prototype, methods: ['FaceAwayFromPoint', 'DropDeathLoot'] },
  AnimState: { prototype: InstanceAnimState.prototype, methods: ['OverrideSymbol', 'ClearOverrideSymbol'] },
};

type CallSource = 'brain' | 'stategraph';

/**
 * Spy on the compared calls and on the brain's updates, recording each call with who made it: the brain (its behaviours)
 * or the stategraph and the entity. SGManager buffers an event until its next update, where the port's stategraph
 * handles it inside the call that pushed it, so the two sources interleave differently within a tick; each source's
 * own calls keep their order. A call inside another compared call is the stategraph answering its event, except inside
 * DropDeathLoot, which the replay sinks with its loot.
 */
function recordComparedCalls() {
  const calls: { call: string; source: CallSource; args: unknown[] }[] = [];
  let brainDepth = 0;
  let callDepth = 0;
  let sunk = 0;
  const { OnUpdate } = Brain.prototype;
  vi.spyOn(Brain.prototype, 'OnUpdate').mockImplementation(function (this: Brain) {
    brainDepth++;
    try {
      OnUpdate.call(this);
    } finally {
      brainDepth--;
    }
  });
  for (const [target, { prototype, methods }] of Object.entries(COMPARED_CALLS)) {
    for (const method of methods) {
      // The class in the chain that declares the method, which vi.spyOn replaces.
      let owner = prototype;
      while (!Object.hasOwn(owner, method)) {
        owner = Object.getPrototypeOf(owner);
      }
      const original = (owner as Record<string, (...args: unknown[]) => unknown>)[method];
      vi.spyOn(owner as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation(function (
        this: unknown,
        ...args: unknown[]
      ) {
        if (!sunk && !calledFromComponent()) {
          calls.push({
            call: `${target}.${method}`,
            source: brainDepth > 0 && callDepth === 0 ? 'brain' : 'stategraph',
            args,
          });
        }
        const sink = method === 'DropDeathLoot';
        callDepth++;
        sunk += sink ? 1 : 0;
        try {
          return original.apply(this, args);
        } finally {
          callDepth--;
          sunk -= sink ? 1 : 0;
        }
      });
    }
  }
  return calls;
}

/**
 * recorder.lua records a component call only when a traced file (the prefab, stategraph or brain) makes it: a component
 * calling a component, such as sleeper.lua's own onattacked waking it, is not an operation. The JS caller is the first
 * stack frame past this harness and vitest's spy.
 */
function calledFromComponent(): boolean {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  const caller = frames.find(frame => !/grassgekko\.test\.ts|node_modules|tinyspy|@vitest/.test(frame));
  return caller !== undefined && /packages\/componets\/src\//.test(caller);
}

/** Who made a recorded call, by the Lua file that made it. */
const luaCallSource = (op: LuaOperation): CallSource =>
  /^(behaviours|brains)\//.test(op.source?.file ?? '') ? 'brain' : 'stategraph';

/** A recorded component call's arguments as the port passes them. */
function expectedCallArgs(op: LuaOperation, inst: PrefabInstance): unknown[] {
  const args = op.args.map((arg, index) => {
    if (op.name === 'GoToPoint' && index === 0) {
      return expectedValue({ ...(arg as object), kind: 'Vector3' }, inst);
    }
    return expectedValue(arg, inst);
  });
  return trimmed(args);
}

it.each(REPLAYS)('matches the original Lua grassgekko replay %s', async name => {
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name)!;
  const input = recording.scenario.replay!;
  const { operations, secondsPerTick } = recording.replay!;
  instEntity = operations.find(op => op.kind === 'transition')?.entity ?? 1;
  const targets: PrefabInstance[] = [];
  const context = setup(new Vector3());
  const calls: LuaCall[] = [];
  const stopTrace = traceLuaCalls(call => calls.push(call));
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    scheduler.advance(input.startTick * secondsPerTick);
    for (const entity of input.entities ?? []) {
      const target = new PrefabInstance(entity.id, new SpriteState({ name: IDLE.name, none: true }));
      target.setPosition(...new Vector3(...entity.position).multiplyScalar(WORLD_SCALE).toArray());
      for (const tag of entity.tags) {
        target.addTag(tag);
      }
      if (target.hasTag('player')) {
        addPlayer(target);
      }
      targets.push(target);
      context.prefabs.track(target);
    }
    const transition = vi.spyOn(StateGraphInstance.prototype, 'goToState');
    const componentCalls = recordComparedCalls();
    // The replay world finishes a clip only at an animationDone step, so each clip waits for one here too.
    const { PlayAnimation, PushAnimation } = AnimPlayback.prototype;
    const play = vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (
      this: AnimPlayback,
      ...args
    ) {
      PlayAnimation.apply(this, args);
      this.pause();
    });
    vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, ...args) {
      PushAnimation.apply(this, args);
      this.pause();
    });
    expect(await context.registry.spawn(ID)).toBe(true);
    const inst = context.gekko();
    // fn's own PlayAnimation("idle_loop") precedes the replay's graph.
    const fnClip = play.mock.calls.shift();
    expect(fnClip).toEqual([IDLE.name, false]);
    for (const [location, position] of Object.entries(input.locations ?? {})) {
      inst.components.knownlocations.RememberLocation(location, new Vector3(...position).multiplyScalar(WORLD_SCALE));
    }
    const frozen = recording.scenario.queries?.freezable;
    if (frozen) {
      vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(frozen.IsFrozen);
      vi.spyOn(inst.components.freezable, 'IsThawing').mockReturnValue(frozen.IsThawing);
    }
    // replay.lua 240-246: the recording's world has no native locomotion, so its GoToPoint pushes "locomote" at once
    // where locomotor.lua's first full OnUpdate would push it frames later. Do the same so both replay one world.
    const motor = inst.components.locomotor;
    const goToPoint = motor.GoToPoint.bind(motor);
    motor.GoToPoint = (...args) => {
      const moving = motor.WantsToMoveForward();
      goToPoint(...args);
      if (!moving) {
        inst.PushEvent('locomote');
      }
    };
    const sound = vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(() => undefined);

    // Behaviour nodes: after each tick, every node the Lua brain visited that tick has the same name and result.
    const visits: { tick: number; path: string; name: string; result: unknown }[] = [];
    let tick = 0;
    for (const step of input.steps) {
      if ('advance' in step) {
        for (let i = 0; i < step.advance; i++) {
          context.update(secondsPerTick);
          tick++;
          const root = inst.brain!.bt!.root;
          for (const op of operations.filter(op => op.tick === tick && op.kind === 'visit')) {
            const [{ path }] = op.args as [{ path: string }];
            const node = path
              .split('.')
              .slice(1)
              .reduce<typeof root | undefined>((parent, ordinal) => parent?.children?.[Number(ordinal) - 1], root);
            visits.push({ tick, path, name: node?.name ?? '', result: node?.lastresult });
          }
        }
      } else if ('animationDone' in step) {
        // The recording completes the clip at the next tick: finish it through the real AnimState timer.
        inst.animstate.resume();
        inst.animstate.SetTime(inst.animstate.length - secondsPerTick / 2);
      } else if ('goToState' in step) {
        if (!inst.sg.hasState(step.goToState)) {
          throw new Error('Unknown state in the grassgekko replay: ' + step.goToState);
        }
        inst.sg.goToState(step.goToState);
      } else if ('removeTarget' in step) {
        targets.find(target => target.prefab === step.removeTarget)!.remove();
      } else {
        inst.PushEvent(step.event, step.data ? { ...step.data } : undefined);
      }
    }

    expect(transition.mock.calls.map(([state]) => state)).toEqual(
      operations.filter(op => op.kind === 'transition').map(op => op.name),
    );
    // The flame's clips are its own. fn's call was taken off the front of the calls.
    const own = play.mock.calls.filter((_call, i) => play.mock.contexts[i + 1] === inst.animstate);
    expect(own.map(([clip, loop]) => [clip, loop === true])).toEqual(
      operations
        .filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation')
        .map(({ args: [clip, loop] }) => [clip, loop === true]),
    );
    expect(sound.mock.calls.map(([event]) => event)).toEqual(
      operations
        .filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound')
        .map(({ args: [event] }) => event),
    );
    // The last visit of a node in a tick is the result it keeps.
    const lastVisits = new Map<string, LuaOperation>();
    for (const op of operations.filter(op => op.kind === 'visit')) {
      lastVisits.set(`${op.tick} ${(op.args[0] as { path: string }).path}`, op);
    }
    expect(visits.length).toBeGreaterThan(0);
    for (const { tick, path, name, result } of visits) {
      const op = lastVisits.get(`${tick} ${path}`)!;
      expect([name, result], `tick ${tick} node ${path}`).toEqual([op.name, (op.args[0] as { after: string }).after]);
    }

    // Behaviour results and timeline effects: the component and entity calls, in order, with their arguments.
    const recordedCalls = operations.filter(
      op => op.kind === 'call' && COMPARED_CALLS[op.target]?.methods.includes(op.name),
    );
    for (const source of ['brain', 'stategraph'] as const) {
      const ported = componentCalls.filter(call => call.source === source);
      const recorded = recordedCalls.filter(op => luaCallSource(op) === source);
      expect(
        ported.map(({ call }) => call),
        `${source} calls`,
      ).toEqual(recorded.map(op => `${op.target}.${op.name}`));
      for (const [index, op] of recorded.entries()) {
        if (COMPARED_CALLS[op.target].args) {
          // An omitted Lua argument is nil where the port's parameter defaults to false (GoToPoint's run).
          const args = ported[index].args.map(arg => (arg === false ? undefined : arg));
          expect(trimmed(args), `${op.target}.${op.name} #${index}`).toEqual(expectedCallArgs(op, inst));
        }
      }
    }

    // The tail layer ends as the last Hide or Show of the recording left it.
    const tailOps = operations.filter(op => op.target === 'AnimState' && (op.name === 'Hide' || op.name === 'Show'));
    if (tailOps.length) {
      expect(tailHidden(inst)).toBe(tailOps[tailOps.length - 1].name === 'Hide');
    }

    // Function level: the calls of the SG, brain and prefab functions the Lua recorder saw, in order, with their
    // arguments and returns.
    const expected = operations
      .filter(op => op.kind === 'functionCall' && luaFunctionName(op) !== undefined)
      .map(op => ({
        name: luaFunctionName(op)!,
        args: trimmed(op.args.map(arg => expectedValue(arg, inst))),
        returns: expectedReturn(op, inst),
      }));
    const actual = calls
      .filter(call => RECORDED_NAMES.has(call.name))
      .map(({ name, args, returns }) => ({ name, args: trimmed(args), returns }));
    expect(actual.map(call => call.name)).toEqual(expected.map(call => call.name));
    for (const [index, call] of actual.entries()) {
      const { args, returns } = expected[index];
      // Matched one by one: toEqual skips a matcher on a property whose received value is undefined.
      expect(call.args, `${call.name} #${index} args`).toEqual(args);
      expect(call.returns, `${call.name} #${index} returns`).toEqual(returns);
    }
  } finally {
    stopTrace();
    for (const target of targets) {
      target.remove();
    }
    context.dispose();
  }
});

it('c_spawns an empty grassgekkoherd that gathers a gekko, and c_save keeps its members', async () => {
  const position = new Vector3(3, 0, -6);
  const s = setup(position);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  try {
    const spawn = (id: string) => s.registry.spawn(id);
    expect((await executeDebugCommand(`c_spawn("${GRASSGEKKOHERD_ID}")`, inventory, spawn)).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${GRASSGEKKOHERD_ID}")`, inventory)).ok).toBe(false);
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, spawn)).ok).toBe(true);
    // The herd's first update (6 to 8 s) gathers the gekko before its herdmember would make a herd at 8.1 s.
    s.update(8);
    s.update(1);
    const herds = [...s.prefabs.instances(GRASSGEKKOHERD_ID)] as HerdInstance[];
    expect(herds).toHaveLength(1);
    expect([...herds[0].components.herd.members.keys()]).toEqual([s.gekko()]);

    let exported = '';
    const template = await readSave('initial-world.json');
    const saved = await executeDebugCommand('c_save()', inventory, undefined, () => {
      exported = serializeSave(
        template,
        {
          entities: s.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    expect(deserializeSave(exported, SAVE_CATALOG).world.entities[GRASSGEKKOHERD_ID]).toEqual([
      {
        id: herds[0].entityId,
        transform: { position: [expect.any(Number), 0, expect.any(Number)], rotationY: 0 },
        components: { herd: { members: [s.gekko().entityId] } },
      },
    ]);
  } finally {
    s.dispose();
  }
});

it('takes fire damage from its own propagator while burning, at the plant creature fire damage scale', async () => {
  const position = new Vector3(3, 0, -6);
  const scene = setup(position);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, id => scene.registry.spawn(id))).ok).toBe(true);
    const gekko = scene.gekko();
    const { health, propagator, burnable } = gekko.components;
    expect(health.fire_damage_scale).toBe(1.25);
    // Use the earliest first tick of the randomized propagation schedule.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    burnable.Ignite();
    random.mockRestore();
    // character_fire.lua: the flame of its fourth level, which burnable.lua has follow the body's symbol.
    const [flame] = burnable!.fxchildren;
    expect(flame).toMatchObject({ prefab: 'character_fire', persists: false });
    expect(flame.Follower).toBeDefined();
    expect(gekko.sprite.fx.value.size).toBe(1);
    // propagator.lua: heatoutput * dt each half second from 0.5 s, hurting once more than fire_timestart (1 s) has
    // passed since the first, scaled by 1.25.
    scene.update(1.5);
    expect([health.takingfiredamage, health.currenthealth]).toEqual([true, health.maxhealth]);
    scene.update(0.5);
    expect(health.currenthealth).toBeCloseTo(health.maxhealth - propagator!.heatoutput * 0.5 * 1.25);
    // The fire burns out after its burn time; the damage stops FIRE_TIMEOUT later.
    for (let i = 0; i < 200 && burnable!.IsBurning(); i++) {
      scene.update(0.5);
    }
    expect(burnable!.IsBurning()).toBe(false);
    scene.update(1);
    const burnt = health.currenthealth;
    expect([health.takingfiredamage, burnt < health.maxhealth - 10]).toEqual([false, true]);
    scene.update(5);
    expect(health.currenthealth).toBe(burnt);
    // It went out through its post clip.
    expect(flame.status.value).toBe('removed');
  } finally {
    scene.dispose();
  }
});
