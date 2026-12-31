import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { inventorySlotAddress } from '../../inventory/src';
import { Combat } from '../../componets/src/combat';
import { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { Leader } from '../../componets/src/leader';
import { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { trackInWorld } from '../../../tests/fixtures/entsFixture';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { bishopPrefabs } from '../src/bishop';
import { bunnymanPrefabs } from '../src/bunnyman';
import { addComponent } from '../src/components';
import { evergreenPrefabs } from '../src/evergreens';
import { houndPrefabs } from '../src/hound';
import { knightPrefabs } from '../src/knight';
import { mermPrefabs } from '../src/merm';
import { moonspiderSpikePrefabs } from '../src/moonspider_spike';
import { pigmanPrefabs } from '../src/pigman';
import type { ItemEntity } from '../../inventory/src';
import { createEmptyEntity, type PrefabInstance } from '../src/prefabInstance';
import { rockyPrefabs } from '../src/rocky';
import { rookPrefabs } from '../src/rook';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { staffProjectilePrefabs } from '../src/staff_projectile';
import { Update } from '../src/update';
import { worldFxPrefabs } from '../src/world_fx';

type Position = [number, number, number];
interface Entity {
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
interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: Record<string, unknown>;
}
interface RecordedScene {
  name: string;
  entities: Entity[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { tick: number; entities: { entity: string; health: number }[] }[];
}
type Fighter = PrefabInstance & { components: { combat: Combat; health: Health } };

const recorded = async (profile: string, scene: string): Promise<RecordedScene> => {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(({ name }) => name === scene)!;
};

/** What an entity was told: the tick, the event, and who struck it for how much, or whom it targets. */
type Told = readonly [tick: number, event: string, by?: string, damage?: unknown];
const EVENTS = [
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
      : name === 'onignite'
        ? [tick, name, id(data.source)]
        : name === 'startfollowing' || name === 'stopfollowing'
          ? [tick, name, id(data.leader)]
          : name === 'worked' || name === 'workfinished'
            ? [tick, name, id(data.worker)]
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

/** combat:SetRetargetFunction(period, ...) of those that find the attacker before its blow: 3 for the clockworks. */
const RETARGET_PERIODS: Record<string, number> = { spider_water: 2 };
const CLOCKWORK_RETARGET_PERIOD = 3;
/** The tick at which `entity` found a target by itself, before anything was done to `subject`, be it on the same tick. */
function lookedAt({ operations }: RecordedScene, entity: string): number | undefined {
  const events = operations.filter(({ kind, name }) => kind === 'event' && EVENTS.includes(name));
  const struck = events.findIndex(op => op.entity === 'subject' && (op.name === 'attacked' || op.name === 'onignite'));
  const first = events.findIndex(op => op.entity === entity);
  return first >= 0 && first < struck && events[first].name === 'newcombattarget' ? events[first].tick : undefined;
}

/** propagator.lua OnUpdate: a player's fire burns with pvp_damagemod (0.5) of its heat each PROPAGATOR_DT (0.5 s). */
const BURN_OF_HEAT = 0.5 * 0.5;
/** What health:DoFireDamage was given for `entity`, each time. */
const burns = ({ operations }: RecordedScene, entity: string) =>
  operations.filter(op => op.entity === entity && op.name === 'health:DoFireDamage').map(op => op.args![0] as number);

/** What Math.random gives once all are spawned, 0.5 unless named here: at 0.1 one of the moon spider's spikes comes up under its target. */
const DRAWS: Record<string, number> = { spider_moon: 0.1 };

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what each entity was told. */
async function replay(scene: RecordedScene) {
  const { entities, steps } = scene;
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
  world.prefabs.register(knightPrefabs());
  world.prefabs.register(rookPrefabs({ physics }));
  world.prefabs.register(bishopPrefabs());
  world.prefabs.register(staffProjectilePrefabs());
  world.prefabs.register(mermPrefabs({ groundCreep: undefined }));
  world.prefabs.register(moonspiderSpikePrefabs());
  world.prefabs.register(rockyPrefabs());
  world.prefabs.register(worldFxPrefabs());
  world.prefabs.register(evergreenPrefabs({ camera: new THREE.PerspectiveCamera() }));

  let tick = 0;
  const insts = new Map<string, Fighter>();
  const told: Record<string, Told[]> = {};
  const id = (value: unknown) => [...insts].find(([, inst]) => inst === value)?.[0] ?? String(value);
  const carried = createInventoryStore([{ slot_index: 0, id: 'firestaff', num: 1 }]);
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
    if (prefab === 'firestaff') {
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
      const look = lookedAt(scene, name);
      if (look !== undefined) {
        vi.mocked(Math.random).mockReturnValue(
          (look - 0.5) / 30 / (RETARGET_PERIODS[prefab] ?? CLOCKWORK_RETARGET_PERIOD),
        );
      }
      inst = world.prefabs.spawn(prefab, at) as Fighter;
      vi.mocked(Math.random).mockReturnValue(0.5);
      // MakeSmallPropagator and MakeLargePropagator draw the heat of its fire.
      const [burn] = burns(scene, name);
      if (burn) {
        inst.components.propagator!.heatoutput = burn / BURN_OF_HEAT;
      }
    } else {
      const player = isPlayer
        ? testPlayer({ tags, position: at, inventory: name === 'leader' ? inventory : carried })
        : trackInWorld(createEmptyEntity(name).instance);
      player.setPosition(at.x, at.y, at.z);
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
  vi.mocked(Math.random).mockReturnValue(DRAWS[entities.find(({ id }) => id === 'subject')!.prefab!] ?? 0.5);
  const DoFireDamage = vi.spyOn(insts.get('subject')!.components.health, 'DoFireDamage');
  const run: Record<string, (value: never) => void | Promise<void>> = {
    async advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
        Update(1 / 30);
        physics.step(1 / 30);
        // The effects that take a change of physics to its body run in a microtask, as between two frames.
        await Promise.resolve();
      }
    },
    equip: ([item]: [string, string]) =>
      void expect(carried.EquipFromInventory(insts.get(item) as unknown as ItemEntity)).toBe(true),
    attack: ([from, to]: [string, string]) => void insts.get(from)!.components.combat.DoAttack(insts.get(to)),
    health: ([name, value]: [string, number]) => insts.get(name)!.components.health.SetVal(value),
    hit: ([name, by, damage]: [string, string, number]) =>
      void insts.get(name)!.components.combat.GetAttacked(insts.get(by), damage),
    give: ([item, taker, giver]: [string, string, string]) =>
      void expect(
        insts.get(taker)!.components.trader!.AcceptGift(insts.get(giver) as never, insts.get(item) as never),
      ).toBe(true),
    target: ([name, target]: [string, string]) => insts.get(name)!.components.combat.SetTarget(insts.get(target)),
    moveTo: ([name, ...to]: [string, number, number, number]) => {
      const [x, y, z] = to.map(value => dstUnitsToWorld(value));
      insts.get(name)!.setPosition(x, y, z);
    },
    stateTags: ([name, ...tags]: string[]) => {
      const sg = {
        hasStateTag: (tag: string) => tags.includes(tag),
        hasAnyStateTag: (...any: string[]) => any.some(sg.hasStateTag),
      };
      (insts.get(name) as unknown as { sg?: typeof sg }).sg = tags.length > 0 ? sg : undefined;
    },
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
  }
  // The recorded one is gone on the last tick; the states here differ from the Lua's by up to one.
  await run.advance(2 as never);
  const valid = insts.get('subject')!.isValid();
  const health = insts.get('subject')!.components.health.currenthealth;
  const { x } = insts.get('subject')!.getPosition();
  const burnt = DoFireDamage.mock.calls.map(([amount]) => amount);
  world.dispose();
  carried.dispose();
  inventory.dispose();
  sources.unbind();
  return { told, valid, health, burnt, x };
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
it.each([
  'pigman',
  'bunnyman',
  'spider',
  'hound',
  'spider_warrior',
  'firehound',
  'icehound',
  'merm',
  'moonpig',
  'moonhound',
  'mutatedhound',
  'spider_dropper',
  'spider_healer',
  'spider_hider',
  'spider_moon',
  'spider_spitter',
  'spider_water',
  'rocky',
  'knight_nightmare',
  'rook_nightmare',
  'bishop_nightmare',
])('a struck %s fights and dies as the recorded one', async prefab => {
  const scene = await recorded(prefab, 'standard-combat');
  const { told, valid } = await replay(scene);
  for (const entity of ['subject', 'near', 'far']) {
    expect(firstTargets(told[entity]), entity).toEqual(firstTargets(luaTold(scene, entity)));
  }
  // `near` came to its aid: the recorded spider warrior's is still about to strike at the end.
  const end = scene.states.at(-1)!.tick;
  const ts = blows(told.attacker.filter(([tick]) => tick <= end));
  // These, slower to come, have not struck by then in either.
  expect(ts.has('near')).toBe(!['knight_nightmare', 'spider_healer', 'spider_spitter'].includes(prefab));
  for (const [by, damage] of blows(luaTold(scene, 'attacker'))) {
    expect(ts.get(by) ?? damage, by).toBe(damage);
  }
  // What the death does to the attacker: an icehound's freezes it.
  const frozen = (events: Told[]) => events.filter(([, event]) => event === 'freeze');
  expect(frozen(told.attacker)).toEqual(frozen(luaTold(scene, 'attacker')));
  expect(valid).toBe(false);
});

/** firestaff-burns of tools/profile/nightmare-clockwork-profile.mjs. */
it.each(['knight_nightmare', 'rook_nightmare', 'bishop_nightmare'])(
  'a %s lit by a fire staff burns out as the recorded one, and lights no other',
  async prefab => {
    const scene = await recorded(prefab, 'firestaff-burns');
    const { told, valid, health, burnt } = await replay(scene);
    for (const entity of ['subject', 'near', 'far']) {
      expect(told[entity], entity).toEqual(luaTold(scene, entity));
    }
    expect(valid).toBe(true);
    const lua = scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!;
    const amounts = burns(scene, 'subject');
    expect(burnt).toHaveLength(amounts.length);
    burnt.forEach((amount, index) => expect(amount).toBeCloseTo(amounts[index]));
    // The third burn falls fire_timestart (1 s) after the first, to the tick: whether it already hurts is rounding.
    expect(health).toBeLessThan(900);
    expect(Math.abs(health - lua.health)).toBeLessThan(amounts[0] * 1.01);
  },
);

/** What a player is told by a scene's steps, and what its followers do for it, without the ticks drawn at random. */
const events = (told: Told[], ...names: string[]) => told.filter(([, event]) => names.includes(event));
const untimed = (told: Told[]) => told.map(([, ...rest]) => rest);

/** standard-hired-combat of tools/profile/standard-scenes.mjs, on each ported prefab that a gift wins over. */
it.each(['pigman', 'bunnyman', 'spider', 'merm', 'rocky'])(
  'a hired %s fights for its leader, and leaves when struck by them',
  async prefab => {
    const scene = await recorded(prefab, 'standard-hired-combat');
    // Drawn all alike, the steps of its wander lead `near` off in a line: it is put back before its call for help.
    const { position = [0, 0, 0] } = scene.entities.find(({ id }) => id === 'near')!;
    const steps = scene.steps.flatMap(step => ('hit' in step ? [{ moveTo: ['near', ...position] }, step] : [step]));
    const { told } = await replay({ ...scene, steps });
    const joins = ['startfollowing', 'stopfollowing', 'newcombattarget'];
    for (const entity of ['subject', 'near']) {
      expect(firstTargets(events(told[entity], ...joins)), entity).toEqual(
        firstTargets(events(luaTold(scene, entity), ...joins)),
      );
    }
    expect(events(told.leader, 'makefriend')).toEqual(events(luaTold(scene, 'leader'), 'makefriend'));
    for (const entity of ['foe', 'prey']) {
      expect(events(told[entity], 'death'), entity).toHaveLength(1);
      // Which of two bunnymen strikes it, or strikes last, is a matter of ticks; none strikes harder or softer.
      const lua = [...blows(luaTold(scene, entity)).values()];
      for (const damage of blows(told[entity]).values()) {
        expect(lua, entity).toContain(damage);
      }
    }
  },
);

/** standard-hired-work of tools/profile/standard-scenes.mjs. */
it('a hired pigman chops on once its leader has, and leaves the tree to follow them away', async () => {
  const scene = await recorded('pigman', 'standard-hired-work');
  const { told, x } = await replay(scene);
  for (const tree of ['tree', 'next']) {
    expect(untimed(events(told[tree], 'worked', 'workfinished')), tree).toEqual(
      untimed(events(luaTold(scene, tree), 'worked', 'workfinished')),
    );
  }
  expect(events(told.last, 'worked').length).toBeGreaterThan(0);
  expect(events(told.last, 'workfinished')).toEqual([]);
  expect(x).toBeLessThan(0);
});
