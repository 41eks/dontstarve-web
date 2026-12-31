import { burnFxPrefabs } from '../src/burnFx';
import { addPlayer, setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplay, PrefabDisplayGroup, SpriteResources } from '@dontstarve-web/display';
import { SpriteState } from '@dontstarve-web/display';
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
import { smallHash } from '../../animation/src/animationAssets';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { ElectricAttacks } from '../../componets/src/electricattacks';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { BishopStateName } from '../../stategraphs/src/SGbishop';
import { addComponent } from '../src/components';
import { BISHOP_CONFIG as CONFIG } from '../src/generated/bishop.schema';
import { BISHOP_NIGHTMARE_CONFIG as NIGHTMARE } from '../src/generated/bishop_nightmare.schema';
import { InstanceAnimState } from '../src/instanceAnimState';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { PostUpdate, Update } from '../src/update';
import { BISHOP_SHOT_FX_ID, BISHOP_TARGETING_FX_ID, BishopInstance, bishopPrefabs } from '../src/bishop';
import { BISHOP_CHARGE2_FX_ID } from '../src/bishop_charge';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';

const position = new Vector3(3, 0, -6);
/** What the postinits of the two prefabs of MakeBishop make of them. */
const KINDS = {
  [CONFIG.prefab]: { ...CONFIG, loot: CONFIG.lootTable },
  [NIGHTMARE.prefab]: { ...NIGHTMARE, loot: NIGHTMARE.loot.entries },
};
type Kind = keyof typeof KINDS;
const IDS = Object.keys(KINDS) as Kind[];
const FX_IDS = [BISHOP_TARGETING_FX_ID, BISHOP_CHARGE2_FX_ID, BISHOP_SHOT_FX_ID];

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
  const physics = new PhysicsWorld();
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
  prefabs.register(burnFxPrefabs());
  prefabs.register(bishopPrefabs());
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.bishops);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    spawnLoot,
    bishop(id?: string) {
      const inst = id ? prefabs.get(id) : [...IDS.flatMap(prefab => [...prefabs.instances(prefab)])][0];
      if (!(inst instanceof BishopInstance)) {
        throw new Error('Expected a bishop in the shared manager');
      }
      return inst;
    },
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const home = { name: 'home', x: 4, y: 0, z: -5 };
const saved: EntitySaveRecord = {
  id: 'saved:bishop',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 700, maxhealth: CONFIG.health },
    knownlocations: { locations: [home] },
    followermemory: { id: 'KU_test', char: 'wilson' },
  },
};

it.each(IDS)(
  'loads a saved %s idle with its tags and art, and is the same after its tile sleeps and wakes',
  async ID => {
    const context = await setup();
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    try {
      await context.registry.restoreAll({ [ID]: [saved] });
      const bishop = context.bishop('saved:bishop');
      const clip = () => bishop.sprite.sprite.value.clip;
      expect([...bishop.listTags()]).toEqual(expect.arrayContaining([...KINDS[ID].tags]));
      expect(bishop.hasTag('shadow_aligned')).toBe(ID === NIGHTMARE.prefab);
      expect(bishop.components.acidinfusible !== undefined).toBe(ID === NIGHTMARE.prefab);
      expect(bishop.sg.stateName).toBe('idle');
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
      const { blooms, symbolLightOverrides } = bishop.AnimState.json.value;
      expect([...blooms]).toEqual([smallHash(CONFIG.symbolBloom)]);
      expect(symbolLightOverrides).toEqual(
        new Map(Object.entries(CONFIG.symbolLightOverride).map(([symbol, light]) => [smallHash(symbol), light])),
      );
      await vi.waitFor(() => expect(bishop.sprite.loaded).toBe(true));
      expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            animationArchive: CONFIG.animationArchive,
            buildArchives: expect.arrayContaining([KINDS[ID].buildArchive]),
            bank: CONFIG.bank,
          }),
        ]),
      );
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining(
          [CONFIG.animationArchive, KINDS[ID].buildArchive].map(archive => `/dst/data/anim/${archive}`),
        ),
      );

      await context.area.visit(new Vector3(250, 0, 250));
      await vi.waitFor(() => expect(bishop.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(bishop.status.value).toBe('active'));
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
      expect(bishop.components.health.currenthealth).toBe(700);
      expect(bishop.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
      expect(
        bishop.components.followermemory.IsRememberedLeader({ userid: 'KU_test', prefab: 'wilson' } as never),
      ).toBe(true);
    } finally {
      context.dispose();
    }
  },
);

it.each(IDS)('spawns %s with c_spawn, refuses c_give, and comes back through c_save as it was', async ID => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const bishop = context.bishop();
    id = bishop.entityId!;
    bishop.components.health.DoDelta(-300);
    bishop.components.knownlocations.RememberLocation('home', home);
    const fx = [
      bishop.SpawnTargetingFx(position),
      bishop.SpawnChargeFx(position),
      context.prefabs.spawn(BISHOP_SHOT_FX_ID, position),
    ];
    expect(fx.map(({ prefab, persists }) => [prefab, persists])).toEqual(FX_IDS.map(prefab => [prefab, false]));

    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
    // The reticule, the hit and the beam never persist.
    for (const prefab of FX_IDS) {
      expect(entities[prefab]).toBeUndefined();
    }
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const bishop = restored.bishop(id);
    expect(bishop.position.toArray()).toEqual(position.toArray());
    expect(bishop.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect(bishop.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
    expect(bishop.sg.stateName).toBe('idle');
    expect(bishop.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
  } finally {
    restored.dispose();
  }
});
type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags: string[];
  health?: { dead: boolean };
  electricattacks?: boolean;
  userid?: string;
  leader?: object;
}
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: BishopStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  componentCall?: [string, string, ...unknown[]];
  valid?: boolean;
  asleep?: boolean;
  instanceCall?: 'OnRemoveEntity';
  removeTarget?: string;
  run?: [string, string, string];
  callback?: string;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  function?: { name?: string; file?: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      leader?: string;
      symbols?: Record<string, Triple>;
      locations?: Record<string, Triple>;
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
    players?: { position: Triple; trading?: boolean }[];
    queries?: { freezable?: { IsFrozen: boolean } };
    steps?: { run?: string[] }[];
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const recordings = await Promise.all(
  IDS.map(async prefab => {
    const file = new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url);
    const lua: { recordings: Recording[] } = JSON.parse(await readFile(file, 'utf8'));
    return lua.recordings.filter(r => r.replay).map(r => [prefab, r.scenario.name, r] as const);
  }),
);

/** Called once each around the states and clips of an attack. */
const ORDERED = new Set([
  'SetHeadGlow',
  'reticulefn',
  'CreateLightTail',
  'KillFx',
  'fx2fn',
  'ShowBase',
  'SetupCaster',
  'StartShotFx',
  'OnShowShotDirty',
  'OnRemoveEntity',
]);

type Actor = PrefabInstance & {
  userid?: string;
  readonly components: PrefabInstance['components'] & { electricattacks?: ElectricAttacks };
};

/** Drives the TS bishop with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, ID: Kind, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, Actor>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const entities: ReplayEntity[] = [
    ...(scenario.players ?? []).map((p, i) => ({ id: `player${i}`, position: p.position, tags: ['player'] })),
    ...(input.entities ?? []),
  ];
  scheduler.advance(input.startTick * dt);
  setAllPlayers();
  for (const e of entities) {
    const entity: Actor =
      e.id === 'player0' ? context.player : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    e.tags.forEach(tag => entity.addTag(tag));
    if (e.health) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
    }
    if (entity.hasTag('_combat')) {
      addComponent(entity, 'combat', Combat);
    }
    if (e.electricattacks) {
      addComponent(
        entity as Actor & { components: { electricattacks?: ElectricAttacks } },
        'electricattacks',
        ElectricAttacks,
      ).AddSource(entity);
    }
    if (e.userid) {
      entity.userid = e.userid;
    }
    if (e.leader) {
      entity.components.leader = { AddFollower: vi.fn(), RemoveFollower: vi.fn() } as never;
    }
    targets.set(e.id, entity);
    if (/^player\d+$/.test(e.id)) {
      addPlayer(entity);
    }
  }
  vi.spyOn(BishopInstance.prototype, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false,
    tick = 0;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, string, boolean][] = [];
  // State changes, clips and the calls of ORDERED, in the order they happen.
  const order: [string, number][] = [];
  let playedAt = 0;
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    playedAt = tick;
    order.push([clip, tick]);
    animations.push(['PlayAnimation', clip, loop === true]);
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    animations.push(['PushAnimation', clip, loop === true]);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  // No clip a frame is read of runs slower or faster than the ticks.
  vi.spyOn(InstanceAnimState.prototype, 'GetCurrentAnimationFrame').mockImplementation(() => tick - playedAt);
  const sounds: [string, number][] = [];
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    sounds.push([path, tick]);
  } as never);
  if (input.leader) {
    const leader = targets.get(input.leader);
    vi.spyOn(Follower.prototype, 'GetLeader').mockImplementation(() => leader as never);
  }
  const calls: (LuaCall & { tick: number })[] = [];
  const stop = traceLuaCalls(call => {
    calls.push(Object.assign(call, { tick }));
    if (ORDERED.has(call.name)) {
      order.push([call.name, tick]);
    }
  });
  const inst = context.prefabs.spawn(ID, position) as BishopInstance;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  for (const [key, p] of Object.entries(input.locations ?? {})) {
    inst.components.knownlocations.RememberLocation(key, at(p));
  }
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
  }
  if (scenario.players?.[0]?.trading) {
    context.player.bufferedaction = { action: 'USEITEMON', target: inst } as never;
  }
  if (scenario.steps?.some(step => step.run?.[0] === 'hauntable')) {
    const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
    ghost.addTag('playerghost');
    inst.components.hauntable.DoHaunt(ghost as never);
  }
  if (scenario.name === 'replay-regen') {
    inst.components.health.DoDelta(-300);
  }
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  const attacks: [string, number][] = [];
  const DoAttack = Combat.prototype.DoAttack;
  vi.spyOn(Combat.prototype, 'DoAttack').mockImplementation(function (this: Combat, target, ...rest) {
    attacks.push([`${idOf(target)} ${rest[2]} ${this.defaultdamage}`, tick]);
    return DoAttack.call(this, target, ...rest);
  });
  // The snapshot's symbols are offsets from the bishop on the unrotated ground.
  vi.spyOn(PrefabDisplay.prototype, 'getSymbolPosition').mockImplementation((symbol, _x, _y, target) => {
    const offset = input.symbols?.[symbol];
    if (offset) {
      target.set(...offset).multiplyScalar(WORLD_SCALE);
    }
    return offset !== undefined;
  });
  animations.length = 0;
  sounds.length = 0;
  calls.length = 0;
  order.length = 0;
  const states: [string, number][] = [];
  // Recorded as it is entered: onNewState comes after onenter, so after the state an onenter goes on to.
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    states.push([name, tick]);
    order.push([name, tick]);
    enterState(name, params);
  };
  inst.sg.goToState('idle');
  const tests: unknown[] = [];
  const inputs: number[] = [];
  for (const step of input.steps) {
    if (!step.advance) {
      inputs.push(tick);
    }
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        PostUpdate();
      }
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'idle');
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.componentCall) {
      const [component, method, ...args] = step.componentCall;
      (inst.components as never as Record<string, Record<string, (...args: unknown[]) => void>>)[component][method](
        ...args,
      );
    } else if (step.valid !== undefined) {
      const { valid } = step;
      vi.spyOn(inst, 'isValid').mockReturnValue(valid);
      // stategraph.lua 123: an invalid entity's graph does not update.
      vi.spyOn(inst.sg, 'isValid').mockReturnValue(valid);
    } else if (step.asleep !== undefined) {
      const { asleep } = step;
      vi.spyOn(inst, 'IsAsleep').mockReturnValue(asleep);
    } else if (step.instanceCall) {
      inst[step.instanceCall]!(inst);
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.run) {
      const { sleeper } = inst.components;
      tests.push(step.run[1] === 'SetSleepTest' ? sleeper.sleeptestfn(inst, 'day') : sleeper.waketestfn(inst, 'day'));
    } else if (step.callback) {
      inst.components.followermemory.onreuniteleaderfn!(inst, targets.get('player')!);
    } else if (step.target) {
      inst.components.combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, targets, states, animations, sounds, attacks, calls, order, inputs, tests, idOf, tick };
}

/** An asymmetric matcher's, or a plain value's, equality. */
const matches = (value: unknown, expected: unknown): boolean =>
  (expected as { asymmetricMatch?(value: unknown): boolean } | undefined)?.asymmetricMatch?.(value) ??
  Object.is(value, expected);

/** The brain functions that choose a target or an action, by their bishopbrain.lua and clockwork_common.lua names. */
const DECISIONS = ['GetTraderFn', 'GetFaceTargetFn', 'GetFaceLeaderFn'];

/** Functions whose arguments and returns are compared call by call. */
const COMPARED = [
  'GetTargetingXZDir',
  'LerpTargetingXZDir',
  'SetHeadGlow',
  'SetDistFromBishop',
  'OnDistFromBishopDirty',
  'CreateLightTail',
  'KillFx',
  'SetupCaster',
  'OnUpdate',
  'FindAOETargetsAtXZ',
  'DisableHits',
  'StartShotFx',
  'OnShowShotDirty',
  'DoClearShotFx',
  'UpdateShotFx',
  'CreateShotSegFx',
  'OnRemoveEntity',
  'onattacked',
  'spawn_electrocute_fx',
  'update_hit_recovery_delay',
  'sgTrySetBefriendable',
];

type Run = Awaited<ReturnType<typeof replay>>;

/** A TS call in the recording's terms: DST units from the bishop's spawn point, and entities by name. */
function luaTerms(run: Run, { name, args, returns }: LuaCall): [unknown[], unknown[]] {
  const x = (value: unknown) => ((value as number) - position.x) / WORLD_SCALE;
  const z = (value: unknown) => ((value as number) - position.z) / WORLD_SCALE;
  const point = (value: unknown) =>
    new Vector3()
      .copy(value as Vector3)
      .sub(position)
      .divideScalar(WORLD_SCALE);
  const own = (value: unknown): unknown =>
    value === run.inst ? 'inst' : (run.idOf(value) ?? (value instanceof PrefabInstance ? 'fx' : value));
  let from: unknown[] = args.map(own);
  let to: unknown[] = returns === undefined ? [] : [own(returns)];
  switch (name) {
    case 'LerpTargetingXZDir':
    case 'GetTargetingXZDir': {
      if (name === 'LerpTargetingXZDir') {
        const [inst, xa, za, dira, xb, zb, dirb, k] = args;
        from = [own(inst), x(xa), z(za), dira, x(xb), z(zb), dirb, k];
      }
      const [x1, z1, dir] = returns as number[];
      to = [x(x1), z(z1), dir];
      break;
    }
    case 'SetDistFromBishop':
      from = [from[0], (args[1] as number) / WORLD_SCALE];
      break;
    case 'FindAOETargetsAtXZ': {
      const at = point(args[1]);
      from = [from[0], at.x, at.z, (args[2] as number) / WORLD_SCALE];
      break;
    }
    case 'StartShotFx':
      from = [from[0], ...point(args[1]).toArray()];
      break;
    case 'CreateShotSegFx':
      // The recording draws its whole numbers from its own seed, so the frame is only one of the clip's.
      from = [(args[0] as number) >= 0 && (args[0] as number) < CONFIG.shotFx.frames, args[1]];
      break;
    case 'CreateLightTail':
    case 'spawn_electrocute_fx':
      // The light tail is a LightEntity here, and the electrocute fx is not ported.
      to = [];
  }
  return [from, to];
}

/** The recording's arguments or returns in the same terms, with numbers to within its float sums. */
function recordedTerms(self: number | undefined, name: string, values: unknown[]): unknown[] {
  if (name === 'CreateShotSegFx' && values.length === 2) {
    return [true, expect.closeTo(values[1] as number, 4)];
  }
  return values.flatMap(value => {
    const v = value as { kind?: string; entity?: number; id?: string; x: number; y: number; z: number } | null;
    if (typeof value === 'number') {
      return [expect.closeTo(value, 4)];
    }
    switch (v?.kind) {
      case 'nil':
        return [undefined];
      case 'reference':
        return [v.entity === self ? 'inst' : 'fx'];
      case 'entity':
        return [v.id];
      case 'Vector3':
        return [v.x, v.y, v.z].map(n => expect.closeTo(n, 4));
      default:
        if (name === 'FindAOETargetsAtXZ') {
          return [];
        }
        // An event's data, and math.huge, which JSON writes as null.
        return [typeof value === 'object' ? { asymmetricMatch: () => true } : value];
    }
  });
}

/**
 * Lua's calls in order, each within two ticks, with nothing between them but calls at a state change, an input or the end, where a tick of difference puts a frame's work on one side only.
 */
function expectAligned<T>(
  actual: readonly (readonly [T, number])[],
  expected: readonly (readonly [T, number])[],
  boundaries: readonly number[],
  matches: (actual: T, expected: T) => boolean,
  label: string,
  ends: readonly number[] = [],
) {
  let next = 0;
  for (const [value, at] of actual) {
    const lua = expected[next];
    if (lua && matches(value, lua[0]) && Math.abs(lua[1] - at) <= 2) {
      next++;
    } else {
      expect(
        boundaries.some(boundary => Math.abs(boundary - at) <= 1),
        `${label} ${JSON.stringify(value)} at ${at}, Lua ${JSON.stringify(lua)}`,
      ).toBe(true);
    }
  }
  const [last] = expected.slice(next);
  if (last && next === expected.length - 1 && ends.some(end => Math.abs(end - last[1]) <= 1)) {
    next++;
  }
  expect(next, `${label}: calls of Lua's matched`).toBe(expected.length);
}

it.each(recordings.flat())('replays %s in %s as the Lua recording does', async (ID, name, recording) => {
  const context = await setup();
  try {
    const run = await replay(context, ID, recording);
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (from: Operation[], target: string, ...names: string[]) =>
      from.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    // As in rook.test.ts: Lua compares float sums of dt with a frame's time, stategraph.ts uses an epsilon, so a frame
    // comes on its tick here and on it or the next in Lua. The brain's first tick may also differ by one.
    const near = (value: unknown, expected: unknown) => value === expected;
    const luaStates = own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick] as const);
    expect(run.states.map(([state]) => state)).toEqual(luaStates.map(([state]) => state));
    run.states.forEach(([state, at], i) =>
      expect(Math.abs(at - luaStates[i][1]), `${state} at ${at}, Lua ${luaStates[i][1]}`).toBeLessThanOrEqual(1),
    );
    expect(run.animations).toEqual(
      // attack pushes atk2_loop with no loop argument, whose default is the engine's; the port loops it.
      calls(own, 'AnimState', 'PlayAnimation', 'PushAnimation').map(o => [
        o.name,
        o.args[0],
        o.args[1] === true || (o.name === 'PushAnimation' && o.args.length === 1),
      ]),
    );
    const boundaries = [...run.states.map(([, at]) => at), ...run.inputs, run.tick];
    expectAligned(
      run.sounds,
      calls(operations, 'SoundEmitter', 'PlaySound').map(o => [String(o.args[0]), o.tick] as const),
      boundaries,
      near,
      'sound',
    );
    expect(run.attacks.map(([attack]) => attack.split(' ').slice(0, 2))).toEqual(
      calls(operations, 'components.combat', 'DoAttack').map(o => [
        (o.args[0] as { id?: string }).id ?? o.args[0],
        o.args[3],
      ]),
    );
    expect(run.tests).toEqual(
      own.filter(o => o.kind === 'return' && o.target === 'components.sleeper').map(o => o.args[0]),
    );

    // Function-level: the order of an attack's calls among the state changes and clips, then each function's arguments
    // and returns. The chase walks with the real physics, so its points are not the recording's.
    expectAligned(
      run.order,
      operations.flatMap(o => {
        const called = o.kind === 'functionCall' && ORDERED.has(o.function?.name ?? '') && o.function!.name;
        const clip = o.kind === 'call' && o.entity === self && o.name === 'PlayAnimation' && String(o.args[0]);
        const value = called || clip || (o.kind === 'transition' && o.entity === self && o.name);
        return value ? [[value, o.tick] as const] : [];
      }),
      boundaries,
      near,
      'order',
    );
    // An attack's fx start with its timeline, up to a tick early, so they also end up to a tick early.
    const fxEnds = run.calls
      .filter(call => call.name === 'DoClearShotFx' || call.name === 'DisableHits')
      .map(call => call.tick);
    for (const fn of name === 'replay-chase' ? [] : COMPARED) {
      expectAligned(
        run.calls.filter(call => call.name === fn).map(call => [luaTerms(run, call), call.tick] as const),
        operations
          .filter(o => o.kind === 'functionCall' && o.function?.name === fn)
          .map(
            o =>
              [[recordedTerms(self, fn, o.args), recordedTerms(self, fn, o.returns ?? [])], o.tick] as unknown as [
                [unknown[], unknown[]],
                number,
              ],
          ),
        [...boundaries, ...fxEnds],
        ([args, returns], [luaArgs, luaReturns]) =>
          luaArgs.every((arg, i) => matches(args[i], arg)) &&
          (returns.length === 0 || luaReturns.every((value, i) => matches(returns[i], value))),
        fn,
        fxEnds,
      );
    }

    // What each segment of the beam draws its own random number for: its height, then each fading frame.
    expect([...new Set(run.calls.filter(call => call.name === 'GetSavedRnd').map(call => call.args[1]))]).toEqual([
      ...new Set(operations.filter(o => o.function?.name === 'GetSavedRnd').map(o => o.args[1])),
    ]);

    // Each decision's first target: simutil.lua AllPlayers are the replay's first entities, before the bishop.
    const id = (value: unknown) => {
      const entity = value as { id?: string; kind?: string; entity?: number } | undefined;
      return entity?.kind === 'reference' ? `player${entity.entity! - 1}` : entity?.id;
    };
    const chosen = (values: (string | undefined)[]) => values.find(value => value !== undefined);
    for (const fn of DECISIONS) {
      expect(chosen(run.calls.filter(c => c.name === fn).map(c => run.idOf(c.returns))), fn).toBe(
        chosen(own.filter(o => o.function?.name === fn).map(o => id(o.returns?.[0]))),
      );
    }

    const { inst } = run;
    const lost = () => 10000 - run.targets.get('player')!.components.health!.currenthealth;
    if (name === 'replay-attack-casterless') {
      // TUNING.ELECTRIC_DAMAGE_MULT on a dry target.
      expect(lost()).toBe(CONFIG.combat.damage * 1.5);
    } else if (name === 'replay-attack-notarget') {
      // An insulated target takes TUNING.BISHOP_INSULATED_DAMAGE_MULT, and no electric multiplier.
      expect(lost()).toBe(CONFIG.combat.damage * 0.5);
      expect(inst.components.combat.defaultdamage).toBe(CONFIG.combat.damage);
    } else if (name === 'replay-attacked-share') {
      expect(inst.components.combat.target).toBe(run.targets.get('player'));
    } else if (name === 'replay-befriend') {
      const player = run.targets.get('player')!;
      expect(inst.components.follower.GetLeader()).toBe(player);
      expect(inst.components.combat.target).toBeUndefined();
      expect(inst.components.followermemory.IsRememberedLeader(player)).toBe(true);
      expect(inst.hasTag('befriendable_clockwork')).toBe(true);
    } else if (name === 'replay-regen') {
      // CLOCKWORK_HEALTH_REGEN_DELAY passed at 6 s; the new target cancelled the source before its first period.
      expect(inst._regen).toBeUndefined();
    } else if (name === 'replay-gohome') {
      expect(inst.components.locomotor.bufferedaction).toMatchObject({ action: 'WALKTO' });
    } else if (name === 'replay-death') {
      expect(context.spawnLoot).toHaveBeenCalledTimes(KINDS[ID].loot.length);
    }
  } finally {
    context.dispose();
  }
});
