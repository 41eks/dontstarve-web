import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay, type SpriteState } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { fixedCamera } from '../src/followcamera';
import { Burnable } from '../../componets/src/burnable';
import type { CampfireInstance } from '../src/campfire';
import { CAMPFIRE_CONFIG as CONFIG } from '../src/generated/campfire.schema';
import { InstanceAnimState } from '../src/instanceAnimState';
import { addComponent } from '../src/components';
import { RainImmunity } from '../../componets/src/rainimmunity';
import { Propagator } from '../../componets/src/propagator';
import snapshot from '../../../tools/profile/snapshots/campfire.json' with { type: 'json' };
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { SoundEmitter } from '../src/soundEmitter';
import type { EntitySaveRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import { FireFxHost } from '../src/treeFire';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Temperature } from '../../componets/src/temperature';
import { dstUnitsToWorld } from '../../animation/src/units';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { playerStatsFixture } from '../../../tests/fixtures/playerStatsFixture';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
let unbindTiles: (() => void) | undefined;

function setup(playerPosition = new THREE.Vector3(), rain?: number) {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  unbindTiles = BindTileMapSize(2 ** 13);
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    awake = createSignal(true),
    fire = FireFxHost.create(),
    inventory = createInventoryStore(),
    spawnGroundItem = vi.fn(),
    collapse = vi.fn();
  mockItemSpawner(spawnGroundItem);
  mockWorldFx({ collapse });
  const world = {
    scene,
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
    fire,
    spawnGroundItem,
    weather: { preciptype: createSignal(rain ? 'rain' : 'none'), precipitationRate: createSignal(rain ?? 0) },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  const light = () => [...prefabs.instances(ID)][0] as CampfireInstance;
  /** The campfirefire the campfire declares. */
  const flame = () => {
    const entry = [...light().sprite.fx.value].find(([key]) => key.startsWith(`${CONFIG.burnable.fxPrefab}:`))?.[1];
    return entry && { ...entry, animation: (entry.sprite as SpriteState).currentAnimation };
  };
  const save = async () => {
    let json = '';
    const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(result.ok).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities;
  };
  return {
    awake,
    inventory,
    registry,
    fetch,
    light,
    flame,
    spawnGroundItem,
    collapse,
    save,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      inventory.dispose();
    },
  };
}

const record = (fuel?: number, queued_charcoal?: true): EntitySaveRecord => ({
  id: 'fire',
  transform: { position: [3, 0, 6], rotationY: 0 },
  components: {
    building: {},
    ...(fuel === undefined ? {} : { fueled: { fuel } }),
    ...(queued_charcoal && { queued_charcoal }),
  },
});

afterEach(() => {
  unbindTiles?.();
  unbindTiles = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads with its Lua clip, tags, components, fire and art, and burns out into charcoal', async () => {
  const s = setup();
  try {
    await s.registry.restoreAll({ [ID]: [record(200, true)] });
    const inst = s.light();
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    for (const tag of [...CONFIG.tags, 'BURNABLE_fueled']) {
      expect(inst.hasTag(tag)).toBe(true);
    }
    expect(Object.keys(inst.components).sort()).toEqual([...CONFIG.components].sort());
    // 200 of 270 is section 3 of 4; the fire stands at firefx, not in its layer, and lights the ground.
    expect(s.flame()).toMatchObject({
      animation: 'level3',
      sortLayer: 2,
      follow: { layered: false, symbol: { value: { symbol: 'firefx' } } },
    });
    expect(inst.components.burnable.GetLargestLightRadius()).toBeGreaterThan(0);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(s.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.archive}`));
    scheduler.advance(200.5);
    expect(inst.sprite.currentAnimation).toBe('dead');
    expect(s.flame()).toBeUndefined();
    expect(s.spawnGroundItem.mock.calls.map(([prefab]) => prefab)).toEqual(['charcoal']);
    expect(s.registry.exportRecords()[ID] ?? []).toEqual([]);
    scheduler.advance(3);
    expect(inst.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }
});

it('warms a freezing player beside it, who dries faster, and leaves one beyond its radius to the cold', async () => {
  const world = bindTestWorld();
  world.temperature.set(-10);
  const s = setup();
  try {
    await s.registry.restoreAll({ [ID]: [record(200, true)] });
    const player = playerStatsFixture({});
    const temperature = addComponent(player, 'temperature', Temperature);
    temperature.SetTemperature(-1);
    player.setPosition(3, 0, 6);
    temperature.OnUpdate(1);
    // campfirefire.lua: level 3 heats to 100, with no falloff at its place; a freezing player thaws at 5 degrees a second.
    expect([temperature.GetCurrent(), temperature.externalheaterpower]).toEqual([4, 1]);
    const drying = player.components.moisture!.GetDryingRate();
    player.setPosition(3 + dstUnitsToWorld(10.1), 0, 6);
    temperature.OnUpdate(1);
    expect([temperature.GetCurrent(), temperature.externalheaterpower]).toEqual([3, 0]);
    // moisture.lua: optimalPlayerTempDrying 2, less the cold's own share; without the fire nothing dries here.
    expect(drying).toBeCloseTo(1.98);
    expect(player.components.moisture!.GetDryingRate()).toBe(0);
    player.remove();
  } finally {
    s.dispose();
    world.unbind();
  }
});

type Op = { kind: string; target: string; name: string; args: unknown[]; entity: number };
type Step = Record<string, any>;
const { recordings } = snapshot as unknown as {
  recordings: { scenario: { name: string; steps?: Step[]; state?: { precipitationrate: number } }; operations: Op[] }[];
};
/** Values within the tolerance of the recorded floating-point arithmetic. */
const rounded = (value: unknown) => (typeof value === 'number' ? Number(value.toFixed(9)) : value);
const PREFAB_CALLS = ['PlayAnimation', 'PushAnimation', 'PlaySound', 'Ignite', 'Extinguish', 'SetFXLevel', 'FixFX'];

/** What the recorded prefab asked of the engine, the burnable and the propagator, in order, with what it answered. */
function recorded(operations: Op[]) {
  return operations.flatMap(({ kind, target, name, args, entity }): unknown[][] => {
    if (kind === 'return') {
      return [[name, ...args.map(value => JSON.stringify(value))]];
    }
    if (kind === 'write' && target === 'components.propagator') {
      return [[name, ...args]];
    }
    if (name === 'SpawnPrefab') {
      return [[name, args[0]]];
    }
    if (entity !== 1 || !(PREFAB_CALLS.includes(name) || (name === 'AddTag' && args[0] === 'NOCLICK'))) {
      return [];
    }
    return [[name, ...args.map(rounded)]];
  });
}

it.each(recordings.filter(({ scenario }) => scenario.name !== 'client').map(r => [r.scenario.name, r] as const))(
  'does what the original Lua did: %s',
  async (_name, { scenario, operations }) => {
    const s = setup(new THREE.Vector3(), scenario.state?.precipitationrate);
    const trace: { self: unknown; op: unknown[] }[] = [];
    const watch = (prototype: object, name: string) => {
      const original = (prototype as Record<string, (...args: unknown[]) => unknown>)[name];
      vi.spyOn(prototype as Record<string, () => unknown>, name).mockImplementation(function (this: unknown, ...args) {
        trace.push({ self: this, op: [name, ...(args as unknown[]).map(rounded)] });
        return original.apply(this, args);
      });
    };
    try {
      for (const name of ['Ignite', 'Extinguish', 'SetFXLevel', 'FixFX']) {
        watch(Burnable.prototype, name);
      }
      watch(InstanceAnimState.prototype, 'PlayAnimation');
      watch(InstanceAnimState.prototype, 'PushAnimation');
      watch(SoundEmitter.prototype, 'PlaySound');
      const addTag = PrefabInstance.prototype.addTag;
      vi.spyOn(PrefabInstance.prototype, 'addTag').mockImplementation(function (this: PrefabInstance, tag) {
        if (tag === 'NOCLICK') {
          trace.push({ self: this, op: ['AddTag', tag] });
        }
        addTag.call(this, tag);
      });
      vi.spyOn(Propagator.prototype, 'propagaterange', 'set').mockImplementation(function (this: Propagator, value) {
        trace.push({ self: this, op: ['propagaterange', value] });
      });
      const world = (op: unknown[]) => trace.push({ self: undefined, op });
      s.spawnGroundItem.mockImplementation((prefab: string) => world(['SpawnPrefab', prefab]));
      s.collapse.mockImplementation((size: string) => world(['SpawnPrefab', `collapse_${size}`]));
      const answer = (name: string, value: unknown) => world([name, JSON.stringify(value)]);

      await s.registry.spawn(ID);
      const inst = s.light();
      const { components, SoundEmitter: emitter } = inst;
      const { burnable, fueled, hauntable, propagator } = components;
      let ranges = 0;
      // The steps consume the fuel; Settle would also charge the tick OnInit took, a part of a period Lua never charges.
      vi.spyOn(fueled, 'Settle').mockImplementation(() => {});
      const heats = operations.filter(op => op.name === 'heatoutput').map(op => op.args[0]);
      const checkHeat = () => {
        ranges = trace.filter(({ op }) => op[0] === 'propagaterange').length;
        expect(propagator!.heatoutput).toBe(heats[ranges - 1]);
      };
      checkHeat();
      for (const step of scenario.steps ?? []) {
        vi.spyOn(Math, 'random').mockReturnValue(step.random ?? 0.5);
        if (step.task) {
          scheduler.advance(1 / 30);
        } else if (step.component) {
          const [, method, ...args] = step.component as ['fueled', 'DoUpdate', number];
          fueled[method](...(args as [number]));
        } else if (step.field) {
          answer('getstatus', components.inspectable.getstatus!());
        } else if (step.event) {
          inst.PushEvent(step.event[0], undefined);
        } else if (step.save) {
          const { building: _building, ...data } = (() => {
            const data = {};
            inst.OnSave!(inst, data);
            return data as { building?: unknown };
          })();
          answer('OnSave', data);
        } else if (step.call) {
          inst.OnLoad!(inst, step.call[1]);
        } else if (step.work) {
          components.workable!.Destroy({ components: {} } as never);
        } else if (step.run) {
          answer('SetOnHauntFn', hauntable.onhaunt!(inst, {} as never));
        } else if (step.taskAt) {
          scheduler.advance(step.taskAt + 0.5);
          expect(inst.sprite.sprite.value.erosion).toBeGreaterThan(0);
          scheduler.advance(1);
          expect(inst.isRemoved).toBe(true);
        } else if (step.fixture.includes('rainimmunity')) {
          addComponent(inst as PrefabInstance, 'rainimmunity', RainImmunity);
        } else {
          fueled.TakeFuelItem({
            isRemoved: false,
            components: { fuel: { fueltype: 'BURNABLE', fuelvalue: 45, Taken() {} } },
            GetIsWet: () => false,
            remove: () => true,
          } as never);
        }
        if (inst.components.propagator && !inst.isRemoved) {
          checkHeat();
        }
      }
      const own = new Set<unknown>([inst, inst.AnimState, burnable, emitter, propagator, undefined]);
      const ported = trace
        .filter(({ self }) => own.has(self))
        .map(({ op }) => op)
        .filter(([name, path]) => name !== 'PlaySound' || path === CONFIG.addFuelSound);
      expect(ported).toEqual(recorded(operations).filter(([name]) => name !== 'heatoutput'));
      const removed = operations.filter(op => op.name === 'RemoveComponent').map(op => op.args[0]);
      if (removed.length > 0) {
        expect(removed.filter(name => (name as string) in inst.components)).toEqual([]);
        expect(inst.persists).toBe(false);
        expect(fueled.accepting).toBe(false);
      }
    } finally {
      vi.restoreAllMocks();
      s.dispose();
    }
  },
);

it('keeps its clip, fire and saved fuel across tile sleep, and the fire follows its status', async () => {
  const s = setup();
  try {
    const spawnCampfire = vi.spyOn(FireFxHost.prototype, 'spawnCampfire');
    await s.registry.restoreAll({ [ID]: [record(100, true)] });
    const inst = s.light();
    const fire = spawnCampfire.mock.results[0].value.instance;
    s.awake.set(false);
    await settle();
    expect([inst.status.value, fire.status.value]).toEqual(['asleep', 'asleep']);
    expect(s.registry.exportRecords()[ID]).toEqual([record(100, true)]);
    s.awake.set(true);
    await settle();
    expect([inst.status.value, fire.status.value]).toEqual(['active', 'active']);
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(s.flame()).toMatchObject({ animation: 'level2' });
  } finally {
    s.dispose();
  }
});

it('c_spawn, fuel and c_save round-trip the fuel and queued charcoal; c_give is refused', async () => {
  const first = setup(new THREE.Vector3(9, 0, -6));
  let entities;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, first.inventory, id => first.registry.spawn(id))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, first.inventory)).ok).toBe(false);
    const { fueled } = first.light().components;
    expect(fueled.currentfuel).toBe(CONFIG.fueled.start);
    expect((await executeDebugCommand('c_give("bathbomb")', first.inventory)).ok).toBe(true);
    const bathbomb = first.inventory.FindItem(item => item.prefab === 'bathbomb')!;
    const { fuelvalue } = bathbomb.components.fuel!;
    fueled.DoDelta(CONFIG.fueled.maxfuel);
    fueled.DoDelta(-150);
    expect(fueled.TakeFuelItem(bathbomb as never)).toBe(true);
    entities = await first.save();
    expect(entities[ID]![0].components).toEqual({
      building: {},
      fueled: { fuel: 120 + fuelvalue },
      queued_charcoal: true,
    });
  } finally {
    first.dispose();
    unbindTiles?.();
  }
  const second = setup();
  try {
    const [saved] = entities[ID]!;
    await second.registry.restoreAll({ [ID]: entities[ID]! });
    const inst = second.light();
    expect(inst.position.toArray()).toEqual(saved.transform.position);
    expect(inst.components.fueled.currentfuel).toBe(saved.components!.fueled!.fuel);
    expect(inst.queued_charcoal).toBe(true);
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(second.flame()).toBeDefined();
  } finally {
    second.dispose();
  }
});
