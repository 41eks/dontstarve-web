import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { expect, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createSignal, scheduler, type WorldPhase, type WorldSeason } from '@dontstarve-web/signals';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { Age } from '../../packages/componets/src/age';
import { Combat } from '../../packages/componets/src/combat';
import { Commander } from '../../packages/componets/src/commander';
import { Freezable } from '../../packages/componets/src/freezable';
import { Health } from '../../packages/componets/src/health';
import { Leader } from '../../packages/componets/src/leader';
import { GROUND_COLLISION_GROUP } from '../../packages/componets/src/physicsBinding';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { trackInWorld } from './entsFixture';
import { ItemWorldFixture } from './itemWorldFixture';
import { createPickupInventory } from './pickupFixture';
import { createInventoryStore } from './testInventory';
import { testPlayer } from './testPlayer';
import { bindTestWorld } from './worldContentFixture';
import { beefaloPrefabs } from '../../packages/prefab/src/beefalo';
import { bishopPrefabs } from '../../packages/prefab/src/bishop';
import { bunnymanPrefabs } from '../../packages/prefab/src/bunnyman';
import { addComponent } from '../../packages/prefab/src/components';
import { deerPrefabs } from '../../packages/prefab/src/deer';
import { deerFxPrefabs } from '../../packages/prefab/src/deer_fx';
import { evergreenPrefabs } from '../../packages/prefab/src/evergreens';
import { herdPrefabs } from '../../packages/prefab/src/herds';
import { houndPrefabs } from '../../packages/prefab/src/hound';
import { knightPrefabs } from '../../packages/prefab/src/knight';
import { lightningGoatPrefabs } from '../../packages/prefab/src/lightninggoat';
import { mermPrefabs } from '../../packages/prefab/src/merm';
import { moonspiderSpikePrefabs } from '../../packages/prefab/src/moonspider_spike';
import { pigmanPrefabs } from '../../packages/prefab/src/pigman';
import type { ItemEntity } from '../../packages/inventory/src';
import { createEmptyEntity, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { punchingBagPrefabs } from '../../packages/prefab/src/punchingbag';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { fruitDragonPrefabs } from '../../packages/prefab/src/fruitdragon';
import { glommerPrefabs } from '../../packages/prefab/src/glommer';
import { mandrakeActivePrefabs } from '../../packages/prefab/src/mandrake_active';
import { monkeyPrefabs } from '../../packages/prefab/src/monkey';
import { beehivePrefabs } from '../../packages/prefab/src/beehive';
import { wasphivePrefabs } from '../../packages/prefab/src/wasphive';
import { spiderdenPrefabs } from '../../packages/prefab/src/spiderden';
import { wargPrefabs } from '../../packages/prefab/src/warg';
import { wargletPrefabs } from '../../packages/prefab/src/warglet';
import { tentaclePrefabs } from '../../packages/prefab/src/tentacle';
import { friendlyFruitFlyPrefabs } from '../../packages/prefab/src/friendlyfruitfly';
import { lordFruitFlyPrefabs } from '../../packages/prefab/src/lordfruitfly';
import { beeQueenPrefabs } from '../../packages/prefab/src/beequeen';
import { wormPrefabs } from '../../packages/prefab/src/worm';
import { chesterPrefabs } from '../../packages/prefab/src/chester';
import { hutchPrefabs } from '../../packages/prefab/src/hutch';
import { lunarThrallPlantPrefabs } from '../../packages/prefab/src/lunarthrall_plant';
import {
  LUNARTHRALL_PLANT_VINE_END_ID,
  lunarThrallVinePrefabs,
} from '../../packages/prefab/src/lunarthrall_plant_vine';
import { shadowCreaturePrefabs } from '../../packages/prefab/src/shadowcreature';
import { nightmareCreaturePrefabs } from '../../packages/prefab/src/nightmarecreature';
import { ruinsNightmareHornAttackPrefabs } from '../../packages/prefab/src/ruinsnightmare_horn_attack';
import { shadowLeechPrefabs } from '../../packages/prefab/src/shadow_leech';
import { shadowThrallHandsPrefabs } from '../../packages/prefab/src/shadowthrall_hands';
import { shadowThrallHornsPrefabs } from '../../packages/prefab/src/shadowthrall_horns';
import { tentaclePillarPrefabs } from '../../packages/prefab/src/tentacle_pillar';
import { shadowtentaclePrefabs } from '../../packages/prefab/src/shadowtentacle';
import { dragonflyPrefabs } from '../../packages/prefab/src/dragonfly';
import { lavaePrefabs } from '../../packages/prefab/src/lavae';
import { leifPrefabs } from '../../packages/prefab/src/leif';
import { slurtlePrefabs } from '../../packages/prefab/src/slurtle';
import { houndmoundPrefabs } from '../../packages/prefab/src/houndmound';
import { slurtleholePrefabs } from '../../packages/prefab/src/slurtlehole';
import { grassGekkoPrefabs } from '../../packages/prefab/src/grassgekko';
import { rockyPrefabs } from '../../packages/prefab/src/rocky';
import { rookPrefabs } from '../../packages/prefab/src/rook';
import { SpawnPrefab } from '../../packages/prefab/src/SpawnPrefab';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { staffProjectilePrefabs } from '../../packages/prefab/src/staff_projectile';
import { Update } from '../../packages/prefab/src/update';
import { worldFxPrefabs } from '../../packages/prefab/src/world_fx';

type Position = [number, number, number];
export interface Entity {
  id: string;
  prefab?: string;
  position?: Position;
  health: number;
  damage: number;
  radius?: number;
  components?: string[];
  tags?: string[];
  player?: boolean;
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
  states: {
    tick: number;
    step: number;
    entities: { entity: string; valid?: boolean; health: number; x?: number; y?: number; z?: number }[];
  }[];
}
export type Fighter = PrefabInstance & { components: { combat: Combat; health: Health } };

type Keeper = Fighter & { components: { commander?: Commander } };

export const recorded = async (profile: string, scene: string): Promise<RecordedScene> => {
  const file = new URL(`../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(({ name }) => name === scene)!;
};

/** What an entity was told: the tick, the event, and who struck it for how much, or whom it targets. */
export type Told = readonly [tick: number, event: string, by?: string, damage?: unknown];
export const EVENTS = [
  'attacked',
  'makefriend',
  'startfollowing',
  'stopfollowing',
  'worked',
  'workfinished',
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
        : name === 'startfollowing' || name === 'stopfollowing'
          ? [tick, name, id(data.leader)]
          : name === 'worked' || name === 'workfinished'
            ? [tick, name, id(data.worker)]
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

/** What the attacker may carry. */
const ITEMS = ['firestaff', 'torch', 'nightstick', 'raincoat'];
/** raincoat.lua is not ported: who wears one wears the other ported item that insulates from electricity. */
const STANDS_FOR: Record<string, string> = { raincoat: 'eyebrellahat' };
/** worldstate.lua's phases of a day, in order. */
const PHASES: readonly WorldPhase[] = ['day', 'dusk', 'night'];
const DAY_SECONDS = 480;

export interface ReplayOptions {
  season?: WorldSeason;
  /** The events `told` keeps. */
  events?: readonly string[];
  /** What each roll of the subject's chance loot gives. */
  lootRoll?: number;
  /** Draws a fixed sequence rather than one number, for creatures whose way must vary: one draw panics along one line. */
  seed?: number;
  /** Off, creatures pass through each other, as in the recorder. */
  collide?: boolean;
  /** Keeps each creature where the scene last put it: for what is done to a place, which a drawn wander would leave. */
  hold?: boolean;
  /** Called after each step of the scene. */
  onStep?: (index: number, insts: ReadonlyMap<string, Fighter>) => void;
}

/** combat:SetRetargetFunction(period, ...) of those that find the attacker before its blow: 3 for the clockworks. */
const RETARGET_PERIODS: Record<string, number> = {
  spider_water: 2,
  beefalo: 1,
  lightninggoat: 1,
  lunarthrall_plant: 1,
};
const CLOCKWORK_RETARGET_PERIOD = 3;
/** These look for the players by themselves, and tell their own kind of none. */
const LONE_LOOKERS = ['dragonfly', 'beequeen', 'shadowthrall_hands', 'shadowthrall_horns', 'lunarthrall_plant'];
/**
 * The tick at which `entity` found a target by itself, before anything was done to `subject`, be it on the same tick;
 * of the lone lookers, whenever it was.
 */
function lookedAt({ operations }: RecordedScene, entity: string, prefab: string): number | undefined {
  const isAlone = LONE_LOOKERS.includes(prefab);
  const events = operations.filter(({ kind, name }) => kind === 'event' && EVENTS.includes(name));
  const struck = events.findIndex(op => op.entity === 'subject' && (op.name === 'attacked' || op.name === 'onignite'));
  const first = events.findIndex(op => op.entity === entity);
  return first >= 0 && (struck < 0 || first < struck || isAlone) && events[first].name === 'newcombattarget'
    ? events[first].tick
    : undefined;
}

/** propagator.lua OnUpdate: a fire burns with its heat each PROPAGATOR_DT (0.5 s), a player's with pvp_damagemod (0.5) of it. */
const PROPAGATOR_DT = 0.5;
const PVP_DAMAGEMOD = 0.5;
/** What a deer_fire_circle burns those in it with: the bare propagator's heatoutput. */
const CIRCLE_BURN = 5 * PROPAGATOR_DT;
/** What health:DoFireDamage was given for `entity`, each time. */
export const burns = ({ operations }: RecordedScene, entity: string) =>
  operations.filter(op => op.entity === entity && op.name === 'health:DoFireDamage').map(op => op.args![0] as number);

/** The heat of `entity`'s own fire in the recording, undefined if it did not burn. */
function recordedHeat(scene: RecordedScene, entity: string): number | undefined {
  const lit = luaTold(scene, entity, ['onignite'])[0]?.[2];
  const byCircle = scene.entities.find(({ id }) => id === lit)?.prefab === 'deer_fire_circle';
  const own = burns(scene, entity).find(burn => !byCircle || burn !== CIRCLE_BURN);
  return own && own / PROPAGATOR_DT / (byCircle ? 1 : PVP_DAMAGEMOD);
}

/** What Math.random gives once all are spawned, 0.5 unless named here: at 0.1 one of the moon spider's spikes comes up under its target,
 * and the vine of a lunar thrall plant next to it. */
const DRAWS: Record<string, number> = { spider_moon: 0.1, lunarthrall_plant: 0.1 };

/** The states the recorded entity's graph entered. */
export const luaStates = ({ operations }: RecordedScene, entity: string): (readonly [tick: number, state: string])[] =>
  operations.filter(op => op.entity === entity && op.kind === 'state').map(({ tick, name }) => [tick, name] as const);

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what each entity was told. */
export async function replay(
  scene: RecordedScene,
  { season = 'autumn', events = EVENTS, lootRoll, seed, collide = true, hold = false, onStep }: ReplayOptions = {},
) {
  const { entities, steps, states } = scene;
  const sources = bindTestWorld();
  sources.season.set({ season, progress: 0.5 });
  let drawn = seed ?? 0;
  const roll = vi.spyOn(Math, 'random');
  const draw = (value: number) =>
    seed === undefined
      ? roll.mockReturnValue(value)
      : roll.mockImplementation(() => (drawn = (drawn * 48271) % 2147483647) / 2147483647);
  draw(0.5);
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
  world.prefabs.register(lightningGoatPrefabs());
  world.prefabs.register(moonspiderSpikePrefabs());
  world.prefabs.register(rockyPrefabs());
  world.prefabs.register(worldFxPrefabs());
  world.prefabs.register(glommerPrefabs());
  world.prefabs.register(mandrakeActivePrefabs());
  world.prefabs.register(monkeyPrefabs({ FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }) }));
  world.prefabs.register(slurtlePrefabs());
  world.prefabs.register(beehivePrefabs());
  world.prefabs.register(wasphivePrefabs());
  world.prefabs.register(spiderdenPrefabs({}));
  world.prefabs.register(wargPrefabs());
  world.prefabs.register(wargletPrefabs());
  world.prefabs.register(tentaclePrefabs());
  world.prefabs.register(friendlyFruitFlyPrefabs());
  world.prefabs.register(lordFruitFlyPrefabs());
  world.prefabs.register(beeQueenPrefabs({ physics }));
  world.prefabs.register(wormPrefabs());
  const companionWorld = { isInLight: () => true, inventory, mountFx: () => {} } as never;
  world.prefabs.register(chesterPrefabs(companionWorld));
  world.prefabs.register(hutchPrefabs(companionWorld));
  world.prefabs.register(lunarThrallPlantPrefabs({ physics }));
  world.prefabs.register(lunarThrallVinePrefabs({ physics }));
  world.prefabs.register(shadowCreaturePrefabs({}));
  world.prefabs.register(nightmareCreaturePrefabs());
  world.prefabs.register(ruinsNightmareHornAttackPrefabs());
  world.prefabs.register(shadowLeechPrefabs());
  world.prefabs.register(shadowThrallHandsPrefabs());
  world.prefabs.register(shadowThrallHornsPrefabs({}));
  world.prefabs.register(tentaclePillarPrefabs());
  world.prefabs.register(shadowtentaclePrefabs());
  world.prefabs.register(dragonflyPrefabs({ physics, isSurroundedByWater: () => false }));
  world.prefabs.register(lavaePrefabs());
  world.prefabs.register(leifPrefabs());
  world.prefabs.register(slurtleholePrefabs({}));
  world.prefabs.register(houndmoundPrefabs());
  world.prefabs.register(grassGekkoPrefabs({}));
  world.prefabs.register(fruitDragonPrefabs({}));
  world.prefabs.register(punchingBagPrefabs({} as never));
  world.prefabs.register(deerFxPrefabs());
  world.prefabs.register(deerPrefabs({ physics }));
  world.prefabs.register(evergreenPrefabs({ camera: new THREE.PerspectiveCamera() }));

  let tick = 0;
  const insts = new Map<string, Fighter>();
  const told: Record<string, Told[]> = {};
  const id = (value: unknown) => [...insts].find(([, inst]) => inst === value)?.[0] ?? String(value);
  const item = entities.find(({ prefab }) => prefab !== undefined && ITEMS.includes(prefab))?.prefab ?? 'firestaff';
  const carried = createInventoryStore([{ slot_index: 0, id: STANDS_FOR[item] ?? item, num: 1 }]);
  const stores = [carried];
  /** Who equips the item, or the first that could; any other player has pockets of its own. */
  const carrier =
    (steps.find(step => 'equip' in step)?.equip as [item: string, by: string] | undefined)?.[1] ??
    entities.find(({ id, player }) => player && id !== 'leader')?.id;
  const storeOf = (name: string) => {
    if (name === 'leader') {
      return inventory;
    }
    if (name === carrier) {
      return carried;
    }
    const store = createInventoryStore([]);
    stores.push(store);
    return store;
  };
  /** Notes what `inst` is told from here on. */
  const watch = (name: string, inst: Fighter) => {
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
  };
  for (const {
    id: name,
    prefab,
    position = [0, 0, 0],
    health,
    damage,
    radius,
    components,
    tags,
    player: isPlayer,
  } of entities) {
    if (prefab === item) {
      insts.set(name, carried.getEntity(inventorySlotAddress(0)) as unknown as Fighter);
      continue;
    }
    const at = new THREE.Vector3(...position.map(value => dstUnitsToWorld(value)));
    let inst: Fighter;
    if (name === 'gift') {
      const gift = SpawnPrefab(prefab!) as ItemEntity;
      inventory.GiveItem(gift);
      inst = gift as unknown as Fighter;
    } else if (prefab) {
      // Where its first look for a target falls in combat's period is drawn; the recorded one's is kept.
      const look = lookedAt(scene, name, prefab);
      if (look !== undefined) {
        const seconds = (look - 0.5) / 30;
        roll.mockReturnValue(
          ['tentacle', 'worm'].includes(prefab)
            ? // Its period is drawn as well, 1.5 + r, and its first look is that times r.
              Math.sqrt(0.75 ** 2 + seconds) - 0.75
            : (seconds / (RETARGET_PERIODS[prefab] ?? CLOCKWORK_RETARGET_PERIOD)) % 1,
        );
      }
      inst = world.prefabs.spawn(prefab, at) as Fighter;
      draw(0.5);
      if (!collide) {
        // The ground alone holds them.
        inst.physicsBody!.collisionFilterMask = GROUND_COLLISION_GROUP;
      }
      // MakeSmallPropagator and MakeLargePropagator draw the heat of its fire.
      const heat = recordedHeat(scene, name);
      if (heat) {
        inst.components.propagator!.heatoutput = heat;
      }
    } else {
      const player = isPlayer
        ? testPlayer({ tags, position: at, inventory: storeOf(name) })
        : trackInWorld(createEmptyEntity(name).instance);
      player.setPosition(at.x, at.y, at.z);
      tags?.forEach(tag => player.addTag(tag));
      if (isPlayer) {
        addComponent(player as PrefabInstance, 'age', Age);
      }
      addComponent(player, 'health', Health, health);
      addComponent(player, 'combat', Combat).SetDefaultDamage(damage);
      inst = player as unknown as Fighter;
      inst.physicsRadiusOverride = radius;
      if (components?.includes('freezable')) {
        addComponent(inst, 'freezable', Freezable);
      }
      if (components?.includes('leader')) {
        addComponent(inst, 'leader', Leader);
      }
      if (components?.includes('commander')) {
        // entitytracker holds what has a GUID.
        inst.entityId ??= name;
        addComponent(inst as Keeper, 'commander', Commander);
      }
    }
    watch(name, inst);
  }
  // What a plant sends out is named as the recorder names it.
  let sent = 0;
  const spawn = world.prefabs.spawn.bind(world.prefabs);
  vi.spyOn(world.prefabs, 'spawn').mockImplementation((prefab, ...rest) => {
    const inst = spawn(prefab, ...rest);
    if (prefab === LUNARTHRALL_PLANT_VINE_END_ID) {
      sent += 1;
      watch(`${prefab}#${sent}`, inst as Fighter);
    }
    return inst;
  });
  /** The states each creature's graph enters, and what is spawned, by the tick it is first there. */
  const entered: Record<string, (readonly [tick: number, state: string])[]> = {};
  for (const [name, { sg }] of insts) {
    if (sg) {
      const states: (typeof entered)[string] = (entered[name] = []);
      const graph = sg as unknown as { enterState(state: string, params: unknown): void };
      const enterState = graph.enterState.bind(graph);
      graph.enterState = (state, params) => {
        states.push([tick, state]);
        enterState(state, params);
      };
    }
  }
  const spawned: (readonly [tick: number, prefab: string])[] = [];
  const present = () => TheSim.FindEntities(0, 0, 0, dstUnitsToWorld(1000));
  const known = new Set(present());
  /** The one the scene is about: `subject`, or its first entity. */
  const subject = entities.find(({ id }) => id === 'subject') ?? entities[0];
  const steady = DRAWS[subject.prefab!] ?? 0.5;
  draw(steady);
  const { lootdropper } = insts.get(subject.id)!.components;
  if (lootdropper && lootRoll !== undefined) {
    const DropLoot = lootdropper.DropLoot.bind(lootdropper);
    vi.spyOn(lootdropper, 'DropLoot').mockImplementation(position => {
      roll.mockReturnValue(lootRoll);
      const dropped = DropLoot(position);
      draw(steady);
      return dropped;
    });
  }
  /** Where the scene last put each creature. */
  const places = new Map(
    entities.filter(({ prefab }) => prefab !== undefined).map(({ id, position = [0, 0, 0] }) => [id, position]),
  );
  /** Transform:SetPosition in DST units; a body goes along with it. */
  const move = (name: string, ...to: [number, number, number]) => {
    const inst = insts.get(name)!;
    places.set(name, to);
    const [x, y, z] = to.map(value => dstUnitsToWorld(value));
    inst.setPosition(x, y, z);
    if (inst.physicsBody) {
      inst.physics.Teleport();
    }
  };
  const DoFireDamage = vi.spyOn(insts.get(subject.id)!.components.health, 'DoFireDamage');
  let phase = 0;
  const saves: EntityPersistData[] = [];
  const run: Record<string, (value: never) => void | Promise<void>> = {
    async advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
        Update(1 / 30);
        physics.step(1 / 30);
        if (hold) {
          for (const [name, place] of places) {
            if (insts.get(name)!.isValid()) {
              move(name, ...place);
            }
          }
        }
        for (const inst of present()) {
          if (!known.has(inst)) {
            known.add(inst);
            spawned.push([tick, inst.prefab]);
          }
        }
        // The effects that take a change of physics to its body run in a microtask, as between two frames.
        await Promise.resolve();
      }
    },
    equip: ([item]: [string, string]) =>
      void expect(carried.EquipFromInventory(insts.get(item) as unknown as ItemEntity)).toBe(true),
    attack: ([from, to]: [string, string]) => void insts.get(from)!.components.combat.DoAttack(insts.get(to)),
    ignite: ([name, source]: [string, string]) =>
      insts.get(name)!.components.burnable!.Ignite(undefined, insts.get(source)),
    health: ([name, value]: [string, number]) => insts.get(name)!.components.health.SetVal(value),
    hit: ([name, by, damage]: [string, string, number]) =>
      void insts.get(name)!.components.combat.GetAttacked(insts.get(by), damage),
    give: ([item, taker, giver]: [string, string, string]) =>
      void expect(
        insts.get(taker)!.components.trader!.AcceptGift(insts.get(giver) as never, insts.get(item) as never),
      ).toBe(true),
    target: ([name, target]: [string, string]) => insts.get(name)!.components.combat.SetTarget(insts.get(target)),
    enlist: ([keeper, soldier]: [string, string]) =>
      (insts.get(keeper) as Keeper).components.commander!.AddSoldier(insts.get(soldier)!),
    push: ([name, event]: [string, string]) => insts.get(name)!.PushEvent(event as 'deercast', undefined),
    nextPhase: () => {
      phase += 1;
      sources.cycle.set(PHASES[phase % PHASES.length]);
      sources.cycles.set(Math.floor(phase / PHASES.length));
    },
    save: (name: string) => {
      const data: EntityPersistData = {};
      insts.get(name)!.OnSave?.(insts.get(name) as never, data);
      saves.push(data);
    },
    remove: (name: string) => insts.get(name)!.remove(),
    moveTo: ([name, ...to]: [string, number, number, number]) => move(name, ...to),
    call: ([name, fn, ...args]: [string, string, ...unknown[]]) =>
      void (insts.get(name) as unknown as Record<string, (...args: unknown[]) => void>)[fn](...args),
    stateTags: ([name, ...tags]: string[]) => {
      const sg = {
        hasStateTag: (tag: string) => tags.includes(tag),
        hasAnyStateTag: (...any: string[]) => any.some(sg.hasStateTag),
      };
      (insts.get(name) as unknown as { sg?: typeof sg }).sg = tags.length > 0 ? sg : undefined;
    },
  };
  for (const [index, step] of steps.entries()) {
    // A scene that records positions has each step begin where its creatures had wandered to.
    for (const { entity, x, y, z } of states.find(state => state.step === index)?.entities ?? []) {
      if (x !== undefined) {
        move(entity, x, y!, z!);
      }
    }
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
    onStep?.(index, insts);
  }
  // The recorded one is gone on the last tick; the states here differ from the Lua's by up to one.
  await run.advance(2 as never);
  const valid = insts.get(subject.id)!.isValid();
  /** Where each still is, in DST units. */
  const at = Object.fromEntries(
    [...insts].map(([name, inst]) => [name, inst.getPosition().clone().divideScalar(dstUnitsToWorld(1))]),
  );
  const health = insts.get(subject.id)!.components.health.currenthealth;
  const { x } = insts.get(subject.id)!.getPosition();
  const burnt = DoFireDamage.mock.calls.map(([amount]) => amount);
  world.dispose();
  stores.forEach(store => store.dispose());
  inventory.dispose();
  sources.unbind();
  return { told, entered, spawned, at, valid, health, burnt, x, saves };
}
