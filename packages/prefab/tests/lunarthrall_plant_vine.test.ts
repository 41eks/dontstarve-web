import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, prefabDisplay, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { DeactivateInventoryItemBeforeLaunch } from '../../componets/src/componentutil';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { LUNARTHRALL_PLANT_CONFIG as PLANT } from '../src/generated/lunarthrall_plant.schema';
import { LUNARTHRALL_PLANT_VINE_END_CONFIG as CONFIG } from '../src/generated/lunarthrall_plant_vine_end.schema';
import { LUNARTHRALL_PLANT_ID, lunarThrallPlantPrefabs, LunarThrallPlantInstance } from '../src/lunarthrall_plant';
import {
  LUNARTHRALL_PLANT_VINE_END_ID as END,
  LUNARTHRALL_PLANT_VINE_ID as NUB,
  LunarThrallVineEndInstance,
  lunarThrallVinePrefabs,
  type LunarThrallVineInstance,
} from '../src/lunarthrall_plant_vine';
import { Launch2 } from '../src/physics';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { Update } from '../src/update';
import { worldMap } from '../../../tests/fixtures/worldMap';

vi.mock('../src/physics', { spy: true });
vi.mock('../../componets/src/componentutil', { spy: true });

type Graph = { inst: unknown; enterState(name: string, params: unknown): void };

const position = new Vector3(3, 0, -6);

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const isVisualGroundAtPoint = vi.fn(() => true);
  worldMap({ IsVisualGroundAtPoint: isVisualGroundAtPoint });
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  const spawnPrefab = vi.fn((prefab: string, at: Vector3): PrefabInstance | undefined =>
    prefabs.has(prefab) ? prefabs.spawn(prefab, at) : undefined,
  );
  const context = {
    getWatchWorldContent: world.getWatchWorldContent,
    fx: { spawn: vi.fn(), attach: vi.fn(), shatter: vi.fn() } as never,
    fire: { spawn: vi.fn() } as never,
    worldEvents: { emit: vi.fn() } as never,
    spawnGroundItem: vi.fn(),
    spawnPrefab: spawnPrefab as never,
  };
  prefabs.register(lunarThrallPlantPrefabs(context));
  prefabs.register(lunarThrallVinePrefabs(context));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lunarThrallPlants);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lunarThrallVines);
  return {
    prefabs,
    registry,
    spawnPrefab,
    isVisualGroundAtPoint,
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

const clipOf = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
const run = (ticks: number, until = () => false) => {
  for (let i = 0; i < ticks && !until(); i++) {
    scheduler.advance(1 / 30);
    Update(1 / 30);
  }
};
function makePlayer(context: Context, distance: number) {
  const player = new PrefabInstance('player', new SpriteState({ name: '', none: true }));
  for (const tag of ['_combat', '_health', 'character', 'player']) {
    player.addTag(tag);
  }
  addComponent(player, 'health', Health).SetMaxHealth(100000);
  addComponent(player, 'combat', Combat);
  player.setPosition(position.x + distance * WORLD_SCALE, 0, position.z);
  context.prefabs.track(player);
  return player;
}

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  removeStateTag?: string;
  goToState?: string;
  stateMemory?: ['thawing', boolean];
  instanceCall?: 'ChooseAction' | 'makeweak';
  args?: string[];
  componentCall?: ['health', 'SetCurrentHealth', number];
  removeTarget?: string;
  instanceField?: ['indirectdamage', number];
  ocean?: boolean;
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
}
interface ReplayEntity {
  id: string;
  position: Triple;
  tags?: string[];
  health?: { dead: boolean };
  combatant?: boolean;
  parentPlant?: { target?: string; frozen?: boolean; shocked?: boolean };
  head?: { target?: string };
  item?: { nobounce?: boolean };
}
interface Recording {
  scenario: {
    name: string;
    prefab?: string;
    replay?: { startTick: number; entities: ReplayEntity[]; steps: ReplayStep[] };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/lunarthrall_plant_vine_end.json', import.meta.url), 'utf8'),
);

/** What the vine, its nubs and the plant do, one line an operation, and the tick it does it on. */
type Trace = [string, number][];
const degrees = (value: number) => ((Math.round(value) % 360) + 360) % 360;
const near = (value: number) => (Math.round(value * 1000) / 1000 || 0).toFixed(3);

/** ChooseAction runs again each tick the vine is busy: only a change of its mode or target is a line. */
function changes(trace: Trace): Trace {
  const last = new Map<string, string>();
  return trace.filter(([line]) => {
    const [name] = line.split(' ');
    if (name !== 'mode' && name !== 'SetTarget') {
      return true;
    }
    const changed = last.get(name) !== line;
    last.set(name, line);
    return changed;
  });
}

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  return changes(
    operations.flatMap((o): Trace => {
      const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
      const key = `${o.target}.${o.name}`;
      if (o.kind === 'transition') {
        return line('state', o.name);
      }
      if (o.kind === 'write' && key === 'inst.mode') {
        return line('mode', o.args[0]);
      }
      if (o.kind === 'functionCall') {
        const who = (o.args[0] as { entity?: number } | undefined)?.entity;
        return o.name === 'StartTimer' || o.name === 'StopTimer'
          ? line(o.name, o.args[1])
          : o.name === 'makeweak'
            ? line(who, 'makeweak')
            : [];
      }
      if (o.kind !== 'call') {
        return [];
      }
      if (o.entity !== undefined && o.entity > 1) {
        switch (key) {
          case 'sg.GoToState':
          case 'inst.PushEventImmediate':
            return line(o.entity, o.name, o.args[0]);
          case 'Transform.SetPosition':
            return line(o.entity, o.name, ...(o.args as number[]).map(near));
          case 'Transform.SetRotation':
            return line(o.entity, o.name, degrees(o.args[0] as number));
          case 'inst.Remove':
          case 'global.ErodeAway':
          case 'components.freezable.SpawnShatterFX':
          case 'components.freezable.SetRedirectFn':
            return line(o.entity, o.name);
          default:
            return [];
        }
      }
      switch (key) {
        case 'AnimState.PlayAnimation':
          return line('PlayAnimation', o.args[0], o.args[1] === true);
        case 'AnimState.SetBank':
        case 'AnimState.OverrideSymbol':
        case 'AnimState.ClearOverrideSymbol':
        case 'SoundEmitter.PlaySound':
        case 'SoundEmitter.KillSound':
        case 'components.combat.SetTarget':
        case 'components.combat.DoAttack':
          return line(o.name, ...o.args);
        case 'Transform.SetPosition':
          return line(o.name, ...(o.args as number[]).map(near));
        case 'Transform.SetRotation':
          return line(o.name, degrees(o.args[0] as number));
        case 'components.burnable.Ignite':
        case 'components.freezable.SpawnShatterFX':
        case 'inst.Remove':
          return line(o.name);
        case 'global.DeactivateInventoryItemBeforeLaunch':
          return line(o.name, o.args[0]);
        case 'global.Launch2':
          return line(o.name, ...o.args);
        case 'target.plant.PushEventImmediate':
          return line('plant', o.name, o.args[0]);
        case 'target.plant.vinekilled':
        case 'target.plant.vineremoved':
        case 'target.plant.freezable.Unfreeze':
        case 'target.plant.colouradder.AttachChild':
          return line('plant', o.name);
        default:
          return [];
      }
    }),
  );
}

/** Drives the TS vine, or nub, with a scenario's steps. */
function replay(context: Context, { scenario, replay: recorded }: Recording): Trace {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  let inst: LunarThrallVineInstance | undefined;
  const line = (...parts: unknown[]) => trace.push([parts.join(' '), tick]);
  const targets = new Map<string, PrefabInstance>();
  const nubs = new Map<number, LunarThrallVineInstance>();
  const idOf = (x: unknown) => [...targets].find(([, entity]) => entity === x)?.[0];
  const local = (p: { x: number; z: number }) => [
    near((p.x - position.x) / WORLD_SCALE),
    near(0),
    near((p.z - position.z) / WORLD_SCALE),
  ];

  scheduler.advance(input.startTick * dt);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    if (this === inst?.animstate) {
      done = false;
    }
    play.call(this, clip, loop);
    this.pause();
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  vi.mocked(DeactivateInventoryItemBeforeLaunch).mockImplementation(item => {
    line('DeactivateInventoryItemBeforeLaunch', idOf(item));
    return false;
  });
  vi.mocked(Launch2).mockImplementation(((item: unknown, _from: unknown, ...rest: number[]) => {
    line('Launch2', idOf(item), ...rest);
  }) as never);

  for (const entity of input.entities) {
    const target = new PrefabInstance(entity.id, new SpriteState({ name: '', none: true }));
    if (entity.health) {
      addComponent(target, 'health', Health).SetMaxHealth(1000);
    }
    if (entity.combatant) {
      addComponent(target, 'combat', Combat);
    }
    if (entity.item) {
      target.components.inventoryitem = {
        nobounce: entity.item.nobounce ?? false,
        GetGrandOwner: () => undefined,
      } as never;
    }
    if (entity.parentPlant || entity.head) {
      const {
        target: fights,
        frozen,
        shocked,
      } = { frozen: false, shocked: false, ...entity.parentPlant, ...entity.head };
      let ice = frozen;
      Object.assign(target.components, {
        combat: {
          get target() {
            const found = targets.get(fights!);
            return found?.isValid() ? found : undefined;
          },
        },
        freezable: {
          IsFrozen: () => ice,
          Unfreeze: () => {
            ice = false;
            line('plant', 'Unfreeze');
          },
        },
        colouradder: { AttachChild: () => line('plant', 'AttachChild') },
      });
      target.sg = { hasStateTag: (tag: string) => tag === 'electrocute' && shocked } as never;
      vi.spyOn(target, 'PushEventImmediate').mockImplementation(((name: string) => {
        line('plant', 'PushEventImmediate', name);
      }) as never);
      Object.assign(target, {
        vinekilled: () => line('plant', 'vinekilled'),
        vineremoved: () => line('plant', 'vineremoved'),
        tails: [],
      });
    }
    targets.set(entity.id, target);
    entity.tags?.forEach(tag => target.addTag(tag));
    if (entity.item) {
      target.addTag('_inventoryitem');
    }
    target.copyPosition(at(entity.position));
    context.prefabs.track(target);
  }

  const enterState = (StateGraphInstance.prototype as unknown as Graph).enterState;
  vi.spyOn(StateGraphInstance.prototype as unknown as Graph, 'enterState').mockImplementation(function (
    this: Graph,
    name,
    params,
  ) {
    if (this.inst === inst || inst === undefined) {
      line('state', name);
    }
    enterState.call(this, name, params);
  });

  // The adapter's nubs: the constructor's entity, whose states are only noted.
  const spawn = context.spawnPrefab.getMockImplementation()!;
  context.spawnPrefab.mockImplementation((prefab, pos) => {
    expect(prefab).toBe(NUB);
    const nub = spawn(prefab, pos) as LunarThrallVineInstance;
    const id = nubs.size + 2;
    nubs.set(id, nub);
    line(id, 'SetPosition', ...local(nub.position));
    let state = '';
    vi.spyOn(nub.sg, 'goToState').mockImplementation(((name: string) => {
      line(id, 'GoToState', name);
      state = name;
    }) as never);
    const HasStateTag = nub.sg.hasStateTag.bind(nub.sg);
    vi.spyOn(nub.sg, 'hasStateTag').mockImplementation(tag =>
      tag === 'frozen' ? state === 'sync_frozen' : tag === 'thawing' ? state === 'sync_thaw' : HasStateTag(tag),
    );
    const { setRotation, makeweak, remove } = nub;
    vi.spyOn(nub, 'setRotation').mockImplementation(value => {
      line(id, 'SetRotation', degrees(value));
      setRotation.call(nub, value);
    });
    vi.spyOn(nub, 'makeweak').mockImplementation(head => {
      line(id, 'makeweak');
      makeweak.call(nub, head);
    });
    vi.spyOn(nub, 'remove').mockImplementation(() => {
      line(id, 'Remove');
      remove.call(nub);
    });
    vi.spyOn(nub, 'PushEventImmediate').mockImplementation(((name: string) =>
      line(id, 'PushEventImmediate', name)) as never);
    vi.spyOn(nub.erosion, 'start').mockImplementation(() => line(id, 'ErodeAway'));
    const { freezable } = nub.components;
    vi.spyOn(freezable, 'SpawnShatterFX').mockImplementation(() => line(id, 'SpawnShatterFX'));
    const SetRedirectFn = freezable.SetRedirectFn.bind(freezable);
    vi.spyOn(freezable, 'SetRedirectFn').mockImplementation(fn => {
      line(id, 'SetRedirectFn');
      SetRedirectFn(fn);
    });
    return nub;
  });

  const vine = context.prefabs.spawn(scenario.prefab ?? END, position) as LunarThrallVineInstance;
  inst = vine;
  trace.push(['PlayAnimation idle false', 0]);
  vine.parentplant = targets.get('plant') as LunarThrallPlantInstance | undefined;
  vine.headplant = targets.get('head') as LunarThrallVineEndInstance | undefined;

  const { AnimState, SoundEmitter: sounds } = vine;
  const note = <T extends object, K extends keyof T & string>(
    owner: T,
    method: K,
    name: string,
    show: (...args: never[]) => unknown[] = (...args) => args,
    call = true,
  ) => {
    const original = (owner[method] as (...args: never[]) => unknown).bind(owner);
    vi.spyOn(owner as Record<string, (...args: never[]) => unknown>, method).mockImplementation((...args) => {
      line(name, ...show(...args));
      return call ? original(...args) : undefined;
    });
  };
  note(AnimState, 'PlayAnimation', 'PlayAnimation', (clip: string, loop?: boolean) => [clip, loop === true]);
  note(AnimState, 'SetBank', 'SetBank');
  note(AnimState, 'OverrideSymbol', 'OverrideSymbol');
  note(AnimState, 'ClearOverrideSymbol', 'ClearOverrideSymbol');
  note(sounds, 'PlaySound', 'PlaySound', (...args: unknown[]) => args.filter(Boolean), false);
  note(sounds, 'KillSound', 'KillSound', undefined, false);
  note(vine, 'setRotation', 'SetRotation', (value: number) => [degrees(value)]);
  const { setPosition } = vine;
  vi.spyOn(vine, 'setPosition').mockImplementation(((x: number, y: number, z: number) => {
    line('SetPosition', ...local({ x, z }));
    setPosition.call(vine, x, y, z);
  }) as never);
  vi.spyOn(vine, 'copyPosition').mockImplementation(((p: Vector3) => {
    line('SetPosition', ...local(p));
    setPosition.call(vine, p.x, p.y, p.z);
  }) as never);
  // The recording ends at inst:Remove(), which its engine only notes.
  const removed = vi.spyOn(vine, 'remove').mockImplementation(() => line('Remove'));
  const { burnable, freezable } = vine.components;
  note(burnable, 'Ignite', 'Ignite', () => [], false);
  note(freezable, 'SpawnShatterFX', 'SpawnShatterFX', () => [], false);
  if (vine instanceof LunarThrallVineEndInstance) {
    const { combat, timer } = vine.components;
    note(combat, 'SetTarget', 'SetTarget', (target?: unknown) => [idOf(target)]);
    note(combat, 'DoAttack', 'DoAttack', (target?: unknown) => [idOf(target)], false);
    note(timer, 'StartTimer', 'StartTimer', (name: string) => [name]);
    note(timer, 'StopTimer', 'StopTimer', (name: string) => [name]);
    // A field the Lua writes, seen where the TS writes it.
    let { mode } = vine;
    Object.setPrototypeOf(
      vine,
      Object.create(Object.getPrototypeOf(vine) as object, {
        mode: { get: () => mode, set: (v: typeof mode) => (line('mode', v), (mode = v)) },
      }) as object,
    );
    delete (vine as Partial<LunarThrallVineEndInstance>).mode;
  } else {
    // makeweak adds the nub's combat, and gives it the head's target at once.
    const { SetTarget } = Combat.prototype;
    vi.spyOn(Combat.prototype, 'SetTarget').mockImplementation(function (this: Combat, target) {
      if (this === vine.components.combat) {
        line('SetTarget', idOf(target));
      }
      SetTarget.call(this, target);
    });
  }

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      const data = { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data[key] = targets.get(data[key] as string);
      }
      vine.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      vine.PushEvent(step.animationDone as never, undefined as never);
    } else if (step.removeStateTag) {
      vine.sg.removeStateTag(step.removeStateTag);
    } else if (step.goToState) {
      vine.sg.goToStateIfPresent(step.goToState);
    } else if (step.stateMemory) {
      vine.sg.statemem.thawing = step.stateMemory[1];
    } else if (step.instanceCall === 'ChooseAction') {
      vine.ChooseAction!();
    } else if (step.instanceCall === 'makeweak') {
      vine.makeweak(vine.headplant);
    } else if (step.componentCall) {
      vine.components.health!.SetCurrentHealth(step.componentCall[2]);
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.instanceField) {
      vine.indirectdamage = nubs.get(step.instanceField[1])!;
    } else if (step.ocean) {
      context.isVisualGroundAtPoint.mockReturnValue(false);
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  removed.mockRestore();
  return changes(trace);
}

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (_name, recording) => {
    const context = await setup();
    try {
      const trace = replay(context, recording);
      const expected = recordedTrace(recording.replay!.operations);
      expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      // stategraph.ts compares frame times with an epsilon where Lua sums float dt, so a tick may differ by one or two.
      trace.forEach(([value, tick], i) =>
        expect(Math.abs(tick - expected[i][1]), `${value} at ${tick}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
    } finally {
      context.dispose();
    }
  },
);

it('spawns both vines with c_spawn in their looks, refuses c_give, and leaves them out of the save', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    for (const id of [END, NUB]) {
      expect((await executeDebugCommand(`c_spawn("${id}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
      const vine = context.prefabs.instances(id).next().value as LunarThrallVineInstance;
      const tags = id === END ? CONFIG.tags : CONFIG.nub.tags;
      expect(vine.listTags()).toEqual(expect.arrayContaining([...tags]));
      expect(clipOf(vine)).toMatchObject({ name: CONFIG.clips.idle.name });
      expect(vine.sprite.sprite.value).toMatchObject({ depthOffset: true, animScale: [CONFIG.scale, CONFIG.scale] });
      await prefabDisplay(vine.transform.model)!.artLoaded();
    }
    expect(archives).toHaveBeenCalledWith(
      expect.objectContaining({
        bank: CONFIG.bank,
        animationArchive: CONFIG.archive,
        extraAnimationArchives: [CONFIG.weak.archive],
      }),
      expect.anything(),
    );
    const records = context.registry.exportRecords();
    expect([records[END] ?? [], records[NUB] ?? []]).toEqual([[], []]);
  } finally {
    context.dispose();
    inventory.dispose();
  }
});

it('sends its vine after a player, takes blows through the weak nub, and tires once its vines are dead', async () => {
  const context = await setup();
  try {
    const plant = context.prefabs.spawn(LUNARTHRALL_PLANT_ID, position) as LunarThrallPlantInstance;
    const player = makePlayer(context, 11);
    const vines = () => [...context.prefabs.instances(END)] as LunarThrallVineEndInstance[];
    run(300, () => vines().length > 0);
    const [vine] = vines();
    expect(plant.components.combat.target).toBe(player);
    expect(vine.parentplant).toBe(plant);

    // It comes on nub by nub, every other one weak and drawn with the other bank, and strikes once it is there.
    run(300, () => vine.sg.stateName === 'attack');
    expect(vine.sg.stateName).toBe('attack');
    const weak = vine.tails.find(nub => nub.hasTag('weakvine'))!;
    expect(weak.AnimState.GetBuild()).toBe(CONFIG.weak.bank);
    expect(weak.components.combat!.target).toBe(player);
    run(30);
    const lost = 100000 - player.components.health!.currenthealth;
    expect(lost).toBe(CONFIG.combat.damage + CONFIG.planarDamage);

    // health.redirect: the head loses what the nub is dealt, and the nub nothing.
    const { health } = vine.components;
    weak.components.health!.DoDelta(-50);
    expect([health.currenthealth, weak.components.health!.currenthealth]).toEqual([CONFIG.health - 50, CONFIG.health]);
    expect(vine.indirectdamage).toBeUndefined();

    // nub_addcoldness and vine_addcoldness: the cold goes on to the plant.
    weak.components.freezable.AddColdness(1);
    expect(plant.components.freezable.coldness.value).toBe(1);

    // Killed through the nub, both die, and the plant is a vine short.
    const { length } = vine.tails;
    weak.components.health!.DoDelta(-1000);
    expect(health.IsDead()).toBe(true);
    run(2);
    expect([vine.sg.stateName, weak.sg.stateName]).toEqual(['death', 'death']);
    expect(clipOf(vine).name).toBe(CONFIG.clips.death2.name);
    expect(plant.vines).not.toContain(vine);
    expect(length).toBeGreaterThan(1);
    run(90, () => vine.isRemoved);
    expect(vine.isRemoved).toBe(true);
    expect(weak.isRemoved).toBe(true);

    // Every vine it may send killed, the plant tires.
    run(1200, () => {
      vines().forEach(v => v.components.health.IsDead() || v.components.health.Kill());
      return plant.tired === true;
    });
    expect(plant.tired).toBe(true);
    expect(plant.vinelimit).toBeLessThanOrEqual(PLANT.vine.limit);
  } finally {
    context.dispose();
  }
});
