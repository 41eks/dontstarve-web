import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Combat, type CombatActor } from '../../componets/src/combat';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { ARMORBRAMBLE, type ArmorBrambleEntity } from '../src/armor_bramble';
import { brambleFxPrefabs, type BrambleFxInstance } from '../src/bramblefx';
import { addComponent } from '../src/components';
import type { PrefabInstance } from '../src/prefabInstance';
import { PunchingBagInstance, punchingBagPrefabs } from '../src/punchingbag';
import { TheSim } from '../src/TheSim';
import { FireFxHost } from '../src/treeFire';
import { Update, WallUpdate } from '../src/update';
import type { PrefabWorldContext } from '../src/worldContext';

interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: { damage?: number; attacker?: { entity?: string } };
}
/** The scenes the original armor_bramble and bramblefx were recorded in (tools/profile/punchingbag-scenes.mjs). */
const { scenes } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/punchingbag.json', import.meta.url), 'utf8'),
) as { scenes: { name: string; operations: Operation[] }[] };
const CACTUS = 'dontstarve/common/together/armor/cactus';

type Row = readonly [tick: number, entity: string, what: string, value?: number];
const inOrder = (rows: Row[]): Row[] =>
  rows
    .map(([tick, entity, what, value]): Row => [tick, entity, what, value === undefined ? 0 : Number(value.toFixed(6))])
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
/** Every hit, block, wear of the armor and burst of thorns of a scene, and when each ring of thorns is gone. */
const recorded = (name: string): Row[] =>
  inOrder(
    scenes
      .find(scene => scene.name === name)!
      .operations.flatMap(({ tick, entity = '', kind, name, args, data }): Row[] => {
        if (kind === 'event' && (name === 'attacked' || name === 'blocked')) {
          return [[tick, entity, `${name} by ${data!.attacker!.entity}`, data!.damage]];
        }
        if (name === 'armor:TakeDamage') {
          return [[tick, entity, 'worn', args![0] as number]];
        }
        if (name === 'SoundEmitter:PlaySound' && args![0] === CACTUS) {
          return [[tick, entity, 'thorns']];
        }
        return name === 'Remove' && entity.startsWith('bramblefx') ? [[tick, 'bramblefx_armor', 'removed']] : [];
      }),
  );

const dt = 1 / 30;
let sources: ReturnType<typeof bindTestWorld>;
let items: ItemWorldFixture;
let inventory: ReturnType<typeof createPickupInventory>;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  sources = bindTestWorld();
  worldMap();
  inventory = createPickupInventory();
  items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  items.prefabs.register(brambleFxPrefabs());
  items.prefabs.register(
    punchingBagPrefabs({ fire: FireFxHost.create(), sprites: items.world.sprites } as unknown as PrefabWorldContext),
  );
});
afterEach(() => {
  items.dispose();
  inventory.dispose();
  sources.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The scenes' bag at the origin wearing the armor, and the player who hits it from 1.5. */
function setup() {
  let tick = 0;
  const rows: Row[] = [];
  const watch = (inst: PrefabInstance, entity: string) => {
    for (const event of ['attacked', 'blocked'] as const) {
      inst.ListenForEvent(event, (_inst, data) => {
        const { attacker, damage } = data as { attacker: object; damage: number };
        rows.push([tick, entity, `${event} by ${names.get(attacker)}`, damage]);
      });
    }
    names.set(inst, entity);
  };
  const names = new Map<object, string>();

  const bag = TheSim.SpawnPrefab('punchingbag', new THREE.Vector3()) as PunchingBagInstance;
  watch(bag, 'bag');
  vi.spyOn(bag.SoundEmitter!, 'PlaySound').mockImplementation((path => {
    if (path === CACTUS) {
      rows.push([tick, 'bag', 'thorns']);
    }
  }) as NonNullable<PunchingBagInstance['SoundEmitter']>['PlaySound']);
  const armor = TheSim.SpawnPrefab('armor_bramble', new THREE.Vector3(3, 0, 0)) as ArmorBrambleEntity;
  const wear = armor.components.armor!.TakeDamage.bind(armor.components.armor);
  vi.spyOn(armor.components.armor!, 'TakeDamage').mockImplementation(amount => {
    rows.push([tick, 'armor', 'worn', amount]);
    wear(amount);
  });
  expect(bag.components.inventory.Equip(armor as ItemEntity)).toBe(true);

  const fighter = (entity: string, x: number, tags: string[] = [], damage = 34) => {
    const inst = testPlayer({ inventory: createPickupInventory(), tags });
    inst.setPosition(dstUnitsToWorld(x), 0, 0);
    inst.getPhysicsRadius = (() => dstUnitsToWorld(0.5)) as typeof inst.getPhysicsRadius;
    addComponent(inst, 'health', Health, 150);
    addComponent(inst, 'combat', Combat).SetDefaultDamage(damage);
    TheSim.track(inst as unknown as PrefabInstance);
    watch(inst as unknown as PrefabInstance, entity);
    return inst;
  };
  const attacker = fighter('attacker', 1.5);
  const spawn = items.prefabs.spawn.bind(items.prefabs);
  const thorns: BrambleFxInstance[] = [];
  vi.spyOn(items.prefabs, 'spawn').mockImplementation((...args) => {
    const inst = spawn(...args);
    if (args[0] === 'bramblefx_armor') {
      thorns.push(inst as BrambleFxInstance);
      inst.onRemove(() => rows.push([tick, 'bramblefx_armor', 'removed']));
    }
    return inst;
  });
  return {
    bag,
    armor,
    attacker,
    fighter,
    thorns,
    rows: () => inOrder(rows),
    attack: () => attacker.components.combat!.DoAttack(bag),
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        WallUpdate(dt);
        scheduler.advance(dt);
        Update(dt);
      }
    },
  };
}

it('releases thorns at who hits the wearer and at bystanders, at most once in 0.3 s, as recorded', () => {
  const { attack, advance, fighter, rows, armor } = setup();
  fighter('near', -3);
  fighter('far', -5);
  attack();
  advance(5);
  attack();
  advance(15);
  attack();
  advance(20);
  expect(rows()).toEqual(recorded('bramble-thorns'));
  expect(armor.components.armor!.condition.value).toBeCloseTo(ARMORBRAMBLE - 3 * 27.2, 6);
});

it('releases thorns at a blocked hit, but not at a hit of the wearer itself', () => {
  const { bag, attacker, advance, rows } = setup();
  bag.components.combat!.GetAttacked(attacker as unknown as CombatActor, 0);
  advance(20);
  bag.components.combat!.GetAttacked(bag as unknown as CombatActor, 10);
  advance(20);
  expect(rows()).toEqual(recorded('bramble-blocked'));
});

it('breaks before it can release thorns, and protects no longer', () => {
  const { bag, armor, attack, advance, rows, thorns } = setup();
  armor.components.armor!.SetCondition(20);
  attack();
  expect(armor.isRemoved).toBe(true);
  expect(bag.components.inventory.GetEquippedItem('body')).toBeNull();
  advance(20);
  attack();
  advance(5);
  expect(rows()).toEqual(recorded('bramble-breaks'));
  expect(thorns).toEqual([]);
});

it('spares who wears brambles, and stops with the unequip', () => {
  const { bag, attacker, attack, advance, thorns, rows } = setup();
  const other = TheSim.SpawnPrefab('armor_bramble', attacker.getPosition()) as ArmorBrambleEntity;
  expect(attacker.components.inventory!.Equip(other as ItemEntity)).toBe(true);
  attack();
  advance(20);
  expect(thorns).toHaveLength(1);
  expect(rows().filter(([, entity]) => entity === 'attacker')).toEqual([]);

  bag.components.inventory.Unequip('body');
  attack();
  advance(20);
  expect(thorns).toHaveLength(1);
});

it('is worn in the art of its skin, which its wearer is told', () => {
  const { bag } = setup();
  const told: unknown[] = [];
  for (const event of ['equipskinneditem', 'unequipskinneditem'] as const) {
    bag.ListenForEvent(event, (_inst, skin) => told.push([event, skin]));
  }
  const skin = 'armor_bramble_ancient';
  const armor = TheSim.SpawnPrefab('armor_bramble', new THREE.Vector3(), skin) as ArmorBrambleEntity;
  expect(armor.skinId).toBe(skin);
  expect(bag.components.inventory.Equip(armor as ItemEntity)).toBe(true);
  bag.components.inventory.Unequip('body');
  expect(told).toEqual([
    ['equipskinneditem', skin],
    ['unequipskinneditem', skin],
  ]);
});

it('has the thorns of a trap hit everyone in its own name, and its weakness wear it more', () => {
  const { armor, attacker, advance, rows, bag } = setup();
  const trap = TheSim.SpawnPrefab('bramblefx_trap', attacker.getPosition()) as BrambleFxInstance;
  expect(trap.hasTag('trapdamage')).toBe(true);
  advance(10);
  expect(attacker.components.health!.currenthealth).toBe(110);
  // The bag wears brambles.
  expect(rows().filter(([, entity]) => entity === 'bag')).toEqual([]);

  attacker.addTag('beaver');
  bag.components.combat!.GetAttacked(attacker as unknown as CombatActor, 10);
  expect(armor.components.armor!.condition.value).toBeCloseTo(ARMORBRAMBLE - 8 - 17, 6);
});
