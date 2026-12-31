import { readFile } from 'node:fs/promises';
import { Scene, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { bindWorldContent, createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { ChildSpawner } from '../../componets/src/childspawner';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { InventoryItem } from '../../componets/src/inventoryitem';
import { LootDropper } from '../../componets/src/lootdropper';
import { NightmareClock, type NightmarePhase } from '../../componets/src/nightmareclock';
import { Sanity } from '../../componets/src/sanity';
import { Timer } from '../../componets/src/timer';
import type { Workable } from '../../componets/src/workable';
import { atriumStatuePrefabs } from '../src/atrium_statue';
import { addComponent } from '../src/components';
import groundItems from '../src/groundItems.json' with { type: 'json' };
import { InstanceAnimState } from '../src/instanceAnimState';
import { monkeyPrefabs } from '../src/monkey';
import { NightmareCreatureInstance, nightmareCreaturePrefabs } from '../src/nightmarecreature';
import { FissureInstance, fissurePrefabs } from '../src/nightmarefissure';
import { NightmareLightInstance, nightmareLightPrefabs } from '../src/nightmarelight';
import type { PrefabInstance } from '../src/prefabInstance';
import { ruinsStatuePrefabs } from '../src/ruins_statue_mage';
import { SoundEmitter } from '../src/soundEmitter';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheSim } from '../src/TheSim';
import { TheWorld } from '../src/TheWorld';
import { Update } from '../src/update';
import { worldFxPrefabs } from '../src/world_fx';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { createTestWorldSources } from '../../../tests/fixtures/worldSources';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
  hasSoundEvent: () => false,
}));

interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
}
interface RecordedScene {
  name: string;
  entities: { id: string; prefab: string; position?: [number, number, number]; health?: number }[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { entities: { entity: string; valid: boolean }[]; world: { nightmarephase: string } }[];
}
/** What a scene did in one step: to each entity in its order, and what it spawned, in no order. */
interface Step {
  phase: string;
  entities: Record<string, string[]>;
  spawned: string[];
  radius: Record<string, number>;
}

const recorded = async (profile: string, name: string): Promise<RecordedScene> => {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(scene => scene.name === name)!;
};

const SECOND = 30;
const CREATURES = ['crawlingnightmare', 'nightmarebeak', 'ruinsnightmare'];
/** What the scenes' own prefabs spawn; the creatures' and the items' further effects are other scenes'. */
const SPAWNED = [
  'statue_transition',
  'statue_transition_2',
  'shadow_despawn',
  'collapse_small',
  ...CREATURES,
  'thulecite',
  'nightmarefuel',
];
/** Which creature comes out is drawn: the recorded draw is not the replayed one. */
const drawn = (prefab: string) =>
  CREATURES.includes(prefab) ? 'nightmare' : /^(red|blue|green|yellow|orange|purple)gem$/.test(prefab) ? 'gem' : prefab;
const isSpawned = (prefab: string) => SPAWNED.includes(prefab) || drawn(prefab) === 'gem';

const text = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(text).join(' ')}]`
    : typeof value === 'object' && value !== null
      ? Object.entries(value)
          .filter(([, field]) => field !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, field]) => `${key}=${text(field)}`)
          .join(' ')
      : value === undefined || value === null
        ? 'nil'
        : String(value);
const played = (method: string, clip: unknown, loop: unknown) =>
  `${method} ${String(clip)}${loop === true ? ' loop' : ''}`;

/** The calls both sides trace, by their Lua name, and how each reads. */
const CALLS: Readonly<Record<string, (args: readonly unknown[]) => string>> = {
  'AnimState:PlayAnimation': ([clip, loop]) => played('Play', clip, loop),
  'AnimState:PushAnimation': ([clip, loop]) => played('Push', clip, loop),
  'AnimState:SetBuild': ([build]) => `SetBuild ${String(build).replace(/\.zip$/, '')}`,
  'AnimState:SetBloomEffectHandle': () => 'SetBloom',
  'AnimState:ClearBloomEffectHandle': () => 'ClearBloom',
  'AnimState:SetMultColour': args => `SetMultColour ${text(args)}`,
  'SoundEmitter:PlaySound': ([path, name]) => `PlaySound ${path}${name ? ` ${name}` : ''}`,
  'SoundEmitter:KillSound': ([name]) => `KillSound ${name}`,
  'childspawner:StartSpawning': () => 'StartSpawning',
  'childspawner:StopSpawning': () => 'StopSpawning',
  'childspawner:StartRegen': () => 'StartRegen',
  'childspawner:StopRegen': () => 'StopRegen',
  'lootdropper:SetLoot': ([loot]) => `SetLoot ${text(loot)}`,
  'lootdropper:SetChanceLootTable': ([table]) => `SetChanceLootTable ${text(table)}`,
  'acidinfusible:SetMultipliers': ([multipliers]) => `SetMultipliers ${text(multipliers)}`,
  'timer:StartTimer': ([name, time]) => `StartTimer ${name} ${time}`,
  'inventoryitem:ChangeImageName': ([name]) => `ChangeImageName ${name}`,
};

/** Reads a trace of either side by the scene's steps. */
class Trace {
  readonly steps: Step[] = [];
  private lastPlayed = new Map<string, number>();
  private readonly ids: readonly string[];
  private readonly calls: ReadonlySet<string>;

  constructor(ids: readonly string[], calls: readonly string[]) {
    this.ids = ids;
    this.calls = new Set(calls);
  }

  step(): void {
    this.steps.push({ phase: '', entities: {}, spawned: [], radius: {} });
  }

  call(id: string, name: string, args: readonly unknown[], tick: number): void {
    const step = this.steps.at(-1);
    if (name === 'AnimState:PlayAnimation') {
      this.lastPlayed.set(id, tick);
    }
    // The voice and the steps of a monkey follow its brain's draws.
    const own = name === 'SoundEmitter:PlaySound' && /creatures|movement/.test(String(args[0]));
    if (step && !own && this.calls.has(name) && this.ids.includes(id)) {
      this.add(id, CALLS[name](args));
    }
  }

  add(id: string, what: string): void {
    (this.steps.at(-1)!.entities[id] ??= []).push(what);
  }

  spawn(prefab: string, tick: number): void {
    const step = this.steps.at(-1);
    if (!step || !isSpawned(prefab)) {
      return;
    }
    const spawner = this.ids.find(id => id === 'fissure' || id === 'nightmarelight');
    // How long after the phase was shown a spawner lets a creature out.
    const after = spawner && CREATURES.includes(prefab) ? ` +${tick - (this.lastPlayed.get(spawner) ?? 0)}` : '';
    step.spawned.push(`${drawn(prefab)}${after}`);
  }

  end(): Step[] {
    for (const step of this.steps) {
      step.spawned.sort();
    }
    return this.steps;
  }
}

/** The child of a spawner that plays its clips: nightmarelightfx#1 and upper_nightmarefissurefx#1. */
const recordedId = (id: string) => (/fx#1$/.test(id) ? 'fx' : id);

function luaTrace({ operations, states, entities }: RecordedScene, ids: readonly string[], calls: readonly string[]) {
  const trace = new Trace(ids, calls);
  const radius = new Map<string, number>(),
    enabled = new Map<string, boolean>();
  const settle = () => {
    const step = trace.steps.at(-1);
    const state = states[trace.steps.length - 1];
    if (step && state) {
      step.phase = state.world.nightmarephase;
      for (const { id } of entities) {
        if (enabled.has(id)) {
          step.radius[id] = enabled.get(id) ? radius.get(id)! : 0;
        }
      }
    }
  };
  for (const { tick, entity = '', kind, name, args = [] } of operations) {
    const id = recordedId(entity);
    if (kind === 'step') {
      settle();
      trace.step();
    } else if (kind === 'status') {
      trace.add(id, `status ${name}`);
    } else if (name === 'SpawnPrefab') {
      trace.spawn(entity.split('#')[0], tick);
    } else if (kind === 'event' && name === 'death' && CREATURES.includes(entity.split('#')[0])) {
      trace.add('creatures', 'death');
    } else if (name === 'Light:SetRadius') {
      radius.set(id, args[0] as number);
    } else if (name === 'Light:Enable') {
      enabled.set(id, args[0] as boolean);
    } else if (kind === 'call') {
      trace.call(id, name, args, tick);
    }
  }
  settle();
  return trace.end();
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * The rolls of nightmareclock.lua's phase lengths, from how long each recorded phase lasted; .5 for one that a step cut
 * short.
 */
const isAsked = (before?: Operation) => before?.kind === 'step' && before.name !== 'advance';
function recordedRolls({ operations }: RecordedScene, segs: Record<string, number>): number[] {
  const phases = operations.flatMap(({ kind, tick, args }, index) =>
    kind === 'world' ? [{ tick, phase: args![0] as string, asked: isAsked(operations[index - 1]) }] : [],
  );
  return phases.map(({ tick, phase }, index) => {
    const end = phases[index + 1];
    return end === undefined || end.asked ? 0.5 : ((end.tick - tick) / SECOND / 30 - segs[phase]) / 3;
  });
}

/** Runs the recorded scene's entities and steps on the ported prefabs under a ported nightmareclock. */
async function replay(scene: RecordedScene, ids: readonly string[], calls: readonly string[], random = 0.5) {
  const { entities, steps, operations } = scene;
  vi.spyOn(Math, 'random').mockReturnValue(random);
  TheWorld.Reset(['cave']);
  worldMap();
  const segs = { calm: 12, warn: 3, wild: 5, dawn: 2 };
  const rolls = recordedRolls(scene, segs);
  const clock = new NightmareClock({ segs, segTime: 30, segVariation: 3, random: () => rolls.shift() ?? 0.5 });
  const initial = operations.find(({ kind }) => kind === 'world')!.args![0] as NightmarePhase;
  if (initial !== 'calm') {
    clock.SetPhase(initial);
  } else {
    rolls.shift();
  }
  bindWorldContent({ ...createTestWorldSources(), nightmarephase: clock.phase, nightmareclock: clock });

  const asleep = createSignal<ReadonlySet<string>>(new Set());
  let spawning = '';
  const inventory = createPickupInventory();
  const items = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    {},
    inventory,
    '',
    new Object3D(),
    ...(Array(9).fill(undefined) as []),
    ...([
      () => {
        const id = spawning;
        return createMemo(() => !asleep.get().has(id));
      },
    ] as unknown as []),
  );
  const resolveChild = (entity: unknown) => (entity instanceof NightmareCreatureInstance ? entity : undefined);
  // The ruins are the room of the nightmare, and the cave beyond them is not.
  const FindVisualNodeAtPoint = ({ x, z }: Vector3) => {
    const ruins = x < dstUnitsToWorld(50);
    return { index: ruins ? 1 : 2, node: { type: 'room', x, z, tags: ruins ? ['Nightmare'] : [] } };
  };
  for (const definitions of [
    worldFxPrefabs(),
    nightmareCreaturePrefabs(),
    nightmareLightPrefabs({ resolveChild }),
    fissurePrefabs({ resolveChild }),
    ruinsStatuePrefabs(),
    atriumStatuePrefabs(),
    monkeyPrefabs({ FindVisualNodeAtPoint } as never),
  ]) {
    items.prefabs.register(definitions as never);
  }

  let tick = 0;
  const trace = new Trace(ids, calls);
  const insts = new Map<string, PrefabInstance>();
  const watch = <T extends object>(
    prototype: T,
    component: string,
    method: keyof T & string,
    owner: (inst: PrefabInstance, self: T) => boolean,
  ) => {
    const original = prototype[method] as (...args: unknown[]) => unknown;
    vi.spyOn(prototype as Record<string, () => unknown>, method).mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      const id = [...insts].find(([, inst]) => owner(inst, this as T))?.[0];
      if (id !== undefined && !(method === 'KillSound' && !(this as SoundEmitter).PlayingSound(args[0] as string))) {
        trace.call(id, `${component}:${method}`, args, tick);
      }
      return original.apply(this, args);
    } as never);
  };
  for (const method of [
    'PlayAnimation',
    'PushAnimation',
    'SetBuild',
    'SetMultColour',
    'SetBloomEffectHandle',
    'ClearBloomEffectHandle',
  ] as const) {
    watch(InstanceAnimState.prototype, 'AnimState', method, (inst, self) => inst.AnimState === self);
  }
  for (const method of ['PlaySound', 'KillSound'] as const) {
    watch(SoundEmitter.prototype, 'SoundEmitter', method, (inst, self) => inst.SoundEmitter === self);
  }
  const component = <T extends object>(name: string, prototype: T, methods: readonly (keyof T & string)[]) => {
    for (const method of methods) {
      watch(prototype, name, method, (inst, self) => (inst.components as Record<string, unknown>)[name] === self);
    }
  };
  component('childspawner', ChildSpawner.prototype, ['StartSpawning', 'StopSpawning', 'StartRegen', 'StopRegen']);
  component('lootdropper', LootDropper.prototype, ['SetLoot', 'SetChanceLootTable']);
  component('acidinfusible', AcidInfusible.prototype, ['SetMultipliers']);
  component('timer', Timer.prototype, ['StartTimer']);
  const images = groundItems.items.nightmare_timepiece.inventoryImageVariants;
  const { ChangeImageName } = InventoryItem.prototype;
  vi.spyOn(InventoryItem.prototype, 'ChangeImageName').mockImplementation(function (
    this: InstanceType<typeof InventoryItem>,
    ...args
  ) {
    const image = Object.entries(images)
      .find(([, { icon }]) => icon === args[0])?.[0]
      .replace('.tex', '');
    trace.call('timepiece', 'inventoryitem:ChangeImageName', [image], tick);
    return ChangeImageName.apply(this, args);
  });

  const Spawn = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation(((...args: Parameters<typeof Spawn>) => {
    trace.spawn(args[0], tick);
    const inst = Spawn(...args);
    if (inst instanceof NightmareCreatureInstance) {
      inst.ListenForEvent('death', () => trace.add('creatures', 'death'));
    }
    return inst;
  }) as never);

  for (const { id, prefab, health, position: [x, , z] = [0, 0, 0] } of entities) {
    const position = new Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z));
    if (prefab === undefined) {
      const player = testPlayer({ inventory, position });
      addComponent(player, 'health', Health).SetMaxHealth(health!);
      addComponent(player, 'combat', Combat);
      addComponent(player, 'sanity', Sanity, 200);
      insts.set(id, player as unknown as PrefabInstance);
      continue;
    }
    spawning = id;
    const inst = SpawnPrefab(prefab, position);
    if (!inst) {
      throw new Error(`${prefab} is not registered`);
    }
    insts.set(id, inst);
    if (id === 'timepiece') {
      // An item plays its clips on its sprite.
      const { sprite } = inst as unknown as { sprite: { playOnce(clip: string): void } };
      const playOnce = sprite.playOnce.bind(sprite);
      vi.spyOn(sprite, 'playOnce').mockImplementation(clip => {
        trace.call(id, 'AnimState:PlayAnimation', [clip], tick);
        playOnce(clip);
      });
    }
    if (inst instanceof NightmareLightInstance || inst instanceof FissureInstance) {
      insts.set('fx', inst.fx);
    }
  }
  spawning = '';

  /** The effects of what the step changed. */
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
    }
  };
  const run: Record<string, (value: never) => void | Promise<void>> = {
    advance: async (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / SECOND);
        Update(1 / SECOND);
        await settle();
      }
    },
    nextNightmare: () => clock.NextPhase(),
    setNightmare: (phase: NightmarePhase) => clock.SetPhase(phase),
    lockNightmare: (phase: NightmarePhase | false) => clock.LockPhase(phase || undefined),
    forceNightmare: ([id, duration]: [string, number]) =>
      insts.get(id)!.PushEvent('ms_forcenightmarestate' as never, { duration } as never),
    sleep: (id: string) => void asleep.set(new Set([id])),
    wake: () => void asleep.set(new Set()),
    work: ([id, worker, amount]: [string, string, number]) =>
      void (insts.get(id)!.components as { workable: Workable }).workable.WorkedBy(insts.get(worker) as never, amount),
    moveTo: ([id, x, y, z]: [string, number, number, number]) =>
      insts.get(id)!.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z)),
    carry: ([id]: [string]) => void inventory.GiveItem(insts.get(id) as never),
    inspect: ([id]: [string]) => {
      const { inspectable } = insts.get(id)!.components as unknown as {
        inspectable: { getstatus(inst: unknown, viewer: unknown): string };
      };
      trace.add(id, `status ${inspectable.getstatus(insts.get(id), insts.get('player'))}`);
    },
  };
  await settle();
  for (const step of steps) {
    trace.step();
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
    await settle();
    const now = trace.steps.at(-1)!;
    now.phase = clock.phase.value;
    for (const { id } of entities) {
      const inst = insts.get(id)!;
      if (inst.isValid() && 'lightSettings' in inst) {
        now.radius[id] = (inst.light.peek()?.radius ?? 0) / WORLD_SCALE;
      }
    }
  }
  if (asleep.value.size > 0) {
    // What a sleeping statue would show is only shown as it wakes.
    asleep.set(new Set());
    await settle();
  }
  const valid = Object.fromEntries(entities.map(({ id }) => [id, insts.get(id)!.isValid()]));
  const happened = structuredClone(trace.end());
  clock.dispose();
  items.dispose();
  inventory.dispose();
  return { steps: happened, valid };
}

const CLIPS = ['AnimState:PlayAnimation', 'AnimState:PushAnimation'];
const SOUNDS = ['SoundEmitter:PlaySound', 'SoundEmitter:KillSound'];
const BLOOM = ['AnimState:SetBloomEffectHandle', 'AnimState:ClearBloomEffectHandle'];
const SPAWNER = [
  ...CLIPS,
  ...SOUNDS,
  'childspawner:StartSpawning',
  'childspawner:StopSpawning',
  'childspawner:StartRegen',
  'childspawner:StopRegen',
];
const MONKEY = [
  'SoundEmitter:PlaySound',
  'AnimState:SetBuild',
  'AnimState:SetMultColour',
  'lootdropper:SetLoot',
  'lootdropper:SetChanceLootTable',
  'acidinfusible:SetMultipliers',
  'timer:StartTimer',
];
const TIMEPIECE = ['AnimState:PlayAnimation', 'inventoryitem:ChangeImageName'];

/** The scenes of tools/profile/nightmare-scenes.mjs: the entities each is about, and the calls it compares. */
const SCENES: readonly [profile: string, scene: string, entities: readonly string[], calls: readonly string[]][] = [
  ...['nightmarelight', 'fissure'].flatMap(id =>
    ['nightmare-cycle', 'nightmare-cut-short', 'nightmare-asleep'].map(
      scene => [id, scene, [id, 'fx'], SPAWNER] as [string, string, string[], string[]],
    ),
  ),
  ['ruins_statue_mage', 'nightmare-cycle', ['statue', 'mined'], [...CLIPS, ...SOUNDS, ...BLOOM]],
  ['atrium_statue', 'nightmare-cycle', ['statue'], [...CLIPS, ...SOUNDS]],
  ['nightmare_timepiece', 'nightmare-clock', ['timepiece'], TIMEPIECE],
  ['nightmare_timepiece', 'nightmare-locked', ['timepiece'], TIMEPIECE],
  ['monkey', 'nightmare-rooms', ['ruins', 'cave'], MONKEY],
  ['monkey', 'nightmare-forced', ['short', 'long'], MONKEY],
];

/** Each entity's own trace over the scene, for one that sleeps through some of its steps. */
const whole = (steps: readonly Step[], id: string) => steps.flatMap(({ entities }) => entities[id] ?? []);

describe.each(SCENES)('%s in %s', (profile, name, ids, calls) => {
  it('goes through what the recorded one does, step by step', async () => {
    const scene = await recorded(profile, name);
    const { steps, valid } = await replay(scene, ids, calls);
    // The recording knows a light's radius from its first fade on.
    expect(steps).toMatchObject(luaTrace(scene, ids, calls));
    expect(steps.map(({ entities }) => entities)).toEqual(luaTrace(scene, ids, calls).map(({ entities }) => entities));
    expect(valid).toEqual(Object.fromEntries(scene.states.at(-1)!.entities.map(row => [row.entity, row.valid])));
  });
});

it('shows a statue that slept through the phases what the recorded one does, at once', async () => {
  const scene = await recorded('atrium_statue', 'nightmare-cycle');
  const calls = [...CLIPS, ...SOUNDS];
  const { steps } = await replay(scene, ['asleep'], calls);
  expect(whole(steps, 'asleep')).toEqual(whole(luaTrace(scene, ['asleep'], calls), 'asleep'));
});

it('lets a nightmare out of a statue mined to the end in the wild phase only', async () => {
  const scene = await recorded('ruins_statue_mage', 'nightmare-mined');
  const ids = scene.entities.map(({ id }) => id).filter(id => id !== 'player');
  const calls = [...CLIPS, ...SOUNDS];
  // Below the chance of a nightmare, above that of the additional thulecite.
  const { steps, valid } = await replay(scene, ids, calls, 0.2);
  const lua = luaTrace(scene, ids, calls);
  const own = ({ entities: { creatures: _creatures, ...entities } }: Step) => entities;
  const kinds = ({ spawned }: Step) => [...new Set(spawned)].filter(prefab => prefab !== 'nightmare');
  expect(steps.map(own)).toEqual(lua.map(own));
  expect(steps.map(kinds)).toEqual(lua.map(kinds));
  const mined = steps.filter(({ spawned }) => spawned.includes('collapse_small'));
  expect(mined.map(({ phase, spawned }) => [phase, spawned.includes('nightmare')])).toEqual([
    ...Array(6).fill(['wild', true]),
    ...Array(6).fill(['dawn', false]),
  ]);
  expect(valid).toEqual(Object.fromEntries(scene.states.at(-1)!.entities.map(row => [row.entity, row.valid])));
});
