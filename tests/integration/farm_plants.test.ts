import { EventEmitter } from '@dontstarve-web/signals';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '../../packages/display/src';
import { Burnable } from '../../packages/componets/src/burnable';
import { FarmPlantTendable } from '../../packages/componets/src/farmplanttendable';
import { FarmSoilDrinker } from '../../packages/componets/src/farmsoildrinker';
import type { FarmingManager } from '../../packages/componets/src/farming_manager';
import { LootDropper } from '../../packages/componets/src/lootdropper';
import { SpriteState } from '../../packages/display/src/spriteState';
import { addComponent } from '../../packages/prefab/src/components';
import { Pickable } from '../../packages/prefab/src/components/pickable';
import {
  FARM_PLANT_RANDOMSEED_ID,
  FarmPlantInstance,
  farmPlantPrefabs,
  type FarmPlantSaveState,
} from '../../packages/prefab/src/farm_plants';
import { FARM_PLANTS_CONFIG as CONFIG } from '../../packages/prefab/src/generated/farm_plants.schema';
import { InstanceAnimState } from '../../packages/prefab/src/instanceAnimState';
import {
  type EntityTask,
  LoadPostPass,
  PrefabEntityManager,
  PrefabInstance,
} from '../../packages/prefab/src/prefabInstance';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { WORLD_TILES } from '../../packages/prefab/src/turfMap';
import type { WorldFx } from '../../packages/prefab/src/world_fx';
import { bindTestWorld } from '../fixtures/worldContentFixture';

interface Operation {
  readonly kind: 'call' | 'return' | 'write';
  readonly entity: number;
  readonly target?: string;
  readonly name: string;
  readonly args: readonly unknown[];
}
interface Found {
  readonly position?: readonly number[];
  readonly lightRadius?: number;
  readonly burning?: boolean;
}
interface Step {
  readonly random?: number;
  readonly task?: true;
  readonly periodic?: true;
  readonly populating?: true;
  readonly save?: true;
  readonly watch?: readonly [string, boolean];
  readonly set?: readonly [string, string, unknown];
  readonly event?: readonly [string, Record<string, unknown>?];
  readonly work?: readonly string[];
  readonly call?: readonly unknown[];
  readonly component?: readonly unknown[];
  readonly field?: readonly unknown[];
  readonly returns?: readonly unknown[];
  readonly run?: readonly unknown[];
}
interface Scenario {
  readonly name: string;
  readonly prefab: string;
  readonly master: boolean;
  readonly state: { season: 'autumn' | 'winter' | 'spring' | 'summer'; isnight: boolean };
  readonly steps?: readonly Step[];
  readonly tile?: string;
  readonly tilePlants?: number;
  readonly findEntities?: readonly Found[];
  readonly findEntitiesCalls?: readonly (readonly Found[])[];
  readonly worldReturns?: { readonly CycleNutrientsAtPoint?: boolean };
  readonly doer?: { readonly tags?: readonly string[] };
  readonly queries?: {
    readonly burnable?: { readonly IsBurning?: boolean };
    readonly farmsoildrinker?: { readonly CalcPercentTimeHydrated?: number; readonly GetMoistureRate?: number };
  };
}
const lua: { recordings: { scenario: Scenario; operations: Operation[] }[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/farm_plants.json', import.meta.url), 'utf8'),
);

// util.lua weighted_random_choice: the draw picks what the recording did, and the weights are compared.
const choices = vi.hoisted(() => ({ picks: [] as string[], draws: [] as Readonly<Record<string, number>>[] }));
vi.mock(import('../../packages/prefab/src/util'), async importOriginal => ({
  ...(await importOriginal()),
  weighted_random_choice: weights => {
    choices.draws.push(weights);
    return choices.picks.shift()!;
  },
}));

/** One thing a plant does: a name and its arguments as both sides write them. */
type Trace = [name: string, ...args: unknown[]][];

const TAGS = ['planted_seed', 'farm_plant_killjoy', 'pickable_harvest_str', 'fruitflyspawner', 'magicgrowth'];
/** Lua's 0.86 or 0.93, plus a random .07, is one of the numbers compared as a range. */
const plain = (value: unknown): unknown =>
  (value as { kind?: string } | null | undefined)?.kind === 'nil' ? undefined : value;
/** What a save writes: a false field is one the project leaves out. */
const saved = (state: object) => Object.fromEntries(Object.entries(state).filter(([, value]) => value !== false));

function recordedTrace(operations: readonly Operation[]): Trace {
  return operations.flatMap((o): Trace => {
    const args = o.args.map(plain);
    if (o.kind === 'return') {
      return args[0] === undefined
        ? []
        : [['return', typeof args[0] === 'object' && args[0] ? saved(args[0]) : args[0]]];
    }
    if (o.kind !== 'call') {
      return [];
    }
    switch (o.name) {
      case 'PlayAnimation':
      case 'PushAnimation':
      case 'PlaySound':
      case 'SetTendable':
      case 'UpdateMoistureTime':
      case 'SetLoot':
        return [[o.name, ...args]];
      case 'SetTime':
      case 'Reset':
      case 'CopyFrom':
      case 'TendTo':
      case 'DropLoot':
      case 'Remove':
      case 'SetUp':
        return [[o.name]];
      case 'OverrideSymbol':
        return [[o.name, ...args]];
      case 'SetScale':
        return [[o.name, args[0]]];
      case 'AddTag':
      case 'RemoveTag':
        return TAGS.includes(args[0] as string) ? [[o.name, args[0]]] : [];
      case 'SpawnPrefab':
        // Lua 296: the fruit fly is not ported.
        return args[0] === 'fruitfly' ? [] : [[o.name, args[0]]];
      case 'FindEntities':
        return [[o.name, args[3], args[4] ?? [], args[5] ?? [], args[6] ?? []]];
      case 'GetEntitiesOnTileAtPoint':
        return [[o.name]];
      case 'CycleNutrientsAtPoint':
        return [[o.name, args[3], Object.keys(args[4] as object).map(Number), args[5]]];
      case 'AddSoilMoistureAtPoint':
        return [[o.name, args[3]]];
      case 'weighted_random_choice':
        return [
          [
            o.name,
            Object.fromEntries(Object.entries(args[0] as Record<string, number>).filter(([, weight]) => weight)),
          ],
        ];
      case 'PushEvent':
        // Lua 526, 543 and 682: the lord fruit fly's spawner is not ported.
        return o.target === 'TheWorld' ? [] : [[o.name, args[0]]];
      case 'DoTaskInTime':
        return args[0] === 0 ? [] : [[o.name, args[0]]];
      case 'DoPeriodicTask':
        return [[o.name, args[0]]];
    }
    return [];
  });
}

/** The scenario's steps on a real plant, every draw of math.random answering `random` unless the step fixed it. */
function replay({ scenario, operations }: (typeof lua.recordings)[number], random: number): Trace {
  const content = bindTestWorld();
  const { season, isnight } = scenario.state;
  content.season.set({ season, progress: 0 });
  content.cycle.set(isnight ? 'night' : 'day');
  const draw = vi.spyOn(Math, 'random').mockReturnValue(random);
  const drawn = operations.filter(o => o.name === 'weighted_random_choice');
  choices.draws.length = 0;
  choices.picks = operations.filter(o => o.name === 'SpawnPrefab').map(o => String(o.args[0]));
  if (scenario.name === 'seed-identified') {
    const save = operations.find(o => o.kind === 'return' && o.name === 'OnSave')!;
    choices.picks = [(save.args[0] as { identified_plant_type: string }).identified_plant_type];
  }
  choices.picks = choices.picks.map(prefab => prefab.replace(/^farm_plant_/, ''));
  const trace: Trace = [];

  const tasks: { fn: () => void; task: EntityTask }[] = [];
  const displays = new PrefabDisplayGroup(new Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
  const spied = <Part extends object>(prototype: Part, name: string, line: (args: unknown[], self: Part) => Trace) => {
    const original = Reflect.get(prototype, name) as (...args: unknown[]) => unknown;
    vi.spyOn(prototype as Record<string, (...args: unknown[]) => unknown>, name).mockImplementation(function (
      this: Part,
      ...args: unknown[]
    ) {
      trace.push(...line(args, this));
      return original.apply(this, args);
    });
  };
  const whole = (prototype: object, ...names: string[]) =>
    names.forEach(name => spied(prototype, name, args => [[name, ...args]]));
  const bare = (prototype: object, ...names: string[]) => names.forEach(name => spied(prototype, name, () => [[name]]));
  whole(InstanceAnimState.prototype, 'PlayAnimation', 'PushAnimation');
  spied(SpriteState.prototype, 'setFrameAt', () => [['SetTime']]);
  whole(SoundEmitter.prototype, 'PlaySound');
  whole(FarmPlantTendable.prototype, 'SetTendable');
  whole(FarmSoilDrinker.prototype, 'UpdateMoistureTime');
  spied(LootDropper.prototype, 'SetLoot', ([loot]) => [['SetLoot', loot]]);
  bare(FarmSoilDrinker.prototype, 'CopyFrom');
  // The constructor's own Reset is components/farmsoildrinker.lua's, which the recorder stands in for.
  spied(FarmSoilDrinker.prototype, 'Reset', (_args, self) =>
    self.inst.components.farmsoildrinker === self ? [['Reset']] : [],
  );
  // The recorder's stand-ins: TendTo does not reach ontendtofn, which its own step runs.
  vi.spyOn(FarmPlantTendable.prototype, 'TendTo').mockImplementation(() => {
    trace.push(['TendTo']);
    return undefined;
  });
  vi.spyOn(LootDropper.prototype, 'DropLoot').mockImplementation(() => {
    trace.push(['DropLoot']);
    return [];
  });
  bare(Pickable.prototype, 'SetUp');
  spied(SpriteState.prototype, 'setSymbolOverride', ([symbol, archive, source]) => [
    ['OverrideSymbol', symbol, String(archive).replace('.zip', ''), source],
  ]);
  spied(PrefabInstance.prototype, 'setScale', ([x]) => [['SetScale', x]]);
  spied(PrefabInstance.prototype, 'addTag', ([tag]) => (TAGS.includes(tag as string) ? [['AddTag', tag]] : []));
  spied(PrefabInstance.prototype, 'removeTag', ([tag]) => (TAGS.includes(tag as string) ? [['RemoveTag', tag]] : []));
  spied(PrefabInstance.prototype, 'remove', (_args, self) => (self instanceof FarmPlantInstance ? [['Remove']] : []));
  spied(PrefabInstance.prototype, 'PushEvent', ([name]) =>
    ['breaksoil', 'defend_farm_plant', 'idplantseed'].includes(name as string) ? [['PushEvent', name]] : [],
  );
  const { DoTaskInTime, DoPeriodicTask } = PrefabInstance.prototype;
  vi.spyOn(PrefabInstance.prototype, 'DoTaskInTime').mockImplementation(function (this: PrefabInstance, time, fn) {
    // Not farm_plants.lua's or growable.lua's: herdmember.lua's search for a herd, 8.1 seconds in.
    if (time !== 0 && time !== 8.1) {
      trace.push(['DoTaskInTime', time]);
    }
    const task = DoTaskInTime.call(this, time, fn as never);
    if (time !== 8.1) {
      tasks.push({ fn: () => fn(this as never), task });
    }
    return task;
  });
  const periodic: typeof tasks = [];
  vi.spyOn(PrefabInstance.prototype, 'DoPeriodicTask').mockImplementation(function (
    this: PrefabInstance,
    period,
    fn,
    delay,
  ) {
    const task = DoPeriodicTask.call(this, period, fn as never, delay);
    if (this instanceof FarmPlantInstance) {
      trace.push(['DoPeriodicTask', period]);
      periodic.push({ fn: () => fn(this as never), task });
    }
    return task;
  });
  // What the scenario's world and stand-in components answer.
  const { burnable, farmsoildrinker } = scenario.queries ?? {};
  vi.spyOn(Burnable.prototype, 'IsBurning').mockImplementation(function (this: Burnable) {
    const { found } = this.inst as unknown as { found?: Found };
    return found ? found.burning === true : burnable?.IsBurning === true;
  });
  vi.spyOn(FarmSoilDrinker.prototype, 'CalcPercentTimeHydrated').mockReturnValue(
    farmsoildrinker?.CalcPercentTimeHydrated ?? 1,
  );
  vi.spyOn(FarmSoilDrinker.prototype, 'GetMoistureRate').mockReturnValue(farmsoildrinker?.GetMoistureRate ?? 0);
  const entity = (prefab: string, found: Found = {}) => {
    const inst = new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));
    const [x = 0, y = 0, z = 0] = found.position ?? [];
    inst.setPosition(x * WORLD_SCALE, y, z * WORLD_SCALE);
    Object.assign(inst, { found });
    if (found.lightRadius !== undefined) {
      vi.spyOn(inst.light, 'peek').mockReturnValue({ radius: found.lightRadius * WORLD_SCALE } as never);
    }
    if (found.burning !== undefined) {
      addComponent(inst, 'burnable', Burnable);
    }
    return inst;
  };
  const doer = entity('wilson');
  scenario.doer?.tags?.forEach(tag => doer.addTag(tag));
  let queries = 0;
  vi.spyOn(prefabs, 'FindEntities').mockImplementation((_position, radius, must = [], cant = [], oneOf = []) => {
    // burnable.lua's own search for what a removed fire thaws.
    if (oneOf.includes('frozen')) {
      return [];
    }
    trace.push(['FindEntities', radius / WORLD_SCALE, must, cant, oneOf]);
    const found = scenario.findEntitiesCalls?.[queries++] ?? scenario.findEntities ?? [];
    return found.map(each => entity('found', each));
  });
  const spawned = (prefab: string) => {
    trace.push(['SpawnPrefab', prefab]);
  };
  prefabs.register(
    farmPlantPrefabs({
      getWatchWorldContent: content.getWatchWorldContent,
      farming_manager: {
        CycleNutrientsAtPoint: (_position: unknown, consume: unknown, restore: boolean[], test_only: boolean) => {
          trace.push([
            'CycleNutrientsAtPoint',
            consume,
            restore.flatMap((restores, i) => (restores ? [i + 1] : [])),
            test_only,
          ]);
          return scenario.worldReturns?.CycleNutrientsAtPoint === true;
        },
        AddSoilMoistureAtPoint: (_position: unknown, moisture: number) => {
          trace.push(['AddSoilMoistureAtPoint', moisture]);
        },
      } as unknown as FarmingManager,
      worldEvents: new EventEmitter<WorldEvents>(),
      groundMap: {
        tileCoordsAtPoint: () => [0, 0],
        tileIdAtCell: () => (scenario.tile === 'FARMING_SOIL' ? WORLD_TILES.FARMING_SOIL : WORLD_TILES.GRASS),
      } as never,
      fx: { spawn: spawned } as unknown as WorldFx,
      spawnGroundItem: (({ itemId }: { itemId: string }) => spawned(itemId)) as never,
      spawnLoot: () => undefined,
      spawnPrefab: (prefab, position) => {
        const inst = prefabs.has(prefab) ? prefabs.spawn(prefab, position) : entity(prefab);
        // The lowest draw wins the killjoy's 5% roll, which the scenario's luck stand-in refuses.
        if (prefab === 'fruitfly') {
          return inst;
        }
        // SpawnPrefab is recorded once the constructor returned.
        spawned(prefab);
        return inst;
      },
      GetEntitiesOnTileAtPoint: () => {
        trace.push(['GetEntitiesOnTileAtPoint']);
        return Array.from({ length: scenario.tilePlants ?? 0 }, () => {
          const inst = entity('found');
          inst.addTag('farm_plant');
          return inst;
        });
      },
      weighted_seed_table:
        scenario.name === 'seed-weed' ? (drawn[0]!.args[0] as Readonly<Record<string, number>>) : undefined,
    }),
  );
  const inst = prefabs.spawn(scenario.prefab, new Vector3()) as FarmPlantInstance;

  const runLatest = (pending: typeof tasks) => {
    while (pending.length && pending.at(-1)!.task.NextTime() === undefined) {
      pending.pop();
    }
    return pending.at(-1);
  };
  const part = (name: unknown) =>
    Reflect.get(inst.components, name as string) as Record<string, (...a: unknown[]) => unknown>;
  const argument = (value: unknown): unknown =>
    ({ self: inst, doer, lootdropper: inst.components.lootdropper })[value as string] ?? value;
  const returned = (value: unknown) => {
    if (value !== undefined) {
      trace.push(['return', value]);
    }
  };
  /** What a registration method of the recorder's component stored. */
  const REGISTERED: Readonly<Record<string, string>> = {
    SetOnIgniteFn: 'onignite',
    SetOnExtinguishFn: 'onextinguish',
    SetOnBurntFn: 'onburnt',
  };
  const step = (s: Step) => {
    if (s.task) {
      const latest = runLatest(tasks);
      if (latest) {
        latest.task.Cancel();
        latest.fn();
      }
    } else if (s.periodic) {
      runLatest(periodic)?.fn();
    } else if (s.watch) {
      content.cycle.set(s.watch[1] ? 'night' : 'day');
    } else if (s.set) {
      Reflect.set(inst, s.set[1], s.set[2]);
    } else if (s.event) {
      const data = Object.fromEntries(Object.entries(s.event[1] ?? {}).map(([key, value]) => [key, argument(value)]));
      inst.PushEvent(s.event[0], data);
      if (s.event[0] === 'loot_prefab_spawned') {
        expect(data.loot).toEqual({ from_plant: true });
      }
    } else if (s.work) {
      (Reflect.get(inst.components.workable, 'onfinish') as (...args: unknown[]) => void)(inst, doer);
    } else if (s.save) {
      const data: { farmPlant?: FarmPlantSaveState } = {};
      inst.OnSave!(inst, data);
      returned(data.farmPlant ?? {});
    } else if (s.call) {
      const [name, data] = s.call;
      if (name === 'OnPreLoad' || name === 'OnLoad') {
        inst[name]!(inst, { farmPlant: data as FarmPlantSaveState });
      } else if (name === 'OnLoadPostPass') {
        inst.OnLoadPostPass!(inst, () => undefined, {});
      } else if (name === 'BeIdentified') {
        // The recorder keeps no return of an instance function; the save after it names the plant.
        expect(inst.BeIdentified!(argument(data))).toBe('farm_plant_onion');
      }
    } else if (s.component) {
      const [name, method, ...args] = s.component;
      part(name)[method as string]!(...args);
    } else if (s.field) {
      const [name, method, ...args] = s.field;
      returned(part(name)[method as string]!(...args.map(argument)));
    } else if (s.returns) {
      returned(part(s.returns[0])[s.returns[1] as string]!(inst));
    } else if (s.run) {
      const [name, method, ...args] = s.run;
      if (name === 'plantresearchable') {
        // The recorder's net variable has no value, so only the plant is recorded.
        returned(inst.components.plantresearchable.GetResearchInfo()[0]);
      } else {
        part(name)[REGISTERED[method as string]!]!(...args.map(argument));
      }
    }
  };
  let populating = false;
  for (const s of scenario.steps ?? []) {
    draw.mockReturnValue(s.random ?? random);
    if (s.populating) {
      populating = true;
    } else if (populating) {
      LoadPostPass(new Map([['id', { entity: { LoadPostPass: () => step(s) } as never, data: {} }]]));
    } else {
      step(s);
    }
  }
  const end = trace.length;
  prefabs.dispose();
  displays.dispose();
  content.unbind();
  return trace.slice(0, end);
}

const REPLAYS = lua.recordings.filter(({ scenario }) => scenario.master);

afterEach(() => {
  vi.restoreAllMocks();
});

/** Lua's numbers lie between what the least and the greatest draw give; everything else is equal. */
function expectBetween(actual: unknown, low: unknown, high: unknown, at: string): void {
  if (typeof actual === 'number' && typeof low === 'number' && typeof high === 'number') {
    expect(actual, at).toBeGreaterThanOrEqual(Math.min(low, high) - 1e-6);
    expect(actual, at).toBeLessThanOrEqual(Math.max(low, high) + 1e-6);
  } else if (typeof actual === 'object' && actual && typeof low === 'object' && low && typeof high === 'object') {
    expect(Object.keys(low).sort(), at).toEqual(Object.keys(actual).sort());
    for (const key of Object.keys(actual)) {
      expectBetween(Reflect.get(actual, key), Reflect.get(low, key), Reflect.get(high!, key), `${at}.${key}`);
    }
  } else {
    expect(low, at).toEqual(actual);
    expect(high, at).toEqual(actual);
  }
}

it.each(REPLAYS.map(recording => [recording.scenario.name, recording] as const))('replays %s', (_name, recording) => {
  const recorded = recordedTrace(recording.operations);
  const weights = recorded.filter(([name]) => name === 'weighted_random_choice').map(([, table]) => table);
  const expected = recorded.filter(([name]) => name !== 'weighted_random_choice');
  const low = replay(recording, 0);
  expect(choices.draws).toEqual(weights);
  vi.restoreAllMocks();
  const high = replay(recording, 1 - 1e-9);
  expect(low.map(([name]) => name)).toEqual(expected.map(([name]) => name));
  expected.forEach((line, i) => expectBetween(line, low[i], high[i], `${i} ${line[0]}`));
});

it('covers every plant and the seed', () => {
  expect(new Set(REPLAYS.map(({ scenario }) => scenario.prefab))).toEqual(new Set(Object.keys(CONFIG.plants)));
  expect(FARM_PLANT_RANDOMSEED_ID).toBe('farm_plant_randomseed');
});
