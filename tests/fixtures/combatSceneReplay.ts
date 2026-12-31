import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { expect, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createSignal, scheduler, type WorldPhase, type WorldSeason } from '@dontstarve-web/signals';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { Combat } from '../../packages/componets/src/combat';
import { Freezable } from '../../packages/componets/src/freezable';
import { Health } from '../../packages/componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../packages/componets/src/physicsBinding';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { ItemWorldFixture } from './itemWorldFixture';
import { createPickupInventory } from './pickupFixture';
import { createInventoryStore } from './testInventory';
import { testPlayer } from './testPlayer';
import { bindTestWorld } from './worldContentFixture';
import { beefaloPrefabs } from '../../packages/prefab/src/beefalo';
import { bishopPrefabs } from '../../packages/prefab/src/bishop';
import { bunnymanPrefabs } from '../../packages/prefab/src/bunnyman';
import { addComponent } from '../../packages/prefab/src/components';
import { herdPrefabs } from '../../packages/prefab/src/herds';
import { houndPrefabs } from '../../packages/prefab/src/hound';
import { knightPrefabs } from '../../packages/prefab/src/knight';
import { mermPrefabs } from '../../packages/prefab/src/merm';
import { pigmanPrefabs } from '../../packages/prefab/src/pigman';
import type { ItemEntity } from '../../packages/inventory/src';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { rookPrefabs } from '../../packages/prefab/src/rook';
import { staffProjectilePrefabs } from '../../packages/prefab/src/staff_projectile';
import { Update } from '../../packages/prefab/src/update';

type Position = [number, number, number];
export interface Entity {
  id: string;
  prefab?: string;
  position?: Position;
  radius?: number;
  health: number;
  damage: number;
  components?: string[];
}
export interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: Record<string, unknown>;
}
export interface RecordedScene {
  name: string;
  entities: Entity[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { step: number; entities: { entity: string; health: number; x?: number; y?: number; z?: number }[] }[];
}
export type Fighter = PrefabInstance & { components: { combat: Combat; health: Health } };

export const recorded = async (profile: string, scene: string): Promise<RecordedScene> => {
  const file = new URL(`../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(({ name }) => name === scene)!;
};

/** What an entity was told: the tick, the event, and who struck it for how much, or whom it targets. */
export type Told = readonly [tick: number, event: string, by?: string, damage?: unknown];
export const EVENTS = [
  'attacked',
  'newcombattarget',
  'death',
  'loot_prefab_spawned',
  'freeze',
  'onignite',
  'onburnt',
  'onextinguish',
];
/** A piece of loot by its prefab: the recorded IDs are `<prefab>#<n>`. */
const loot = (value: unknown, id: (value: unknown) => string): string =>
  (value as PrefabInstance).prefab ?? id(value).split('#')[0];
/** Events whose data is the target. */
const TARGETED = ['newcombattarget', 'droppedtarget', 'giveuptarget', 'doattack'];
const summary = (
  tick: number,
  name: string,
  data: Record<string, unknown> = {},
  id: (value: unknown) => string,
): Told =>
  name === 'attacked'
    ? [tick, name, id(data.attacker), data.damage]
    : TARGETED.includes(name)
      ? [tick, name, id(data.target)]
      : name === 'onignite'
        ? [tick, name, id(data.source)]
        : name === 'loot_prefab_spawned'
          ? [tick, name, loot(data.loot, id)]
          : [tick, name];

export const luaTold = ({ operations }: RecordedScene, entity: string, events: readonly string[] = EVENTS): Told[] =>
  operations
    .filter(op => op.entity === entity && op.kind === 'event' && events.includes(op.name))
    .map(({ tick, name, data }) => summary(tick, name, data, value => (value as { entity: string }).entity));

/** Stubs what the scenes' worlds load with, for beforeEach. */
export function stubSceneAssets(): void {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
}

/** combat:SetRetargetFunction's period, of those that find the attacker before its blow: 3 for the clockworks. */
const RETARGET_PERIODS: Readonly<Record<string, number>> = { beefalo: 1 };
/** The tick at which `entity` found a target by itself, before anything was done to `subject`. */
function lookedAt(scene: RecordedScene, entity: string): number | undefined {
  const [first] = luaTold(scene, entity);
  const struck = luaTold(scene, 'subject').find(([, event]) => event === 'attacked' || event === 'onignite')?.[0];
  return first?.[1] === 'newcombattarget' && first[0] < (struck ?? Infinity) ? first[0] : undefined;
}

/** What the attacker may carry. */
const ITEMS = ['firestaff', 'torch'];
const DAY_SECONDS = 480;

/** propagator.lua OnUpdate: a player's fire burns with pvp_damagemod (0.5) of its heat each PROPAGATOR_DT (0.5 s). */
const BURN_OF_HEAT = 0.5 * 0.5;
/** What health:DoFireDamage was given for `entity`, each time. */
export const burns = ({ operations }: RecordedScene, entity: string) =>
  operations.filter(op => op.entity === entity && op.name === 'health:DoFireDamage').map(op => op.args![0] as number);

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what each entity was told. */
export function replay(
  scene: RecordedScene,
  {
    season = 'autumn',
    events = EVENTS,
    lootRoll = 0.5,
    seed,
    collide = true,
  }: { season?: WorldSeason; events?: readonly string[]; lootRoll?: number; seed?: number; collide?: boolean } = {},
) {
  const { entities, steps, states } = scene;
  const sources = bindTestWorld();
  sources.season.set({ season, progress: 0.5 });
  // A `seed` draws a fixed sequence instead, for creatures whose way must vary: one draw would panic along one line.
  let drawn = seed ?? 0;
  const roll = vi.spyOn(Math, 'random');
  const draw = () =>
    seed === undefined
      ? roll.mockReturnValue(0.5)
      : roll.mockImplementation(() => (drawn = (drawn * 48271) % 2147483647) / 2147483647);
  draw();
  const inventory = createPickupInventory();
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
  world.prefabs.register(pigmanPrefabs({ isInLight: () => true }));
  world.prefabs.register(bunnymanPrefabs({}));
  world.prefabs.register(houndPrefabs());
  world.prefabs.register(knightPrefabs());
  world.prefabs.register(rookPrefabs({ physics }));
  world.prefabs.register(bishopPrefabs());
  world.prefabs.register(staffProjectilePrefabs());
  world.prefabs.register(mermPrefabs({ groundCreep: undefined }));
  const beefaloWorld = {
    clock: createSignal<{ phase: WorldPhase }>({ phase: 'day' }),
    random: () => Math.random(),
    secondsUntilNextDay: (now: number) => DAY_SECONDS - (now % DAY_SECONDS),
    spawnPrize: vi.fn(),
    spawnPoop: vi.fn(),
  };
  world.prefabs.register(beefaloPrefabs(beefaloWorld));
  world.prefabs.register(herdPrefabs(beefaloWorld));

  let tick = 0;
  const insts = new Map<string, Fighter>();
  const told: Record<string, Told[]> = {};
  const id = (value: unknown) => [...insts].find(([, inst]) => inst === value)?.[0] ?? String(value);
  const item = entities.find(({ prefab }) => prefab !== undefined && ITEMS.includes(prefab))?.prefab ?? 'firestaff';
  const carried = createInventoryStore([{ slot_index: 0, id: item, num: 1 }]);
  for (const { id: name, prefab, position = [0, 0, 0], radius, health, damage, components } of entities) {
    if (prefab === item) {
      insts.set(name, carried.getEntity(inventorySlotAddress(0)) as unknown as Fighter);
      continue;
    }
    const at = new THREE.Vector3(...position.map(value => dstUnitsToWorld(value)));
    let inst: Fighter;
    if (prefab) {
      // Where its first look for a target falls in combat's period is drawn; the recorded one's is kept.
      const look = lookedAt(scene, name);
      if (look !== undefined) {
        const period = RETARGET_PERIODS[prefab] ?? 3;
        roll.mockReturnValue(((look - 0.5) / 30 / period) % 1);
      }
      inst = world.prefabs.spawn(prefab, at) as Fighter;
      draw();
      if (!collide) {
        // The recorder has no collisions; the ground alone holds them here.
        inst.physicsBody!.collisionFilterMask = GROUND_COLLISION_GROUP;
      }
      // MakeSmallPropagator and MakeLargePropagator draw the heat of its fire.
      const [burn] = burns(scene, name);
      if (burn) {
        inst.components.propagator!.heatoutput = burn / BURN_OF_HEAT;
      }
    } else {
      const player = testPlayer({ tags: ['character'], position: at, inventory: carried });
      player.physicsRadiusOverride = radius;
      addComponent(player, 'health', Health, health);
      addComponent(player, 'combat', Combat).SetDefaultDamage(damage);
      inst = player as unknown as Fighter;
      if (components?.includes('freezable')) {
        addComponent(inst, 'freezable', Freezable);
      }
    }
    insts.set(name, inst);
    told[name] = [];
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    // Told before its own listeners are, as the recording has it.
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
      if (events.includes(event)) {
        told[name].push(summary(tick, event, data as Record<string, unknown>, id));
      }
      PushEvent(event, data);
    }) as never);
  }
  // The recorded rolls of its chance loot.
  const { lootdropper } = insts.get('subject')!.components;
  if (lootdropper) {
    const DropLoot = lootdropper.DropLoot.bind(lootdropper);
    vi.spyOn(lootdropper, 'DropLoot').mockImplementation(position => {
      roll.mockReturnValue(lootRoll);
      const dropped = DropLoot(position);
      draw();
      return dropped;
    });
  }
  const DoFireDamage = vi.spyOn(insts.get('subject')!.components.health, 'DoFireDamage');
  /** Transform:SetPosition in DST units; a body goes along with it. */
  const move = (name: string, x: number, y: number, z: number) => {
    const inst = insts.get(name)!;
    inst.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
    if (inst.physicsBody) {
      inst.physics.Teleport();
    }
  };
  const run: Record<string, (value: never) => void> = {
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
        Update(1 / 30);
        physics.step(1 / 30);
      }
    },
    moveTo: ([name, x, y, z]: [string, number, number, number]) => move(name, x, y, z),
    equip: ([item]: [string, string]) =>
      void expect(carried.EquipFromInventory(insts.get(item) as unknown as ItemEntity)).toBe(true),
    attack: ([from, to]: [string, string]) => void insts.get(from)!.components.combat.DoAttack(insts.get(to)),
    health: ([name, value]: [string, number]) => insts.get(name)!.components.health.SetVal(value),
    hit: ([name, by, damage]: [string, string, number]) =>
      void insts.get(name)!.components.combat.GetAttacked(insts.get(by), damage),
  };
  for (const [index, step] of steps.entries()) {
    // A scene that records positions has each step begin where its creatures had wandered to.
    for (const { entity, x, y, z } of states.find(state => state.step === index)?.entities ?? []) {
      if (x !== undefined) {
        move(entity, x, y!, z!);
      }
    }
    const [[kind, value]] = Object.entries(step);
    run[kind](value as never);
  }
  // The recorded one is gone on the last tick; the states here differ from the Lua's by up to one.
  run.advance(2 as never);
  const valid = insts.get('subject')!.isValid();
  const health = insts.get('subject')!.components.health.currenthealth;
  const burnt = DoFireDamage.mock.calls.map(([amount]) => amount);
  world.dispose();
  carried.dispose();
  inventory.dispose();
  sources.unbind();
  return { told, valid, health, burnt };
}
