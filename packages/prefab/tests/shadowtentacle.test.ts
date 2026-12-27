import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { ShadowtentacleStateName } from '../../stategraphs/src/SGshadowtentacle';
import { addComponent } from '../src/components';
import { SHADOWTENTACLE_CONFIG as CONFIG } from '../src/generated/shadowtentacle.schema';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { SHADOWTENTACLE_ID as ID, type ShadowtentacleInstance, shadowtentaclePrefabs } from '../src/shadowtentacle';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

const position = new Vector3(3, 0, -6);

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(shadowtentaclePrefabs({}));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.shadowtentacles);
  return {
    area,
    fetch,
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      area.dispose();
      unbindGrid();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('draws the black tentacle_arm at half size and alpha, and keeps its clip across a tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const tentacle = context.prefabs.spawn(ID, position) as ShadowtentacleInstance;
    const state = () => tentacle.sprite.sprite.value;
    expect(tentacle.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    await vi.waitFor(() => expect(tentacle.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          bank: CONFIG.bank,
          buildArchives: CONFIG.buildArchives,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.build}.zip`]),
    );
    const check = () => {
      expect(tentacle.animstate.animation.value).toMatchObject({ name: 'idle', loop: true });
      expect(tentacle.transform.model.scale.toArray()).toEqual([CONFIG.scale, CONFIG.scale, CONFIG.scale]);
      expect(state()).toMatchObject({ opacity: CONFIG.multColour[3] });
    };
    // SetStateGraph's idle queues the loop behind the frame the constructor plays.
    scheduler.advance(CONFIG.clipSeconds.idle + 0.01);
    check();
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(tentacle.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(tentacle.status.value).toBe('active'));
    check();
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, is no item, is not saved, and is gone after its life', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const tentacle = context.prefabs.instances(ID).next().value as ShadowtentacleInstance;
    expect(tentacle.persists).toBe(false);
    expect(context.registry.exportRecords()[ID] ?? []).toEqual([]);
    scheduler.advance(CONFIG.lifetime - 0.1);
    expect([tentacle.sg.stateName, tentacle.isRemoved]).toEqual(['idle', false]);
    scheduler.advance(0.2);
    expect(tentacle.isRemoved).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  health?: { dead: boolean };
  aggro?: { self: boolean; canTarget?: boolean };
}
interface ReplayStep {
  advance?: number;
  animationDone?: 'animover' | 'animqueueover';
  goToState?: ShadowtentacleStateName;
  event?: string;
  target?: string | false;
  instanceField?: ['owner', string];
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      random: number;
      entities: ReplayEntity[] | Record<string, never>;
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/shadowtentacle.json', import.meta.url), 'utf8'),
);

/** What the tentacle does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
const id = (value: unknown) => (typeof value === 'string' ? value : 'none');

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind !== 'call') {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'components.combat.TryAttack':
      case 'components.combat.DoAttack':
        return line(o.name, id(o.args[0]));
      case 'components.combat.StartAttack':
      case 'inst.Remove':
      case 'Physics.ClearCollisionMask':
        return line(o.name);
      case 'inst.RemoveTag':
        return line(o.name, o.args[0]);
      case 'target.pig.combat.SetTarget':
        return line('aggro owner');
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
      case 'AnimState.OverrideSymbol':
      case 'AnimState.ClearOverrideSymbol':
        return line(o.name, ...o.args);
      default:
        return [];
    }
  });
}

/** Drives the TS tentacle with a scenario's steps. */
function replay(context: Context, { scenario, replay: recorded }: Recording): Trace {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const trace: Trace = [];
  let tick = 0;
  const line = (...parts: unknown[]) => trace.push([parts.join(' '), tick]);
  /** Records the calls of `method` as `args` shows them, then runs it. */
  const spy = (on: object, method: string, args: (...args: never[]) => unknown[]) => {
    const methods = on as Record<string, (...args: never[]) => unknown>;
    const call = methods[method].bind(on);
    vi.spyOn(methods, method).mockImplementation((...values: never[]) => {
      line(...args(...values));
      return call(...values);
    });
  };

  scheduler.advance(input.startTick * dt - scheduler.now);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  const targets = new Map<string, PrefabInstance>();
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  for (const method of ['PlayAnimation', 'PushAnimation'] as const) {
    const call = AnimPlayback.prototype[method];
    vi.spyOn(AnimPlayback.prototype, method).mockImplementation(function (this: AnimPlayback, clip, loop) {
      line(method, clip, loop === true);
      call.call(this, clip, loop);
      this.pause();
    });
  }
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((...args: unknown[]) =>
    line('PlaySound', ...args)) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => void line('KillSound', name));

  const inst = context.prefabs.spawn(ID, position) as ShadowtentacleInstance;
  const { combat, freezable } = inst.components;
  const targetId = () => [...targets].find(([, entity]) => entity === combat.target)?.[0] ?? 'none';
  for (const { id: name, position: where, health, aggro } of Array.isArray(input.entities) ? input.entities : []) {
    const entity = new PrefabInstance(name, new SpriteState({ name: '', none: true }));
    entity.copyPosition(new Vector3(...where).multiplyScalar(WORLD_SCALE).add(position));
    context.prefabs.track(entity);
    if (health) {
      addComponent(entity, 'health', Health).SetMaxHealth(1000);
    }
    // The recording's wall has no combat component; a real blow needs one, which targets nothing.
    const own = addComponent(entity, 'combat', Combat);
    if (aggro) {
      // Held on the tentacle or off it for the whole scenario, as the recorded stand-in answers.
      vi.spyOn(own, 'TargetIs').mockReturnValue(aggro.self);
      vi.spyOn(own, 'CanTarget').mockReturnValue(aggro.canTarget !== false);
      vi.spyOn(own, 'GetAttacked').mockReturnValue(true);
      vi.spyOn(own, 'SetTarget').mockImplementation(target => {
        expect(target).toBe(inst.owner);
        line('aggro owner');
      });
    }
    targets.set(name, entity);
  }
  spy(combat, 'TryAttack', () => ['TryAttack', targetId()]);
  spy(combat, 'DoAttack', () => ['DoAttack', targetId()]);
  spy(combat, 'StartAttack', () => ['StartAttack']);
  spy(inst.physics, 'ClearCollisionMask', () => ['ClearCollisionMask']);
  spy(inst.AnimState, 'OverrideSymbol', (...args) => ['OverrideSymbol', ...args]);
  spy(inst.AnimState, 'ClearOverrideSymbol', (...args) => ['ClearOverrideSymbol', ...args]);
  spy(inst.sg, 'removeStateTag', tag => ['RemoveTag', tag]);
  if (scenario.name === 'replay-frozen') {
    vi.spyOn(freezable, 'IsFrozen').mockReturnValue(true);
    vi.spyOn(freezable, 'IsThawing').mockReturnValue(false);
  }
  inst.onRemove(() => void line('Remove'));
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  trace.length = 0;
  inst.sg.goToState('idle');

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.animationDone) {
      inst.PushEvent(step.animationDone);
    } else if (step.event) {
      inst.PushEvent(step.event);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState);
    } else if (step.target !== undefined) {
      combat.SetTarget(step.target === false ? undefined : targets.get(step.target));
    } else if (step.instanceField) {
      inst.owner = targets.get(step.instanceField[1]);
    } else {
      throw new Error(`Unhandled replay step ${JSON.stringify(step)}`);
    }
  }
  return [...trace];
}

it.each(
  lua.recordings.filter(recording => recording.replay).map(recording => [recording.scenario.name, recording] as const),
)('%s: does what the original Lua does', async (_name, recording) => {
  const context = await setup();
  try {
    const trace = replay(context, recording);
    const expected = recordedTrace(recording.replay!.operations);
    expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
    // Lua adds up timeinstate tick by tick, so 7 / 30 s falls just short on the 7th tick and FrameEvent(7) and (17) run
    // one tick later than the TS deadline. Everything else is on the same tick.
    trace.forEach(([value, at], i) =>
      expect(expected[i][1] - at, `${value} at ${at}, Lua ${expected[i][1]}`).toBe(
        value.startsWith('DoAttack') || value === 'aggro owner' ? 1 : 0,
      ),
    );
  } finally {
    context.dispose();
  }
});
