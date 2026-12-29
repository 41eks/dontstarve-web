import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import recorded from '../../../tools/profile/snapshots/tent.json' with { type: 'json' };
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { Moisture } from '../../componets/src/moisture';
import { SleepingBagUser } from '../../componets/src/sleepingbaguser';
import type { SleepingBag, SleepingBagSleeper } from '../../componets/src/sleepingbag';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { SpriteState } from '../../display/src';
import { createMemo, createSignal, scheduler } from '../../signals/src';
import { addComponent } from '../src/components';
import { prefabInstance, PrefabInstance } from '../src/prefabInstance';
import type { EntityPersistData } from '../src/saveRecord';
import type { TentInstance } from '../src/tent';
import type { WorldContext } from '../src/worldContext';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function tentWorld() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const awake = createSignal(true);
  const collapse = vi.fn();
  const world = {
    scene: new THREE.Scene(),
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    fx: { collapse },
    tickingarea: () => createMemo(() => awake.get()),
    spawnGroundItem: vi.fn(),
  } as unknown as WorldContext;
  const buildings = managedBuildings(world);
  const spawn = (components: EntityPersistData = { building: {} }, skinname?: string) =>
    prefabInstance<TentInstance>(
      buildings.spawnFromSave('tent', {
        id: 'tent',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components,
        ...(skinname ? { skinname } : {}),
      }),
    )!;
  return { awake, collapse, buildings, spawn, dispose: () => buildings.dispose() };
}

type Effect = readonly [name: string, ...args: unknown[]];
type Recording = (typeof recorded.recordings)[number];
type Step = Record<string, unknown>;

const seconds = (value: unknown) => Number((value as number).toFixed(6));

/** The recording's sleeper: both of its components are stand-ins there, so neither ticks nor changes state. */
class StandInUser implements SleepingBagSleeper {
  bed: SleepingBag | undefined;
  readonly inst: object;
  private readonly effects: Effect[];
  constructor(inst: object, effects: Effect[]) {
    this.inst = inst;
    this.effects = effects;
  }
  DoSleep(bed: SleepingBag): void {
    this.bed = bed;
    this.effects.push(['DoSleep']);
  }
  DoWakeUp(): void {
    this.bed = undefined;
    this.effects.push(['DoWakeUp']);
  }
}
class StandInTemperature {
  private readonly effects: Effect[];
  private readonly current: number | undefined;
  constructor(_inst: object, effects: Effect[], current: number | undefined) {
    this.effects = effects;
    this.current = current;
  }
  GetCurrent(): number | undefined {
    return this.current;
  }
  SetTemperature(value: number): void {
    this.effects.push(['SetTemperature', value]);
  }
}

function makeSleeper(effects: Effect[], temperature: number | undefined) {
  const sleeper = new PrefabInstance('player', new SpriteState({ name: 'idle' }));
  const add = addComponent as (inst: PrefabInstance, name: string, component: unknown, ...args: unknown[]) => void;
  add(sleeper, 'sleepingbaguser', StandInUser, effects);
  add(sleeper, 'temperature', StandInTemperature, effects, temperature);
  for (const method of ['ListenForEvent', 'RemoveEventCallback'] as const) {
    const original = sleeper[method] as (...args: unknown[]) => unknown;
    vi.spyOn(sleeper, method).mockImplementation(((...args: unknown[]) => {
      effects.push([method, args[0]]);
      return original.apply(sleeper, args);
    }) as never);
  }
  return sleeper;
}

/** What the callbacks do, in order: clips, sounds, tasks, events, the sleeper's calls, the collapse and the removal. */
function recordEffects(inst: TentInstance, effects: Effect[], collapse: ReturnType<typeof vi.fn>) {
  const { PlayAnimation, PushAnimation } = inst.AnimState;
  vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((name, loop) => {
    effects.push(['PlayAnimation', name, loop ?? false]);
    PlayAnimation.call(inst.AnimState, name, loop);
  });
  vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((name, loop) => {
    effects.push(['PushAnimation', name, loop ?? false]);
    PushAnimation.call(inst.AnimState, name, loop);
  });
  vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(path => void effects.push(['PlaySound', path]));
  const { DoPeriodicTask, DoTaskInTime, addTag, removeTag, PushEvent } = inst;
  vi.spyOn(inst, 'DoPeriodicTask').mockImplementation((time, fn, initialdelay) => {
    effects.push(['DoPeriodicTask', seconds(time), seconds(initialdelay)]);
    const task = DoPeriodicTask.call(inst, time, fn as never, initialdelay);
    const { Cancel } = task;
    vi.spyOn(task, 'Cancel').mockImplementation(() => {
      effects.push(['Cancel']);
      Cancel.call(task);
    });
    return task;
  });
  vi.spyOn(inst, 'DoTaskInTime').mockImplementation((time, fn) => {
    if (fn.name === 'onfinishedsound') {
      effects.push(['DoTaskInTime', seconds(time)]);
    }
    return DoTaskInTime.call(inst, time, fn as never);
  });
  vi.spyOn(inst, 'addTag').mockImplementation(tag => {
    if (tag === 'hassleeper' || tag === 'burnt') {
      effects.push(['AddTag', tag]);
    }
    addTag.call(inst, tag);
  });
  vi.spyOn(inst, 'removeTag').mockImplementation(tag => {
    if (tag === 'hassleeper') {
      effects.push(['RemoveTag', tag]);
    }
    removeTag.call(inst, tag);
  });
  vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data: unknown) => {
    if (event === 'percentusedchange' || event === 'burntup') {
      effects.push(['PushEvent', event, ...(event === 'burntup' ? [] : [data])]);
    }
    return (PushEvent as (...args: unknown[]) => unknown).call(inst, event, data);
  }) as never);
  const { burnable } = inst.components;
  const { Extinguish } = burnable!;
  vi.spyOn(burnable!, 'Extinguish').mockImplementation((...args) => {
    // RemoveComponent("burnable") also extinguishes, in the component the recording has a stand-in for.
    if (burnable!.IsBurning()) {
      effects.push(['Extinguish']);
    }
    Extinguish.apply(burnable, args);
  });
  vi.spyOn(inst.components.lootdropper!, 'DropLoot').mockImplementation(() => void effects.push(['DropLoot']));
  collapse.mockImplementation((size: string, _position, material: string) =>
    effects.push(['SpawnPrefab', `collapse_${size}`], ['SetMaterial', material]),
  );
  inst.onRemove(() => void effects.push(['Remove']));
}

/** The same effects in the recording, once tent() has returned: its last call is SetUses' percentusedchange. */
function luaEffects({ operations, entity }: Recording): Effect[] {
  const constructed = operations.findIndex(op => op.name === 'PushEvent' && op.args[0] === 'percentusedchange');
  return operations.slice(constructed + 1).flatMap(({ name, target, kind, args, entity: owner }): Effect[] => {
    const [first, second, third] = args as unknown[];
    if (kind === 'return') {
      return name === 'OnSave' ? [['OnSave', first]] : [];
    }
    if (kind !== 'call') {
      return [];
    }
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return [[name, first, second ?? false]];
      case 'SoundEmitter.PlaySound':
      case 'components.temperature.SetTemperature':
      case 'inst.SetMaterial':
        return [[name, first]];
      case 'inst.DoPeriodicTask':
        return [[name, seconds(first), seconds(third)]];
      case 'inst.DoTaskInTime':
        return (second as { name?: string }).name === 'onfinishedsound' ? [[name, seconds(first)]] : [];
      case 'inst.AddTag':
      case 'inst.RemoveTag':
        return first === 'hassleeper' || (first === 'burnt' && name === 'AddTag') ? [[name, first]] : [];
      case 'inst.PushEvent':
        return first === 'percentusedchange' ? [[name, first, second]] : first === 'burntup' ? [[name, first]] : [];
      case 'inst.ListenForEvent':
      case 'inst.RemoveEventCallback':
        return owner !== entity && first === 'onignite' ? [[name, first]] : [];
      case 'components.sleepingbaguser.DoSleep':
      case 'components.sleepingbaguser.DoWakeUp':
      case 'components.burnable.Extinguish':
      case 'components.lootdropper.DropLoot':
      case 'task.Cancel':
        return [[name]];
      case 'inst.Remove':
        return owner === entity ? [[name]] : [];
      case 'global.SpawnPrefab':
        return [[name, first]];
      default:
        return [];
    }
  });
}

/** Runs one recorded step on the TypeScript tent. */
function runStep(step: Step, inst: TentInstance, sleeper: PrefabInstance, effects: Effect[]) {
  const { sleepingbag, workable, burnable, finiteuses } = inst.components;
  const user = sleeper.components.sleepingbaguser!;
  if (step.component) {
    const [component, method, argument] = step.component as [string, string, unknown];
    switch (`${component}.${method}`) {
      case 'sleepingbag.DoSleep':
        return sleepingbag!.DoSleep(user);
      case 'sleepingbag.DoWakeUp':
        return sleepingbag!.DoWakeUp();
      case 'finiteuses.SetUses':
        return finiteuses.SetUses(argument as number);
      case 'burnable.Ignite':
        // It pushes onignite, which the recording's own step pushes.
        return burnable!.Ignite();
    }
  } else if (step.fixture) {
    if ((step.fixture as string).includes('temperaturetickfn')) {
      sleepingbag!.TemperatureTick(user);
    }
    return;
  } else if (step.event) {
    const [event] = step.event as [string];
    // animover: the destroy clip ends on the game clock.
    return event === 'animover' ? scheduler.advance(2) : inst.PushEvent('onbuilt', { builder: sleeper } as never);
  } else if (step.periodic) {
    return scheduler.advance(1.2);
  } else if (step.task) {
    return scheduler.advance(0.6);
  } else if (step.run) {
    return burnable!.onburnt!(inst);
  } else if (step.work) {
    const [method, workleft, numworks] = step.work as [string, number, number];
    return method === 'SetOnFinishCallback'
      ? workable!['onfinish']!(inst, sleeper as never)
      : workable!['onwork']!(inst, sleeper as never, workleft, numworks);
  } else if (step.call) {
    const [, data] = step.call as [string, EntityPersistData['building']?];
    return inst.OnLoad!(inst, data ? { building: data } : {});
  } else if (step.save) {
    return effects.push(['OnSave', inst.GetPersistData().building]);
  }
  throw new Error(`Unknown step ${JSON.stringify(step)}`);
}

const played = recorded.recordings.filter(({ scenario }) => 'steps' in scenario);

it.each(played.map(recording => [recording.scenario.name, recording] as const))(
  'does what the Lua tent recorded: %s',
  (_name, recording) => {
    const { steps, queries } = recording.scenario as unknown as {
      steps: Step[];
      queries: { temperature: { GetCurrent: number | 'nil' } };
    };
    const { collapse, spawn, dispose } = tentWorld();
    const effects: Effect[] = [];
    const current = queries.temperature.GetCurrent;
    const sleeper = makeSleeper(effects, current === 'nil' ? undefined : current);
    try {
      const inst = spawn();
      recordEffects(inst, effects, collapse);
      for (const step of steps) {
        runStep(step, inst, sleeper, effects);
      }
      expect(effects).toEqual(luaEffects(recording));
    } finally {
      dispose();
      sleeper.remove();
    }
  },
);

it('loads its art, tags and burnt state, and keeps its clip and skin through a tile sleep', async () => {
  const unbindTiles = BindTileMapSize(8192);
  const { awake, spawn, dispose } = tentWorld();
  try {
    const inst = spawn({ building: {}, finiteuses: { uses: 4 } }, 'tent_circus');
    await vi.waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(
        // tent.zip is shared with the tents of the tests above.
        expect.arrayContaining(['/dst/data/anim/dynamic/tent_circus.zip', '/dst/data/anim/dynamic/tent_circus.dyn']),
      ),
    );
    const look = () => {
      const { clip, snowCovered } = inst.sprite.sprite.value;
      return [clip?.name, clip?.loop, snowCovered, inst.skinId, inst.AnimState.IsCurrentAnimation('idle')];
    };
    expect(look()).toEqual(['idle', true, true, 'tent_circus', true]);
    expect(inst.minimap.icon).toBe('tent.png');
    expect(inst.listTags()).toEqual(expect.arrayContaining(['tent', 'structure', 'blocker', 'SnowCovered']));
    expect(inst.components.finiteuses.GetUses()).toBe(4);
    awake.set(false);
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    awake.set(true);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(look()).toEqual(['idle', true, true, 'tent_circus', true]);
    inst.remove();

    const burnt = spawn({ building: { burnt: true }, finiteuses: { uses: 4 } });
    expect([burnt.hasTag('burnt'), burnt.AnimState.IsCurrentAnimation('burnt')]).toEqual([true, true]);
    expect([burnt.components.sleepingbag, burnt.components.burnable]).toEqual([undefined, undefined]);
    expect(burnt.GetPersistData()).toMatchObject({ building: { burnt: true }, finiteuses: { uses: 4 } });
  } finally {
    dispose();
    unbindTiles();
  }
});

it('heals and dries a real sleeper, and its fire wakes them', () => {
  const { spawn, dispose } = tentWorld();
  const sleeper = new PrefabInstance('wilson', new SpriteState({ name: 'idle' }));
  const health = { DoDelta: vi.fn() };
  const hunger = { DoDelta: vi.fn(), IsStarving: () => false };
  const goToWakeup = vi.fn();
  const phase = createSignal<'night' | 'day'>('night');
  try {
    const inst = spawn();
    const user = addComponent(sleeper, 'sleepingbaguser', SleepingBagUser, { phase, health, hunger, goToWakeup });
    const moisture = addComponent(sleeper, 'moisture', Moisture);
    moisture.SetMoistureLevel(20);
    inst.components.sleepingbag!.DoSleep(user);
    scheduler.advance(1);
    expect(health.DoDelta).toHaveBeenCalledExactlyOnceWith(2, true, undefined, true);
    expect(hunger.DoDelta).toHaveBeenCalledExactlyOnceWith(-1, true, true);
    moisture.OnUpdate(1);
    expect([moisture.GetRate(), moisture.GetMoisture()]).toEqual([-1, 19]);
    inst.components.burnable!.Ignite();
    expect(goToWakeup).toHaveBeenCalledOnce();
    expect([user.bed, inst.hasTag('hassleeper'), moisture.GetSleepingBagDryingRate()]).toEqual([
      undefined,
      false,
      undefined,
    ]);
    expect(inst.components.finiteuses.GetUses()).toBe(14);
  } finally {
    dispose();
    sleeper.remove();
  }
});

it('spawns through c_spawn, keeps its uses, skin and position through c_save, and is no item', async () => {
  const source = tentWorld();
  const loaded = tentWorld();
  const inventory = createPickupInventory();
  try {
    let inst!: TentInstance;
    const spawn = async (id: string) => {
      if (id !== 'tent') {
        return false;
      }
      inst = source.spawn({ building: {} }, 'tent_kid');
      return true;
    };
    expect((await executeDebugCommand('c_spawn("tent")', inventory, spawn)).ok).toBe(true);
    expect((await executeDebugCommand('c_give("tent")', inventory, spawn)).ok).toBe(false);
    inst.components.finiteuses.Use(3);
    let json = '';
    const save = () => {
      const records = source.buildings.exportRecords().filter(({ prefabId }) => prefabId === 'tent');
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: {
            tent: records.map(({ record }) => ({
              ...record,
              transform: { ...record.transform, position: [...record.transform.position] },
            })),
          },
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
    const [record] = deserializeSave(json, SAVE_CATALOG).world.entities.tent;
    expect(record).toMatchObject({
      id: 'tent',
      skinname: 'tent_kid',
      transform: { position: [3, 0, -6] },
      components: { building: {}, finiteuses: { uses: 12 } },
    });
    const restored = prefabInstance<TentInstance>(loaded.buildings.spawnFromSave('tent', record))!;
    expect(restored.components.finiteuses.GetUses()).toBe(12);
    expect([restored.skinId, restored.AnimState.IsCurrentAnimation('idle')]).toEqual(['tent_kid', true]);
  } finally {
    source.dispose();
    loaded.dispose();
    inventory.dispose();
  }
});
