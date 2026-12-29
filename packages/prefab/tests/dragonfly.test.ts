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
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { DragonflyStateName } from '../../stategraphs/src/SGdragonfly';
import { addComponent } from '../src/components';
import { DRAGONFLY_ID as ID, DRAGONFLY_VOMIT_FX_ID, DragonflyInstance, dragonflyPrefabs } from '../src/dragonfly';
import { DRAGONFLY_CONFIG as CONFIG } from '../src/generated/dragonfly.schema';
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
        ? players.filter(player => !player.isRemoved && player.getPosition().distanceTo(at) < range)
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
  const spawnLoot = vi.fn((_prefab: string, _position?: unknown): unknown => undefined);
  const isSurroundedByWater = vi.fn(() => false);
  /** SpawnPrefab of the lavae, which a replay hands its own stand-ins for. */
  const spawnLavae = vi.fn((_at: Vector3): PrefabInstance => thing('lavae'));
  const { instance: player, display: playerDisplay } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(
    dragonflyPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: fx as never,
      player: playerDisplay.model,
      worldEvents: { on: () => () => {} } as never,
      isWalkable: () => true,
      isSurroundedByWater,
      spawnLoot: spawnLoot as never,
      spawnPrefab: (prefab, at) =>
        prefab === 'lavae' ? spawnLavae(at as Vector3) : prefabs.spawn(prefab, at as Vector3),
      dropItem: vi.fn(),
      spawnItem: vi.fn(),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.dragonflies);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    spawnLoot,
    spawnLavae,
    isSurroundedByWater,
    dragonfly(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof DragonflyInstance)) {
        throw new Error('Expected a dragonfly in the shared manager');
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
  players.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saved: EntitySaveRecord = {
  id: 'saved:dragonfly',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 26000, maxhealth: CONFIG.tuning.DRAGONFLY_HEALTH },
    moisture: { moisture: 12 },
    rampingspawner: { current_wave: 2, wave_num: 3, spawning_on: true, spawns: ['saved:spawn'] },
    knownlocations: { locations: [{ name: 'spawnpoint', x: 3, y: 0, z: -6 }] },
    timer: { timers: { groundpound_cd: { timeleft: 15, paused: false, initial_time: 20 } } },
    freezable: { extraresist: 2 },
  },
};

it('loads a saved dragonfly idle with its tags, art and components, and is the same after its tile sleeps', async () => {
  expect(PREFAB_DEFINITIONS.dragonflies.parseComponents(saved.components, ID, { grounded: true } as never)).toEqual(
    saved.components,
  );
  expect(() =>
    PREFAB_DEFINITIONS.dragonflies.parseComponents({ ...saved.components, enraged: true }, ID, {
      grounded: true,
    } as never),
  ).toThrow('unsupported field');
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    // Any restored entity stands for a lavae it had out.
    await context.registry.restoreAll({ [ID]: [saved, { ...saved, id: 'saved:spawn', components: {} }] });
    const inst = context.dragonfly('saved:dragonfly');
    const clip = () => inst.sprite.sprite.value.clip;
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(inst.sg.stateName).toBe('idle');
    expect(clip()).toMatchObject({ name: CONFIG.initialClip, loop: true });
    expect(inst.light.json.value).toBeFalsy();
    const { health, moisture, rampingspawner, freezable } = inst.components;
    expect([health.currenthealth, moisture.GetMoisture(), freezable.extraresist]).toEqual([26000, 12, 2]);
    expect([rampingspawner.current_wave, rampingspawner.wave_num, rampingspawner.IsActive()]).toEqual([10, 4, true]); // OnLoad's Start does the next wave.
    expect([...rampingspawner.spawns]).toEqual([context.prefabs.get('saved:spawn')]);
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archives[0],
          extraAnimationArchives: CONFIG.archives.slice(1),
          buildArchives: [`${CONFIG.builds.normal}.zip`, `${CONFIG.builds.fire}.zip`, 'frozen.zip'],
          bank: CONFIG.bank,
        }),
      ]),
    );
    const requests = context.fetch.mock.calls.flat();
    for (const archive of [...CONFIG.archives, `${CONFIG.builds.normal}.zip`]) {
      expect(requests).toContain(`/dst/data/anim/${archive}`);
    }

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(inst.isRemoved).toBe(false);
    expect(inst.sleeptask).toBeUndefined();
    expect(clip()).toMatchObject({ name: CONFIG.initialClip, loop: true });
    expect(health.currenthealth).toBe(26000);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was, resetting a fight', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const inst = context.dragonfly();
    id = inst.entityId!;
    inst.components.health.DoDelta(-200);
    inst.TransformFire(inst);
    inst._isengaged = true;
    inst.components.timer.StartTimer('groundpound_cd', 20);
    scheduler.advance(1);
    expect(context.prefabs.spawn(DRAGONFLY_VOMIT_FX_ID, position).persists).toBe(false);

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
    expect(entities[DRAGONFLY_VOMIT_FX_ID]).toBeUndefined();
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const inst = restored.dragonfly(id);
    expect(inst.position.toArray()).toEqual(position.toArray());
    expect(inst.components.health.currenthealth).toBe(CONFIG.tuning.DRAGONFLY_HEALTH - 200);
    expect(inst.components.timer.GetTimeLeft('groundpound_cd')).toBeCloseTo(19, 1);
    // Its rage is not saved.
    expect(inst.enraged).toBeFalsy();
    expect(inst.sg.stateName).toBe('idle');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.initialClip, loop: true });
    expect(inst._isengaged).toBe(true);
    scheduler.advance(1.1);
    expect(inst.reset).toBe(true);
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
  goToState?: DragonflyStateName;
  target?: string | false;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  locomotor?: [string, ...unknown[]];
  componentCall?: [string, string, ...unknown[]];
  instanceCall?: 'TransformFire' | 'OnLoad' | 'OnEntitySleep' | 'OnEntityWake';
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
  function?: { name?: string };
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    queries?: Record<string, Record<string, unknown>>;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      home?: string;
      nearestPlayer?: string;
      surroundedByWater?: boolean;
      entities: {
        id: string;
        position: Triple;
        spawn?: string;
        tags?: string[];
        health?: { dead: boolean };
        burning?: boolean;
        childspawner?: object;
      }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/dragonfly.json', import.meta.url), 'utf8'),
);

/** What the dragonfly does, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
/** An argument as both sides write it: DST units to three places, entities by id. */
const show = (value: unknown): string => {
  if (typeof value === 'number') {
    return String(+value.toFixed(3));
  }
  return value !== null && typeof value === 'object' ? 'inst' : String(value);
};

const WORLD_FX = ['tauntfire_fx', 'attackfire_fx', 'firesplash_fx', 'firering_fx'];

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const self = operations.find(o => o.kind === 'transition')!.entity;
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [
      [parts.map(part => ((part as { kind?: string })?.kind === 'nil' ? 'undefined' : show(part))).join(' '), o.tick],
    ];
    if (o.kind === 'transition') {
      return o.name === 'init' ? [] : line('state', o.name);
    }
    if (o.kind === 'event' && o.name === 'dragonflyengaged') {
      return line(o.name);
    }
    if (o.kind !== 'call') {
      return [];
    }
    if (o.name === 'SpawnPrefab') {
      return [...WORLD_FX, 'vomitfire_fx', 'lavae'].includes(o.args[0] as string) ? line(o.name, o.args[0]) : [];
    }
    if (o.name === 'LaunchAt') {
      return line(o.name, ...o.args.slice(3, 6));
    }
    if (o.target?.startsWith('target.')) {
      const [, id] = o.target.split('.');
      return ['Ignite', 'DoFireDamage', 'GoHome', 'StartSpawning', 'LockTargetFn', 'TrackEntity', 'Clear'].includes(
        o.name,
      ) || o.target.endsWith('.combat')
        ? line(id, o.name, ...(['LockTargetFn', 'TrackEntity', 'SetTarget'].includes(o.name) ? [o.args[0]] : []))
        : [];
    }
    if (o.entity !== self) {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return line(o.name, o.args[0], o.args[1] === true);
      case 'AnimState.SetBuild':
        return line(o.name, o.args[0]);
      case 'SoundEmitter.PlaySound':
        return line('sound', o.args[0]);
      case 'SoundEmitter.KillSound':
      case 'components.combat.SetTarget':
      case 'components.combat.SetDefaultDamage':
      case 'components.combat.SetAttackPeriod':
      case 'components.freezable.SetResistance':
      case 'components.freezable.SetExtraResist':
      case 'components.sleeper.SetExtraResist':
      case 'components.health.SetInvincible':
      case 'components.health.SetCurrentHealth':
        return line(o.name, o.args[0]);
      case 'components.combat.SetRange':
      case 'components.timer.StartTimer':
      case 'Physics.SetMotorVel':
        return line(o.name, ...o.args);
      case 'components.locomotor.SetExternalSpeedMultiplier':
      case 'components.locomotor.RemoveExternalSpeedMultiplier':
        return line(o.name, ...o.args.slice(1));
      case 'components.combat.StartAttack':
      case 'components.combat.DoAttack':
      case 'components.propagator.StartSpreading':
      case 'components.propagator.StopSpreading':
      case 'components.freezable.Unfreeze':
      case 'Physics.ClearCollidesWith':
      case 'Physics.CollidesWith':
      case 'Transform.SetTwoFaced':
      case 'Transform.SetSixFaced':
      case 'inst.DropDeathLoot':
      case 'inst.Remove':
        return line(o.name);
      default:
        return [];
    }
  });
}

/** Lua's local and instance functions whose calls both sides record, and their order among the states. */
const FUNCTIONS = [
  'SetEngaged',
  'ResetLavae',
  'ChooseAttack',
  'SwitchToFlyOverPhysics',
  'SwitchToCombatPhysics',
  'TransformFire',
  'TransformNormal',
  'DoDespawn',
  'TrySoftReset',
  'ToggleDespawnOffscreen',
  'ShakeIfClose',
];

/** Drives the TS dragonfly with a scenario's steps. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => void trace.push([parts.map(show).join(' '), tick]);

  scheduler.advance(input.startTick * dt);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0] ?? (x === undefined ? undefined : 'inst');
  const lavae: PrefabInstance[] = [];
  for (const e of input.entities) {
    const entity = e.id === (input.nearestPlayer ?? 'player') ? context.player : thing(e.spawn ?? e.id);
    entity.entityId ??= e.id;
    targets.set(e.id, entity);
    if (e.spawn) {
      lavae.push(entity);
      Object.assign(entity, {
        LockTargetFn: (_: unknown, target: unknown) => line(e.id, 'LockTargetFn', idOf(target)),
      });
      entity.components.entitytracker = { TrackEntity: (name: string) => line(e.id, 'TrackEntity', name) } as never;
      entity.components.combat = { SetTarget: (target: unknown) => line(e.id, 'SetTarget', idOf(target)) } as never;
      entity.components.locomotor = { Clear: () => line(e.id, 'Clear') } as never;
      continue;
    }
    entity.copyPosition(at(e.position));
    e.tags?.forEach(tag => entity.addTag(tag));
    if (e.tags?.includes('player')) {
      players.push(entity);
    }
    context.prefabs.track(entity);
    if (e.health) {
      const health = addComponent(entity, 'health', Health);
      health.SetMaxHealth(10000);
      vi.spyOn(health, 'DoFireDamage').mockImplementation((() => line(e.id, 'DoFireDamage')) as never);
    }
    if (entity.hasTag('_combat') && entity.components.combat === undefined) {
      addComponent(entity, 'combat', Combat);
    }
    if (e.burning !== undefined) {
      entity.components.burnable = { IsBurning: () => e.burning, Ignite: () => line(e.id, 'Ignite') } as never;
    }
    if (e.childspawner) {
      entity.components.childspawner = {
        GoHome: () => (line(e.id, 'GoHome'), true),
        StartSpawning: () => line(e.id, 'StartSpawning'),
      } as never;
    }
  }
  vi.spyOn(DragonflyInstance.prototype, 'random').mockReturnValue(input.random);
  vi.spyOn(Math, 'random').mockReturnValue(input.random);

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
  vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => sounds.has(name));

  const inst = context.prefabs.spawn(ID, position) as DragonflyInstance;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  if (input.home) {
    const home = targets.get(input.home)!;
    inst.setHome(home);
    home.ListenForEvent('dragonflyengaged', () => line('dragonflyengaged'));
  }
  context.isSurroundedByWater.mockReturnValue(input.surroundedByWater === true);

  const { combat, freezable, health, locomotor, propagator, sleeper, timer } = inst.components;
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
  const all: Method = (...values) => values;
  const units: Method = (...values) => (values as number[]).map(value => value / WORLD_SCALE);
  const nothing: Method = () => [];
  spy(combat, 'SetTarget', target => [idOf(target)]);
  spy(combat, 'StartAttack');
  spy(combat, 'DoAttack');
  spy(combat, 'SetDefaultDamage', first);
  spy(combat, 'SetAttackPeriod', first);
  spy(combat, 'SetRange', units);
  spy(freezable, 'SetResistance', first);
  spy(freezable, 'SetExtraResist', first);
  spy(freezable, 'Unfreeze', nothing, false);
  spy(sleeper, 'SetExtraResist', first);
  spy(health, 'SetInvincible', first);
  spy(health, 'SetCurrentHealth', first);
  spy(propagator, 'StartSpreading');
  spy(propagator, 'StopSpreading');
  spy(timer, 'StartTimer', all);
  spy(locomotor, 'SetExternalSpeedMultiplier', (_source, ...rest) => rest);
  spy(locomotor, 'RemoveExternalSpeedMultiplier', (_source, ...rest) => rest);
  spy(inst.physics, 'ClearCollidesWith');
  spy(inst.physics, 'CollidesWith');
  const { SetMotorVel } = inst.physics;
  let flying = false;
  vi.spyOn(inst.physics, 'SetMotorVel').mockImplementation((...velocity) => {
    if (inst.sg.stateName === 'flyaway' && velocity[1]) {
      flying = true;
      line('SetMotorVel', ...(units(...velocity) as number[]));
    }
    SetMotorVel.apply(inst.physics, velocity);
  });
  spy(inst, 'DropDeathLoot');
  vi.spyOn(inst.AnimState, 'SetBuild').mockImplementation(build => line('SetBuild', build.replace('.zip', '')));
  const { SetFacings } = inst;
  inst.SetFacings = facings => {
    line(facings === 2 ? 'SetTwoFaced' : 'SetSixFaced');
    SetFacings.call(inst, facings);
  };
  const { SpawnVomitFx } = inst;
  inst.SpawnVomitFx = (where, rotation) => {
    line('SpawnPrefab', 'vomitfire_fx');
    const fx = SpawnVomitFx(where, rotation);
    fx.onRemove(() => inst.isRemoved || line('vomitfire gone'));
    return fx;
  };
  context.fx.spawn.mockImplementation((prefab: string) => {
    if (WORLD_FX.includes(prefab)) {
      line('SpawnPrefab', prefab);
    }
  });
  const spawnedAt: Vector3[] = [];
  context.spawnLavae.mockImplementation(where => {
    line('SpawnPrefab', 'lavae');
    const next = lavae.shift()!;
    next.copyPosition(where);
    spawnedAt.push(where.clone());
    return next;
  });
  context.spawnLoot.mockImplementation((prefab: string) => {
    if (inst.components.health.IsDead() || inst.sg.stateName === 'death') {
      return undefined;
    }
    const loot: PrefabInstance & { components: { inventoryphysics?: { Launch(): void } } } = thing(prefab);
    loot.components.inventoryphysics = { Launch: () => line('LaunchAt', 1, 3, 1.5) };
    return loot;
  });
  inst.onRemove(() => line('Remove'));
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  const intents: string[] = [];
  vi.spyOn(locomotor, 'PushAction').mockImplementation(action => {
    intents.push(action!.action);
    inst.PushBufferedAction(action as never);
  });
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    line('state', name);
    enterState(name, params);
  };
  trace.length = 0;
  inst.sg.goToState('idle');

  const calls: { name: string; tick: number }[] = [];
  const stop = traceLuaCalls((call: LuaCall) => void calls.push({ name: call.name, tick }));
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance && !inst.isRemoved; i++) {
        tick++;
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
    } else if (step.removeTarget) {
      const target = targets.get(step.removeTarget)!;
      if (target === context.player) {
        target.setPosition(9000, 0, 9000);
      } else {
        target.remove();
      }
    } else if (step.locomotor) {
      const [method, ...args] = step.locomotor;
      (locomotor as never as Record<string, Method>)[method](...args);
    } else if (step.componentCall) {
      const [component, method, ...args] = step.componentCall;
      (inst.components as never as Record<string, Record<string, Method>>)[component][method](
        ...args.map(arg => {
          const vector = (arg as { vector?: Triple }).vector;
          return vector ? at(vector) : arg;
        }),
      );
    } else if (step.instanceCall) {
      (inst[step.instanceCall] as Method)(inst, ...(step.args ?? []));
    } else if (step.targetEvent) {
      targets.get(step.targetEvent[0])!.PushEvent(step.targetEvent[1] as never, undefined as never);
    } else if (step.asleep !== undefined) {
      vi.spyOn(inst, 'IsAsleep').mockReturnValue(step.asleep);
    } else if (step.target !== undefined) {
      combat.SetTarget(step.target === false ? undefined : (targets.get(step.target) as never));
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, trace, tries, calls, intents, flying, spawnedAt };
}

const collapse = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (name, recording) => {
    const context = await setup();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const self = operations.find(o => o.kind === 'transition')!.entity;
      // The vomit fire is a second entity on both sides.
      // Two pounds' rings that fall on one tick burn the tree and hit the player in either order.
      const split = (all: Trace) => {
        const burns = all.filter(([value]) => value === 'tree Ignite');
        return [...all.filter(([value]) => value !== 'tree Ignite'), ...burns];
      };
      const expected = split(recordedTrace(operations));
      const trace = split(run.trace.filter(([value]) => value !== 'vomitfire gone'));
      if (name === 'replay-death') {
        // ErodeAway is a recorded global in Lua, which starts a thread there and removes the dragonfly here.
        expect(trace.pop()![0]).toBe('Remove');
      }
      // As in rook.test.ts, Lua compares float sums of dt with a frame's time and stategraph.ts uses an epsilon, so a
      // tick may differ by one, or by two where a frame follows a state that itself came a tick earlier.
      expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      trace.forEach(([value, at], i) =>
        expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
      expect(run.trace.filter(([value]) => value === 'vomitfire gone')).toHaveLength(
        operations.filter(o => o.name === 'Remove' && o.kind === 'call' && o.entity !== self).length,
      );
      expect(collapse(run.tries)).toEqual(
        collapse(
          operations
            .filter(o => o.kind === 'call' && o.name === 'TryAttack')
            .map(o => `${o.args[0]} ${o.returns?.[0]}`),
        ),
      );
      const functions = operations.filter(o => o.kind === 'functionCall' && FUNCTIONS.includes(o.function?.name ?? ''));
      const called = run.calls.filter(call => FUNCTIONS.includes(call.name));
      expect(called.map(call => call.name)).toEqual(functions.map(o => o.function!.name));
      called.forEach((call, i) => expect(Math.abs(call.tick - functions[i].tick)).toBeLessThanOrEqual(2));
      expect(run.intents).toEqual(operations.filter(o => o.kind === 'actionIntent').map(() => 'GOHOME'));

      const { inst } = run;
      if (name === 'replay-lavae') {
        // GetLavaePos: 1.7 ahead of it, on the ground.
        expect(run.spawnedAt).toHaveLength(5);
        run.spawnedAt.forEach(where =>
          expect(where.distanceTo(position.clone().setX(position.x + 1.7 * WORLD_SCALE))).toBeCloseTo(0),
        );
      } else if (name === 'replay-revert') {
        expect([inst.enraged, inst.light.json.value ?? null]).toEqual([false, null]);
      }
    } finally {
      context.dispose();
    }
  },
);
