import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { AnimState } from '../../animation/src/animState';
import { WORLD_SCALE } from '../../animation/src/units';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { HandSlot, InventorySlot, equipmentSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { addComponent } from '../src/components';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { RUINS_BAT_CONFIG as CONFIG, ruinsBatVisual } from '../src/ruins_bat';
import { SHADOWTENTACLE_ID, type ShadowtentacleInstance, shadowtentaclePrefabs } from '../src/shadowtentacle';
import { SoundEmitter } from '../src/soundEmitter';
import type { PrefabWorldMap } from '../src/worldContext';

const ID = CONFIG.prefab;
const SKIN = 'ruins_bat_heavy';
const position = new THREE.Vector3(3, 0, -6);

const fetch = vi.fn(
  async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
);
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => {
  fetch.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup() {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  return {
    world,
    inventory,
    registry,
    area,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

it('loads a skinned bat with its clip, tags, art and uses, the same after its tile sleeps and wakes', async () => {
  const scene = await setup();
  try {
    const id = `saved:${ID}`;
    scene.world.restore(ID, {
      id,
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: { finiteuses: { uses: 57 } },
      skinname: SKIN,
    });
    const bat = scene.world.entities.get(id)!;
    const state = () => bat.sprite.sprite.value;
    await vi.waitFor(() => expect(bat.sprite.loaded).toBe(true));
    const check = () => {
      expect(state().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
      expect(state().source).toMatchObject({ bank: CONFIG.bank });
      expect(state().skinId).toBe(SKIN);
      expect(bat.components.finiteuses.remaining).toBe(57);
    };
    check();
    expect(bat.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(bat.components.floater).toBeUndefined();
    expect(bat.components.weapon!.GetDamage(undefined, undefined)).toBe(CONFIG.damage);
    expect(bat.components.equippable!.walkspeedmult).toBe(CONFIG.walkspeedmult);
    expect(bat.components.shadowlevel!.GetCurrentLevel()).toBe(CONFIG.shadowLevel);
    expect(fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.skins[SKIN]}`]),
    );

    const events = vi.fn();
    const held = ruinsBatVisual(bat);
    held.onequip({ AnimState: new AnimState(), PushEvent: events, SoundEmitter: { PlaySound: vi.fn() } });
    held.onunequip();
    expect(events.mock.calls).toEqual([
      [CONFIG.equip.equipEvent, SKIN],
      [CONFIG.equip.unequipEvent, SKIN],
    ]);

    await scene.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(bat.status.value).toBe('asleep'));
    await scene.area.visit(position);
    await vi.waitFor(() => expect(bat.status.value).toBe('active'));
    check();
  } finally {
    scene.dispose();
  }
});

it('comes from c_spawn and c_give, and keeps its place and uses through c_save', async () => {
  const scene = await setup();
  try {
    const spawn = (prefab: string) => scene.registry.spawn(prefab);
    expect((await executeDebugCommand(`c_spawn("${ID}"); c_give("${ID}")`, scene.inventory, spawn)).ok).toBe(true);
    const id = `spawn:${ID}`;
    const bat = scene.world.entities.get(id)!;
    bat.components.finiteuses.use(4);
    scene.inventory.FindItem(item => item.prefab === ID)!.components.finiteuses.use(1);

    let json = '';
    const entities = scene.registry.exportRecords();
    const command = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities,
          inventory: scene.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(command.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(JSON.stringify(saved.players.local)).toMatch(/"prefab":"ruins_bat".*"finiteuses":\{"uses":199\}/);
    bat.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(id)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses.remaining).toBe(CONFIG.uses - 4);
    expect(reloaded.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    expect(reloaded.components.weapon).toBeDefined();
  } finally {
    scene.dispose();
  }
});

type Triple = [number, number, number];
interface Operation {
  entity: number;
  target: string;
  name: string;
  args: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    ground?: string;
    holes?: boolean[];
    doer: { position: Triple };
    steps: { args: string[]; random: number }[];
  };
  operations: Operation[];
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/ruins_bat.json', import.meta.url), 'utf8'),
);
const attacks = lua.recordings.filter(({ scenario }) => scenario.name.startsWith('attack'));
/** Every point the search can ask Map:IsPointNearHole about: attack-holes tries all three. */
const TRIED = attacks
  .find(({ scenario }) => scenario.name === 'attack-holes')!
  .operations.filter(op => op.name === 'IsPointNearHole')
  .map(op => op.args[0] as { x: number; y: number; z: number });
const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).multiplyScalar(WORLD_SCALE);

/** The bat in the wielder's hand, with `uses` left, in a world that has the tentacle. */
function wield(uses: number, { ground = true, at = [0, 0, 0] as Triple } = {}) {
  const hand = equipmentSlotAddress('hand');
  const bag = inventorySlotAddress(0);
  const store = testInventoryStore(
    [
      { address: hand, slot: new HandSlot() },
      { address: bag, slot: new InventorySlot() },
    ],
    INVENTORY_ITEM_SPECS,
  );
  store.add(ID, 1, undefined, undefined, uses);
  store.transfer(bag, hand, 1);
  const bat = store.getEntity(hand)!;
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics: new PhysicsWorld(),
  });
  prefabs.register(shadowtentaclePrefabs({}));
  bat.BindWorld({
    map: { isPassableAtPoint: () => ground } as unknown as PrefabWorldMap,
    spawnPrefab: (prefab, point) => prefabs.spawn(prefab, point),
  });
  const track = (name: string, [x, y, z]: Triple) => {
    const inst = new PrefabInstance(name, new SpriteState({ name: '', none: true }));
    inst.copyPosition(world(x, y, z));
    prefabs.track(inst);
    return inst;
  };
  const played: string[] = [];
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(sound => void played.push(sound));
  return {
    bat,
    store,
    hand,
    track,
    played,
    owner: track('wilson', at),
    tentacle: () => prefabs.instances(SHADOWTENTACLE_ID).next().value as ShadowtentacleInstance | undefined,
    dispose() {
      store.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}

it.each(attacks.map(recording => [recording.scenario.name, recording] as const))(
  '%s: raises the tentacle the original Lua does',
  (_name, { scenario, operations }) => {
    const [{ args, random }] = scenario.steps;
    const s = wield(CONFIG.uses, { ground: scenario.ground === 'above', at: scenario.doer.position });
    try {
      const [, state, where] = args[1]?.match(/^(target|removed):(.*)$/) ?? [];
      const target = where ? s.track('pigman', where.split(',').map(Number) as Triple) : undefined;
      if (target) {
        addComponent(target, 'health', Health).SetMaxHealth(250);
        addComponent(target, 'combat', Combat);
      }
      if (state === 'removed') {
        target!.remove();
      }
      // A hole over each point that the recorded map called near one.
      scenario.holes?.forEach((near, i) => {
        if (near) {
          s.track('hole', [TRIED[i].x, 0, TRIED[i].z]).addTag('groundhole');
        }
      });
      vi.spyOn(Math, 'random').mockReturnValue(random);
      s.bat.components.weapon!.onattack!(s.bat, s.owner, target as never);

      const spawn = operations.find(op => op.name === 'SpawnPrefab' && op.entity === 0);
      const tentacle = s.tentacle();
      const sounds = operations.filter(op => op.name === 'PlaySound').map(op => op.args[0]);
      expect(s.played).toEqual(sounds);
      expect(tentacle !== undefined).toBe(spawn !== undefined);
      if (tentacle && spawn) {
        const { entity } = spawn.args[1] as { entity: number };
        const of = (name: string) => operations.find(op => op.entity === entity && op.name === name)!.args;
        const [x, y, z] = of('SetPosition') as Triple;
        expect(tentacle.position.distanceTo(world(x, y, z))).toBeLessThan(1e-9);
        expect(tentacle.owner).toBe(s.owner);
        const targeted = (of('SetTarget')[0] as { kind: string }).kind === 'reference';
        expect(tentacle.components.combat.target).toBe(targeted ? target : undefined);
      }
    } finally {
      s.dispose();
    }
  },
);

it('strikes for its damage, wears one use a blow and is gone after the last', () => {
  const s = wield(2);
  try {
    const pig = s.track('pigman', [1, 0, 0]);
    addComponent(pig, 'health', Health).SetMaxHealth(250);
    addComponent(pig, 'combat', Combat);
    // No luck: the blow raises nothing.
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const { weapon } = s.bat.components;
    pig.components.combat!.GetAttacked(s.owner as never, weapon!.GetDamage(s.owner as never, pig as never));
    weapon!.OnAttack(s.owner as never, pig as never);
    expect(pig.components.health!.currenthealth).toBe(250 - CONFIG.damage);
    expect(s.bat.components.finiteuses.remaining).toBe(1);
    expect(s.tentacle()).toBeUndefined();
    weapon!.OnAttack(s.owner as never, pig as never);
    expect([s.bat.isRemoved, s.store.get(s.hand)]).toEqual([true, null]);
  } finally {
    s.dispose();
  }
});
