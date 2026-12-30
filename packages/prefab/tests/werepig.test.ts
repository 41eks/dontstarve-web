import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import {
  expectNear,
  isBrain,
  luaValue,
  plainValue,
  results,
  trimmed,
  type DeclaredFunction,
  type FunctionCall,
  type Operation,
  type Visit,
} from '../../../tests/fixtures/luaReplay';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { testItem } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import type { BehaviourNode } from '../../behaviours/src/behaviourtree';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Edible } from '../../componets/src/edible';
import { Health } from '../../componets/src/health';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { Named } from '../../componets/src/named';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { MOONPIG_CONFIG } from '../src/generated/moonpig.schema';
import { PIGMAN_CONFIG } from '../src/generated/pigman.schema';
import { PigmanInstance, pigmanPrefabs, SetWerePig } from '../src/pigman';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

type PigId = 'pigman' | 'moonpig';
type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags?: string[];
  prefab?: string;
  health?: { dead: boolean };
  combat?: { target?: string; defaultdamage?: number };
  electricattacks?: boolean;
  food?: boolean;
  named?: string;
  timers?: string[];
  workable?: string;
}
interface ReplayStep {
  advance?: number;
  animationDone?: string;
  brainCall?: 'ForcePetrify';
  componentCall?: [string, string, ...unknown[]];
  componentField?: [string, string, unknown];
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  goToState?: string;
  locomotor?: [string, ...unknown[]];
  moveTarget?: [string, ...Triple];
  random?: number;
  removeTarget?: string;
  target?: string | false;
}
interface Recording {
  scenario: {
    name: string;
    queries?: { freezable?: { IsFrozen: boolean } };
    steps?: { registeredCallback?: string }[];
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      locations?: { home?: Triple };
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}

const position = new Vector3(3, 0, -6);
const CONFIGS = { pigman: PIGMAN_CONFIG, moonpig: MOONPIG_CONFIG } as const;
const declaredNames = new Map<string, string>();
const recordings = (
  await Promise.all(
    (['pigman', 'moonpig'] as const).map(async prefab => {
      const snapshot: {
        recordings: Recording[];
        declarations: { functions: DeclaredFunction[] };
        localFunctions: DeclaredFunction[];
      } = JSON.parse(
        await readFile(new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'),
      );
      for (const { file, name, startLine } of [...snapshot.declarations.functions, ...snapshot.localFunctions]) {
        declaredNames.set(`${file}:${startLine}`, name);
      }
      return snapshot.recordings
        .filter(r => r.replay && r.scenario.name.startsWith('replay-'))
        .map(r => [prefab as PigId, r.scenario.name, r] as const);
    }),
  )
).flat();

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const physics = new World();
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  mockWorldFx(fx);
  const spawnLoot = vi.fn(() => undefined);
  mockItemSpawner(spawnLoot);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  prefabs.register(
    pigmanPrefabs({
      physics,
      restoreItem: () => {
        throw new Error('The replays hold no saved item');
      },
      FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }),
    } as never),
  );
  return {
    fx,
    player,
    prefabs,
    spawnLoot,
    dispose() {
      prefabs.dispose();
      displays.dispose();
      player.remove();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;
let stopTrace: (() => void) | undefined;

afterEach(() => {
  stopTrace?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The Lua function a functionCall operation called, as luaFunction declares it (hound.test.ts). */
function calledName({ function: fn, name }: Operation): string | undefined {
  if (!fn || name === '_ctor' || !/^(brains|stategraphs|prefabs)\//.test(fn.file)) {
    return undefined;
  }
  const called = fn.name ?? declaredNames.get(`${fn.file}:${fn.startLine}`) ?? `function@${fn.startLine}`;
  // commonstates.lua's unnamed functions build the handlers of a graph file as it loads.
  if (fn.file === 'stategraphs/commonstates.lua' && called.startsWith('function@')) {
    return undefined;
  }
  // Brain methods and braincommon.lua's node builders are compared by the tree they build.
  return called.includes(':') || called.startsWith('BrainCommon.') ? undefined : called;
}

const RETURN_DIST = MOONPIG_CONFIG.tuning.MOONPIG_RETURN_DIST * WORLD_SCALE;
/** IsNearMoonBase's distance, which the port passes in world units. */
const isLength = (call: LuaCall, index: number) => call.name === 'IsNearMoonBase' && index === 1;

/** Drives the TS pig with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, prefab: PigId, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, PrefabInstance>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  let tick = 0;
  let random = input.random;
  scheduler.advance(input.startTick * dt);
  const worked: [string, number, number][] = [];
  for (const e of input.entities ?? []) {
    const entity: PrefabInstance = e.food
      ? testItem({ itemId: 'meat', count: 1 })
      : e.id === 'player'
        ? context.player
        : new PrefabInstance(e.prefab ?? e.id, new SpriteState({ name: '', none: true }));
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    entity.entityId ??= `replay:${e.id}`;
    if (e.food) {
      const edible = entity.components.edible ?? addComponent(entity as never, 'edible', Edible as never);
      (edible as Edible).foodtype = 'MEAT';
    }
    e.tags?.forEach(tag => entity.addTag(tag));
    if (e.health) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
      addComponent(entity, 'combat', Combat);
    }
    if (e.electricattacks) {
      Object.assign(entity.components, { electricattacks: {} });
    }
    if (e.named) {
      addComponent(entity as never, 'named', Named as never);
      (entity.components as unknown as { named: Named }).named.SetName(e.named);
      addComponent(entity as never, 'inventory', Inventory as never, 15 as never);
    }
    if (e.workable) {
      const workable = addComponent(entity as never, 'workable', Workable as never) as unknown as Workable;
      workable.SetWorkAction(e.workable as never);
      workable.SetWorkLeft(1000);
      vi.spyOn(workable, 'WorkedBy').mockImplementation((_, amount) => {
        worked.push([e.id, amount as number, tick]);
        return undefined as never;
      });
    }
    if (e.timers) {
      const timer = addComponent(entity as never, 'timer', Timer as never) as unknown as Timer;
      e.timers.forEach(name => timer.StartTimer(name, 1000));
    }
    targets.set(e.id, entity);
  }
  if (!targets.has('player')) {
    context.player.addTag('playerghost');
  }
  vi.spyOn(PigmanInstance.prototype, 'random').mockImplementation(() => random);
  vi.spyOn(Math, 'random').mockImplementation(() => random);

  let done = false;
  let inst: PigmanInstance | undefined;
  const own = (playback: AnimPlayback) => inst === undefined || playback === inst.animstate;
  const animations: [string, string, boolean][] = [];
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    if (own(this)) {
      done = false;
      animations.push(['PlayAnimation', clip, loop === true]);
    }
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    animations.push(['PushAnimation', clip, loop === true]);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  vi.spyOn(AnimPlayback.prototype, 'resume').mockImplementation(() => {});
  const sounds: [string, number][] = [];
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
    sounds.push([path, tick]);
  }) as never);
  const states: [string, number][] = [];
  const traced: { call: LuaCall; tick: number; states: number; animations: number }[] = [];
  stopTrace = traceLuaCalls(call => traced.push({ call, tick, states: states.length, animations: animations.length }));
  const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
  const enterState = graph.enterState;
  vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, name, params) {
    states.push([name, tick]);
    enterState.call(this, name, params);
  });

  // The recording's knownlocations only notes what the brain remembers.
  const remember = KnownLocations.prototype.RememberLocation;
  vi.spyOn(KnownLocations.prototype, 'RememberLocation').mockImplementation(() => {});
  inst = context.prefabs.spawn(prefab, position) as PigmanInstance;
  // The recording begins with the graph under test: SetWerePig, as the scenario's registered callback, has set it.
  const restart = () => {
    states.length = 0;
    animations.length = 0;
    traced.length = 0;
    sounds.length = 0;
  };
  if (scenario.steps?.some(step => step.registeredCallback === 'SetOnWereFn')) {
    inst.addTag('werepig');
    restart();
    SetWerePig(inst);
    traced.length = 0;
  }
  inst.animstate.pause();
  // common plays idle_loop before the graph starts, and the recording begins with the graph.
  while (animations[0]?.[1] === MOONPIG_CONFIG.initialClip) {
    animations.shift();
    traced.forEach(entry => entry.animations--);
  }
  const { combat, health, knownlocations } = inst.components;
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
  }
  if (input.locations?.home) {
    remember.call(knownlocations, 'home', at(input.locations.home));
  }
  const visits: Visit[] = [];
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  } else {
    const brain = inst.brain as unknown as { _Start_Internal(): void };
    const start = brain._Start_Internal.bind(brain);
    const watch = (node: BehaviourNode, path: string) => {
      const visit = node.Visit.bind(node);
      node.Visit = () => {
        visit();
        visits.push([path, String(node.status), tick]);
      };
      node.children?.forEach((child, i) => watch(child, `${path}.${i + 1}`));
    };
    vi.spyOn(brain, '_Start_Internal').mockImplementation(() => {
      start();
      watch(inst!.brain!.bt!.root, '1');
    });
    if (inst.brain!.bt) {
      watch(inst.brain!.bt.root, '1');
    }
  }
  for (const e of input.entities ?? []) {
    if (e.combat) {
      const own = targets.get(e.id)!.components.combat!;
      own.SetDefaultDamage(e.combat.defaultdamage!);
      if (e.combat.target === 'self') {
        own.SetTarget(inst);
      }
    }
  }
  // The recording's sleeper only notes the call.
  vi.spyOn(inst.components.sleeper, 'GoToSleep').mockImplementation(() => {});
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  // The recording's combat only notes the hit, its health does not die of a Kill, and its Remove leaves the inst.
  const attacks: [unknown, number][] = [];
  vi.spyOn(combat, 'DoAttack').mockImplementation(((target: unknown) => {
    // The recording names the target a DoAttack() without one hits.
    attacks.push([idOf(target ?? combat.target), tick]);
  }) as never);
  const shares: [unknown, number][] = [];
  const ShareTarget = combat.ShareTarget.bind(combat);
  vi.spyOn(combat, 'ShareTarget').mockImplementation(((...args: Parameters<typeof ShareTarget>) => {
    shares.push([[idOf(args[0]), Number((args[1] / WORLD_SCALE).toFixed(6)), args[3]], tick]);
    return ShareTarget(...args);
  }) as never);
  const kills: [unknown, number][] = [];
  vi.spyOn(health, 'Kill').mockImplementation(() => {
    kills.push([true, tick]);
  });
  const performed: [boolean, number][] = [];
  const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
  vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
    const result = PerformBufferedAction();
    performed.push([Boolean(result), tick]);
    return result;
  });
  // replay.lua: a replay action is already within reach, so the locomotor hands it to the entity at once.
  vi.spyOn(inst.components.locomotor, 'PushAction').mockImplementation(action =>
    inst!.PushBufferedAction(action as never),
  );
  const removed: number[] = [];
  inst.onRemove(() => removed.push(tick));

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the components' OnUpdate, then the stategraph and brain ticks scheduler.advance runs.
        Update(dt);
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        if (!inst.isRemoved) {
          // The recording's Physics does not move the inst.
          inst.copyPosition(position);
        }
      }
    } else if (step.goToState) {
      (inst.sg as { goToState(name: string, data?: unknown): void }).goToState(step.goToState, step.data);
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      for (const { call } of traced) {
        if (call.returns instanceof Vector3) {
          call.returns = call.returns.clone();
        }
      }
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.random !== undefined) {
      ({ random } = step as { random: number });
    } else if (step.target !== undefined) {
      combat.SetTarget(step.target === false ? undefined : targets.get(step.target));
    } else if (step.brainCall) {
      (inst.brain as unknown as { ForcePetrify(): void })[step.brainCall]();
    } else if (step.componentField) {
      const [, , value] = step.componentField;
      combat.lastwasattackedtime = value === 'now' ? scheduler.now : (value as number);
    } else if (step.componentCall?.[0] === 'entitytracker') {
      const [, , name, target] = step.componentCall;
      inst.components.entitytracker.TrackEntity(name as string, targets.get(target as string)!);
    } else if (step.componentCall?.[1] === 'TriggerDelta') {
      inst.components.werebeast!.TriggerDelta(step.componentCall[2] as number);
    } else if (step.componentCall?.[1] === 'SetNormal') {
      inst.components.werebeast!.SetNormal();
    } else if (step.locomotor) {
      const [method, ...args] = step.locomotor;
      (inst.components.locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  return {
    inst,
    tick,
    traced,
    idOf,
    states,
    animations,
    sounds,
    attacks,
    shares,
    kills,
    performed,
    removed,
    visits,
    worked,
  };
}

it.each(recordings)('replays %s %s as the Lua recording does', async (prefab, name, recording) => {
  const context = await setup();
  try {
    const run = await replay(context, prefab, recording);
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (target: string, ...names: string[]) =>
      own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    if (name === 'replay-run') {
      // The run's timeout and the Stop fall on one tick here; Lua's float sum reaches the timeout on the next, too late.
      const stop = run.states.findIndex(([state]) => state === 'run_stop');
      expect(run.states[stop - 1]).toEqual(['run', run.states[stop][1]]);
      run.states.splice(stop - 1, 1);
      for (const call of run.traced) {
        call.states -= Number(call.states > stop - 1);
      }
    } else if (name === 'replay-attack-interrupted') {
      // Likewise the frame 10 swhoosh and the death.
      const [sound, at] = run.sounds.shift()!;
      expect([sound, at]).toEqual(['dontstarve_DLC001/creatures/bearger/swhoosh', run.states.at(-1)![1]]);
    }
    // A state's timeout or timeline frame may fall a tick apart from Lua's (hound.test.ts); the order holds.
    expectNear(
      run.states,
      own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick]),
    );
    expect(run.animations).toEqual(
      calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [o.name, o.args[0], o.args[1] === true]),
    );
    const id = (value: unknown) => (luaValue(value) === null ? undefined : value);
    const expectNearToEnd = (actual: [unknown, number][], expected: [unknown, number][]) => {
      const both = Math.min(actual.length, expected.length);
      for (const [value, at] of [...actual.slice(both), ...expected.slice(both)]) {
        expect(at, `${value} on one side only`).toBeGreaterThanOrEqual(run.tick - 3);
      }
      expectNear(actual.slice(0, both), expected.slice(0, both));
    };
    expectNearToEnd(
      run.sounds,
      calls('SoundEmitter', 'PlaySound').map(o => [o.args[0], o.tick]),
    );
    expectNearToEnd(
      run.attacks,
      calls('components.combat', 'DoAttack').map(o => [id(o.args[0]), o.tick]),
    );
    expectNear(
      run.shares,
      calls('components.combat', 'ShareTarget').map(o => [[id(o.args[0]), o.args[1], o.args[2]], o.tick]),
    );
    expectNear(
      run.worked.map(([target, amount, at]) => [[target, amount], at]),
      own
        .filter(o => o.kind === 'call' && o.name === 'WorkedBy')
        .map(o => [[o.target!.split('.')[1], o.args[1]], o.tick]),
    );
    // The recording's Remove leaves the inst in place, so only the first one counts.
    const last = run.removed.length ? run.removed[0] - 2 : run.tick - 1;
    expectNear(
      run.removed.map(at => ['Remove', at]),
      calls('inst', 'Remove')
        .slice(0, 1)
        .map(o => ['Remove', o.tick]),
    );
    expectNear(
      run.kills,
      calls('components.health', 'Kill').map(o => [true, o.tick]),
    );
    expectNear(
      run.performed,
      own.filter(o => o.kind === 'actionResult').map(o => [o.args[0] === true, o.tick]),
    );

    const visits = own
      .filter(o => o.kind === 'visit')
      .map(o => {
        const { path, after } = o.args[0] as { path: string; after: string };
        return [path, after, o.tick] as Visit;
      });
    expect(results(run.visits, last)).toEqual(results(visits, last));

    // Function level, as hound.test.ts compares it: the stategraph's and the prefab's calls in their order, between the
    // same transitions and clips, and what each function of the brain was asked and answered.
    const plain = (value: unknown): unknown =>
      // knownlocations.ts keeps a location as a plain point.
      plainValue(
        typeof value === 'object' && value !== null && 'x' in value && !(value instanceof Vector3)
          ? new Vector3().copy(value as Vector3)
          : value,
        run.inst,
        run.idOf,
        position,
      );
    const luaCalls: FunctionCall[] = [];
    let states = 0;
    let animations = 0;
    for (const o of own) {
      if (o.kind === 'transition') {
        states++;
      } else if (o.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(o.name)) {
        animations++;
      } else if (o.kind === 'functionCall' && calledName(o) !== undefined) {
        const called = calledName(o)!;
        const returns = called === 'spawn_electrocute_fx' ? null : luaValue(o.returns?.[0]);
        const args = trimmed(o.args.map(luaValue));
        luaCalls.push({ name: called, args, returns, states, animations, tick: o.tick, brain: isBrain(o) });
      }
    }
    const recordedNames = new Set(luaCalls.map(call => call.name));
    const brainNames = new Set(luaCalls.filter(call => call.brain).map(call => call.name));
    const portCalls: FunctionCall[] = run.traced
      // The recording begins with the graph.
      .filter(({ call, states: entered }) => entered > 0 && recordedNames.has(call.name))
      // The recording's combat does not ask the keep target function, which alone passes MOONPIG_RETURN_DIST.
      .filter(({ call }) => call.name !== 'IsNearMoonBase' || call.args[1] !== RETURN_DIST)
      .map(({ call, ...at }) => ({
        ...at,
        name: call.name,
        // SetNormalPig also takes the world the port's prefabs are made with.
        args: trimmed(
          (call.name === 'SetNormalPig' ? call.args.slice(0, 1) : call.args).map((arg, i) =>
            plain(isLength(call, i) ? (arg as number) / WORLD_SCALE : arg),
          ),
        ),
        returns: plain(call.returns),
        brain: brainNames.has(call.name),
      }));
    const ended = (call: FunctionCall) => call.tick <= last;
    const graphCalls = (calls: FunctionCall[]) =>
      calls.filter(call => !call.brain && ended(call)).map(({ tick: _tick, brain: _brain, ...call }) => call);
    expect(graphCalls(portCalls)).toEqual(graphCalls(luaCalls));
    const answers = (calls: FunctionCall[]) => {
      const byName: Record<string, unknown[]> = {};
      for (const { name: called, args, returns } of calls.filter(call => call.brain && ended(call))) {
        const list = (byName[called] ??= []);
        if (JSON.stringify(list.at(-1)) !== JSON.stringify([args, returns])) {
          list.push([args, returns]);
        }
      }
      return byName;
    };
    expect(answers(portCalls)).toEqual(answers(luaCalls));

    const { loot } = CONFIGS.moonpig;
    if (name === 'replay-death') {
      expect(context.spawnLoot.mock.calls.map(([dropped]: unknown[]) => dropped)).toEqual(loot);
    } else if (name === 'replay-charge') {
      expect(context.fx.spawn.mock.calls[0]).toEqual([
        'mining_fx',
        run.inst.position.clone().setX(position.x + 2 * WORLD_SCALE),
      ]);
    } else if (name === 'replay-moontransformed') {
      expect(run.inst.components.named.name).toBe('Porkchop');
    }
  } finally {
    context.dispose();
  }
});
