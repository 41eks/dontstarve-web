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
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { PlanarDamage } from '../../componets/src/planardamage';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { EventEmitter } from '../../signals/src';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { RUINSNIGHTMARE_CONFIG as CONFIG } from '../src/generated/ruinsnightmare.schema';
import {
  NightmareCreatureInstance,
  nightmareCreaturePrefabs,
  type NightmareCreatureWorld,
} from '../src/nightmarecreature';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import {
  RUINSNIGHTMARE_HORN_ATTACK_ID,
  RuinsNightmareHornAttackInstance,
  ruinsNightmareHornAttackPrefabs,
} from '../src/ruinsnightmare_horn_attack';
import { Update } from '../src/update';
import type { WorldEvents } from '../src/worldContext';

const ID = 'ruinsnightmare';
const position = new Vector3(3, 0, -6);

async function setup(services: Partial<NightmareCreatureWorld> = {}) {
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
  const players: PrefabInstance[] = [];
  const worldEvents = new EventEmitter<WorldEvents>();
  const fx = { spawn: vi.fn(), attach: vi.fn() };
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(ruinsNightmareHornAttackPrefabs());
  /** TheWorld.components.riftspawner:IsShadowPortalActive(). */
  const rift = { open: false };
  prefabs.register(
    nightmareCreaturePrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      getPlayers: () => players,
      isPassableAtPoint: () => true,
      spawnLoot: () => undefined,
      spawnHornAttack: at => prefabs.spawnAs(RuinsNightmareHornAttackInstance, RUINSNIGHTMARE_HORN_ATTACK_ID, at),
      riftspawner: { IsShadowPortalActive: () => rift.open },
      worldEvents,
      fx: fx as never,
      ...services,
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.nightmareCreatures);
  return {
    area,
    fetch,
    fx,
    players,
    prefabs,
    registry,
    rift,
    world,
    worldEvents,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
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

const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) {
    scheduler.advance(1 / 30);
    Update(1 / 30);
  }
};

const template = async () =>
  JSON.parse(await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'));

it('walks and sends its horns in eight facings that follow the heading', async () => {
  const context = await setup();
  try {
    await context.registry.spawn(ID);
    const inst = context.prefabs.instances(ID).next().value as NightmareCreatureInstance;
    const sg = inst.sg as unknown as { goToState(name: string): void };
    inst.setRotation(45);
    sg.goToState('walk');
    expect(inst.sprite.sprite.value).toMatchObject({ facingRotation: 45, facingMode: '8-travel' });
    sg.goToState('idle');
    expect(inst.sprite.sprite.value).toMatchObject({ facingRotation: 45, facingMode: 4 });
    const horn = context.prefabs.spawnAs(
      RuinsNightmareHornAttackInstance,
      RUINSNIGHTMARE_HORN_ATTACK_ID,
      new Vector3(1, 0, 2),
    );
    horn.setRotation(90);
    expect(horn.sprite.sprite.value).toMatchObject({ facingRotation: 90, facingMode: '8-travel' });
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back from c_save, awake or out of a sleeping tile', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let restored: Context | undefined;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const inst = context.prefabs.instances(ID).next().value as NightmareCreatureInstance;
    inst.components.health.SetCurrentHealth(CONFIG.health - 125);
    inst.components.knownlocations.RememberLocation('home', new Vector3(1, 0, 2));

    const base = await template();
    let json = '';
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      json = serializeSave(
        base,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
    });
    expect(command.ok).toBe(true);
    const { entities } = deserializeSave(json, SAVE_CATALOG).world;
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    context.dispose();

    restored = await setup();
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    await restored.registry.restoreAll(entities);
    const loaded = restored.prefabs.instances(ID).next().value as NightmareCreatureInstance;
    expect(loaded.position.toArray()).toEqual(position.toArray());
    expect(loaded.components.health.currenthealth).toBe(CONFIG.health - 125);
    expect(loaded.components.knownlocations.GetLocation('home')).toMatchObject({ x: 1, z: 2 });
    expect(loaded.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(loaded.physics.GetRadius()).toBe(CONFIG.physics.radius);
    // A load enters the graph anew.
    expect(loaded.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.appear.name });
    await vi.waitFor(() => expect(loaded.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: [CONFIG.archive],
          bank: CONFIG.bank,
        }),
      ]),
    );

    run(1);
    const look = () => loaded.sprite.sprite.value;
    const redHidden = { kind: 'archive-hidden', symbol: 'red', hidden: true };
    expect(look().clip).toMatchObject({ name: CONFIG.clips.idle_loop.name, loop: true });
    expect(look()).toMatchObject({ colour: [1, 1, 1], opacity: CONFIG.multColour[3] });
    expect(look().appearance.get('archive-hidden:red')).toEqual(redHidden);
    await restored.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(loaded.status.value).toBe('asleep'));
    scheduler.advance(1);
    await restored.area.visit(position);
    await vi.waitFor(() => expect(loaded.status.value).toBe('active'));
    expect(look()).toMatchObject({
      clip: { name: CONFIG.clips.idle_loop.name, loop: true },
      opacity: CONFIG.multColour[3],
    });
    expect(look().appearance.get('archive-hidden:red')).toEqual(redHidden);
  } finally {
    restored?.dispose();
    context.dispose();
    inventory.dispose();
  }
}, 20_000);

it('takes less from a strike while a shadow rift is open, and shows both sides of planar combat', async () => {
  const context = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const inst = context.prefabs.spawn(ID, position) as NightmareCreatureInstance;
    const { health, combat } = inst.components;
    const attacker = new PrefabInstance('wilson', new SpriteState({ name: '', none: true }));
    attacker.copyPosition(position.clone().add(new Vector3(1, 0, 0)));
    addComponent(attacker, 'health', Health).SetMaxHealth(150);
    addComponent(attacker, 'combat', Combat);
    attacker.components.inventory = { ApplyDamage: (damage: number) => damage } as never;
    context.prefabs.track(attacker);

    combat.GetAttacked(attacker as never, 100);
    expect(health.currenthealth).toBe(CONFIG.health - 100);
    expect(context.fx.spawn).not.toHaveBeenCalled();

    context.rift.open = true;
    context.worldEvents.emit('ms_riftaddedtopool', { rift: inst });
    combat.GetAttacked(attacker as never, 100);
    // planarentity.lua: (sqrt(damage * 4 + 64) - 8) * 4
    expect(health.currenthealth).toBeCloseTo(CONFIG.health - 100 - (Math.sqrt(464) - 8) * 4, 5);
    expect(context.fx.spawn).toHaveBeenCalledExactlyOnceWith('planar_resist_fx', expect.any(Vector3));
    (attacker.components.combat as Combat).GetAttacked(inst as never, CONFIG.combat.damage);
    expect(context.fx.attach).toHaveBeenCalledExactlyOnceWith('planar_hit_fx', { parent: attacker });
  } finally {
    context.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  target?: string | false;
  moveTarget?: [string, ...Triple];
  removeTarget?: string;
  locomotor?: ['WalkInDirection' | 'Stop', number?];
  instanceField?: ['wantstodespawn' | '_shadow_creature_panic_task', true];
  instanceCall?: 'HostileToPlayerTest';
  args?: string[];
  ocean?: boolean;
  worldEvent?: 'ms_riftaddedtopool' | 'ms_riftremovedfrompool';
  worldReturns?: { IsShadowPortalActive: boolean };
  worldState?: ['isnightmaredawn', boolean];
  childEvent?: [number, string];
  bufferedAction?: { name: 'GOHOME'; target: string };
}
interface Operation {
  kind: string;
  entity: number;
  target: string;
  name: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    worldReturns?: { IsShadowPortalActive: boolean };
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      reflects?: boolean;
      entities: { id: string; position: Triple; tags?: string[]; health?: { dead: boolean }; physicsRadius?: number }[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/ruinsnightmare.json', import.meta.url), 'utf8'),
);

/** What the creature and its horns do, one line an operation, and the tick they do it on. */
type Trace = [string, number][];
/** An argument as both sides write it: numbers to three places, entities by id. */
const show = (value: unknown): string => {
  if (typeof value === 'number') {
    return String(+value.toFixed(3) + 0);
  }
  if (Array.isArray(value)) {
    return `[${value.map(show).join(',')}]`;
  }
  return String(value);
};
/** A recorded value: a reference to a target is its id. */
const plain = (value: unknown): unknown => {
  const { kind, target, x, z } = (value ?? {}) as { kind?: string; target?: string; x?: number; z?: number };
  if (kind === 'nil') {
    return undefined;
  }
  if (kind === 'reference') {
    return target!.replace('target.', '');
  }
  if (x !== undefined) {
    return [x, 0, z];
  }
  // An empty Lua table is an empty list.
  return typeof value === 'object' && value !== null && !Object.keys(value).length ? [] : value;
};

/** Which of the creature (no prefix) and its horns, in the order they were made, an operation belongs to. */
const who = (index: number) => (index > 1 ? [`horn${index - 1}`] : []);

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  const removed = new Set<number>();
  // The recorder enters the first state after the constructor. In the game SetStateGraph enters it before
  // master_postinit listens for newstate, so RuinsNightmare_OnNewState does not hear it.
  const heard = operations.find(o => o.kind === 'call' && o.name === 'KillSound');
  return operations.flatMap((o): Trace => {
    if (o === heard) {
      return [];
    }
    // What the recorder still runs of a removed entity is not its behaviour.
    if (removed.has(o.entity)) {
      return [];
    }
    const line = (...parts: unknown[]): Trace => [[[...who(o.entity), ...parts].map(show).join(' '), o.tick]];
    const args = o.args.map(plain);
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'actionCommit') {
      return line('commit', ...args);
    }
    if (o.kind === 'event' && o.target === 'target' && (o.name === 'onwenthome' || o.name === 'knockback')) {
      return line(o.name, args[0]);
    }
    if (o.kind !== 'call') {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
        return line(o.name, args[0], args[1] === true);
      case 'AnimState.PushAnimation':
        // Unlike PlayAnimation, PushAnimation loops by default.
        return line(o.name, args[0], args[1] !== false);
      case 'SoundEmitter.PlaySound':
        // dontstarve.fev has no such event, so the TS graph does not ask for it.
        return args[0] === 'dontstarve/sanity/creature3/death' ? [] : line(o.name, args[0], args[1]);
      case 'SoundEmitter.KillSound':
      case 'components.combat.SetTarget':
      case 'components.combat.DoAttack':
      case 'components.lootdropper.SetLoot':
      case 'components.lootdropper.SetChanceLootTable':
      case 'components.planardamage.SetBaseDamage':
      case 'AnimState.SetLightOverride':
        return line(o.name, args[0]);
      case 'AnimState.HideSymbol':
      case 'AnimState.ShowSymbol':
        return line(o.name, args[0]);
      case 'AnimState.SetMultColour':
      case 'Physics.SetMotorVelOverride':
        return line(o.name, args);
      case 'inst.AddTag':
        return args[0] === 'NOCLICK' || args[0] === 'FX' ? line(o.name, args[0]) : [];
      case 'components.combat.ShareTarget':
        return line(o.name, args[0], args[1], args[2], args[3]);
      case 'components.locomotor.RunInDirection':
        return line(o.name, args[0]);
      case 'Transform.SetPosition':
      case 'Physics.Teleport':
        return line('place', args);
      case 'inst.Remove':
        removed.add(o.entity);
        return line(o.name);
      case 'components.combat.StartAttack':
      case 'components.combat.DropTarget':
      case 'components.lootdropper.DropLoot':
      case 'components.health.Kill':
        return line(o.name);
      case 'Transform.SetEightFaced':
      case 'Transform.SetFourFaced':
        // A horn is eight-faced from the start.
        return o.entity > 1 ? [] : line(o.name);
      case 'Physics.ClearMotorVelOverride':
      case 'inst.Hide':
      case 'inst.Show':
        return line(o.name);
      default:
        return [];
    }
  });
}

/** Drives the TS creature with a scenario's steps. */
async function replay({ scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const local = (p: Vector3) => p.clone().sub(position).divideScalar(WORLD_SCALE).toArray();
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  let ocean = false;
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown): string | undefined => [...targets].find(([, e]) => e === x)?.[0];
  const horns: RuinsNightmareHornAttackInstance[] = [];
  /** Off while the constructor runs what is not its graph's: the recording starts with the graph. */
  let live = false;
  const line = (...parts: unknown[]) => void (live && trace.push([parts.map(show).join(' '), tick]));

  // math.random(8) of the first horn's SetUp comes from the recorder's seed, not `input.random`: where the horn was put,
  // ten units from its target, tells the angle.
  const placed = recorded!.operations.find(o => o.entity > 1 && o.name === 'SetPosition');
  const context: Context = await setup({
    isPassableAtPoint: () => !ocean,
    spawnHornAttack(point) {
      const horn = context.prefabs.spawnAs(RuinsNightmareHornAttackInstance, RUINSNIGHTMARE_HORN_ATTACK_ID, point);
      const { SetUp } = horn;
      horn.SetUp = (inst, owner, target, other) => {
        const [x, , z] = local(target.getPosition());
        const [x1, , z1] = placed!.args as Triple;
        const eighth = Math.round((Math.atan2(z - z1, x1 - x) * 4) / Math.PI);
        vi.mocked(Math.random).mockReturnValueOnce((((eighth + 7) % 8) + 0.5) / 8);
        SetUp(inst, owner, target, other);
        vi.mocked(Math.random).mockReset().mockReturnValue(input.random);
      };
      return horn;
    },
  });
  context.rift.open = scenario.worldReturns?.IsShadowPortalActive ?? false;
  scheduler.advance(input.startTick * dt);
  for (const e of input.entities) {
    const entity = new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
    entity.entityId = e.id;
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    e.tags?.forEach(tag => entity.addTag(tag));
    vi.spyOn(entity, 'getPhysicsRadius').mockReturnValue((e.physicsRadius ?? 0) * WORLD_SCALE);
    if (e.health) {
      const health = addComponent(entity, 'health', Health);
      health.SetMaxHealth(1000);
      if (e.health.dead) {
        health.IsDead = () => true;
      }
    }
    if (entity.hasTag('_combat')) {
      addComponent(entity, 'combat', Combat);
    }
    if (entity.hasTag('player')) {
      context.players.push(entity);
    }
    entity.ListenForEvent('onwenthome', () => line('onwenthome', e.id));
    entity.ListenForEvent('knockback', () => line('knockback', e.id));
    targets.set(e.id, entity);
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);

  /** Traces a method of one object, with what `args` makes of its arguments; `undefined` leaves a call out. */
  const spy = <T extends object>(
    on: T,
    method: keyof T & string,
    args: (args: unknown[]) => unknown[] | undefined = () => [],
    prefix: readonly string[] = [],
    name: string = method,
  ) => {
    const call = (on[method] as (...args: unknown[]) => unknown).bind(on);
    vi.spyOn(on as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation((...values) => {
      const shown = args(values);
      if (shown) {
        line(...prefix, name, ...shown);
      }
      return call(...values);
    });
  };
  /** What the creature and its horns have in common, from their constructor's AddSoundEmitter on. */
  const traceEntity = (entity: PrefabInstance) => {
    const prefix =
      entity instanceof RuinsNightmareHornAttackInstance ? [`horn${horns.push(entity)}`] : ([] as string[]);
    // A sound plays until it is killed, as the recorder's do; no audio runs here to end one.
    const playing = new Set<unknown>();
    vi.spyOn(entity.SoundEmitter!, 'PlaySound').mockImplementation((path, name) => {
      line(...prefix, 'PlaySound', path, name);
      playing.add(name);
    });
    vi.spyOn(entity.SoundEmitter!, 'KillSound').mockImplementation(name => {
      line(...prefix, 'KillSound', name);
      playing.delete(name);
    });
    vi.spyOn(entity.SoundEmitter!, 'PlayingSound').mockImplementation(name => playing.has(name));
    spy(entity.AnimState, 'PlayAnimation', ([clip, loop]) => [clip, loop === true], prefix);
    spy(entity.AnimState, 'PushAnimation', ([clip, loop]) => [clip, loop !== false], prefix);
    spy(entity.AnimState, 'SetMultColour', args => [args], prefix);
    spy(entity.sprite, 'setLightOverride', args => args, prefix, 'SetLightOverride');
    const { setSymbolHidden } = entity.sprite;
    vi.spyOn(entity.sprite, 'setSymbolHidden').mockImplementation(function (this: SpriteState, symbol, hidden) {
      line(...prefix, hidden ? 'HideSymbol' : 'ShowSymbol', symbol);
      setSymbolHidden.call(entity.sprite, symbol, hidden);
    });
    const speeds = (args: unknown[]) => [args.map(speed => (speed as number) / WORLD_SCALE)];
    spy(entity.physics, 'SetMotorVelOverride', speeds, prefix);
    spy(entity.physics, 'ClearMotorVelOverride', undefined, prefix);
    spy(entity.physics, 'Teleport', () => [local(entity.getPosition())], prefix, 'place');
    spy(entity, 'addTag', ([tag]) => (tag === 'NOCLICK' || tag === 'FX' ? [tag] : undefined), prefix, 'AddTag');
    entity.onRemove(() => line(...prefix, 'Remove'));
  };
  const { AddSoundEmitter } = PrefabInstance.prototype;
  vi.spyOn(PrefabInstance.prototype, 'AddSoundEmitter').mockImplementation(function (this: PrefabInstance, options) {
    const emitter = AddSoundEmitter.call(this, options);
    if (this instanceof RuinsNightmareHornAttackInstance || this instanceof NightmareCreatureInstance) {
      traceEntity(this);
    }
    return emitter;
  });

  // The Lua engine delivers clip completion explicitly: pause only the clip clocks.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    play.call(this, clip, loop);
    this.pause();
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
  const { enterState } = graph;
  let spawned = false;
  vi.spyOn(graph, 'enterState').mockImplementation(function (this: unknown, name, params) {
    live = true;
    line('state', name);
    enterState.call(this, name, params);
    live = spawned;
  });
  spy(PlanarDamage.prototype, 'SetBaseDamage', args => args);

  const inst = context.prefabs.spawn(ID, position) as NightmareCreatureInstance;
  spawned = live = true;
  targets.set('inst', inst);
  // The brain starts anew, on the first tick.
  inst.StopBrain('replay');
  if (!input.stategraphOnly) {
    inst.RestartBrain('replay');
  }
  const { combat, health, lootdropper, locomotor } = inst.components;
  // combat.lua SetTarget drops the last target itself, which the recording's stand-in leaves out.
  let setting = false;
  const SetTarget = combat.SetTarget.bind(combat);
  vi.spyOn(combat, 'SetTarget').mockImplementation(target => {
    line('SetTarget', idOf(target));
    setting = true;
    SetTarget(target);
    setting = false;
  });
  const DropTarget = combat.DropTarget.bind(combat);
  vi.spyOn(combat, 'DropTarget').mockImplementation(hasnexttarget => {
    if (!setting) {
      line('DropTarget');
    }
    DropTarget(hasnexttarget);
  });
  spy(combat, 'StartAttack');
  vi.spyOn(combat, 'DoAttack').mockImplementation((target => {
    line('DoAttack', idOf(target));
    if (input.reflects) {
      inst.PushEvent('attacked', { attacker: target, damage: 1 } as never);
    }
  }) as typeof combat.DoAttack);
  const ShareTarget = combat.ShareTarget.bind(combat);
  vi.spyOn(combat, 'ShareTarget').mockImplementation((target, range, fn, maxnum) => {
    line('ShareTarget', idOf(target), range / WORLD_SCALE, maxnum, []);
    ShareTarget(target, range, fn, maxnum);
  });
  spy(lootdropper, 'SetLoot', args => args);
  spy(lootdropper, 'SetChanceLootTable', args => args);
  spy(lootdropper, 'DropLoot');
  spy(health, 'Kill');
  spy(locomotor, 'RunInDirection', args => [args[0]]);
  spy(inst, 'Hide');
  spy(inst, 'Show');
  spy(inst, 'SetEightFaced');
  spy(inst, 'SetFourFaced');
  const tries: string[] = [];
  const TryAttack = combat.TryAttack.bind(combat);
  vi.spyOn(combat, 'TryAttack').mockImplementation(target => {
    const result = TryAttack(target);
    tries.push(`${idOf(target ?? combat.target)} ${result}`);
    return result;
  });
  const goals: Vector3[] = [];
  const GoToPoint = locomotor.GoToPoint.bind(locomotor);
  vi.spyOn(locomotor, 'GoToPoint').mockImplementation((...args) => {
    const { x, y, z } = args[0]!;
    goals.push(new Vector3(x, y, z));
    GoToPoint(...args);
  });
  const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
  inst.PerformBufferedAction = () => {
    line('commit', idOf(inst.bufferedaction?.target));
    return PerformBufferedAction();
  };

  const returned: unknown[] = [];
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        // The physics step, which this test leaves out: the horns' motors move them, as replay.motorMoves does in Lua.
        for (const horn of horns.filter(horn => !horn.isRemoved)) {
          const theta = (horn.transform.rotation * Math.PI) / 180;
          const distance = horn.physics.drivingMotorVel()[0] * dt;
          const { x, z } = horn.getPosition();
          horn.setPosition(x + distance * Math.cos(theta), 0, z - distance * Math.sin(theta));
        }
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
    } else if (step.childEvent) {
      horns[step.childEvent[0] - 1].PushEvent(step.childEvent[1]);
    } else if (step.worldEvent) {
      context.rift.open = step.worldReturns!.IsShadowPortalActive;
      context.worldEvents.emit(step.worldEvent, { rift: inst });
    } else if (step.worldState) {
      context.world.nightmarephase.set(step.worldState[1] ? 'dawn' : 'calm');
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.ocean) {
      ocean = true;
    } else if (step.locomotor?.[0] === 'Stop') {
      locomotor.Stop();
    } else if (step.locomotor) {
      locomotor.WalkInDirection(step.locomotor[1]!);
    } else if (step.instanceField) {
      Reflect.set(inst, ...step.instanceField);
    } else if (step.instanceCall) {
      returned.push(inst.HostileToPlayerTest(targets.get(step.args![0])!));
    } else if (step.bufferedAction) {
      const { target, name } = step.bufferedAction;
      inst.PushBufferedAction(CreateBufferedAction(inst as never, targets.get(target) as never, name) as never);
    } else if (step.target !== undefined) {
      combat.SetTarget((step.target ? targets.get(step.target) : undefined) as CombatInst | undefined);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  return { context, inst, trace, tries, goals: goals.map(local), returned };
}

const collapse = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);
/** The recording's health:Kill kills nothing: what follows it is the recorder's, so both sides end there. */
const untilKilled = (trace: Trace): Trace => {
  const kill = trace.findIndex(([value]) => value === 'Kill');
  return kill < 0 ? trace : trace.slice(0, kill + 1);
};

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (_name, recording) => {
    const { context, inst, trace: all, tries, goals, returned } = await replay(recording);
    try {
      const { operations } = recording.replay!;
      const recorded = untilKilled(recordedTrace(operations));
      const replayed = untilKilled(all);
      // One sequence of states, clips, facings, sounds, looks, targets, attacks, loot, motors and teleports. As in
      // terrorbeak.test.ts, Lua compares float sums of dt with a frame's time and stategraph.ts uses an epsilon, so a tick
      // may differ by one, or by two where a frame follows a state that itself came a tick earlier; idle and walk restart
      // on such a timeout, so each restart before an operation can add one more.
      // The creature and each horn have a sequence of their own: update.lua runs the horns' updatelooper before SGManager
      // on a tick, and here the stategraph runs first (update.ts).
      for (const name of ['', 'horn1 ', 'horn2 ']) {
        const own = ([value]: Trace[number]) => (/^horn\d /.exec(value)?.[0] ?? '') === name;
        const trace = replayed.filter(own);
        const expected = recorded.filter(own);
        expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
        trace.forEach(([value, at], i) => {
          const restarts = operations.filter(o => o.kind === 'timeout' && o.tick <= expected[i][1]).length;
          expect(Math.abs(at - expected[i][1]), `${value} at ${at}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(
            2 + restarts,
          );
        });
      }
      const luaCalls = (method: string) => operations.filter(o => o.kind === 'call' && o.name === method);
      expect(collapse(tries)).toEqual(collapse(luaCalls('TryAttack').map(o => `${o.args[0]} ${o.returns?.[0]}`)));
      expect(collapse(goals.map(show))).toEqual(collapse(luaCalls('GoToPoint').map(o => show(plain(o.args[0])))));
      expect(returned).toEqual(operations.filter(o => o.kind === 'return').map(o => o.args[0]));
      const walkspeed = operations.findLast(o => o.kind === 'write' && o.name === 'walkspeed');
      if (walkspeed) {
        expect(inst.components.locomotor.walkspeed / WORLD_SCALE).toBeCloseTo(walkspeed.args[0] as number, 5);
      }
    } finally {
      context.dispose();
    }
  },
);
