import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteState, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Burnable } from '../../componets/src/burnable';
import { Update } from '../../prefab/src/update';
import { LocoMotor } from '../../componets/src/locomotor';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { Brain } from '../../brains/src/brain';
import type { MandrakeStateName } from '../../stategraphs/src/SGMandrake';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { MANDRAKE_ACTIVE_CONFIG as CONFIG } from '../src/generated/mandrake_active.schema';
import { MANDRAKE_ID } from '../src/mandrake';
import {
  MANDRAKE_ACTIVE_ART,
  MANDRAKE_ACTIVE_ID as ID,
  MandrakeActiveInstance,
  mandrakeActivePrefabs,
} from '../src/mandrake_active';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { WORLD_SCALE } from '../src/tile';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';

const readSave = async (file: string) =>
  JSON.parse(await readFile(new URL(`../../../public/saves/${file}`, import.meta.url), 'utf8'));
const IDLE = { name: CONFIG.clips.idle_loop.name, loop: false };

function setup(position: Vector3, getPlayers: () => readonly PrefabInstance[] = () => []) {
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
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
  });
  // SpawnPrefab("mandrake"): the item ondeath leaves, as an entity whose AnimState the test reads.
  const spawned: PrefabInstance[] = [];
  const spawnPrefab = vi.fn((prefab: string, at: Vector3) => {
    const item = new PrefabInstance(prefab, new SpriteState({ name: '' }));
    item.setPosition(at.x, at.y, at.z);
    spawned.push(item);
    return item;
  });
  mockSpawnPrefab(spawnPrefab);
  prefabs.register(
    mandrakeActivePrefabs({
      getPlayers,
      isWalkable: () => true,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.mandrakes);
  const mandrake = () => {
    const [inst] = prefabs.instances(ID);
    if (!(inst instanceof MandrakeActiveInstance)) {
      throw new Error('Expected a mandrake_active in the shared manager');
    }
    return inst;
  };
  return {
    registry,
    prefabs,
    world,
    update(dt: number) {
      scheduler.advance(dt);
      Update(dt);
    },
    mandrake,
    awake,
    spawnPrefab,
    spawned,
    fetch,
    dispose() {
      for (const item of spawned) {
        item.remove();
      }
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

it('loads a saved mandrake_active with its clip, tags, components, four facings and the bank and build it requests', async () => {
  const position = new Vector3(4, 0, -2);
  const context = setup(position);
  const record: EntitySaveRecord = {
    id: 'walking_mandrake',
    transform: { position: [position.x, 0, position.z], rotationY: 0 },
    components: { health: { health: 12, maxhealth: CONFIG.health } },
  };
  try {
    await context.registry.restoreAll({ [ID]: [record] });
    const inst = context.mandrake();
    expect(inst.status.value).toBe('active');
    expect(inst.sg.stateName).toBe('idle');
    expect(inst.sprite.sprite.value).toMatchObject({ clip: IDLE, facingMode: CONFIG.facings });
    expect([...inst.listTags()]).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(Object.keys(inst.components)).toEqual(expect.arrayContaining([...CONFIG.components]));
    expect(inst.physics.json.value).toMatchObject({ mass: CONFIG.physics.mass });
    expect(inst.components.health.currenthealth).toBe(12);
    expect(inst.components.locomotor.walkspeed).toBeCloseTo(CONFIG.walkspeed * WORLD_SCALE, 9);
    expect(inst.components.burnable.burntime).toBe(CONFIG.burnable.burnTime);
    expect(inst.components.health.fire_damage_scale).toBe(CONFIG.fireDamageScale);
    expect(inst.sg.mem.burn_on_electrocute).toBe(true);
    expect(MANDRAKE_ACTIVE_ART.bank).toBe(CONFIG.bank);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(context.registry.exportRecords()[ID]).toEqual([record]);
  } finally {
    context.dispose();
  }
});

it('keeps its clip, appearance and health across tile sleep, with the stategraph paused while asleep', async () => {
  const position = new Vector3(8, 0, -12);
  const context = setup(position);
  context.world.cycle.set('night');
  const record: EntitySaveRecord = {
    id: 'sleeping_mandrake',
    transform: { position: [position.x, 0, position.z], rotationY: 0 },
    components: { health: { health: 15, maxhealth: CONFIG.health } },
  };
  try {
    await context.registry.restoreAll({ [ID]: [record] });
    const inst = context.mandrake();
    const display = prefabDisplay(inst.transform.model)!;
    await display.artLoaded();
    inst.sg.goToState('plant');
    const clip = inst.sprite.sprite.value.clip;
    const appearance = inst.sprite.sprite.value.appearance;
    expect(clip).toMatchObject({ name: CONFIG.clips.plant.name });

    context.awake.set(false);
    await Promise.resolve();
    expect(inst.status.value).toBe('asleep');
    // The plant clip is 1.37 s; asleep, its animover does not come.
    scheduler.advance(10);
    expect(inst.sg.stateName).toBe('plant');
    context.awake.set(true);
    await Promise.resolve();
    await display.artLoaded();
    expect(inst.status.value).toBe('active');
    expect(inst.sg.stateName).toBe('plant');
    expect(inst.sprite.sprite.value.clip).toEqual(clip);
    expect(inst.sprite.sprite.value.appearance).toEqual(appearance);
    expect(context.registry.exportRecords()[ID]).toEqual([record]);
  } finally {
    context.dispose();
  }
});

it('round-trips the real c_spawn and c_save path, and refuses c_give', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position);
  first.world.cycle.set('night');
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  let records;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, id => first.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const spawned = first.mandrake();
    expect(spawned.sprite.sprite.value.clip).toMatchObject(IDLE);
    spawned.components.health.SetVal(7);
    scheduler.advance(5);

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
        components: { health: { health: 7, maxhealth: CONFIG.health } },
      },
    ]);
  } finally {
    first.dispose();
    inventory.dispose();
  }

  const second = setup(position);
  try {
    await second.registry.restoreAll({ [ID]: records! });
    const restored = second.mandrake();
    expect(restored.sg.stateName).toBe('idle');
    expect(restored.sprite.sprite.value.clip).toMatchObject(IDLE);
    expect(restored.components.health.currenthealth).toBe(7);
    expect(second.registry.exportRecords()[ID]).toEqual(records);
  } finally {
    second.dispose();
  }
});

it('follows a player it is picked near, and dies into a raw mandrake when picked by day', async () => {
  const position = new Vector3(0, 0, 0);
  const player = new PrefabInstance('wilson', new SpriteState({ name: '' }));
  player.addTag('player');
  player.setPosition(CONFIG.findLeader.range * WORLD_SCALE - 0.1, 0, 0);
  const context = setup(position, () => [player]);
  try {
    expect(await context.registry.spawn(ID)).toBe(true);
    const inst = context.mandrake();
    inst.onpicked(inst);
    expect(inst.sg.stateName).toBe('picked');
    // FindNewLeader: the closest living player within MANDRAKE_ACTIVE_FOLLOW_RANGE leads, which stops the search.
    expect(inst.components.follower.GetLeader()).toBe(player);
    expect(inst._findleadertask).toBeUndefined();

    // CheckDay, MANDRAKE_ACTIVE_CHECKDAY_DELAY after picking: by day the mandrake dies, and death's animover leaves the
    // raw mandrake holding the last frame of its death clip.
    context.update(CONFIG.checkDayDelay + 0.01);
    expect(inst.components.health.IsDead()).toBe(true);
    expect(inst.sg.stateName).toBe('death');
    inst.animstate.SetTime(inst.animstate.length - 1 / 60);
    context.update(1 / 30);
    expect(context.spawnPrefab).toHaveBeenCalledWith(MANDRAKE_ID, inst.position);
    expect(inst.isRemoved).toBe(true);
    const [item] = context.spawned;
    expect(item.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.death.clip, percent: 1 });
  } finally {
    player.remove();
    context.dispose();
  }
});

type ReplayStep =
  | { advance: number }
  | { animationDone: 'animover' | 'animqueueover' }
  | { event: string; data?: Record<string, unknown> }
  | { goToState: string }
  | { removeTarget: string };
type LuaValue = { kind: string; entity?: number; class?: string } | Record<string, unknown> | number | string | boolean;
interface LuaOperation {
  tick: number;
  kind: string;
  target: string;
  name: string;
  args: LuaValue[];
  entity?: number;
  returns?: LuaValue[];
  function?: { file: string; startLine: number; name?: string };
  source?: { file: string; line: number };
}
interface LuaReplayRecording {
  scenario: {
    name: string;
    queries?: { freezable?: { IsFrozen: boolean; IsThawing: boolean } };
    replay?: {
      startTick: number;
      burning?: boolean;
      leader?: string;
      entities?: { id: string; position: [number, number, number]; tags: string[] }[];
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
  await readFile(new URL('../../../tools/profile/snapshots/mandrake_active.json', import.meta.url), 'utf8'),
);
const REPLAYS = snapshot.recordings.filter(({ replay }) => replay).map(({ scenario }) => scenario.name);

/** The SG, brain and prefab functions the port declares with luaFunction under the Lua name or `function@<line>`. */
function luaFunctionName({ function: fn, name }: LuaOperation): string | undefined {
  if (!fn || name === '_ctor' || fn.file.startsWith('behaviours/') || fn.file.startsWith('prefabs/mandrake_inactive')) {
    return undefined;
  }
  const declared = [...snapshot.declarations.functions, ...snapshot.localFunctions].find(
    d => d.file === fn.file && d.startLine === fn.startLine,
  );
  // A named local function (commonstates.lua try_electrocute_onattacked) carries its Lua name.
  return declared?.name ?? fn.name ?? `function@${fn.startLine}`;
}
/**
 * SGMandrake.lua's timeline callbacks, which the recorder logs as `timeline` operations rather than function calls;
 * the port traces them under `function@<line>`, and braincommon.lua's closure at line 105 shares one of the names.
 */
const SG_TIMELINE_FUNCTIONS = new Set(['function@36', 'function@37', 'function@105', 'function@154', 'function@155']);
/**
 * The walk state's frame-7 footstep (SGMandrake.lua 155). Lua's UpdateState runs a state's timeline one tick after the
 * port's scheduler does (frame 3 at entry + 4 ticks), and checks the timeout first: walk's 8-frame timeout (walk_loop's
 * length) leaves the state on the tick frame 7 would run, so the recording never plays it. The port runs it at frame 7.
 */
const WALK_FOOTSTEP7 = 'function@155';
const RECORDED_NAMES = new Set(
  snapshot.recordings.flatMap(({ replay }) =>
    (replay?.operations ?? []).filter(op => op.kind === 'functionCall').map(op => luaFunctionName(op)),
  ),
);
RECORDED_NAMES.delete(undefined);

/** A recorded argument as the port passes it: the mandrake, a world position, a table without SG fields. */
function expectedValue(value: LuaValue | undefined, inst: PrefabInstance): unknown {
  if (value === undefined || (typeof value === 'object' && value.kind === 'nil')) {
    return undefined;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value.kind === 'reference' && value.entity === 1) {
    return inst;
  }
  if (value.kind === 'entity') {
    // A scenario entity, such as the leader, by the id the scenario gave it: the port's prefab.
    return expect.objectContaining({ prefab: (value as { id: string }).id });
  }
  if (value.kind === 'reference' || value.kind === 'object') {
    return expect.any(Object);
  }
  if (value.kind === 'Vector3') {
    const { x, y, z } = value as { x: number; y: number; z: number };
    return expect.objectContaining({
      x: expect.closeTo(x * WORLD_SCALE, 9),
      y: expect.closeTo(y * WORLD_SCALE, 9),
      z: expect.closeTo(z * WORLD_SCALE, 9),
    });
  }
  if (value.kind === 'table') {
    // A table nested past the recorder's serialization depth.
    return expect.any(Object);
  }
  const { state: _state, ...fields } = value as Record<string, unknown>;
  return expect.objectContaining(
    Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, expectedValue(field as LuaValue, inst)])),
  );
}
/** Lua's `a and b or c` yields nil where the port yields false; spawn_electrocute_fx's fx is not ported. */
function expectedReturn(op: LuaOperation, inst: PrefabInstance): unknown {
  const [value] = op.returns ?? [];
  if (luaFunctionName(op) === 'spawn_electrocute_fx') {
    return undefined;
  }
  if (typeof value === 'object' && value.kind === 'nil') {
    return expect.toSatisfy(returned => !returned);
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
 * The mandrake's component and entity calls a replay records: the locomotor its brain and stategraph drive, its burning
 * and the brain's facing. The frozen override build, the electrocute fx and Physics are not compared.
 */
const COMPARED_CALLS: Record<string, { prototype: object; methods: string[]; args?: boolean }> = {
  'components.locomotor': {
    prototype: LocoMotor.prototype,
    methods: ['StopMoving', 'Stop', 'GoToPoint', 'WalkForward'],
    args: true,
  },
  'components.burnable': { prototype: Burnable.prototype, methods: ['Ignite', 'Extinguish'] },
  inst: { prototype: MandrakeActiveInstance.prototype, methods: ['FacePoint'] },
};
type CallSource = 'brain' | 'stategraph';
/**
 * Calls the replay world records without simulating them: its burnable answers IsBurning from replay.burning, so
 * electrocute_pst's Ignite (burn_on_electrocute) sets nothing alight there; the port's would, and its fire damage would
 * start the brain's PanicTrigger.
 */
const SUNK_CALLS = new Set(['components.burnable.Ignite']);

/** Spy on the compared calls, each with who made it: the brain's behaviours or the stategraph and the entity. */
function recordComparedCalls() {
  const calls: { call: string; source: CallSource; args: unknown[] }[] = [];
  let brainDepth = 0;
  let callDepth = 0;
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
      let owner = prototype;
      while (!Object.hasOwn(owner, method)) {
        owner = Object.getPrototypeOf(owner);
      }
      const original = (owner as Record<string, (...args: unknown[]) => unknown>)[method];
      vi.spyOn(owner as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation(function (
        this: unknown,
        ...args: unknown[]
      ) {
        const sunk = SUNK_CALLS.has(`${target}.${method}`);
        if (!calledFromComponent()) {
          calls.push({
            call: `${target}.${method}`,
            source: brainDepth > 0 && callDepth === 0 ? 'brain' : 'stategraph',
            args,
          });
        }
        if (sunk) {
          return undefined;
        }
        callDepth++;
        try {
          return original.apply(this, args);
        } finally {
          callDepth--;
        }
      });
    }
  }
  return calls;
}

/** recorder.lua records only calls a traced Lua file makes, not a component calling a component. */
function calledFromComponent(): boolean {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  const caller = frames.find(frame => !/mandrake_active\.test\.ts|node_modules|tinyspy|@vitest/.test(frame));
  return caller !== undefined && /packages\/componets\/src\//.test(caller);
}
const luaCallSource = (op: LuaOperation): CallSource =>
  /^(behaviours|brains)\//.test(op.source?.file ?? '') ? 'brain' : 'stategraph';
function expectedCallArgs(op: LuaOperation, inst: PrefabInstance): unknown[] {
  return trimmed(
    op.args.map((arg, index) =>
      op.name === 'GoToPoint' && index === 0
        ? expectedValue({ ...(arg as object), kind: 'Vector3' }, inst)
        : expectedValue(arg, inst),
    ),
  );
}
/** The mandrake's own operations: entity 1 in the replay, not the item ondeath spawns. */
const own = (op: LuaOperation) => op.entity === undefined || op.entity === 1;

it.each(REPLAYS)('matches the original Lua mandrake_active replay %s', async name => {
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name)!;
  const input = recording.scenario.replay!;
  const { operations, secondsPerTick } = recording.replay!;
  const targets: PrefabInstance[] = [];
  const context = setup(new Vector3(), () => targets.filter(target => target.hasTag('player')));
  context.world.cycle.set('night');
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
    const inst = context.mandrake();
    // fn's own PlayAnimation("idle_loop") precedes the replay's graph.
    expect(play.mock.calls.shift()).toEqual([IDLE.name, false]);
    if (input.leader) {
      inst.components.follower.SetLeader(targets.find(target => target.prefab === input.leader));
    }
    const frozen = recording.scenario.queries?.freezable;
    if (frozen) {
      vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(frozen.IsFrozen);
      vi.spyOn(inst.components.freezable, 'IsThawing').mockReturnValue(frozen.IsThawing);
    }
    // replay.burning: the mandrake burns until the stategraph extinguishes it.
    vi.spyOn(inst.components.burnable, 'IsBurning').mockImplementation(
      () => input.burning === true && !componentCalls.some(({ call }) => call === 'components.burnable.Extinguish'),
    );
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
    const sounds: { event: string; footstep7: boolean }[] = [];
    vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(event => {
      sounds.push({ event, footstep7: calls.at(-1)?.name === WALK_FOOTSTEP7 });
    });

    const visits: { tick: number; path: string; name: string; result: unknown }[] = [];
    let tick = 0;
    for (const step of input.steps) {
      if ('advance' in step) {
        for (let i = 0; i < step.advance; i++) {
          context.update(secondsPerTick);
          tick++;
          if (inst.isRemoved) {
            continue;
          }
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
        inst.sg.goToState(step.goToState as MandrakeStateName);
      } else if ('removeTarget' in step) {
        targets.find(target => target.prefab === step.removeTarget)!.remove();
      } else {
        inst.PushEvent(step.event, step.data ? { ...step.data } : undefined);
      }
    }

    // State transitions, the mandrake's clips with their loop flag, and its sounds, in order.
    expect(transition.mock.calls.map(([state]) => state)).toEqual(
      operations.filter(op => op.kind === 'transition').map(op => op.name),
    );
    expect(play.mock.calls.map(([clip, loop]) => [clip, loop === true])).toEqual(
      operations
        .filter(op => own(op) && op.target === 'AnimState' && op.name === 'PlayAnimation')
        .map(({ args: [clip, loop] }) => [clip, loop === true]),
    );
    expect(sounds.filter(({ footstep7 }) => !footstep7).map(({ event }) => event)).toEqual(
      operations
        .filter(op => own(op) && op.target === 'SoundEmitter' && op.name === 'PlaySound')
        .map(({ args: [event] }) => event),
    );

    // Behaviour nodes: every node the Lua brain visited in a tick has the same name and kept result.
    const lastVisits = new Map<string, LuaOperation>();
    for (const op of operations.filter(op => op.kind === 'visit')) {
      lastVisits.set(`${op.tick} ${(op.args[0] as { path: string }).path}`, op);
    }
    expect(visits.length).toBeGreaterThan(0);
    for (const { tick, path, name, result } of visits) {
      const op = lastVisits.get(`${tick} ${path}`)!;
      expect([name, result], `tick ${tick} node ${path}`).toEqual([op.name, (op.args[0] as { after: string }).after]);
    }

    // Behaviour results and timeline effects: the compared calls by source, in order, with their arguments.
    const recordedCalls = operations.filter(
      op => own(op) && op.kind === 'call' && COMPARED_CALLS[op.target]?.methods.includes(op.name),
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
          const args = ported[index].args.map(arg => (arg === false ? undefined : arg));
          expect(trimmed(args), `${op.target}.${op.name} #${index}`).toEqual(expectedCallArgs(op, inst));
        }
      }
    }

    // ondeath: SpawnPrefab("mandrake") holding its death clip, then the mandrake's Remove; oncooked's cookedmandrake
    // is not ported, so it only removes the mandrake.
    const spawns = operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab').map(op => op.args[0]);
    const removed = operations.some(op => own(op) && op.target === 'inst' && op.name === 'Remove');
    expect(context.spawnPrefab.mock.calls.map(([prefab]) => prefab)).toEqual(
      spawns.filter(prefab => prefab === MANDRAKE_ID),
    );
    expect(inst.isRemoved).toBe(removed);
    if (spawns.includes(MANDRAKE_ID)) {
      expect(context.spawned[0].sprite.sprite.value.clip).toMatchObject({ name: CONFIG.death.clip, percent: 1 });
    }

    // Function level: the SG, brain and prefab functions the recorder saw, in order, with arguments and returns.
    const expected = operations
      .filter(op => op.kind === 'functionCall' && luaFunctionName(op) !== undefined)
      .map(op => ({
        name: luaFunctionName(op)!,
        args: trimmed(op.args.map(arg => expectedValue(arg, inst))),
        returns: expectedReturn(op, inst),
      }));
    const actual = calls
      .filter(call => RECORDED_NAMES.has(call.name) && !(SG_TIMELINE_FUNCTIONS.has(call.name) && call.args.length > 0))
      .map(({ name, args, returns }) => ({ name, args: trimmed(args), returns }));
    expect(actual.map(call => call.name)).toEqual(expected.map(call => call.name));
    for (const [index, call] of actual.entries()) {
      const { args, returns } = expected[index];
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
