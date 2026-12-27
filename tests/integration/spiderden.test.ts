import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { InstanceAnimState } from '../../packages/prefab/src/instanceAnimState';
import { SpriteState } from '../../packages/display/src/spriteState';
import { MiniMapState } from '../../packages/map/src/minimapState';
import { Burnable } from '../../packages/componets/src/burnable';
import { Combat } from '../../packages/componets/src/combat';
import { Debuffable } from '../../packages/componets/src/debuffable';
import { Freezable } from '../../packages/componets/src/freezable';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { GroundCreep, GroundCreepEntity } from '../../packages/componets/src/groundcreep';
import { Health } from '../../packages/componets/src/health';
import { LootDropper } from '../../packages/componets/src/lootdropper';
import { SleepingBag } from '../../packages/componets/src/sleepingbag';
import { addComponent } from '../../packages/prefab/src/components';
import { SPIDERDEN_CONFIG as CONFIG } from '../../packages/prefab/src/generated/spiderden.schema';
import { bindInstance, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { SpiderInstance } from '../../packages/prefab/src/spider';
import { SPIDERDEN_ID, SpiderdenInstance, spiderdenPrefabs } from '../../packages/prefab/src/spiderden';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { createSignal } from '../../packages/signals/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

interface Operation {
  readonly kind: 'call' | 'return' | 'write';
  readonly entity: number;
  readonly target?: string;
  readonly name: string;
  readonly args: readonly unknown[];
}
type Step = Record<string, unknown>;
const lua: { recordings: { scenario: { name: string; steps?: Step[] }; operations: Operation[] }[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/spiderden.json', import.meta.url), 'utf8'),
);

/** One thing the den does: a name and its arguments as both sides write them. */
type Trace = [name: string, ...args: unknown[]][];

const DEN = 1;
const plain = (value: unknown): unknown =>
  (value as { kind?: string } | null | undefined)?.kind === 'nil' ? undefined : value;
/** BlankOutAttacks(1.5 + math.random() * 2): the draw differs, so only its range is compared. */
const blankOut = (seconds: number) => {
  expect(seconds).toBeGreaterThanOrEqual(1.5);
  expect(seconds).toBeLessThanOrEqual(3.5);
  return ['BlankOutAttacks'] as Trace[number];
};

/** The snapshot's operations from the first growth stage on, in the terms replay() traces. */
function recordedTrace(operations: readonly Operation[]): Trace {
  const trace = operations.flatMap((o): Trace => {
    const args = o.args.map(plain);
    if (o.kind === 'return') {
      return ['ongohome', 'SetTemperatureTickFn', 'onsleep', 'onwake'].includes(o.name) ? [] : [['return', args]];
    }
    if (o.kind !== 'call') {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'components.combat.BlankOutAttacks':
        return [blankOut(args[0] as number)];
      case 'sg.GoToState':
        return [['GoToState', args[0]]];
      case 'global.SpawnPrefab':
        return [['SpawnPrefab', args[0]]];
      case 'inst.AddDebuff':
        return [['AddDebuff', args[0]]];
      case 'components.knownlocations.RememberLocation':
        return args[0] === 'investigate' ? [['investigate', (args[1] as { x: number }).x]] : [];
      case 'components.temperature.SetTemperature':
      case 'components.inventory.DropItem':
        return [[o.name, ...(o.name === 'SetTemperature' ? args : [])]];
    }
    if (o.entity !== DEN) {
      return [];
    }
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
      case 'MiniMapEntity.SetIcon':
      case 'GroundCreepEntity.SetRadius':
      case 'components.health.SetMaxHealth':
      case 'components.health.DoDelta':
      case 'components.health.Kill':
      case 'components.burnable.SetBurnTime':
      case 'components.burnable.SetFXLevel':
      case 'components.freezable.SetResistance':
      case 'components.freezable.SetShatterFXLevel':
      case 'components.lootdropper.SetLoot':
      case 'components.sleepingbag.DoWakeUp':
      case 'inst.Remove':
        return [[o.name, ...args]];
      case 'components.lootdropper.DropLoot':
        return [[o.name]];
      case 'AnimState.OverrideSymbol':
        return [['swap_frozen', true]];
      case 'AnimState.ClearOverrideSymbol':
        return [['swap_frozen', false]];
    }
    return [];
  });
  return fromFirstStage(trace);
}

/** What precedes the constructor's SetStage(1) is its configuration, which the schema's config is checked for. */
const fromFirstStage = (trace: Trace) => trace.slice(trace.findIndex(([name]) => name === 'PlaySound'));

/** What a scenario's world answers, as its recorded stubs do. */
interface World {
  readonly dead?: true;
  readonly frozen?: true;
  readonly bedInUse?: true;
  readonly platform?: true;
  readonly noQueen?: true;
  /** Dens besides this one within the queen's range check. */
  readonly otherDens?: number;
  /** Whether a player is within 30 units; the player stands outside the emergency radius otherwise. */
  readonly player?: 'near' | 'far';
  readonly load?: Parameters<ItemWorldFixture['prefabs']['restore']>[1]['components'];
  readonly spring?: true;
  readonly hauntTarget?: true;
  /** Tasks the replay runs that the recorder leaves queued. */
  readonly unrecorded?: (line: Trace[number]) => boolean;
}

/** A world of land with real spiders, its creep, and the scene's den registration but for what each test traces. */
async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(new Vector3());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
  const inventory = createPickupInventory();
  const content = bindTestWorld(area.query);
  content.cycle.set('day');
  const fixture = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    { spawn: () => {} },
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    { isPassableAtPoint: () => true, isOceanAtPoint: () => false, isVisualGroundAtPoint: () => true },
    content.getWatchWorldContent,
    { cameraHeading: createSignal(0), isWalkable: () => true },
    () => 0,
  );
  const groundCreep = new GroundCreep({ cellRange: () => ({ min: -64, max: 64 }), canHoldCreep: () => true }, () => []);
  return {
    area,
    content,
    fixture,
    groundCreep,
    inventory,
    prefabs: fixture.prefabs,
    dispose() {
      groundCreep.dispose();
      fixture.dispose();
      inventory.dispose();
      content.unbind();
      area.dispose();
      unbind();
    },
  };
}

async function replay(name: string, world: World): Promise<Trace> {
  const { scenario } = lua.recordings.find(recording => recording.scenario.name === name)!;
  // By day the den's OnInit stops its spawner: StartSpawning releases a spider at once, and the recorder runs no timers.
  const { content, groundCreep, prefabs, dispose } = await setup();
  if (world.spring) {
    content.season.set({ season: 'spring', progress: 0 });
  }
  const trace: Trace = [];
  let den: SpiderdenInstance | undefined;
  /** A method the den calls on one of its own parts, with the part's owner known once the den exists. */
  const parts: [part: object, line: Trace[number]][] = [];
  let nested = false;
  const record = <Part extends object>(
    prototype: Part,
    method: string & keyof Part,
    line: (args: readonly unknown[]) => Trace[number],
    stub?: () => unknown,
  ) => {
    const original = Reflect.get(prototype, method) as (...args: unknown[]) => unknown;
    vi.spyOn(prototype as Record<string, (...args: unknown[]) => unknown>, method).mockImplementation(function (
      this: object,
      ...args: unknown[]
    ) {
      // What the project's own method calls in turn, such as PlaySound's KillSound of the same name, is not the den's.
      if (nested) {
        return stub ? stub() : original.apply(this, args);
      }
      const entry = line(args);
      trace.push(entry);
      parts.push([this, entry]);
      nested = true;
      try {
        return stub ? stub() : original.apply(this, args);
      } finally {
        nested = false;
      }
    });
  };
  const same = (method: string) => (args: readonly unknown[]) => [method, ...args] as Trace[number];
  const spies: [object, string][] = [
    [InstanceAnimState.prototype, 'PlayAnimation'],
    [InstanceAnimState.prototype, 'PushAnimation'],
    [SoundEmitter.prototype, 'PlaySound'],
    [SoundEmitter.prototype, 'KillSound'],
    [Health.prototype, 'SetMaxHealth'],
    [Burnable.prototype, 'SetBurnTime'],
    [Burnable.prototype, 'SetFXLevel'],
    [Freezable.prototype, 'SetResistance'],
    [Freezable.prototype, 'SetShatterFXLevel'],
    [LootDropper.prototype, 'SetLoot'],
    [SleepingBag.prototype, 'DoWakeUp'],
    [MiniMapState.prototype, 'SetIcon'],
  ];
  for (const [prototype, method] of spies) {
    record(prototype as Record<string, unknown>, method, same(method));
  }
  // RemoveComponent wakes the sleeper again; the recorder's stand-in bag does not.
  vi.spyOn(SleepingBag.prototype, 'dispose').mockReturnValue(undefined);
  record(GroundCreepEntity.prototype, 'SetRadius', ([radius]) => [
    'SetRadius',
    +((radius as number) / WORLD_SCALE).toFixed(6),
  ]);
  record(SpriteState.prototype, 'setSymbolOverride', ([symbol, build]) => [symbol as string, build !== undefined]);
  record(
    LootDropper.prototype,
    'DropLoot',
    () => ['DropLoot'],
    () => [],
  );
  // The recorder's health never dies: IsDead answers the scenario's query.
  record(
    Health.prototype,
    'DoDelta',
    ([delta]) => ['DoDelta', delta],
    () => 0,
  );
  record(
    Health.prototype,
    'Kill',
    () => ['Kill'],
    () => undefined,
  );
  vi.spyOn(Health.prototype, 'IsDead').mockImplementation(function (this: Health) {
    return world.dead === true && den?.components.health === this;
  });
  vi.spyOn(Freezable.prototype, 'IsFrozen').mockReturnValue(world.frozen === true);
  vi.spyOn(SleepingBag.prototype, 'InUse').mockReturnValue(world.bedInUse === true);
  const addDebuff = Debuffable.prototype.AddDebuff;
  vi.spyOn(Debuffable.prototype, 'AddDebuff').mockImplementation(function (this: Debuffable, ...args) {
    if (args[0] === 'spider_summoned_buff') {
      trace.push(['AddDebuff', args[0]]);
    }
    return addDebuff.apply(this, args);
  });
  const blankOutAttacks = Combat.prototype.BlankOutAttacks;
  vi.spyOn(Combat.prototype, 'BlankOutAttacks').mockImplementation(function (this: Combat, seconds) {
    trace.push(blankOut(seconds));
    return blankOutAttacks.call(this, seconds);
  });
  const player = entity(prefabs, 'wilson', world.player === 'near' ? 5 : 100);
  player.addTag('player');
  const definitions = spiderdenPrefabs({
    getWatchWorldContent: content.getWatchWorldContent,
    groundCreep,
    player: player.transform.model,
    isWalkable: () => true,
    spawnChild: (prefab, position) => {
      trace.push(['SpawnPrefab', prefab]);
      const spider = prefabs.spawnAs(SpiderInstance, prefab, position);
      const at = scheduler.now;
      const sg: { goToState(state: string, data?: unknown): void } = spider.sg;
      const goToState = sg.goToState.bind(sg);
      sg.goToState = (state, data) => {
        if (state === 'taunt' && scheduler.now === at) {
          trace.push(['GoToState', state]);
        }
        goToState(state, data);
      };
      const locations = spider.components.knownlocations;
      const remember = locations.RememberLocation.bind(locations);
      locations.RememberLocation = (location, point, ...rest) => {
        if (location === 'investigate') {
          trace.push(['investigate', point!.x / WORLD_SCALE]);
        }
        remember(location, point, ...rest);
      };
      return spider;
    },
    spawnQueen: world.noQueen
      ? undefined
      : (prefab, position) => {
          trace.push(['SpawnPrefab', prefab]);
          const queen = entity(prefabs, prefab, position.x / WORLD_SCALE);
          queen.sg = { goToState: (state: string) => trace.push(['GoToState', state]) } as never;
          return queen;
        },
  });
  // The manager's own calls once fn returns: the definition's minimap icon and OnEntityWake.
  let constructed = 0;
  const { fn } = definitions[SPIDERDEN_ID];
  prefabs.register({
    [SPIDERDEN_ID]: {
      ...definitions[SPIDERDEN_ID],
      fn: (...args) => {
        const inst = fn(...args);
        constructed = trace.length;
        return inst;
      },
    },
  });
  try {
    if (world.platform) {
      vi.spyOn(SpiderdenInstance.prototype, 'GetCurrentPlatform').mockReturnValue(player as never);
    }
    den = (
      world.load
        ? prefabs.restore(SPIDERDEN_ID, {
            id: 'den',
            transform: { position: [0, 0, 0], rotationY: 0 },
            components: world.load,
          })
        : prefabs.spawn(SPIDERDEN_ID, new Vector3())
    ) as SpiderdenInstance;
    const inst = den;
    if (world.load) {
      trace.splice(0, constructed);
    } else {
      trace.length = constructed;
    }
    vi.spyOn(inst, 'remove').mockImplementation(() => void trace.push(['Remove']));
    for (let i = 0; i < (world.otherDens ?? 0); i++) {
      prefabs.spawn(SPIDERDEN_ID, new Vector3(3 + i, 0, 0));
    }
    const doer = entity(prefabs, 'doer', 6);
    if (world.hauntTarget) {
      addHauntTarget(prefabs);
    }
    for (const step of world.load ? [] : (scenario.steps ?? [])) {
      runStep(inst, doer, step, trace);
    }
    if (world.load) {
      scheduler.advance(0);
    }
    const own = new Set<unknown>([
      inst.AnimState,
      inst.SoundEmitter,
      inst.GroundCreepEntity,
      inst.minimap,
      inst.sprite,
    ]);
    for (const component of Object.values(inst.components)) {
      own.add(component);
    }
    // A sleeping bag the den dropped is no longer among its components, and only this den has had one.
    const foreign = new Set(
      parts.filter(([part]) => !(part instanceof SleepingBag) && !own.has(part)).map(([, line]) => line),
    );
    return fromFirstStage(trace.filter(line => !foreign.has(line) && !world.unrecorded?.(line)));
  } finally {
    dispose();
  }
}

/** A tracked entity with no behaviour of its own, `x` DST units east of the den. */
function entity(prefabs: ItemWorldFixture['prefabs'], prefab: string, x: number): PrefabInstance {
  const inst = new PrefabInstance(prefab, new SpriteState({ name: 'idle', billboard: true }));
  prefabs.track(inst);
  bindInstance(inst.transform.model, inst);
  inst.setPosition(x * WORLD_SCALE, 0, 0);
  return inst;
}

/** simutil.lua FindEntity's candidates for OnHaunt: a dead character, which CanTarget refuses, then a live one. */
function addHauntTarget(prefabs: ItemWorldFixture['prefabs']): void {
  for (const [index, dead] of [true, false].entries()) {
    const target = entity(prefabs, 'merm', 2 + index);
    target.addTag('character');
    const health = addComponent(target, 'health', Health, 100);
    vi.spyOn(health, 'IsDead').mockReturnValue(dead);
    addComponent(target, 'combat', Combat);
  }
}

/** Run one step of the snapshot's scenario through the den's own components, events and callbacks. */
function runStep(den: SpiderdenInstance, doer: PrefabInstance, step: Step, trace: Trace): void {
  const { components } = den;
  const [type, value] = Object.entries(step).find(([key]) => key !== 'random' && key !== 'capture')!;
  const [target, method, ...args] = (Array.isArray(value) ? value : [value]) as [string, string, ...unknown[]];
  const returned = (result: unknown) => trace.push(['return', Array.isArray(result) ? result : [result]]);
  const random =
    step.random === undefined ? undefined : vi.spyOn(Math, 'random').mockReturnValue(step.random as number);
  try {
    switch (`${type} ${typeof target === 'string' ? target : ''} ${typeof method === 'string' ? method : ''}`.trim()) {
      case 'call OnEntityWake':
        return den.OnEntityWake!(den);
      case 'call OnEntitySleep':
        return den.OnEntitySleep!(den);
      case 'call OnLoadPostPass':
        return den.OnLoadPostPass!(den, new Map() as never, undefined as never);
      case 'call SummonChildren':
        return den.SummonChildren(den, undefined);
      case 'watch iscaveday':
        return; // Checked by the spawning test below.
      case 'event creepactivate':
        return den.PushEvent('creepactivate', { target: doer, spawners: [] });
      case 'event freeze':
      case 'event onthaw':
      case 'event unfreeze':
      case 'event death':
        return den.PushEvent(target, undefined as never);
      case 'component growable DoGrowth':
        return void components.growable.DoGrowth();
      case 'component growable SetStage':
        return components.growable.SetStage(args[0] as number);
      case 'component bedazzlement Start':
        return components.bedazzlement.Start();
      case 'component childspawner SpawnChild':
        return void components.childspawner.SpawnChild();
      case 'component upgradeable CanUpgrade':
        return void returned(components.upgradeable.CanUpgrade());
      case 'run combat SetOnHit':
        components.combat.onhitfn!(components.combat.inst, doer as never, 0);
        return void returned(undefined);
      case 'run burnable SetOnIgniteFn':
        components.burnable.onignite!(den as never, undefined as never, undefined as never);
        return void returned(undefined);
      case 'run burnable SetOnExtinguishFn':
        components.burnable.onextinguish!(den as never);
        return void returned(undefined);
      case 'run hauntable SetOnHauntFn':
        return void returned(components.hauntable.onhaunt!(den as never, doer as never));
      case 'field upgradeable onupgradefn':
        components.upgradeable.onupgradefn!(den, undefined as never, undefined as never);
        return void returned(undefined);
      case 'field upgradeable onstageadvancefn':
        return void returned(components.upgradeable.onstageadvancefn!(den));
      case 'field shaveable on_shaved':
        components.shaveable.on_shaved!(den, doer as never, undefined as never);
        return void returned(undefined);
      case 'field shaveable can_shave_test': {
        doer.addTag('spiderwhisperer');
        return void returned(components.shaveable.can_shave_test!(den, doer as never, undefined as never).ok);
      }
      case 'field childspawner ongohome': {
        // The recorder's doer goes home in a spider hat.
        const inventory = {
          GetEquippedItem: () => ({}),
          DropItem: () => void trace.push(['DropItem']),
        };
        return components.childspawner.ongohome!(den, { components: { inventory } } as unknown as SpiderInstance);
      }
      case 'field sleepingbag onsleep':
        return components.sleepingbag!.onsleep!(den, sleeper(trace));
      case 'field sleepingbag onwake':
        return components.sleepingbag!.onwake!(den, sleeper(trace), false);
      case 'run sleepingbag SetTemperatureTickFn':
        return components.sleepingbag!.temperaturetickfn!(den, sleeper(trace));
    }
    if (type === 'work') {
      const [, workleft, numworks] = value as [string, number, number];
      const onwork = Reflect.get(components.workable, 'onwork') as (...args: unknown[]) => void;
      return onwork(den, doer, workleft, numworks);
    }
    if (type === 'taskAt') {
      // [0, n] names one of the constructor's tasks at 0; the scheduler runs them all at once.
      return void scheduler.advance(typeof target === 'number' ? target + 1e-6 - taskClock(den) : 0);
    }
    if (type === 'periodic') {
      return void scheduler.advance(components.sleepingbag ? 0 : CONFIG.tuning.BEDAZZLEMENT_RATE);
    }
    if (type === 'task') {
      // The delayed Bedazzlement:Stop or RescheduleGrowth, each due within a second.
      return void scheduler.advance(1);
    }
    throw new Error(`No driver for ${JSON.stringify(step)}`);
  } finally {
    random?.mockRestore();
  }
}
/** Seconds since the den's queen burst, whose tasks the scenario names by their delays. */
const taskClock = (_den: SpiderdenInstance) => scheduler.now;
/** The recorder's sleeper, at 20 or 40 degrees. */
let sleeperTemperature = 20;
const sleeper = (trace: Trace) =>
  ({
    inst: {
      components: {
        temperature: {
          GetCurrent: () => sleeperTemperature,
          SetTemperature: (value: number) => void trace.push(['SetTemperature', value]),
        },
      },
    },
  }) as never;

afterEach(() => {
  sleeperTemperature = 20;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What the manager does between the fn and OnLoad, and once the entity wakes. */
const managerCall = (line: Trace[number]) =>
  line[1] === 'spiderden_1.png' || line[1] === CONFIG.sounds.spidernest_LP.event;

/** Bedazzlement:Start's delayed SetRadius (Lua 25-27), which the recorder leaves queued. */
const bedazzledRadius = ([name, radius]: Trace[number]) =>
  name === 'SetRadius' && radius === CONFIG.tuning.SPIDERDEN_CREEP_RADIUS_BEDAZZLED;

it.each<[string, World]>([
  ['master', { player: 'near' }],
  ['master-grow', { player: 'near' }],
  ['master-queen', { player: 'near' }],
  ['master-queen-cap', { player: 'near', otherDens: 3 }],
  ['master-queen-alone', { player: 'far' }],
  ['master-bedazzled', { unrecorded: bedazzledRadius }],
  ['master-death', { dead: true }],
  ['master-spring-load', { spring: true, load: { growable: { stage: 2, time: 100 } }, unrecorded: managerCall }],
  ['master-platform', { platform: true }],
  ['master-haunt', { hauntTarget: true }],
  ['master-haunt-queen', { player: 'near' }],
  ['master-investigators', {}],
  ['master-sleeper', { bedInUse: true }],
  ['master-no-queen', { noQueen: true }],
  ['master-frozen', { frozen: true }],
])('does what the recorded Lua does in %s', async (name, world) => {
  if (name === 'master-sleeper') {
    sleeperTemperature = 40;
  }
  let recorded = recordedTrace(lua.recordings.find(({ scenario }) => scenario.name === name)!.operations);
  if (world.load) {
    // Here a saved den's fn runs before POPULATING is set, so only what loading does is compared.
    const grow = CONFIG.sounds.spiderLair_grow.event;
    recorded = recorded.slice(recorded.findIndex((line, index) => index > 0 && line[1] === grow));
  }
  const actual = await replay(name, world);
  expect(recorded.length).toBeGreaterThan(5);
  // PushAnimation(idle) without a loop argument: the port passes the loop the source leaves to the engine.
  expect(
    actual.map((line, index) =>
      line[0] === 'PushAnimation' && recorded[index]?.[0] === 'PushAnimation' && recorded[index].length === 2
        ? line.slice(0, 2)
        : line,
    ),
  ).toEqual(recorded);
});

/** The scene's registrations a den and its spiders load and save through. */
function populated({ content, groundCreep, inventory, prefabs }: Awaited<ReturnType<typeof setup>>) {
  prefabs.register(
    spiderdenPrefabs({
      getWatchWorldContent: content.getWatchWorldContent,
      groundCreep,
      isWalkable: () => true,
      spawnChild: (prefab, position) => prefabs.spawnAs(SpiderInstance, prefab, position),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => new Vector3());
  registry.registerPrefabs(PREFAB_DEFINITIONS.spiderDens);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return { registry, spawn: (command: string) => executeDebugCommand(command, inventory, id => registry.spawn(id)) };
}

it('releases spiders at night, saves its link to them and its bedazzlement, and takes them back', async () => {
  const first = await setup();
  let second: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    first.content.cycle.set('night');
    const { registry, spawn } = populated(first);
    expect((await spawn('c_spawn("spiderden")')).ok).toBe(true);
    const den = first.prefabs.instances(SPIDERDEN_ID).next().value as SpiderdenInstance;
    // OnInit's StartSpawning lets the first spider out at once.
    scheduler.advance(0);
    const { childspawner, bedazzlement } = den.components;
    expect([childspawner.childreninside, childspawner.childrenoutside.size]).toEqual([2, 1]);
    const [spider] = childspawner.childrenoutside;
    expect(spider!.components.homeseeker?.home).toBe(den);
    expect(spider!.components.knownlocations.GetLocation('home')).toMatchObject({
      x: den.position.x,
      z: den.position.z,
    });

    // The morning stops it; the bedazzled den pacifies the spider each second, and the buff lapses without it.
    first.content.cycle.set('day');
    bedazzlement.Start();
    scheduler.advance(1.01);
    expect([spider!.bedazzled, childspawner.childrenoutside.size]).toEqual([true, 1]);
    expect(den.GroundCreepEntity!.radius).toBeCloseTo(CONFIG.tuning.SPIDERDEN_CREEP_RADIUS_BEDAZZLED * WORLD_SCALE);

    const before = registry.exportRecords();
    const world = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: before,
        inventory: first.inventory.exportSaved(),
        elapsedSeconds: 1,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
    const { entities } = deserializeSave(world, SAVE_CATALOG).world;
    expect(entities.spiderden).toEqual(before.spiderden);
    expect(entities.spiderden![0]!.components).toMatchObject({
      childspawner: { childreninside: 2, childrenoutside: [spider!.entityId] },
      bedazzlement: { bedazzled: true },
    });

    second = await setup();
    await populated(second).registry.restoreAll({ spiderden: entities.spiderden!, spider: entities.spider! });
    const loaded = second.prefabs.get(den.entityId!) as SpiderdenInstance;
    const returned = second.prefabs.get(spider!.entityId!) as SpiderInstance;
    scheduler.advance(0);
    expect([...loaded.components.childspawner.childrenoutside]).toEqual([returned]);
    expect(returned.bedazzled).toBe(true);
    expect([loaded.hasTag('bedazzled'), loaded.minimap.icon]).toEqual([true, CONFIG.bedazzledIcon]);
    expect(loaded.components.childspawner.GoHome(returned)).toBe(true);
    expect([returned.isRemoved, loaded.components.childspawner.childreninside]).toEqual([true, 3]);
  } finally {
    first.dispose();
    second?.dispose();
  }
});

it('lets the summoned spiders lapse and fades after its death', async () => {
  const world = await setup();
  try {
    await populated(world).spawn('c_spawn("spiderden")');
    const den = world.prefabs.instances(SPIDERDEN_ID).next().value as SpiderdenInstance;
    den.SummonChildren(den, undefined);
    const spiders = [...den.components.childspawner.childrenoutside];
    expect(spiders.map(spider => spider.summoned)).toEqual([true, true, true]);
    // SPIDER_SUMMON_TIME and up to two seconds more.
    scheduler.advance(14.1);
    expect(spiders.every(spider => spider.isRemoved || spider.summoned === false)).toBe(true);
    den.components.health.Kill();
    expect(den.sprite.sprite.value.clip?.name).toBe('cocoon_dead');
    expect(den.persists).toBe(false);
    scheduler.advance(10);
    expect(den.isRemoved).toBe(true);
  } finally {
    world.dispose();
  }
});
