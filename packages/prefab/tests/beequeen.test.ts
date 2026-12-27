import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { LocoMotor } from '../../componets/src/locomotor';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { BEEGUARD_ID, BeeGuardInstance } from '../src/beeguard';
import { BEEQUEEN_ID, BeeQueenInstance, beeQueenPrefabs } from '../src/beequeen';
import { addComponent } from '../src/components';
import { BEEGUARD_CONFIG } from '../src/generated/beeguard.schema';
import { BEEQUEEN_CONFIG as CONFIG } from '../src/generated/beequeen.schema';
import { HONEY_TRAIL_CONFIG } from '../src/generated/honey_trail.schema';
import { HONEY_TRAIL_ID, type HoneyTrailInstance } from '../src/honey_trail';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

/** AllPlayers of a replay with several players; the ported world has one. */
const players = vi.hoisted((): PrefabInstance[] => []);
vi.mock(import('../src/simutil'), async importOriginal => {
  const original = await importOriginal();
  return {
    ...original,
    FindPlayersInRange: (at, range, isalive, world) =>
      players.length > 0
        ? players.filter(player => player.getPosition().distanceTo(at) < range)
        : original.FindPlayersInRange(at, range, isalive, world),
  };
});

const position = new Vector3(3, 0, -6);
const thing = (id: string) => new PrefabInstance(id, new SpriteState({ name: '', none: true }));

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
  const world = bindTestWorld(area.query);
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  const shakeCamera = vi.fn();
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  /** SpawnPrefab of the guards and the honey, which a replay hands its own stand-ins for. */
  const spawnPrefab = vi.fn((prefab: string, at: Vector3): PrefabInstance => prefabs.spawn(prefab, at));
  prefabs.register(
    beeQueenPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: fx as never,
      player: playerDisplay.model,
      worldEvents: { on: () => () => {} } as never,
      isPassableAtPoint: () => true,
      isOceanAtPoint: () => false,
      spawnLoot: (() => undefined) as never,
      spawnPrefab: (prefab, at) => spawnPrefab(prefab, at as Vector3),
      shakeCamera,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.beeQueens);
  registry.registerPrefabs(PREFAB_DEFINITIONS.beeGuards);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    shakeCamera,
    spawnPrefab,
    queen: (id: string) => prefabs.get(id) as BeeQueenInstance,
    guard: (id: string) => prefabs.get(id) as BeeGuardInstance,
    dispose() {
      registry.dispose();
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

afterEach(() => {
  players.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const transform: EntitySaveRecord['transform'] = { position: [3, 0, -6], rotationY: 0 };
const savedQueen: EntitySaveRecord = {
  id: 'saved:queen',
  transform,
  components: {
    boost: 60,
    // Past the first two health triggers.
    health: { health: 10000, maxhealth: CONFIG.tuning.BEEQUEEN_HEALTH },
    knownlocations: { locations: [{ name: 'spawnpoint', x: 3, y: 0, z: -6 }] },
    timer: { timers: { spawnguards_cd: { timeleft: 5, paused: false, initial_time: 7 } } },
    freezable: { extraresist: 2 },
  },
};
const savedGuard: EntitySaveRecord = {
  id: 'saved:guard',
  transform: { position: [4, 0, -6], rotationY: 0 },
  components: {
    health: { health: 100, maxhealth: BEEGUARD_CONFIG.tuning.BEEGUARD_HEALTH },
    knownlocations: { locations: [{ name: 'queenoffset', x: 1, y: 0, z: 0 }] },
    entitytracker: { entities: [{ name: 'queen', GUID: 'saved:queen' }] },
  },
};

it('loads a saved queen with her guard in her army, and both are the same after their tile sleeps', async () => {
  const context = {
    grounded: true,
    transform: (value: EntitySaveRecord['transform']) => value,
  } as never;
  const parse = PREFAB_DEFINITIONS.beeQueens.parseComponents;
  expect(parse(savedQueen.components, BEEQUEEN_ID, context)).toEqual(savedQueen.components);
  expect(PREFAB_DEFINITIONS.beeGuards.parseComponents(savedGuard.components, BEEGUARD_ID, context)).toEqual(
    savedGuard.components,
  );
  expect(() => parse({ ...savedQueen.components, hivebase: 1 }, BEEQUEEN_ID, context)).toThrow('unsupported field');
  const s = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await s.registry.restoreAll({ [BEEQUEEN_ID]: [savedQueen], [BEEGUARD_ID]: [savedGuard] });
    const queen = s.queen('saved:queen');
    const guard = s.guard('saved:guard');
    expect(queen.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(guard.listTags()).toEqual(expect.arrayContaining([...BEEGUARD_CONFIG.tags]));
    expect(queen.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip });
    expect(guard.sprite.sprite.value.clip).toMatchObject({ name: BEEGUARD_CONFIG.initialClip, loop: true });
    // 10000 / 22500 is phase 3; the boost she was saved with still wears off.
    const { commander, freezable, health, timer } = queen.components;
    expect([queen.focustarget_cd, queen.spawnguards_cd, health.currenthealth, freezable.extraresist]).toEqual([
      CONFIG.tuning.BEEQUEEN_FOCUSTARGET_CD[2],
      CONFIG.tuning.BEEQUEEN_SPAWNGUARDS_CD[2],
      10000,
      2,
    ]);
    expect(timer.GetTimeLeft('spawnguards_cd')).toBeCloseTo(5);
    expect(commander.trackingdist).toBeCloseTo(60 * WORLD_SCALE);
    expect(commander.GetAllSoldiers()).toEqual([guard]);
    expect(guard.GetQueen(guard)).toBe(queen);
    await vi.waitFor(() => expect([queen.sprite.loaded, guard.sprite.loaded]).toEqual([true, true]));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archives[0],
          extraAnimationArchives: CONFIG.archives.slice(1),
          buildArchives: [`${CONFIG.build}.zip`, 'frozen.zip'],
          bank: CONFIG.bank,
        }),
        expect.objectContaining({ animationArchive: BEEGUARD_CONFIG.archives[0], bank: BEEGUARD_CONFIG.bank }),
      ]),
    );
    expect(s.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        ...[...CONFIG.archives, `${CONFIG.build}.zip`, ...BEEGUARD_CONFIG.archives].map(
          name => `/dst/data/anim/${name}`,
        ),
      ]),
    );

    await s.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect([queen.status.value, guard.status.value]).toEqual(['asleep', 'asleep']));
    scheduler.advance(1);
    await s.area.visit(position);
    await vi.waitFor(() => expect([queen.status.value, guard.status.value]).toEqual(['active', 'active']));
    // Back on screen within ten seconds, neither leaves.
    expect([queen._sleeptask, guard._sleeptask]).toEqual([undefined, undefined]);
    expect(queen.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip });
    expect(health.currenthealth).toBe(10000);
  } finally {
    s.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save with her guards and not her honey', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const s = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  try {
    const run = (command: string) => executeDebugCommand(command, inventory, p => s.registry.spawn(p));
    expect((await run(`c_spawn("${BEEQUEEN_ID}")`)).ok).toBe(true);
    expect((await run(`c_give("${BEEQUEEN_ID}")`)).ok).toBe(false);
    expect((await run(`c_spawn("${BEEGUARD_ID}")`)).ok).toBe(true);
    const queen = s.prefabs.instances(BEEQUEEN_ID).next().value as BeeQueenInstance;
    const guard = s.prefabs.instances(BEEGUARD_ID).next().value as BeeGuardInstance;
    queen.StopBrain('test');
    queen.components.commander.AddSoldier(guard);
    queen.components.health.DoDelta(-200);
    queen.components.timer.StartTimer('spawnguards_cd', 18);
    scheduler.advance(0.5);
    expect(s.prefabs.instances(HONEY_TRAIL_ID).next().value?.persists ?? false).toBe(false);
    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: s.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
    expect(entities[HONEY_TRAIL_ID]).toBeUndefined();
    expect([entities[BEEQUEEN_ID].length, entities[BEEGUARD_ID].length]).toEqual([1, 1]);
  } finally {
    s.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({
      [BEEQUEEN_ID]: entities[BEEQUEEN_ID] as EntitySaveRecord[],
      [BEEGUARD_ID]: entities[BEEGUARD_ID] as EntitySaveRecord[],
    });
    const queen = restored.queen(entities[BEEQUEEN_ID][0].id);
    const guard = restored.guard(entities[BEEGUARD_ID][0].id);
    expect(queen.position.toArray()).toEqual(entities[BEEQUEEN_ID][0].transform.position);
    expect(queen.components.health.currenthealth).toBe(CONFIG.tuning.BEEQUEEN_HEALTH - 200);
    expect(queen.components.timer.GetTimeLeft('spawnguards_cd')).toBeCloseTo(17.5, 1);
    expect(queen.components.commander.IsSoldier(guard)).toBe(true);
    expect(guard.components.knownlocations.GetLocation('queenoffset')).toBeDefined();
    expect(queen.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip });
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: string;
  target?: string | false;
  moveTarget?: [string, ...Triple];
  locomotor?: [string, ...unknown[]];
  componentCall?: [string, string, ...unknown[]];
  instanceCall?: string;
  args?: unknown[];
  targetEvent?: [string, string];
  asleep?: boolean;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
}
interface ReplayEntity {
  id: string;
  position: Triple;
  physicsRadius?: number;
  spawn?: string;
  tags?: string[];
  health?: { dead: boolean };
  combat?: { target: string };
  guard?: { offset?: Triple; frozen?: boolean; asleep?: boolean };
  queen?: object;
}
interface Recording {
  scenario: {
    name: string;
    queries?: Record<string, Record<string, unknown>>;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      lastAttacked?: number;
      entities: ReplayEntity[];
      steps: ReplayStep[];
    };
  };
  operations: Operation[];
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua = async (prefab: string): Promise<Recording[]> =>
  JSON.parse(await readFile(new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'))
    .recordings;

/** What the bee does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
/** An argument as both sides write it: DST units to three places, entities by id. */
const show = (value: unknown): string => {
  if (typeof value === 'number') {
    const rounded = +value.toFixed(3);
    return String(rounded === 0 ? 0 : rounded);
  }
  if (Array.isArray(value)) {
    return value.map(show).join(',');
  }
  if ((value as { kind?: string } | null)?.kind === 'nil') {
    return 'undefined';
  }
  return value !== null && typeof value === 'object' ? 'inst' : String(value);
};

const SPAWNED = [BEEGUARD_ID, HONEY_TRAIL_ID, 'bee_poof_big', 'bee_poof_small'];
/** What a commander does to its soldiers, and a soldier to its commander. */
const TARGET_CALLS = [
  'SetRotation',
  'SetPosition',
  'OnSpawnedGuard',
  'FocusTarget',
  'RememberLocation',
  'SuggestTarget',
  'WakeUp',
  'Unfreeze',
  'AddSoldier',
];

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.map(show).join(' '), o.tick]];
    if (o.kind === 'transition') {
      return o.name === 'init' ? [] : line('state', o.name);
    }
    if (o.kind === 'event' && o.target === 'target' && ['epicscare', 'flee'].includes(o.name)) {
      return line(o.args[0], o.name);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.name === 'SpawnPrefab') {
      return SPAWNED.includes(o.args[0] as string) ? line(o.name, o.args[0]) : [];
    }
    if (o.name === 'SetVariation') {
      return line(o.name, ...o.args);
    }
    if (o.target?.startsWith('target.')) {
      const [, id] = o.target.split('.');
      if (o.name === 'ShakeCamera') {
        return id === 'player' ? line(o.name, ...o.args.slice(1, 4)) : [];
      }
      const args = o.name === 'RememberLocation' ? [o.args[0], o.args[1]] : o.args;
      return TARGET_CALLS.includes(o.name) ? line(id, o.name, ...args) : [];
    }
    if (o.entity !== self) {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'SoundEmitter.PlaySound':
        return line('sound', o.args[0]);
      case 'AnimState.SetBuild':
      case 'SoundEmitter.KillSound':
      case 'components.combat.SetTarget':
      case 'components.combat.SetDefaultDamage':
      case 'components.combat.SetAttackPeriod':
      case 'components.health.SetInvincible':
        return line(o.name, o.args[0]);
      case 'components.combat.ShareTarget':
        return line(o.name, ...o.args.slice(0, 3));
      case 'Physics.SetMotorVel':
        return line(o.name, ...o.args);
      case 'components.combat.StartAttack':
      case 'components.combat.DoAttack':
      case 'inst.DropDeathLoot':
      case 'inst.Remove':
        return line(o.name);
      default:
        return [];
    }
  });
}

/** Drives the TS bee with a scenario's steps. */
async function replay(context: Context, prefab: string, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const from = (p: Vector3) => p.clone().sub(position).divideScalar(WORLD_SCALE).toArray();
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => void trace.push([parts.map(show).join(' '), tick]);

  scheduler.advance(input.startTick * dt);
  let inst!: BeeQueenInstance & BeeGuardInstance;
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) =>
    x === undefined ? undefined : x === inst ? 'self' : ([...targets].find(([, e]) => e === x)?.[0] ?? 'inst');
  const spawned: PrefabInstance[] = [];
  for (const e of input.entities) {
    const entity = e.id === 'player' ? context.player : thing(e.guard ? BEEGUARD_ID : e.queen ? BEEQUEEN_ID : e.id);
    entity.entityId ??= e.id;
    targets.set(e.id, entity);
    entity.copyPosition(at(e.position));
    e.tags?.forEach(tag => entity.addTag(tag));
    vi.spyOn(entity, 'getPhysicsRadius').mockReturnValue((e.physicsRadius ?? 0) * WORLD_SCALE);
    if (e.tags?.includes('player')) {
      players.push(entity);
    }
    if (e.health) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
    }
    for (const event of ['epicscare', 'flee'] as const) {
      entity.ListenForEvent(event, () => line(e.id, event));
    }
    if (e.queen) {
      Object.assign(entity.components, {
        commander: {
          AddSoldier: (soldier: unknown) => line(e.id, 'AddSoldier', idOf(soldier)),
          GetAllSoldiers: () => [inst],
          IsSoldier: (other: unknown) => other === inst,
        },
      });
    }
    if (e.guard) {
      const locations = new Map([
        ['queenoffset', e.guard.offset && new Vector3(...e.guard.offset).multiplyScalar(WORLD_SCALE)],
      ]);
      let { asleep = false, frozen = false } = e.guard;
      Object.assign(entity.components, {
        combat: { SuggestTarget: (target: unknown) => line(e.id, 'SuggestTarget', idOf(target)) },
        sleeper: {
          IsAsleep: () => asleep,
          WakeUp: () => {
            line(e.id, 'WakeUp');
            asleep = false;
          },
        },
        freezable: {
          IsFrozen: () => frozen,
          Unfreeze: () => {
            line(e.id, 'Unfreeze');
            frozen = false;
          },
        },
        knownlocations: {
          GetLocation: (name: string) => locations.get(name),
          RememberLocation: (name: string, where: Vector3) => {
            line(e.id, 'RememberLocation', name, where.clone().divideScalar(WORLD_SCALE).toArray());
            locations.set(name, where);
          },
        },
      });
      vi.spyOn(entity, 'setRotation').mockImplementation(degrees => line(e.id, 'SetRotation', degrees));
      const { setPosition } = entity;
      vi.spyOn(entity, 'setPosition').mockImplementation(((...to: Triple) => {
        line(e.id, 'SetPosition', ...from(new Vector3(...to)));
        setPosition.apply(entity, to);
      }) as never);
      Object.assign(entity, {
        FocusTarget: (_: unknown, target: unknown) => line(e.id, 'FocusTarget', idOf(target)),
        OnSpawnedGuard: (soldier: PrefabInstance, queen: BeeQueenInstance) => {
          line(e.id, 'OnSpawnedGuard', idOf(queen));
          queen.components.commander.AddSoldier(soldier);
        },
      });
    }
    if (e.spawn) {
      spawned.push(entity);
    } else {
      context.prefabs.track(entity);
      if (entity.hasTag('_combat')) {
        addComponent(entity, 'combat', Combat);
      }
    }
  }
  const mocked = prefab === BEEQUEEN_ID ? BeeQueenInstance.prototype : BeeGuardInstance.prototype;
  vi.spyOn(mocked, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  // The bounded draws are seeded and recorded one by one: [m, n] or [n], and what came.
  const draws = recorded!.operations.filter(o => o.name === 'math.random');
  vi.spyOn(BeeQueenInstance.prototype, 'randomInt').mockImplementation((min, max) => {
    const { args, returns } = draws.shift()!;
    expect([min, max]).toEqual(args.length === 1 ? [1, args[0]] : args);
    return returns![0] as number;
  });
  vi.spyOn(BeeQueenInstance.prototype, 'AllPlayers').mockImplementation(() => players);
  vi.spyOn(Combat.prototype, 'GetLastAttackedTime').mockReturnValue(input.lastAttacked ?? 0);

  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    line('PlayAnimation', clip, loop === true);
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    line('PushAnimation', clip, loop === true);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const sounds = new Set<string>();
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string, name?: string) => {
    line('sound', path);
    if (name) {
      sounds.add(name);
    }
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => {
    line('KillSound', name);
    sounds.delete(name);
  });
  // The recorded guard never plays its buzz: only OnEntityWake does.
  vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => name !== 'buzz' && sounds.has(name));

  context.fx.spawn.mockImplementation((name: string) => SPAWNED.includes(name) && line('SpawnPrefab', name));
  context.shakeCamera.mockImplementation((_at, ...args: number[]) => {
    if (targets.has('player')) {
      line('ShakeCamera', ...args.slice(0, 3));
    }
  });
  inst = context.prefabs.spawn(prefab, position) as typeof inst;
  const hivebase = { queenkilled: false };
  inst.hivebase = hivebase as BeeQueenInstance['hivebase'];
  context.spawnPrefab.mockImplementation(name => {
    line('SpawnPrefab', name);
    if (name === BEEGUARD_ID) {
      return spawned.shift()!;
    }
    const trail = thing(name);
    return Object.assign(trail, {
      SetVariation: (_: unknown, ...args: number[]) => line('SetVariation', ...args),
    });
  });
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }

  const { combat, freezable, health, locomotor, sleeper } = inst.components;
  const { IsFrozen, IsThawing } = scenario.queries!.freezable;
  const { IsAsleep, IsInDeepSleep } = scenario.queries!.sleeper;
  vi.spyOn(freezable, 'IsFrozen').mockReturnValue(IsFrozen as boolean);
  vi.spyOn(freezable, 'IsThawing').mockReturnValue(IsThawing as boolean);
  vi.spyOn(sleeper, 'IsAsleep').mockReturnValue(IsAsleep as boolean);
  vi.spyOn(sleeper, 'IsInDeepSleep').mockReturnValue(IsInDeepSleep as boolean);

  type Method = (...args: unknown[]) => unknown;
  const spy = <T extends object>(on: T, method: keyof T & string, args: Method = () => [], through = true) => {
    const call = (on[method] as Method).bind(on);
    vi.spyOn(on as Record<string, Method>, method).mockImplementation((...values) => {
      line(method, ...(args(...values) as unknown[]));
      return through ? call(...values) : undefined;
    });
  };
  const first: Method = value => [value];
  spy(combat, 'SetTarget', target => [idOf(target)]);
  spy(combat, 'StartAttack');
  // Combat is a stand-in in the recording: no hit lands, and no onattackother follows.
  spy(combat, 'DoAttack', () => [], false);
  spy(combat, 'SetDefaultDamage', first);
  spy(combat, 'SetAttackPeriod', first);
  spy(combat, 'ShareTarget', (target, range, _fn, max) => [idOf(target), (range as number) / WORLD_SCALE, max], false);
  spy(health, 'SetInvincible', first);
  spy(inst, 'DropDeathLoot');
  vi.spyOn(inst.AnimState, 'SetBuild').mockImplementation(build => line('SetBuild', build.replace('.zip', '')));
  const { SetMotorVel } = inst.physics;
  vi.spyOn(inst.physics, 'SetMotorVel').mockImplementation((...velocity) => {
    const state: string = inst.sg.stateName;
    // LocoMotor:OnUpdate, a recorded stand-in in Lua, puts its own speed in place of the state's.
    if ((state === 'flyaway' && velocity[1]) || (state === 'spawnin' && velocity[0] !== locomotor.walkspeed)) {
      line('SetMotorVel', ...velocity.map(v => (v ?? 0) / WORLD_SCALE));
    }
    SetMotorVel.apply(inst.physics, velocity);
  });
  inst.onRemove(() => line('Remove'));
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  const destinations: string[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation(((to: Vector3, ...rest: never[]) => {
    destinations.push(
      from(new Vector3(to.x, to.y, to.z))
        .map(show)
        .join(' '),
    );
    return (GoToPoint as Method)(to, ...rest);
  }) as never);
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  // The recording starts after fn, whose own honey task its scheduler does not run.
  inst.honeytask?.Cancel();
  trace.length = 0;
  inst.sg.goToState('idle');

  /** Fields the original writes directly, as they stand after each step. */
  const fields: Record<string, number[]> = { aura: [], walkspeed: [], hit_recovery: [] };
  const sample = () => {
    const { sanityaura } = inst.components;
    fields.aura.push(sanityaura?.aura ?? 0);
    fields.walkspeed.push(+(locomotor.walkspeed / WORLD_SCALE).toFixed(3));
    fields.hit_recovery.push(inst.hit_recovery);
  };
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance && !inst.isRemoved; i++) {
        tick++;
        // As replay-world.lua's tick: the locomotor's events are in the stategraph's buffer before it updates.
        Update(dt);
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        sample();
      }
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone as 'animover');
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'idle');
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.locomotor) {
      const [method, ...args] = step.locomotor;
      (locomotor as never as Record<string, Method>)[method](...args);
    } else if (step.componentCall) {
      const [component, method, ...args] = step.componentCall;
      (inst.components as never as Record<string, Record<string, Method>>)[component][method](
        ...args.map(arg => {
          const { vector } = arg as { vector?: Triple };
          return vector ? at(vector) : (targets.get(arg as string) ?? arg);
        }),
      );
    } else if (step.instanceCall) {
      (inst as never as Record<string, Method>)[step.instanceCall](
        inst,
        ...(step.args ?? []).map(arg => targets.get(arg as string) ?? arg),
      );
    } else if (step.targetEvent) {
      targets.get(step.targetEvent[0])!.PushEvent(step.targetEvent[1] as never, undefined as never);
    } else if (step.asleep !== undefined) {
      vi.spyOn(inst, 'IsAsleep').mockReturnValue(step.asleep);
    } else if (step.target !== undefined) {
      combat.SetTarget(step.target === false ? undefined : (targets.get(step.target) as never));
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
    if (!inst.isRemoved) {
      sample();
    }
  }
  return { inst, trace, tries, destinations, fields, hivebase };
}

const collapse = <T>(values: readonly T[]) => values.filter((value, i) => value !== values[i - 1]);

const RECORDINGS = (
  await Promise.all([BEEQUEEN_ID, BEEGUARD_ID].map(async prefab => [prefab, await lua(prefab)] as const))
).flatMap(([prefab, recordings]) => recordings.filter(r => r.replay).map(r => [prefab, r.scenario.name, r] as const));

it.each(RECORDINGS)('replays %s %s as the Lua recording does', async (prefab, _name, recording) => {
  const context = await setup();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const run = await replay(context, prefab, recording);
    if (prefab === BEEQUEEN_ID && recording.scenario.name === 'replay-death') {
      // SGbeequeen.lua 400-402: the hole she was called from learns that she was killed.
      expect(run.hivebase.queenkilled).toBe(true);
    }
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    // The velocity is set every tick.
    const once = (all: Trace) =>
      all.filter(([value], i) => !value.startsWith('SetMotorVel') || value !== all[i - 1]?.[0]);
    const expected = once(recordedTrace(operations));
    const trace = once(run.trace);
    // As in dragonfly.test.ts, a frame may fall one tick to either side, and two where it follows another that did.
    expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
    trace.forEach(([value, at], i) =>
      expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
    );
    const calls = (name: string) => operations.filter(o => o.kind === 'call' && o.entity === self && o.name === name);
    expect(collapse(run.tries)).toEqual(collapse(calls('TryAttack').map(o => `${o.args[0]} ${o.returns?.[0]}`)));
    expect(collapse(run.destinations)).toEqual(
      collapse(
        calls('GoToPoint').map(o => {
          const { x, y, z } = o.args[0] as { x: number; y: number; z: number };
          return [x, y, z].map(show).join(' ');
        }),
      ),
    );
    for (const [field, values] of Object.entries(run.fields)) {
      const writes = operations.filter(o => o.kind === 'write' && o.entity === self && o.name === field);
      expect(collapse(values).slice(1), field).toEqual(collapse([values[0], ...writes.map(o => o.args[0])]).slice(1));
    }
  } finally {
    context.dispose();
  }
});

it('drips honey that slows whoever walks in it, and fades and goes as the recorded trails do', async () => {
  const recordings = (await lua(HONEY_TRAIL_ID)).filter(r => r.scenario.name.startsWith('master-trail'));
  expect(recordings).toHaveLength(7);
  const s = await setup();
  try {
    const locomotor = addComponent(s.player, 'locomotor', LocoMotor, {} as never);
    s.player.addTag('locomotor');
    s.prefabs.track(s.player);
    s.player.copyPosition(position);
    for (const [i, { operations }] of recordings.entries()) {
      const trail = s.prefabs.spawn(HONEY_TRAIL_ID, position) as HoneyTrailInstance;
      const clips: string[] = [];
      const play = trail.AnimState.PlayAnimation.bind(trail.AnimState);
      vi.spyOn(trail.AnimState, 'PlayAnimation').mockImplementation(clip => {
        clips.push(clip);
        play(clip);
      });
      trail.SetVariation(trail, i + 1, 1.25, 2);
      expect(trail.persists).toBe(false);
      expect(locomotor.TempGroundSpeedMultiplier()).toBe(HONEY_TRAIL_CONFIG.speedPenalty);
      // pre, two seconds of honey, then pst.
      scheduler.advance(1.9);
      expect(trail.isRemoved).toBe(false);
      expect(locomotor.TempGroundSpeedMultiplier()).toBe(HONEY_TRAIL_CONFIG.speedPenalty);
      scheduler.advance(4);
      expect(trail.isRemoved).toBe(true);
      expect(locomotor.TempGroundSpeedMultiplier()).toBeUndefined();
      expect(clips).toEqual(operations.filter(o => o.name === 'PlayAnimation').map(o => o.args[0]));
    }
  } finally {
    s.dispose();
  }
});
