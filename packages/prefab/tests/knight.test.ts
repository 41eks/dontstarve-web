import { burnFxPrefabs } from '../src/burnFx';
import { addPlayer, setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources } from '@dontstarve-web/display';
import { SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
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
import { ElectricAttacks } from '../../componets/src/electricattacks';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { KnightStateName } from '../../stategraphs/src/SGknight';
import { addComponent } from '../src/components';
import { KNIGHT_CONFIG as CONFIG } from '../src/generated/knight.schema';
import { KNIGHT_NIGHTMARE_CONFIG as NIGHTMARE } from '../src/generated/knight_nightmare.schema';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { Update } from '../src/update';
import { KnightInstance, knightPrefabs } from '../src/knight';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';

const position = new Vector3(3, 0, -6);
/** What the postinits of the two prefabs of MakeKnight make of them. */
const KINDS = {
  [CONFIG.prefab]: { ...CONFIG, loot: CONFIG.lootTable },
  [NIGHTMARE.prefab]: { ...NIGHTMARE, loot: NIGHTMARE.loot.entries },
};
type Kind = keyof typeof KINDS;
const IDS = Object.keys(KINDS) as Kind[];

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
  prefabs.register(burnFxPrefabs());
  prefabs.register(knightPrefabs());
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.knights);
  return {
    area,
    fetch,
    player,
    prefabs,
    registry,
    spawnLoot,
    knight(id?: string) {
      const inst = id ? prefabs.get(id) : [...IDS.flatMap(prefab => [...prefabs.instances(prefab)])][0];
      if (!(inst instanceof KnightInstance)) {
        throw new Error('Expected a knight in the shared manager');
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
  id: 'saved:knight',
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
      const knight = context.knight('saved:knight');
      const clip = () => knight.sprite.sprite.value.clip;
      expect([...knight.listTags()]).toEqual(expect.arrayContaining([...KINDS[ID].tags]));
      expect(knight.hasTag('shadow_aligned')).toBe(ID === NIGHTMARE.prefab);
      expect(knight.components.acidinfusible !== undefined).toBe(ID === NIGHTMARE.prefab);
      expect(knight.sg.stateName).toBe('idle');
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
      await vi.waitFor(() => expect(knight.sprite.loaded).toBe(true));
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
      await vi.waitFor(() => expect(knight.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(knight.status.value).toBe('active'));
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
      expect(knight.components.health.currenthealth).toBe(700);
      expect(knight.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
      expect(
        knight.components.followermemory.IsRememberedLeader({ userid: 'KU_test', prefab: 'wilson' } as never),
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
    const knight = context.knight();
    id = knight.entityId!;
    knight.components.health.DoDelta(-300);
    knight.components.knownlocations.RememberLocation('home', home);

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
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const knight = restored.knight(id);
    expect(knight.position.toArray()).toEqual(position.toArray());
    expect(knight.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect(knight.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
    expect(knight.sg.stateName).toBe('idle');
    expect(knight.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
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
  goToState?: KnightStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  componentCall?: [string, string, ...unknown[]];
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
      locations?: Record<string, Triple>;
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
    players?: { position: Triple; trading?: boolean }[];
    queries?: { freezable?: { IsFrozen: boolean }; health?: { IsHurt: boolean } };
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

type Actor = PrefabInstance & {
  userid?: string;
  readonly components: PrefabInstance['components'] & { electricattacks?: ElectricAttacks };
};

/** Drives the TS knight with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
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
    const world = e.id === 'player0';
    const entity: Actor = world ? context.player : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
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
  vi.spyOn(KnightInstance.prototype, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false,
    tick = 0;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, string, boolean][] = [];
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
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
  const sounds: [string, number][] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push([path, tick]);
    }
  } as never);
  if (input.leader) {
    const leader = targets.get(input.leader);
    vi.spyOn(Follower.prototype, 'GetLeader').mockImplementation(() => leader as never);
  }
  const calls: (LuaCall & { tick: number })[] = [];
  const stop = traceLuaCalls(call => calls.push(Object.assign(call, { tick })));
  const inst = context.prefabs.spawn(ID, position) as KnightInstance;
  emitter.own = inst.SoundEmitter;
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
  if (scenario.queries?.health?.IsHurt) {
    inst.components.health.DoDelta(-300);
  }
  if (scenario.players?.[0]?.trading) {
    context.player.bufferedaction = { action: 'USEITEMON', target: inst } as never;
  }
  if (scenario.steps?.some(step => step.run?.[0] === 'hauntable')) {
    const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
    ghost.addTag('playerghost');
    inst.components.hauntable.DoHaunt(ghost as never);
  }
  const attacks: [string | undefined, number][] = [];
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  const DoAttack = inst.components.combat.DoAttack.bind(inst.components.combat);
  vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((target, ...rest) => {
    attacks.push([idOf(target), tick]);
    return DoAttack(target, ...rest);
  });
  animations.length = 0;
  sounds.length = 0;
  calls.length = 0;
  const states: [string, number][] = [];
  // Recorded as it is entered: onNewState comes after onenter, so after the state an onenter goes on to.
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    states.push([name, tick]);
    enterState(name, params);
  };
  inst.sg.goToState('idle');
  const tests: unknown[] = [];
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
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
  return { inst, targets, states, animations, sounds, attacks, calls, tests, idOf, tick };
}

/** The same values in the same order, each within `within` ticks of Lua's. */
function expectNear(actual: [unknown, number][], expected: [unknown, number][], within: number) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(within),
  );
}

/** The brain functions that choose a target, by their knightbrain.lua and clockwork_common.lua names. */
const DECISIONS = ['GetTraderFn', 'GetFaceTargetFn', 'GetFaceLeaderFn', 'GetRunAwayTarget', 'Retarget'];

it.each(recordings.flat())('replays %s in %s as the Lua recording does', async (ID, name, recording) => {
  const context = await setup();
  try {
    const run = await replay(context, ID, recording);
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (target: string, ...names: string[]) =>
      own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    // Lua's timeouts and timeline frames compare float sums of dt, which reach a frame's time on its tick or the next;
    // stategraph.ts compares them with an epsilon, on the tick. The order holds; a tick of difference may add up over a
    // state's timeout and its own first frames.
    expectNear(
      run.states,
      own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick]),
      1,
    );
    expect(run.animations).toEqual(
      calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [
        o.name,
        o.args[0],
        o.args[1] === true || (o.name === 'PushAnimation' && o.args.length === 1),
      ]),
    );
    // A frame on the tick its state ends plays on one side only, as with walk's landing (frame 19 of a 20 frame
    // timeout, which SGManager's timeout re-enters walk before). Every sound of Lua's plays here in order, and another
    // only at a state change or the replay's end.
    const heard = calls('SoundEmitter', 'PlaySound');
    const changes = [...run.states.map(([, at]) => at), run.tick];
    let next = 0;
    for (const [path, at] of run.sounds) {
      const expected = heard[next];
      if (expected?.args[0] === path && Math.abs(expected.tick - at) <= 2) {
        next++;
      } else {
        expect(
          changes.some(change => Math.abs(change - at) <= 1),
          `${path} at ${at}, Lua ${expected?.args[0]} at ${expected?.tick}`,
        ).toBe(true);
      }
    }
    expect(next).toBe(heard.length);
    expectNear(
      run.attacks,
      calls('components.combat', 'DoAttack').map(o => [(o.args[0] as { id?: string } | undefined)?.id, o.tick]),
      1,
    );
    expect(run.tests).toEqual(
      own.filter(o => o.kind === 'return' && o.target === 'components.sleeper').map(o => o.args[0]),
    );

    // Each decision's first target: simutil.lua AllPlayers are the replay's first entities, before the knight.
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

    // knightbrain.lua ShouldAttack / ShouldDodge leave hit_recovery as their last write does.
    const recovery = own.filter(o => o.kind === 'write' && o.name === 'hit_recovery').at(-1)?.args[0];
    expect(run.inst.hit_recovery).toBe(typeof recovery === 'number' ? recovery : undefined);

    const { inst } = run;
    if (name === 'replay-attacked-share') {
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
