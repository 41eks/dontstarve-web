import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { addPlayer, setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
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
import { AnimState } from '../../animation/src/animState';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { STRINGS } from '../../componets/src/stringutil';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { ShadowThrallHornsStateName } from '../../stategraphs/src/SGshadowthrall_horns';
import { addComponent } from '../src/components';
import { SHADOWTHRALL_HORNS_CONFIG as CONFIG } from '../src/generated/shadowthrall_horns.schema';
import { Follower } from '../src/follower';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  SHADOWTHRALL_HORNS_ID as ID,
  ShadowThrallHornsInstance,
  shadowThrallHornsPrefabs,
} from '../src/shadowthrall_horns';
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
  const world = bindTestWorld(area.query);
  const physics = new World();
  const spawnLoot = vi.fn(() => undefined);
  mockItemSpawner(spawnLoot);
  const shakeCamera = vi.fn();
  const ground = { passable: true };
  worldMap({ IsPassableAtPoint: () => ground.passable });
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  prefabs.register(
    shadowThrallHornsPrefabs({
      shakeCamera,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.shadowthralls);
  return {
    area,
    fetch,
    ground,
    player,
    prefabs,
    registry,
    shakeCamera,
    spawnLoot,
    horns(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof ShadowThrallHornsInstance)) {
        throw new Error('Expected a shadowthrall_horns in the shared manager');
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

const spawnpoint = { name: 'spawnpoint', x: 4, y: 0, z: -5 };
const saved: EntitySaveRecord = {
  id: 'saved:horns',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 900, maxhealth: CONFIG.health },
    knownlocations: { locations: [spawnpoint] },
  },
};

it('loads a saved horns idle with its tags, art and five FX children, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  const lightOverrides = vi.spyOn(AnimState.prototype, 'SetSymbolLightOverride');
  const follows = vi.spyOn(Follower.prototype, 'FollowSymbol');
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    // Lua 207-210, then the flame's own two (Lua 147-148).
    expect(lightOverrides.mock.calls).toEqual([
      ...CONFIG.symbolLightOverrides,
      ...CONFIG.fx.children.flatMap(child => child.lightOverrides),
    ]);
    const horns = context.horns('saved:horns');
    const clip = () => horns.sprite.sprite.value.clip;
    expect(horns.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(horns.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(horns.physicsRadiusOverride).toBe(CONFIG.physics.radiusOverride);
    expect(horns.displaynamefn?.(horns)).toBeUndefined();
    context.player.addTag('player_shadow_aligned');
    expect(horns.displaynamefn?.(horns)).toBe(STRINGS.NAMES.SHADOWTHRALL_HORNS_ALLEGIANCE);

    // Lua 217-237: one flame and four fabric FX, each following its symbol, not persisted, sleeping with the horns.
    const children = [...(horns.children ?? [])] as PrefabInstance[];
    expect(children).toHaveLength(CONFIG.fx.children.length);
    expect(follows.mock.calls.map(([target, symbol, , , , layered]) => [target, symbol, layered])).toEqual(
      CONFIG.fx.children.map(child => [horns, child.symbol, true]),
    );
    for (const [i, child] of children.entries()) {
      expect(child.hasTag('FX')).toBe(true);
      expect(child.persists).toBe(false);
      const { clip: childClip, frame } = child.sprite.sprite.value as { clip?: { name: string }; frame?: number };
      expect(childClip?.name).toBe(CONFIG.fx.children[i].clip);
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(CONFIG.fx.clips[CONFIG.fx.children[i].clip].frames);
    }

    // The first decode of the art takes over waitFor's second on a busy machine.
    await vi.waitFor(() => expect(horns.sprite.loaded).toBe(true), 30_000);
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animationArchive: CONFIG.archives[0], bank: CONFIG.bank }),
        expect.objectContaining({ animationArchive: CONFIG.archives[1], bank: CONFIG.fx.bank }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(CONFIG.archives.map(archive => `/dst/data/anim/${archive}`)),
    );

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(horns.status.value).toBe('asleep'));
    expect(children.map(child => child.status.value)).toEqual(children.map(() => 'asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(horns.status.value).toBe('active'));
    expect(children.map(child => child.status.value)).toEqual(children.map(() => 'active'));
    expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(horns.components.health.currenthealth).toBe(900);
    expect(horns.components.knownlocations.GetLocation('spawnpoint')).toMatchObject({
      x: spawnpoint.x,
      y: spawnpoint.y,
      z: spawnpoint.z,
    });
  } finally {
    context.dispose();
  }
}, 40_000);

it('slaps toward its target in eight facings, and walks in four', async () => {
  const context = await setup();
  try {
    const horns = (await context.registry.spawn(ID), context.horns());
    const at = horns.getPosition();
    const target = { isValid: () => true, isRemoved: false, getPosition: () => at.clone().setX(at.x + 5) };
    horns.setRotation(180);
    horns.sg.goToState('slap', target as never);
    expect(horns.sprite.sprite.value).toMatchObject({ facingRotation: 0, facingMode: 8 });
    horns.sg.goToState('idle');
    expect(horns.sprite.sprite.value).toMatchObject({ facingRotation: 0, facingMode: 4 });
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const horns = context.horns();
    id = horns.entityId!;
    horns.components.health.DoDelta(-300);
    horns.components.knownlocations.RememberLocation('spawnpoint', spawnpoint);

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
    const horns = restored.horns(id);
    expect(horns.position.toArray()).toEqual(position.toArray());
    expect(horns.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect(horns.components.knownlocations.GetLocation('spawnpoint')).toMatchObject({
      x: spawnpoint.x,
      y: spawnpoint.y,
      z: spawnpoint.z,
    });
    // OnLoadPostPass: with no team, the horns' own last attack is one second before the load.
    expect(horns.sg.mem.lastattack).toBe(scheduler.now - 1);
    expect(horns.sg.stateName).toBe('idle');
    expect(horns.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags?: string[];
  health?: { dead: boolean };
  combat?: object;
  workable?: string;
  devourable?: boolean;
  teammate?: { target?: string; cooldown?: number; lastattack?: number; stateTags?: string[] };
}
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: unknown;
  dataTargets?: string[];
  animationDone?: string;
  goToState?: ShadowThrallHornsStateName;
  target?: string;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  componentCall?: [string, string, ...string[]];
  instanceCall?: string;
  run?: [string, string, string, string];
  callback?: string;
  ocean?: boolean;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  function?: { name?: string; file?: string };
  source?: { file: string; line: number };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      locations?: Record<string, Triple>;
      entities?: ReplayEntity[];
      steps: ReplayStep[];
    };
    players?: { position: Triple }[];
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: {
  recordings: Recording[];
  declarations: { functions: { file: string; name: string; startLine: number }[] };
} = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/shadowthrall_horns.json', import.meta.url), 'utf8'),
);

/** The Lua replay's stand-ins (tools/profile/runtime/replay-world.lua), built on plain entities. */
function standIn(context: Context, e: ReplayEntity, at: (p: Triple) => Vector3, record: (entry: unknown[]) => void) {
  const entity = new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
  // entitytracker tracks an entity by its GUID.
  entity.entityId = e.id;
  entity.copyPosition(at(e.position));
  context.prefabs.track(entity);
  e.tags?.forEach(tag => entity.addTag(tag));
  // The Lua replay's combat stand-in takes any target; combat.ts's SetTarget asks for a live one.
  if (e.health || e.tags?.includes('_combat')) {
    addComponent(entity, 'health', Health).SetMaxHealth(10000);
  }
  if (e.combat || e.tags?.includes('_combat')) {
    addComponent(entity, 'combat', Combat);
  }
  if (e.workable) {
    entity.components.workable = {
      GetWorkAction: () => (e.workable === 'none' ? undefined : e.workable),
      CanBeWorked: () => true,
      Destroy: () => record(['Destroy', e.id]),
    } as never;
  }
  if (e.devourable) {
    let devoured = false;
    const statemem: { attacker?: unknown } = {};
    entity.sg = {
      stateName: 'idle',
      statemem,
      hasStateTag: (tag: string) => tag === 'devoured' && devoured,
      pushEvent: () => {},
      isListeningForEvent: () => true,
      goToState: () => {},
      handleEvent: (name: string, data?: unknown) => {
        if (name !== 'devoured') {
          record(['HandleEvent', e.id, name]);
        }
        if (name === 'devoured') {
          devoured = true;
          statemem.attacker = (data as { attacker?: unknown }).attacker;
        } else if (name === 'spitout') {
          devoured = false;
        }
      },
    };
    vi.spyOn(entity.components.combat!, 'GetAttacked').mockImplementation((_, damage) => {
      if (!attacking.now) {
        record(['GetAttacked', e.id, damage]);
      }
      return true;
    });
  }
  return entity;
}

/** A teammate as the horns reads it (replay-world.lua teammate): its sg.mem, attack tags and combat. */
function teammate(
  e: ReplayEntity,
  entity: PrefabInstance,
  targets: Map<string, PrefabInstance>,
  record: (e: unknown[]) => void,
) {
  const mate = e.teammate!;
  entity.sg = {
    mem: { lastattack: mate.lastattack },
    hasStateTag: (tag: string) => (mate.stateTags ?? []).includes(tag),
  } as never;
  entity.components.combat = {
    target: mate.target === undefined ? undefined : targets.get(mate.target),
    GetCooldown: () => mate.cooldown ?? 0,
    OverrideCooldown: (cd: number) => record(['OverrideCooldown', e.id, cd]),
    SuggestTarget: (target: unknown) => record(['SuggestTarget', e.id, idOf(targets, target)]),
    SetTarget: (target: unknown) => record(['SetTarget', e.id, idOf(targets, target)]),
  } as never;
}

/** Set while the horns' combat:DoAttack runs: the Lua replay's DoAttack is a stand-in that attacks nobody. */
const attacking = { now: false };
const idOf = (targets: Map<string, unknown>, x: unknown) => [...targets].find(([, e]) => e === x)?.[0];

/** Drives the TS horns with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, PrefabInstance>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  let tick = 0;
  const effects: unknown[][] = [];
  const record = (entry: unknown[]) => effects.push([...entry, tick]);
  scheduler.advance(input.startTick * dt);
  setAllPlayers(...(scenario.players?.length ? [context.player] : []));
  // AllPlayers: the world's player, alive and targetable as the Lua replay's player stand-in is.
  for (const [i, p] of (scenario.players ?? []).entries()) {
    context.player.copyPosition(at(p.position));
    context.prefabs.track(context.player);
    addComponent(context.player, 'health', Health).SetMaxHealth(10000);
    addComponent(context.player, 'combat', Combat);
    targets.set(`player${i}`, context.player);
  }
  for (const e of input.entities ?? []) {
    targets.set(e.id, standIn(context, e, at, record));
  }
  for (const e of input.entities ?? []) {
    if (e.teammate) {
      teammate(e, targets.get(e.id)!, targets, record);
    }
  }
  vi.spyOn(ShadowThrallHornsInstance.prototype, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, string, boolean][] = [];
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    animations.push(['PlayAnimation', clip, loop === true]);
    play.call(this, clip, loop);
    this.pause();
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const sounds: [string, number][] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push([path, tick]);
    }
  } as never);
  const calls: (LuaCall & { tick: number })[] = [];
  const stop = traceLuaCalls(call => calls.push(Object.assign(call, { tick })));
  const inst = context.prefabs.spawn(ID, position) as ShadowThrallHornsInstance;
  emitter.own = inst.SoundEmitter;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  for (const [key, p] of Object.entries(input.locations ?? {})) {
    inst.components.knownlocations.RememberLocation(key, at(p));
  }
  const attacks: [string | undefined, number][] = [];
  const DoAttack = inst.components.combat.DoAttack.bind(inst.components.combat);
  vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((target, ...rest) => {
    attacks.push([idOf(targets, target), tick]);
    attacking.now = true;
    try {
      return DoAttack(target, ...rest);
    } finally {
      attacking.now = false;
    }
  });
  const motor: [number, number][] = [];
  const override = inst.physics.SetMotorVelOverride.bind(inst.physics);
  vi.spyOn(inst.physics, 'SetMotorVelOverride').mockImplementation((x, y, z) => {
    motor.push([x / WORLD_SCALE, tick]);
    override(x, y, z);
  });
  animations.length = 0;
  sounds.length = 0;
  calls.length = 0;
  effects.length = 0;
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
  const resolve = (data: unknown, keys: readonly string[] = []) => {
    if (data === undefined || typeof data !== 'object') {
      return data;
    }
    const copy: Record<string, unknown> = { ...(data as object) };
    for (const key of keys) {
      copy[key] = targets.get(String(copy[key]));
    }
    return copy;
  };
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, resolve(step.data, step.dataTargets) as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'spawndelay', step.data as number);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.componentCall) {
      const [, method, name, entity] = step.componentCall;
      if (method === 'TrackEntity') {
        inst.components.entitytracker.TrackEntity(name, targets.get(entity)!);
      } else {
        inst.components.entitytracker.ForgetEntity(name);
      }
    } else if (step.instanceCall) {
      inst.OnLoadPostPass!(inst, new Map() as never, {});
    } else if (step.run) {
      tests.push(inst.components.combat.keeptargetfn!(inst, targets.get(step.run[3].slice('target:'.length))!));
    } else if (step.callback) {
      // Not ported: lootdropper.GetWintersFeastOrnaments (shadowthrall_horns.lua 120-126).
    } else if (step.ocean !== undefined) {
      context.ground.passable = !step.ocean;
    } else if (step.target) {
      inst.components.combat.SetTarget(targets.get(step.target) as never);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, targets, states, animations, sounds, attacks, calls, effects, motor, tests, tick };
}

/** The same values in the same order, each within `within` ticks of Lua's. */
function expectNear(actual: [unknown, number][], expected: [unknown, number][], within: number) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(within),
  );
}

/**
 * The SG and prefab functions compared call for call: their names, ticks and returns. KeepTargetFn is compared by the
 * scenarios' explicit checks: the Lua replay's combat stand-in runs no keep-target update of its own.
 */
const FUNCTIONS = new Set([
  'ChooseAttack',
  'DoAOEAttack',
  'DoAOESlap',
  'DoAOEWork',
  'PlaySlapSound',
  'IsDevouring',
  'DoChew',
  'DoSpitOut',
  'SetTeamAttackCooldown',
  'ResetTeamTarget',
  'DoFaceplantShake',
  'OnAttacked',
  'OnNewCombatTarget',
  'OnLoadPostPass',
]);
const SG_FILE = 'stategraphs/SGshadowthrall_horns.lua';
/** A function a timeline names directly (FrameEvent(8, PlaySlapSound)) is recorded as that timeline entry. */
const TIMELINE_FUNCTIONS = new Map(
  lua.declarations.functions
    .filter(f => f.file === SG_FILE && FUNCTIONS.has(f.name))
    .map(f => [f.startLine, f.name] as const),
);
/** Not ported: AddVoidFallStates (no drownable). The brain-driven walks are compared by their own case below. */
const SKIPPED = new Set(['replay-voidfall']);

/** A recorded value as the TS replay names it: an entity by its stand-in id, the horns as 'inst'. */
function luaValue(value: unknown): unknown {
  const v = value as { kind?: string; id?: string; target?: string } | undefined;
  if (v?.kind === 'nil') {
    return undefined;
  }
  if (v?.kind === 'entity') {
    return v.id;
  }
  if (v?.kind === 'reference') {
    return v.target;
  }
  return value;
}

it.each(lua.recordings.filter(r => r.replay && !SKIPPED.has(r.scenario.name)).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const calls = (target: string, ...names: string[]) =>
        own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
      expectNear(
        run.states,
        own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick]),
        1,
      );
      expect(run.animations).toEqual(
        calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [o.name, o.args[0], o.args[1] === true]),
      );
      // A state entered a tick apart (spawndelay's timeout) carries its frames with it: within two ticks.
      expectNear(
        run.sounds,
        calls('SoundEmitter', 'PlaySound').map(o => [o.args[0], o.tick]),
        2,
      );
      expectNear(
        run.attacks,
        calls('components.combat', 'DoAttack').map(o => [luaValue(o.args[0]) ?? o.args[0], o.tick]),
        2,
      );

      // Function-level calls: each traced function in Lua's order, within a tick, with what it returned.
      const luaCalls = own.flatMap(o => {
        if (o.kind === 'functionCall' && FUNCTIONS.has(o.function?.name ?? '')) {
          return [{ name: o.function!.name!, tick: o.tick, returns: o.returns }];
        }
        const named = o.kind === 'timeline' && o.source?.file === SG_FILE && TIMELINE_FUNCTIONS.get(o.source.line);
        return named ? [{ name: named, tick: o.tick, returns: undefined }] : [];
      });
      const tsCalls = run.calls.filter(c => FUNCTIONS.has(c.name));
      // Timeline entries of one frame run in the order Lua's table.sort (not stable) leaves them: within a tick the
      // calls are compared as a set.
      const byTick = <T extends { name: string; tick: number }>(list: T[]) =>
        [...list].sort((a, b) => a.tick - b.tick || a.name.localeCompare(b.name));
      const returned = (value: unknown) => (value instanceof PrefabInstance ? idOf(run.targets, value) : value);
      expectNear(
        byTick(tsCalls).map(c => [`${c.name} ${String(returned(c.returns))}`, c.tick]),
        byTick(luaCalls).map(o => [`${o.name} ${String(luaValue(o.returns?.[0]))}`, o.tick]),
        2,
      );

      // The stand-ins' side of it: worked, attacked, devoured and spat out, and the team told.
      const sinks = operations.filter(
        o => o.kind === 'call' && /^target\.[^.]+\.(workable|combat|sg\.currentstate)$/.test(o.target ?? ''),
      );
      // FindEntities returns entities at the same distance in either order: within a tick they are a set.
      const effectsByTick = (list: [string, number][]) =>
        [...list].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      expectNear(
        effectsByTick(run.effects.map(e => [e.slice(0, 2).join(' '), e.at(-1) as number])),
        effectsByTick(sinks.map(o => [`${o.name} ${o.target!.split('.')[1]}`, o.tick])),
        2,
      );

      // The jump's motor speeds, in DST units per second. Frame 39 reaches its time on its tick here; Lua's float sum
      // reaches it a tick later, after animover has set the same speed and left the state: a repeat is one speed.
      const speeds = (list: [number, number][]) =>
        list
          .map(([v, t]) => [Number(v.toFixed(6)), t] as [number, number])
          .filter(([v], i, all) => i === 0 || all[i - 1][0] !== v);
      expectNear(
        speeds(run.motor),
        speeds(calls('Physics', 'SetMotorVelOverride').map(o => [o.args[0] as number, o.tick])),
        2,
      );

      expect(run.tests).toEqual(
        own.filter(o => o.kind === 'return' && o.target === 'components.combat').map(o => o.args[0]),
      );

      if (name === 'replay-death') {
        expect(context.spawnLoot).toHaveBeenCalled();
        expect(run.inst.isRemoved).toBe(true);
      }
    } finally {
      context.dispose();
    }
  },
);
