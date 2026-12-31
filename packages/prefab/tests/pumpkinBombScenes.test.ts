import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Combat } from '../../componets/src/combat';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { addComponent } from '../src/components';
import { PigmanInstance, pigmanPrefabs } from '../src/pigman';
import type { PrefabInstance } from '../src/prefabInstance';
import { PUMPKIN_BOMB_EXPLODE_FX_ID, PUMPKIN_BOMB_ID, PumpkinBombEntity } from '../src/pumpkin_bomb';
import { punchingBagPrefabs } from '../src/punchingbag';
import { TheSim } from '../src/TheSim';
import { FireFxHost } from '../src/treeFire';
import { Update } from '../src/update';
import type { PrefabWorldContext } from '../src/worldContext';

interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: Record<string, unknown>;
}
interface Scene {
  name: string;
  operations: Operation[];
  states: { entities: { entity: string; x: number; rotation: number; health?: number; target?: string }[] }[];
}

/** The scenes the original pumpkin_bomb was recorded in (tools/profile). */
const { scenes } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/pumpkin_bomb.json', import.meta.url), 'utf8'),
) as { scenes: Scene[] };
const recorded = (name: string): Scene => scenes.find(scene => scene.name === name)!;
const lastState = (name: string, entity: string) =>
  recorded(name)
    .states.at(-1)!
    .entities.find(row => row.entity === entity)!;

/** What a blast does to its targets: the events both sides push and the work done, in the order each target gets them. */
type Effect = readonly [tick: number, entity: string, name: string, data?: unknown];
const EVENTS = ['attacked', 'knockback', 'newcombattarget', 'explosion'];
const nameOf = (value: unknown) => (value as { entity?: string } | undefined)?.entity;
function effectData(
  name: string,
  data: Record<string, unknown> = {},
  id: (value: unknown) => unknown = nameOf,
): unknown {
  switch (name) {
    case 'attacked':
      return { attacker: id(data.attacker), damage: data.damage };
    case 'knockback': {
      const { knocker, radius, strengthmult, forcelanded } = data;
      return { knocker: id(knocker), radius, strengthmult, forcelanded };
    }
    case 'newcombattarget':
      return { target: id(data.target) };
    default:
      return { explosive: id(data.explosive) };
  }
}
const byEntity = (effects: Effect[], entity: string) => effects.filter(effect => effect[1] === entity);
const recordedEffects = (name: string): Effect[] =>
  recorded(name).operations.flatMap(({ tick, entity, kind, name, args, data }): Effect[] => {
    if (kind === 'event' && EVENTS.includes(name)) {
      return [[tick, entity!, name, effectData(name, data)]];
    }
    return name === 'workable:WorkedBy' ? [[tick, entity!, 'WorkedBy', args![1]]] : [];
  });
const recordedTick = (scene: string, entity: string, name: string): number =>
  recorded(scene).operations.find(operation => operation.entity === entity && operation.name === name)!.tick;

const dt = 1 / 30;
let sources: ReturnType<typeof bindTestWorld>;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  // Above the chance of a seed, which no recorded scene drops either.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  sources = bindTestWorld();
  worldMap();
});
afterEach(() => {
  sources.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  // The scene's ground (src/physics.ts), whose material takes each body's own friction.
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('ground') });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);
  const inventory = createPickupInventory();
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    {},
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    physics,
  );
  const { prefabs } = items;
  prefabs.register(pigmanPrefabs({ isInLight: () => true }));
  prefabs.register(
    punchingBagPrefabs({ fire: FireFxHost.create(), sprites: items.world.sprites } as unknown as PrefabWorldContext),
  );
  const ids = new Map<unknown, string>();
  const effects: Effect[] = [];
  const states: { tick: number; entity: string; name: string }[] = [];
  const speeds = new Map<string, number[]>();
  const fx: { tick: number; position: THREE.Vector3 }[] = [];
  let tick = 0;
  const SpawnPrefab = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation((prefab, position, skin) => {
    if (prefab === PUMPKIN_BOMB_EXPLODE_FX_ID) {
      fx.push({ tick, position: new THREE.Vector3().copy(position) });
      return undefined;
    }
    return SpawnPrefab(prefab, position, skin);
  });

  function watch(inst: PrefabInstance, entity: string): void {
    ids.set(inst, entity);
    for (const name of EVENTS) {
      inst.ListenForEvent(name, (_inst: unknown, data: unknown) => {
        effects.push([tick, entity, name, effectData(name, data as Record<string, unknown>, value => ids.get(value))]);
      });
    }
    const { workable } = inst.components;
    if (workable) {
      const WorkedBy = workable.WorkedBy.bind(workable);
      vi.spyOn(workable, 'WorkedBy').mockImplementation((worker, amount, tool) => {
        effects.push([tick, entity, 'WorkedBy', amount]);
        return WorkedBy(worker, amount, tool);
      });
    }
  }
  const at = (x: number, z = 0) => new THREE.Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z));
  return {
    effects,
    states,
    speeds,
    fx,
    tick: () => tick,
    bomb(x = 0): PumpkinBombEntity {
      const inst = SpawnPrefab(PUMPKIN_BOMB_ID, at(x));
      if (!(inst instanceof PumpkinBombEntity)) {
        throw new Error('pumpkin_bomb is not registered');
      }
      ids.set(inst, 'bomb');
      return inst;
    },
    pigman(entity: string, x: number, z = 0): PigmanInstance {
      const inst = prefabs.spawn('pigman', at(x, z));
      if (!(inst instanceof PigmanInstance)) {
        throw new Error('pigman is not registered');
      }
      watch(inst, entity);
      inst.sg!.onNewState(({ name }) => states.push({ tick, entity, name }));
      const { physics: body } = inst;
      const SetMotorVelOverride = body.SetMotorVelOverride.bind(body);
      speeds.set(entity, []);
      vi.spyOn(body, 'SetMotorVelOverride').mockImplementation((x, y, z) => {
        speeds.get(entity)!.push(x / dstUnitsToWorld(1));
        SetMotorVelOverride(x, y, z);
      });
      return inst;
    },
    bag(x: number, z = 0): void {
      watch(prefabs.spawn('punchingbag', at(x, z)), 'bag');
    },
    player(entity: string, x: number, z = 0) {
      const inst = testPlayer({ inventory: createInventoryStore([]), position: at(x, z) });
      addComponent(inst, 'health', Health, 150);
      addComponent(inst, 'combat', Combat);
      watch(inst as unknown as PrefabInstance, entity);
      return inst;
    },
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(dt);
        Update(dt);
        physics.step(dt);
      }
    },
    dispose() {
      items.dispose();
      inventory.dispose();
    },
  };
}

it('bursts where it lands: hurts and throws back what is within 3.5, but only throws another player back', () => {
  const scene = setup();
  try {
    const thrower = scene.player('thrower', -7);
    const bomb = scene.bomb(-7);
    const other = scene.player('other', 2, 1);
    scene.bag(-1.5);
    const pig = scene.pigman('pig', 1);
    const far = scene.pigman('far', 0, 5);
    bomb.components.complexprojectile!.Launch(new THREE.Vector3(), thrower);
    expect([bomb.persists, bomb.ispvp, bomb.hasTag('NOCLICK')]).toEqual([false, true, true]);

    const burst = recordedTick('bomb-thrown', 'bomb', 'Remove');
    scene.advance(burst + 5);
    expect(bomb.isRemoved).toBe(true);
    const lua = recordedEffects('bomb-thrown');
    for (const entity of ['pig', 'bag', 'other', 'far', 'thrower']) {
      expect(byEntity(scene.effects, entity), entity).toEqual(byEntity(lua, entity));
    }
    expect(scene.fx.map(({ tick }) => tick)).toEqual([burst]);
    expect(scene.fx[0].position.length()).toBeLessThan(dstUnitsToWorld(0.5));
    expect(pig.components.health.currenthealth).toBe(lastState('bomb-thrown', 'pig').health);
    expect(far.components.health.currenthealth).toBe(lastState('bomb-thrown', 'far').health);
    expect(other.components.health!.currenthealth).toBe(150);
    expect(pig.components.combat.target).toBe(thrower);
  } finally {
    scene.dispose();
  }
});

it('hurts the thrower within the blast, not the other player', () => {
  const scene = setup();
  try {
    const thrower = scene.player('thrower', -2);
    const bomb = scene.bomb(-2);
    scene.player('other', 2);
    bomb.components.complexprojectile!.Launch(new THREE.Vector3(), thrower);
    scene.advance(recordedTick('bomb-self', 'bomb', 'Remove') + 5);
    const lua = recordedEffects('bomb-self');
    for (const entity of ['thrower', 'other']) {
      expect(byEntity(scene.effects, entity), entity).toEqual(byEntity(lua, entity));
    }
    expect(thrower.components.health!.currenthealth).toBe(lastState('bomb-self', 'thrower').health);
  } finally {
    scene.dispose();
  }
});

it('multiplies the damage by the stack, and reaches only the target it is given', () => {
  const scene = setup();
  try {
    const pig = scene.pigman('pig', 2);
    const stack = scene.bomb();
    stack.components.stackable.SetStackSize(3);
    stack.ExplodeOnChew(stack);
    expect(scene.effects).toEqual(recordedEffects('bomb-stack'));
    expect(stack.isRemoved).toBe(true);

    // Lua 134: a worm's chew hurts the worm alone.
    const worm = scene.pigman('worm', -1);
    const chewed = scene.bomb();
    scene.effects.length = 0;
    chewed.ExplodeOnChew(chewed, worm);
    expect(byEntity(scene.effects, 'worm').map(([, , name]) => name)).toEqual(['attacked', 'knockback', 'explosion']);
    expect(byEntity(scene.effects, 'pig')).toEqual([]);
    expect(pig.components.health.currenthealth).toBe(lastState('bomb-stack', 'pig').health);
  } finally {
    scene.dispose();
  }
});

it('throws pigmen away from it, backwards or turned, with the recorded speeds', () => {
  const scene = setup();
  try {
    const pigmen = { facing: scene.pigman('facing', 2), turned: scene.pigman('turned', -1) };
    pigmen.facing.setRotation(180);
    pigmen.turned.setRotation(150);
    const bomb = scene.bomb();
    bomb.ExplodeOnChew(bomb);
    scene.advance(45);
    const { operations } = recorded('bomb-knockback');
    for (const entity of ['facing', 'turned'] as const) {
      const lua = operations.filter(op => op.entity === entity);
      const speeds = lua
        .filter(({ name }) => name === 'Physics:SetMotorVelOverride')
        .map(({ args }) => args![0] as number);
      const ts = scene.speeds.get(entity)!;
      expect(ts, entity).toHaveLength(speeds.length);
      ts.forEach((speed, i) => expect(speed, `${entity} ${i}`).toBeCloseTo(speeds[i], 6));
      const course = scene.states.filter(state => state.entity === entity).slice(0, 2);
      const luaCourse = lua.filter(({ kind }) => kind === 'state').slice(0, 2);
      expect(
        course.map(({ name }) => name),
        entity,
      ).toEqual(luaCourse.map(({ name }) => name));
      expect(course[0].tick).toBe(luaCourse[0].tick);
      // A state lasts a tick less here than in the Lua (tentacleReplay.test.ts).
      expect(Math.abs(course[1].tick - luaCourse[1].tick), entity).toBeLessThanOrEqual(1);
      const end = lastState('bomb-knockback', entity);
      expect(pigmen[entity].position.x / dstUnitsToWorld(1), entity).toBeCloseTo(end.x, 1);
    }
  } finally {
    scene.dispose();
  }
});
