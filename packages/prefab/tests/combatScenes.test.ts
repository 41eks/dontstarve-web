import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { Combat } from '../../componets/src/combat';
import { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { bunnymanPrefabs } from '../src/bunnyman';
import { addComponent } from '../src/components';
import { houndPrefabs } from '../src/hound';
import { mermPrefabs } from '../src/merm';
import { pigmanPrefabs } from '../src/pigman';
import type { PrefabInstance } from '../src/prefabInstance';
import { Update } from '../src/update';

type Position = [number, number, number];
interface Entity {
  id: string;
  prefab?: string;
  position: Position;
  health: number;
  damage: number;
  components?: string[];
}
interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  data?: Record<string, unknown>;
}
interface RecordedScene {
  name: string;
  entities: Entity[];
  steps: Record<string, unknown>[];
  operations: Operation[];
}
type Fighter = PrefabInstance & { components: { combat: Combat; health: Health } };

const recorded = async (profile: string): Promise<RecordedScene> => {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(({ name }) => name === 'standard-combat')!;
};

/** What an entity was told: the tick, the event, and who struck it for how much, or whom it targets. */
type Told = readonly [tick: number, event: string, by?: string, damage?: unknown];
const EVENTS = ['attacked', 'newcombattarget', 'death', 'loot_prefab_spawned', 'freeze'];
const summary = (
  tick: number,
  name: string,
  data: Record<string, unknown> = {},
  id: (value: unknown) => string,
): Told =>
  name === 'attacked'
    ? [tick, name, id(data.attacker), data.damage]
    : name === 'newcombattarget'
      ? [tick, name, id(data.target)]
      : [tick, name];

const luaTold = ({ operations }: RecordedScene, entity: string): Told[] =>
  operations
    .filter(op => op.entity === entity && op.kind === 'event' && EVENTS.includes(op.name))
    .map(({ tick, name, data }) => summary(tick, name, data, value => (value as { entity: string }).entity));

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what each entity was told. */
function replay({ entities, steps }: RecordedScene) {
  const sources = bindTestWorld();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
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
  world.prefabs.register(mermPrefabs({ groundCreep: undefined }));

  let tick = 0;
  const insts = new Map<string, Fighter>();
  const told: Record<string, Told[]> = {};
  const id = (value: unknown) => [...insts].find(([, inst]) => inst === value)?.[0] ?? String(value);
  for (const { id: name, prefab, position, health, damage, components } of entities) {
    const at = new THREE.Vector3(...position.map(value => dstUnitsToWorld(value)));
    let inst: Fighter;
    if (prefab) {
      inst = world.prefabs.spawn(prefab, at) as Fighter;
    } else {
      const player = testPlayer({ tags: ['character'], position: at });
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
      if (EVENTS.includes(event)) {
        told[name].push(summary(tick, event, data as Record<string, unknown>, id));
      }
      PushEvent(event, data);
    }) as never);
  }
  const run: Record<string, (value: never) => void> = {
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
        Update(1 / 30);
        physics.step(1 / 30);
      }
    },
    attack: ([from, to]: [string, string]) => void insts.get(from)!.components.combat.DoAttack(insts.get(to)),
    health: ([name, value]: [string, number]) => insts.get(name)!.components.health.SetVal(value),
    hit: ([name, by, damage]: [string, string, number]) =>
      void insts.get(name)!.components.combat.GetAttacked(insts.get(by), damage),
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    run[kind](value as never);
  }
  // The recorded one is gone on the last tick; the states here differ from the Lua's by up to one.
  run.advance(2 as never);
  const valid = insts.get('subject')!.isValid();
  world.dispose();
  inventory.dispose();
  sources.unbind();
  return { told, valid };
}

/** `told` without the targets it had before: a hound lets go of its own by chance after a bite (SGhound.lua 244). */
const firstTargets = (told: Told[]) =>
  told.filter(
    ([, event, target], i) =>
      event !== 'newcombattarget' ||
      told.findIndex(([, other, by]) => other === 'newcombattarget' && by === target) === i,
  );

/** How hard each entity struck the attacker. The ticks of the blows draw on random cooldowns. */
const blows = (told: Told[]) =>
  new Map(told.filter(([, event]) => event === 'attacked').map(([, , by, damage]) => [by, damage] as const));

/** standard-combat of tools/profile/standard-scenes.mjs, on each ported prefab that has recorded it. */
it.each(['pigman', 'bunnyman', 'spider', 'hound', 'spider_warrior', 'firehound', 'icehound', 'merm'])(
  'a struck %s fights and dies as the recorded one',
  async prefab => {
    const scene = await recorded(prefab);
    const { told, valid } = replay(scene);
    for (const entity of ['subject', 'near', 'far']) {
      expect(firstTargets(told[entity]), entity).toEqual(firstTargets(luaTold(scene, entity)));
    }
    // `near` came to its aid: the recorded spider warrior's is still about to strike at the end.
    const ts = blows(told.attacker);
    expect(ts.has('near')).toBe(true);
    for (const [by, damage] of blows(luaTold(scene, 'attacker'))) {
      expect(ts.get(by) ?? damage, by).toBe(damage);
    }
    // What the death does to the attacker: an icehound's freezes it.
    const frozen = (events: Told[]) => events.filter(([, event]) => event === 'freeze');
    expect(frozen(told.attacker)).toEqual(frozen(luaTold(scene, 'attacker')));
    expect(valid).toBe(false);
  },
);
