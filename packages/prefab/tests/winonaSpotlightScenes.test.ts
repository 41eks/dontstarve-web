import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { CircuitNode } from '../../componets/src/circuitnode';
import { Health } from '../../componets/src/health';
import { PowerLoad } from '../../componets/src/powerload';
import { Temperature } from '../../componets/src/temperature';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { addComponent } from '../src/components';
import { InstanceAnimState } from '../src/instanceAnimState';
import type { PrefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { SoundEmitter } from '../src/soundEmitter';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheWorld } from '../src/TheWorld';
import { Update } from '../src/update';
import { TheSim } from '../src/TheSim';
import {
  WINONA_BATTERY_LOW_ID,
  winonaBatteryLowPrefabs,
  type WinonaBatteryLowInstance,
} from '../src/winona_battery_low';
import { WINONA_BATTERY_LOW_ITEM_ID } from '../src/winona_battery_low_item';
import { winonaBatterySparksRegistration } from '../src/winona_battery_sparks';
import { WINONA_SPOTLIGHT_ID, winonaSpotlightPrefabs, type WinonaSpotlightInstance } from '../src/winona_spotlight';
import { worldFxPrefabs } from '../src/world_fx';
import type { WorldContext } from '../src/worldContext';
import { recorded, stubSceneAssets, type RecordedScene } from '../../../tests/fixtures/combatSceneReplay';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const cleanups: (() => void)[] = [];
beforeEach(() => {
  stubSceneAssets();
  // Which of an event's streams plays is drawn too. The recorder's PlayingSound always answers false.
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DT = 1 / 30;
const UNIT = dstUnitsToWorld(1);
/** GetTemperatureAtXZ in the recorder. */
const AMBIENT = 35;
type Line = [what: string, tick: number];
type Fields = Record<string, unknown>;
type Machine = WinonaSpotlightInstance | WinonaBatteryLowInstance;
interface SceneEntity {
  id: string;
  prefab?: string;
  position?: [number, number, number];
  health: number;
  tags?: string[];
  components?: string[];
  player?: boolean;
  userid?: string;
  skills?: string[];
}
interface SceneState {
  tick: number;
  entities: { entity: string; valid: boolean; fields?: Fields }[];
}

/** Engine and component calls the port makes under the same names. */
const ANIM = ['PlayAnimation', 'PushAnimation', 'OverrideSymbol', 'ClearOverrideSymbol'] as const;
const NODE = ['ConnectTo', 'Disconnect', 'AddNode', 'RemoveNode'] as const;
const EVENTS = ['engineeringcircuitchanged', 'loot_prefab_spawned', 'onremove'];
const CALLS = [
  ...ANIM.map(name => `AnimState:${name}`),
  ...NODE.map(name => `circuitnode:${name}`),
  'SoundEmitter:PlaySound',
  'powerload:SetLoad',
];
const line = (name: string, args: readonly unknown[] = []) => {
  const [first] = args;
  const shown =
    name === 'SoundEmitter:PlaySound' || first === undefined || name === 'circuitnode:Disconnect'
      ? (first ?? '')
      : typeof first === 'object'
        ? (first as { entity?: string }).entity
        : args.slice(0, name.startsWith('AnimState:') ? 3 : 1).join(' ');
  return `${name} ${String(shown ?? '')}`.trim();
};

/** What the recording says of `id` from the first step on. */
const luaTrace = ({ operations }: RecordedScene, ids: readonly string[]): Line[] =>
  operations
    .slice(operations.findIndex(({ kind }) => kind === 'step'))
    .flatMap(({ entity, kind, name, args, tick }): Line[] =>
      !ids.includes(entity)
        ? []
        : kind === 'event' && EVENTS.includes(name)
          ? [[name, tick]]
          : kind === 'call' && CALLS.includes(name)
            ? [[line(name, args), tick]]
            : [],
    );

/**
 * What is drawn from a tick on, if not 0.5, so that it looks for its target and goes out when the recorded one does: a
 * spotlight that is switched on draws where in its half second it looks again, and by day how much later it goes out.
 * Several values are drawn in turn, the last for good: `right` looks before `left`.
 */
const DRAWS: Readonly<Record<string, readonly (readonly [tick: number, ...values: number[]])[]>> = {
  'spotlight-night': [
    [60, 0.43],
    [300, 0.1],
  ],
  'spotlight-players': [[30, 0.63, 0.3]],
  'spotlight-asleep': [[30, 0.03]],
};
/** The fields of a recorded state as the port has them. */
function fieldsOf(inst: PrefabInstance, names: readonly string[], idOf: (inst: unknown) => string | undefined): Fields {
  const { components } = inst as Machine;
  const spotlight = inst as WinonaSpotlightInstance;
  const { fueled } = (inst as WinonaBatteryLowInstance).components;
  const light = spotlight._lightinst;
  const read: Record<string, () => unknown> = {
    _target: () => spotlight._target && { entity: idOf(spotlight._target) },
    '_lightinst.Light.IsEnabled': () => light.enabled,
    '_lightinst.Light.GetIntensity': () => light.intensity,
    '_lightinst.Light.GetRadius': () => light.radius,
    '_lightinst.Transform.GetWorldPosition': () =>
      light
        .getPosition()
        .toArray()
        .map(value => value / UNIT),
    '_lightinst.components.heater.heat': () => light.components.heater?.GetHeat(inst),
    '_lightinst.components.heater.radius_cutoff': () => light.components.heater?.GetHeatRadiusCutoff(),
    '_headinst._tilt': () => spotlight._headinst._tilt,
    '_headinst.Transform.GetRotation': () => spotlight._headinst.rotation,
    '_headinst.lightshaft.AnimState.GetCurrentClip': () => spotlight._headinst.lightshaft.sprite.currentAnimation,
    'components.powerload.load': () => spotlight.components.powerload.GetLoad(),
    'components.circuitnode.numnodes': () => components.circuitnode.numnodes,
    'components.fueled.rate': () => fueled!.rate,
    'components.fueled.consuming': () => fueled!.consuming,
    'components.fueled.currentfuel': () => fueled!.currentfuel,
    'components.temperature.current': () => inst.components.temperature!.current.value,
  };
  return Object.fromEntries(names.map(name => [name, name in read ? read[name]() : (inst as unknown as Fields)[name]]));
}

/** Runs the recorded scene's entities and steps on the ported prefabs. */
async function replay(scene: RecordedScene) {
  const { name, steps } = scene;
  const entities = scene.entities as unknown as SceneEntity[];
  const states = scene.states as unknown as SceneState[];
  const testWorld = bindTestWorld();
  testWorld.cycle.set('dusk');
  testWorld.temperature.set(AMBIENT);
  cleanups.push(testWorld.unbind, BindTileMapSize(2 ** 13));
  let tick = 0;
  const drawn = new Map<number, number>();
  vi.spyOn(Math, 'random').mockImplementation(() => {
    const [from, ...values] = DRAWS[name]?.findLast(([from]) => tick >= from) ?? [0, 0.5];
    const turn = drawn.get(from) ?? 0;
    drawn.set(from, turn + 1);
    return values[Math.min(turn, values.length - 1)];
  });
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  cleanups.push(() => {
    items.dispose();
    inventory.dispose();
  });
  const world = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    sprites: items.world.sprites,
  } as unknown as WorldContext;
  for (const definitions of [
    winonaSpotlightPrefabs(world),
    winonaBatteryLowPrefabs(world),
    winonaBatterySparksRegistration.create(),
    worldFxPrefabs(),
  ]) {
    items.prefabs.register(definitions as never);
  }

  const insts = new Map<string, PrefabInstance>();
  const traces: Record<string, Line[]> = {};
  const idOf = (owner: unknown) => [...insts].find(([, inst]) => inst === owner)?.[0];
  const told = (inst: unknown, what: string) => {
    const id = idOf(inst);
    if (id !== undefined) {
      (traces[id] ??= []).push([what, tick]);
    }
  };
  const spy = (prototype: object, methods: readonly string[], component: string, owner: (self: never) => unknown) => {
    for (const method of methods) {
      const target = prototype as Record<string, (...args: unknown[]) => unknown>;
      const original = target[method];
      vi.spyOn(target, method).mockImplementation(function (this: unknown, ...args) {
        const [first, ...rest] = args;
        const shown = idOf(first);
        told(owner(this as never), line(`${component}:${method}`, shown ? [{ entity: shown }] : [first, ...rest]));
        return original.apply(this, args);
      });
    }
  };
  const withPart = (part: 'AnimState' | 'SoundEmitter') => (self: unknown) =>
    [...insts.values()].find(inst => inst[part] === self);
  spy(InstanceAnimState.prototype, ANIM, 'AnimState', withPart('AnimState'));
  spy(SoundEmitter.prototype, ['PlaySound'], 'SoundEmitter', withPart('SoundEmitter'));
  spy(CircuitNode.prototype, NODE, 'circuitnode', ({ inst }: { inst: unknown }) => inst);
  spy(PowerLoad.prototype, ['SetLoad'], 'powerload', self =>
    [...insts.values()].find(({ components }) => components.powerload === (self as unknown)),
  );
  let heads = 0;
  /** What a deployed generator was called until its step gave it its id, by that id. */
  const aliases = new Map<string, string>();
  const add = (id: string, inst: PrefabInstance) => {
    insts.set(id, inst);
    if (inst.prefab === WINONA_SPOTLIGHT_ID) {
      insts.set(`winona_spotlight_head#${++heads}`, (inst as WinonaSpotlightInstance)._headinst);
    }
    const trace = (traces[id] ??= []);
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
      if (EVENTS.includes(event)) {
        trace.push([event, tick]);
      }
      PushEvent(event, data);
    }) as never);
  };

  const active = new Map<string, readonly string[]>();
  for (const { id, prefab, position = [0, 0, 0], health, tags, components, player, userid, skills } of entities) {
    const at = new THREE.Vector3(...position.map(value => value * UNIT));
    if (!player) {
      add(id, SpawnPrefab(prefab!, at)!);
      continue;
    }
    const inst = testPlayer({ tags, position: at, inventory: createInventoryStore([]) }) as unknown as PrefabInstance;
    (inst as { userid?: string }).userid = userid;
    addComponent(inst, 'health', Health, health);
    if (components?.includes('temperature')) {
      addComponent(Object.assign(inst, { GetIsWet: () => false }), 'temperature', Temperature);
    }
    active.set(id, skills ?? []);
    inst.components.skilltreeupdater = { IsActivated: skill => active.get(id)!.includes(skill) };
    add(id, inst);
  }

  // The recorder numbers what is spawned in a step; a deployed one takes its own name after the step.
  const spawned = new Map<string, number>();
  const spawn = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation((...args) => {
    const inst = spawn(...args);
    if (inst && (inst.prefab === WINONA_BATTERY_LOW_ID || inst.prefab === WINONA_BATTERY_LOW_ITEM_ID)) {
      const number = (spawned.get(inst.prefab) ?? 0) + 1;
      spawned.set(inst.prefab, number);
      add(`${inst.prefab}#${number}`, inst);
    }
    return inst;
  });

  const component = (id: string, component: string) =>
    insts.get(id)!.components[component as 'fueled'] as unknown as Record<string, (...args: unknown[]) => unknown>;
  const settle = () => Promise.resolve();
  const saves: Record<string, unknown>[] = [];
  const answered: [method: string, answer: unknown][] = [];
  let phase = 'dusk';
  const run: Record<string, (value: never) => unknown> = {
    async advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(DT);
        Update(DT);
        await settle();
      }
    },
    nextPhase: () => {
      phase = { dusk: 'night', night: 'day', day: 'dusk' }[phase]!;
      testWorld.cycle.set(phase as 'day');
    },
    season: (season: 'winter') => testWorld.season.set({ season, progress: 0.5 }),
    moveTo: ([id, x, y, z]: [string, number, number, number]) => insts.get(id)!.setPosition(x * UNIT, y, z * UNIT),
    component: ([id, name, method, ...args]: [string, string, string, ...unknown[]]) =>
      answered.push([method, component(id, name)[method](...args.map(arg => insts.get(arg as string) ?? arg))]),
    work: ([id, worker, amount]: [string, string, number]) =>
      component(id, 'workable').WorkedBy(insts.get(worker), amount),
    health: ([id, percent]: [string, number]) => insts.get(id)!.components.health!.SetPercent(percent, true),
    remove: (id: string) => insts.get(id)!.remove(),
    sleep: (id: string) => insts.get(id)!.setActive(false),
    wake: (id: string) => insts.get(id)!.setActive(true),
    push: ([id, event]: [string, 'onbuilt']) => insts.get(id)!.PushEvent(event, {}),
    deploy: ([item, deployer, x, z, id]: [string, string, number, number, string?]) => {
      const before = new Set(items.prefabs.instances(WINONA_SPOTLIGHT_ID));
      const at = new THREE.Vector3(x * UNIT, 0, z * UNIT);
      const { deployable } = insts.get(item)!.components as unknown as {
        deployable: { Deploy(...args: unknown[]): boolean };
      };
      expect(deployable.Deploy(at, insts.get(deployer), { canDeployAtPoint: () => true }, 0)).toBe(id !== undefined);
      const unnamed = `${WINONA_BATTERY_LOW_ID}#${spawned.get(WINONA_BATTERY_LOW_ID)}`;
      if (id && insts.has(unnamed)) {
        insts.set(id, insts.get(unnamed)!);
        insts.delete(unnamed);
        traces[id] = traces[unnamed];
        delete traces[unnamed];
        aliases.set(id, unnamed);
      } else if (id) {
        add(id, [...items.prefabs.instances(WINONA_SPOTLIGHT_ID)].find(inst => !before.has(inst))!);
      }
    },
    skills: ([id, event, ...skills]: [string, 'winona_spotlightskillchanged', ...string[]]) => {
      active.set(id, skills);
      TheWorld.PushEvent(event, insts.get(id)!);
    },
    save: (id: string) => {
      const { building, fueled, winonaSpotlight, winonaBatteryLow } = insts.get(id)!.GetPersistData();
      saves.push({ ...building, ...winonaSpotlight, ...winonaBatteryLow, ...(fueled ? { fueled } : {}) });
    },
    load: ([id, { burnt, fueled, ...data }]: [string, { burnt?: true; fueled?: object }]) => {
      const inst = insts.get(id)!;
      const own = inst.prefab === WINONA_SPOTLIGHT_ID ? 'winonaSpotlight' : 'winonaBatteryLow';
      inst.SetPersistData({
        ...(inst.prefab === WINONA_BATTERY_LOW_ITEM_ID ? {} : { building: burnt ? { burnt } : {} }),
        ...(fueled ? { fueled } : {}),
        [own]: data,
      } as never);
    },
  };

  const seen: { step: number; tick: number; entity: string; valid: boolean; fields: Fields }[] = [];
  const look = (state: SceneState, step: number) => {
    for (const { entity, fields = {} } of state.entities) {
      const inst = insts.get(entity);
      if (inst) {
        const valid = inst.isValid();
        seen.push({ step, tick, entity, valid, fields: valid ? fieldsOf(inst, Object.keys(fields), idOf) : {} });
      }
    }
  };
  for (const [index, step] of steps.entries()) {
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
    await settle();
    look(states[index], index);
  }
  return { traces: structuredClone(traces), aliases, seen, saves, answered };
}

interface SaveOperation {
  kind: string;
  value: Record<string, unknown>;
}

/** Fueled.Settle charges the part of a period that has passed when it stops consuming; the Lua's task drops it. */
const TOLERANCES: Readonly<Record<string, number>> = { 'components.fueled.currentfuel': 0.1 };

function expectClose(actual: unknown, expected: unknown, what: string, within = 0.02): void {
  if (Array.isArray(expected)) {
    expected.forEach((value, i) => expectClose((actual as unknown[])[i], value, what, within));
  } else if (typeof expected === 'number') {
    expect(Math.abs((actual as number) - expected), `${what}: ${String(actual)}, Lua ${expected}`).toBeLessThanOrEqual(
      within,
    );
  } else {
    expect(actual, what).toEqual(expected);
  }
}

it.each([
  ['winona_spotlight', 'spotlight-night'],
  ['winona_spotlight', 'spotlight-players'],
  ['winona_spotlight', 'spotlight-power'],
  ['winona_spotlight', 'spotlight-asleep'],
  ['winona_spotlight', 'spotlight-skills'],
  ['winona_spotlight', 'spotlight-taken-down'],
  ['winona_spotlight', 'spotlight-load'],
  ['winona_battery_low', 'battery-built'],
  ['winona_battery_low', 'battery-load'],
  ['winona_battery_low', 'battery-folded'],
])('%s: %s', async (profile, name) => {
  const scene = await recorded(profile, name);
  const { traces, aliases, seen, saves } = await replay(scene);
  const { states, steps, operations } = scene as unknown as {
    steps: Record<string, unknown>[];
    states: SceneState[];
    operations: SaveOperation[];
  };
  for (const [id, trace] of Object.entries(traces)) {
    // A spotlight put up in a step is known by its name only after it: that it unfolds is in winonaSpotlight.test.ts.
    const from = profile === 'winona_spotlight' && steps.some(({ deploy }) => deploy) ? 1 : 0;
    const since = (lines: Line[]) => lines.filter(([, tick]) => tick >= from);
    expectNear(since(trace), since(luaTrace(scene, [id, aliases.get(id) ?? id])), 1);
  }
  for (const { step, entity, valid, fields } of seen) {
    const row = states[step].entities.find(row => row.entity === entity)!;
    const at = `${entity} after step ${step}`;
    expect(valid, at).toBe(row.valid);
    for (const [field, value] of Object.entries(row.fields ?? {})) {
      expectClose(fields[field], value, `${field} of ${at}`, TOLERANCES[field]);
    }
  }
  const recordedSaves = operations.filter(({ kind }) => kind === 'save').map(({ value }) => value);
  expect(saves).toHaveLength(recordedSaves.length);
  saves.forEach((saved, i) => {
    expect(Object.keys(saved).sort()).toEqual(Object.keys(recordedSaves[i]).sort());
    for (const [key, value] of Object.entries(recordedSaves[i])) {
      // A tick of the power, in milliseconds.
      expectClose(saved[key], value, key, key === 'power' ? 1000 * DT + 1 : undefined);
    }
  });
});

/**
 * nightstick, WX-78 and components/batteryuser.lua are not ported: the calls they made in the recording are made here
 * on the ported generator, which has to answer and pay as the original did.
 */
it('winona_battery_low: what battery-charges asks of the battery', async () => {
  const scene = await recorded('winona_battery_low', 'battery-charges');
  const { operations, states, steps } = scene as unknown as {
    steps: Record<string, unknown>[];
    states: SceneState[];
    operations: { kind: string; name: string; entity?: string; args?: unknown[] }[];
  };
  // The steps that are not the unported users' own, with the battery calls of the others in their place.
  const calls: Record<string, unknown>[][] = [];
  const answers: unknown[] = [];
  for (const { kind, name, entity, args = [] } of operations) {
    if (kind === 'step') {
      calls.push([]);
    } else if (name.startsWith('battery:') && kind === 'call') {
      calls.at(-1)!.push({ component: [entity, 'battery', name.slice('battery:'.length), 'wx', ...args.slice(1)] });
    } else if (name.startsWith('battery:') && kind === 'return') {
      answers.push(name === 'battery:OnUsed' ? undefined : name === 'battery:CanBeUsed' ? args : args[0]);
    }
  }
  expect(calls).toHaveLength(steps.length);
  const ofUser = (step: Record<string, unknown>) => (step.component as string[] | undefined)?.[0] === 'star';
  const played = steps.map((step, i) => (calls[i].length ? calls[i] : ofUser(step) ? [] : [step]));
  const isCharge = (step: Record<string, unknown>) => (step.component as string[] | undefined)?.[2] === 'ChargeFrom';
  expect(steps.filter(isCharge)).toHaveLength(9);
  const entities = scene.entities.filter(({ id }) => id !== 'star');
  const { traces, seen, answered } = await replay({
    ...scene,
    entities,
    steps: played.flat(),
    states: played.flatMap((steps, i) => steps.map(() => states[i])),
  } as never);
  expect(answered.filter(([method]) => method !== 'SetPercent').map(([, answer]) => answer)).toEqual(
    answers.map(answer =>
      Array.isArray(answer) ? answer : typeof answer === 'number' ? expect.closeTo(answer, 4) : answer,
    ),
  );
  for (const id of ['battery', 'other']) {
    expectNear(traces[id], luaTrace(scene, [id]), 1);
    const last = states.at(-1)!.entities.find(({ entity }) => entity === id)!.fields!;
    const fields = seen.findLast(({ entity }) => entity === id)!.fields;
    for (const [field, value] of Object.entries(last)) {
      expectClose(fields[field], value, `${field} of ${id}`, TOLERANCES[field]);
    }
  }
});

it('winona_battery_low: what is paid for of the fuels, as in master-shadow', async () => {
  const { recordings } = JSON.parse(
    await readFile(new URL('../../../tools/profile/snapshots/winona_battery_low.json', import.meta.url), 'utf8'),
  ) as {
    recordings: { scenario: { name: string }; operations: { kind: string; name: string; args: unknown[] }[] }[];
  };
  const { operations } = recordings.find(({ scenario }) => scenario.name === 'master-shadow')!;
  const world = bindTestWorld();
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  cleanups.push(
    world.unbind,
    () => inventory.dispose(),
    () => items.dispose(),
  );
  items.prefabs.register(winonaBatteryLowPrefabs({ sprites: items.world.sprites } as unknown as WorldContext) as never);
  const inst = SpawnPrefab(WINONA_BATTERY_LOW_ID, new THREE.Vector3()) as WinonaBatteryLowInstance;
  const percents: number[] = [];
  inst.ListenForEvent('percentusedchange', (_, data) => percents.push((data as { percent: number }).percent));
  const elements: unknown[] = [];
  const check = () => elements.push(inst.CheckElementalBattery(inst));
  const load = (winonaBatteryLow: object) => inst.OnLoad!(inst, { building: {}, winonaBatteryLow });
  check();
  load({ nightmare: 30 });
  check();
  load({ nightmare: 20, horror: 10 });
  check();
  inst.ConsumeBatteryAmount(inst, { fuel: 320 }, 1, undefined);
  inst.ConsumeBatteryAmount(inst, { fuel: 320 }, undefined, undefined);
  check();
  const paid = operations
    .filter(({ name }) => name === 'PushEvent')
    .filter(({ args }) => args[0] === 'percentusedchange');
  expect(paid.length).toBeGreaterThan(2);
  expect(percents).toEqual(paid.map(({ args }) => expect.closeTo((args[1] as { percent: number }).percent, 5)));
  const answered = operations.filter(({ kind, name }) => kind === 'return' && name === 'CheckElementalBattery');
  expect(elements).toEqual(answered.map(({ args: [value] }) => (typeof value === 'string' ? value : undefined)));
});
