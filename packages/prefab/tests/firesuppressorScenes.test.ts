import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { inventorySlotAddress, type ItemEntity } from '../../inventory/src';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { ComplexProjectile } from '../../componets/src/complexprojectile';
import { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { Propagator } from '../../componets/src/propagator';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Witherable } from '../../componets/src/witherable';
import { addComponent } from '../src/components';
import { cookPotPrefabs } from '../src/cook_pot';
import { fireSuppressorPrefabs, type FireSuppressorInstance } from '../src/firesuppressor';
import { grassPrefabs } from '../src/grass';
import { houndPrefabs } from '../src/hound';
import { InstanceAnimState } from '../src/instanceAnimState';
import { pigmanPrefabs } from '../src/pigman';
import type { PrefabInstance } from '../src/prefabInstance';
import { SoundEmitter } from '../src/soundEmitter';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { staffLightPrefabs } from '../src/stafflight';
import { staffProjectilePrefabs } from '../src/staff_projectile';
import { Update } from '../src/update';
import { waterProjectilePrefabs } from '../src/waterprojectiles';
import { worldFxPrefabs } from '../src/world_fx';
import type { WorldContext } from '../src/worldContext';
import { recorded, stubSceneAssets, type RecordedScene } from '../../../tests/fixtures/combatSceneReplay';
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const cleanups: (() => void)[] = [];
beforeEach(stubSceneAssets);
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Whose clips and sounds are compared too. */
const PLAYERS = ['suppressor', 'firesuppressor_glow#1'];
type Line = [what: string, tick: number];
const DT = 1 / 30;
const EVENTS = ['putoutfire', 'onignite', 'onextinguish', 'onburnt', 'freeze', 'onthaw', 'unfreeze'];
/** Component methods the recording has under these names. Those that light or warm a fire are the pot's own business. */
const METHODS = [
  [Burnable, 'burnable', 'StartWildfire'],
  [Burnable, 'burnable', 'Extinguish'],
  [Freezable, 'freezable', 'AddColdness'],
  [ComplexProjectile, 'complexprojectile', 'Launch'],
  [ComplexProjectile, 'complexprojectile', 'Hit'],
  [Witherable, 'witherable', 'Protect'],
  [Witherable, 'witherable', 'ForceWither'],
  [Witherable, 'witherable', 'ForceRejuvenate'],
] as const;
const CALLS = METHODS.map(([, component, method]) => `${component}:${method}`);

/**
 * The loop it idles in, whose rounds are a tick longer in the recording: its stategraph hears of a clip's end on the next
 * update there. standard-graph's replay in firesuppressorReplay.test.ts compares them.
 */
const IDLES = /idle_on_loop|firesupressor_idle|firesupressor_chuff/;

/** What the recording says of `id`, in the form `replay` traces it. */
function luaTrace({ operations }: RecordedScene, id: string): Line[] {
  return operations.flatMap(({ entity, kind, name, args = [], tick }): Line[] => {
    if (entity !== id || tick === 0) {
      return [];
    }
    const own = PLAYERS.includes(id);
    if (own && ['AnimState:PlayAnimation', 'AnimState:PushAnimation', 'SoundEmitter:PlaySound'].includes(name)) {
      return [[`${name} ${String(args[0])}`, tick]];
    }
    return (kind === 'event' && EVENTS.includes(name)) || CALLS.includes(name) ? [[name, tick]] : [];
  });
}

/**
 * What is drawn, if not 0.5: OnFindFire's `1 + math.random()`, asleep, which is next to nothing in the recording; and
 * when the pot's fire warms those beside it, which there is just before the snowball lands.
 */
const DRAWS: Readonly<Record<string, number>> = { 'suppressor-asleep': 0.02, 'suppressor-freezes': 0.3 };

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what each entity went through. */
async function replay({ name, entities, steps, operations }: RecordedScene) {
  const testWorld = bindTestWorld();
  cleanups.push(testWorld.unbind, BindTileMapSize(2 ** 13));
  vi.spyOn(Math, 'random').mockReturnValue(DRAWS[name] ?? 0.5);
  const inventory = createPickupInventory(),
    carried = createInventoryStore([{ slot_index: 0, id: 'firestaff', num: 1 }]);
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('ground') });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    ...(Array(10).fill(undefined) as []),
    physics,
  );
  cleanups.push(() => {
    world.dispose();
    inventory.dispose();
    carried.dispose();
  });
  const services = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    sprites: world.world.sprites,
    registerContainer: inventory.registerContainer.bind(inventory),
    unregisterContainer: inventory.unregisterContainer.bind(inventory),
  } as unknown as WorldContext;
  for (const definitions of [
    fireSuppressorPrefabs(services),
    waterProjectilePrefabs(),
    cookPotPrefabs(services),
    staffLightPrefabs(),
    pigmanPrefabs({ isInLight: () => true }),
    houndPrefabs(),
    staffProjectilePrefabs(),
    grassPrefabs({} as never),
    worldFxPrefabs(),
  ]) {
    world.prefabs.register(definitions as never);
  }

  let tick = 0;
  const insts = new Map<string, PrefabInstance>();
  const traces: Record<string, Line[]> = {};
  const idOf = (owner: unknown) => [...insts].find(([, inst]) => inst === owner)?.[0];
  const tell = (id: string | undefined, line: string) => id !== undefined && (traces[id] ??= []).push([line, tick]);
  let snowballs = 0;
  for (const [type, component, method] of METHODS) {
    const prototype = type.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    const original = prototype[method];
    vi.spyOn(prototype, method).mockImplementation(function (this: unknown, ...args) {
      const { inst } = this as { inst: PrefabInstance };
      if (method === 'Launch') {
        insts.set(`snowball#${++snowballs}`, inst);
      }
      tell(idOf(inst), `${component}:${method}`);
      return original.apply(this, args);
    });
  }
  // How soon the star heats the pot to smoldering, and that to a fire, is drawn: both begin when the recorded ones do.
  const star = entities.some(({ prefab }) => prefab === 'stafflight');
  const lit = operations.filter(
    ({ kind, name }) => star && kind === 'call' && ['burnable:StartWildfire', 'burnable:Ignite'].includes(name),
  );
  if (star) {
    const { AddHeat } = Propagator.prototype;
    vi.spyOn(Propagator.prototype, 'AddHeat').mockImplementation(function (this: Propagator, ...args) {
      if (idOf((this as unknown as { inst: PrefabInstance }).inst) !== 'pot') {
        AddHeat.apply(this, args);
      }
    });
  }
  const { PlaySound } = SoundEmitter.prototype;
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, ...args) {
    const suppressor = insts.get('suppressor') as FireSuppressorInstance | undefined;
    if (suppressor?.SoundEmitter === this) {
      tell('suppressor', `SoundEmitter:PlaySound ${args[0]}`);
    }
    return PlaySound.apply(this, args);
  });
  for (const method of ['PlayAnimation', 'PushAnimation'] as const) {
    const original = InstanceAnimState.prototype[method];
    vi.spyOn(InstanceAnimState.prototype, method).mockImplementation(function (this: InstanceAnimState, clip, loop) {
      for (const id of PLAYERS) {
        if (insts.get(id)?.AnimState === this) {
          tell(id, `AnimState:${method} ${clip}`);
        }
      }
      original.call(this, clip, loop);
    });
  }

  const places = new Map<string, readonly [number, number, number]>();
  const move = (id: string, x: number, y: number, z: number) => {
    places.set(id, [x, y, z]);
    const inst = insts.get(id)!;
    inst.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
    if (inst.physicsBody) {
      inst.physics.Teleport();
    }
  };
  for (const {
    id,
    prefab,
    position = [0, 0, 0] as [number, number, number],
    health,
    damage,
    radius,
    components,
    tags,
    player,
  } of entities) {
    const at = new THREE.Vector3(...position.map(value => dstUnitsToWorld(value)));
    let inst: PrefabInstance;
    if (prefab === 'firestaff') {
      inst = carried.getEntity(inventorySlotAddress(0)) as unknown as PrefabInstance;
    } else if (player) {
      inst = testPlayer({ tags, position: at, inventory: carried }) as unknown as PrefabInstance;
      inst.setPosition(at.x, at.y, at.z);
      addComponent(inst, 'health', Health, health);
      addComponent(inst, 'combat', Combat).SetDefaultDamage(damage);
      inst.physicsRadiusOverride = radius;
      if (components?.includes('freezable')) {
        addComponent(inst, 'freezable', Freezable);
      }
    } else {
      inst = SpawnPrefab(prefab!, at)!;
      places.set(id, position);
    }
    insts.set(id, inst);
    traces[id] = [];
    if (id === 'suppressor') {
      insts.set('firesuppressor_glow#1', (inst as FireSuppressorInstance)._glow);
      // What it has just shot is due to be seen again on the very tick it next looks. scheduler.lua runs the tasks of a tick
      // in the order of `pairs`; the recorded one looks first.
      const DoTaskInTime = inst.DoTaskInTime.bind(inst) as PrefabInstance['DoTaskInTime'];
      vi.spyOn(inst, 'DoTaskInTime').mockImplementation(((time: number, fn: (inst: PrefabInstance) => void) =>
        DoTaskInTime(time === 2 ? time + DT : time, fn)) as never);
    }
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
      if (EVENTS.includes(event)) {
        tell(id, event);
      }
      PushEvent(event, data);
    }) as never);
  }

  const component = (id: string, name: string) =>
    insts.get(id)!.components[name as 'fueled'] as unknown as Record<string, (...args: unknown[]) => void>;
  const run: Record<string, (value: never) => void | Promise<void>> = {
    async advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(DT);
        for (const op of lit.filter(op => op.tick === tick)) {
          const { burnable } = insts.get(op.entity)!.components;
          if (op.name === 'burnable:Ignite') {
            burnable!.Ignite();
          } else {
            burnable!.StartWildfire();
          }
        }
        Update(DT);
        physics.step(DT);
        // Until the recorded one catches fire, it smolders on.
        const pot = insts.get('pot')?.components;
        if (star && pot?.burnable?.IsSmoldering()) {
          pot.burnable.smoldertimeremaining = pot.propagator!.flashpoint;
        }
        // The creatures stand where the scene put them: a drawn wander would leave the snowball's reach.
        for (const [id, place] of places) {
          if (insts.get(id)!.isValid()) {
            move(id, ...place);
          }
        }
        await Promise.resolve();
      }
    },
    call: ([id, method]: [string, string]) => {
      const inst = insts.get(id) as unknown as Record<string, (inst: unknown) => void>;
      inst[method](inst);
    },
    component: ([id, name, method, ...args]: [string, string, string, ...unknown[]]) =>
      component(id, name)[method](...args.map(arg => insts.get(arg as string) ?? arg)),
    moveTo: ([id, x, y, z]: [string, number, number, number]) => move(id, x, y, z),
    ignite: ([id]: [string]) => insts.get(id)!.components.burnable!.Ignite(),
    sleep: (id: string) => insts.get(id)!.setActive(false),
    wake: (id: string) => insts.get(id)!.setActive(true),
    equip: ([item]: [string, string]) =>
      void expect(carried.EquipFromInventory(insts.get(item) as unknown as ItemEntity)).toBe(true),
    attack: ([from, to]: [string, string]) => void insts.get(from)!.components.combat!.DoAttack(insts.get(to) as never),
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
  }
  return { traces, valid: (id: string) => insts.get(id)!.isValid(), insts };
}

it.each([
  'suppressor-smolder',
  'suppressor-fire',
  'suppressor-freezes',
  'suppressor-burning-creature',
  'suppressor-emergency',
  'suppressor-fuel',
  'suppressor-asleep',
  'suppressor-plants',
])('%s', async name => {
  const scene = await recorded('firesuppressor', name);
  const { traces, valid } = await replay(scene);
  const ids = [...new Set([...Object.keys(traces), ...scene.operations.map(({ entity }) => entity)])];
  const kept = (lines: Line[] = []) => lines.filter(([what]) => !IDLES.test(what));
  let compared = 0;
  for (const id of ids) {
    const expected = kept(luaTrace(scene, id));
    // Each state it goes through is heard of a tick later in the recording, and so is what follows from it.
    expectNear(
      kept(traces[id]).filter(([, tick]) => tick > 0),
      expected,
      4,
    );
    compared += expected.length;
  }
  expect(compared).toBeGreaterThan(2);
  for (const { entity, valid: there } of scene.states.at(-1)!.entities as unknown as {
    entity: string;
    valid: boolean;
  }[]) {
    if (['stafflight', 'nitre'].includes(scene.entities.find(({ id }) => id === entity)?.prefab ?? '')) {
      expect(valid(entity), entity).toBe(there);
    }
  }
});
