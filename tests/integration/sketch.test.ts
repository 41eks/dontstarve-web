import { mockDropLoot } from '../fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { STRINGS } from '../../packages/componets/src/stringutil';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { SKETCH_CONFIG as CONFIG } from '../../packages/prefab/src/generated/sketch.schema';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { SCULPTING_TABLE_ID, type SculptingTableInstance } from '../../packages/prefab/src/sculptingtable';
import { SKETCH_ID, type SketchInstance, SPECIFIC_SKETCH_IDS } from '../../packages/prefab/src/sketch';
import * as sound from '../../packages/prefab/src/sound';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { managedBuildings } from '../fixtures/managedBuildings';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);
const QUEEN = 'chesspiece_beequeen_sketch';
const NAMES: Readonly<Record<string, string>> = STRINGS.NAMES;
const nameOf = (recipe: string) => NAMES.SKETCH.replace('{item}', NAMES[recipe.toUpperCase()]);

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
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    registry,
    area,
    fetch,
    load(components: EntityPersistData, id = 'saved:sketch') {
      world.restore(SKETCH_ID, {
        id,
        transform: { position: [position.x, position.y, position.z], rotationY: 0 },
        components,
      });
      return world.entities.get(id) as SketchInstance;
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a saved sketch and keeps it through tile sleep', async () => {
  const s = await setup();
  try {
    const inst = s.load({ sketchitem: 'chesspiece_malbatross' });
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    const check = () => {
      expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
      expect(inst.tile.value).toMatchObject({
        name: nameOf('chesspiece_malbatross_builder'),
        image: { icon: 'chesspiece_malbatross_sketch.tex' },
      });
    };
    check();
    expect(inst.hasTag(CONFIG.tag)).toBe(true);
    expect(inst.components.fuel?.fuelvalue).toBe(CONFIG.fuel);
    expect(s.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    await s.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    await s.area.visit(position);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    check();
  } finally {
    s.dispose();
  }
});

it('spawns, gives and round-trips through c_save', async () => {
  const s = await setup();
  const owner = testPlayer({ inventory: s.inventory });
  try {
    expect(
      await executeDebugCommand(`c_spawn("${QUEEN}"); c_spawn("${SKETCH_ID}"); c_give("${QUEEN}")`, s.inventory, id =>
        s.registry.spawn(id),
      ),
    ).toMatchObject({ ok: true });
    const ground = s.world.entities.get(`spawn:${QUEEN}`) as SketchInstance;
    const plain = s.world.entities.get(`spawn:${SKETCH_ID}`) as SketchInstance;
    const held = s.inventory.getEntity(inventorySlotAddress(0)) as SketchInstance;
    expect([ground, held].map(inst => [inst.prefab, inst.tile.value.name])).toEqual(
      Array(2).fill([SKETCH_ID, nameOf('chesspiece_beequeen_builder')]),
    );

    let json = '';
    const before = s.registry.exportRecords();
    expect(before[QUEEN]).toBeUndefined();
    expect(before[SKETCH_ID]).toHaveLength(2);
    expect(
      await executeDebugCommand('c_save()', s.inventory, undefined, () => {
        json = serializeSave(
          deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
          {
            entities: before,
            inventory: s.inventory.exportSaved(),
            elapsedSeconds: 0,
            playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      }),
    ).toMatchObject({ ok: true });
    expect(() =>
      deserializeSave(json.replace(/("sketchitem":\s*)"chesspiece_beequeen"/g, '$1"none"'), SAVE_CATALOG),
    ).toThrow(/sketchitem/);
    const saved = deserializeSave(json, SAVE_CATALOG);
    const heldId = held.id;
    for (const inst of [ground, plain, held]) {
      inst.remove();
    }
    s.world.restoreEntities(saved.world.entities);
    loadSavedInventory(s.inventory, saved, SAVE_CATALOG.recipes);
    for (const id of [`spawn:${QUEEN}`, heldId]) {
      const inst = s.world.entities.get(id) as SketchInstance;
      expect(inst.GetSpecificSketchPrefab(inst)).toBe(QUEEN);
      expect(inst.tile.value.name).toBe(nameOf('chesspiece_beequeen_builder'));
    }
    expect(s.world.entities.get(`spawn:${QUEEN}`)!.position).toEqual(position);
    // fn alone leaves the first row of SKETCHES.
    const first = s.world.entities.get(`spawn:${SKETCH_ID}`) as SketchInstance;
    expect(first.GetRecipeName(first)).toBe(CONFIG.sketches[0].recipe);
  } finally {
    owner.remove();
    s.dispose();
  }
}, 60_000);

it('answers and saves as every recorded prefab and load', async () => {
  const { recordings } = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/sketch.json', import.meta.url), 'utf8'),
  ) as {
    recordings: {
      scenario: { name: string; prefab?: string; steps?: { call?: [string, EntityPersistData] }[] };
      operations: { kind: string; name: string; args: readonly unknown[] }[];
    }[];
  };
  const s = await setup();
  try {
    let compared = 0;
    for (const { scenario, operations } of recordings) {
      const lua = (name: string) => operations.filter(op => op.name === name).at(-1)?.args[0];
      const described = operations.find(op => op.name === 'PushEvent' && op.args[0] === 'described')?.args[1];
      const load = scenario.steps?.find(step => step.call)?.call?.[1];
      // The loads by sketchid and by name are not ported: onsave writes neither.
      if (described === undefined || ['load-id', 'load-name', 'load-unknown-name'].includes(scenario.name)) {
        continue;
      }
      const id = scenario.prefab ?? SKETCH_ID;
      const inst = load
        ? s.load(load, scenario.name)
        : (s.world.prefabs.spawn(id, position) as unknown as SketchInstance);
      expect({ recipe: inst.GetRecipeName(inst), sketch: inst.GetSpecificSketchPrefab(inst) }, scenario.name).toEqual(
        described,
      );
      expect(inst.GetPersistData().sketchitem).toBe((lua('OnSave') as EntityPersistData).sketchitem);
      const named = operations.some(op => op.name === 'SetName');
      expect(inst.components.named.name).toBe(named ? nameOf(inst.GetRecipeName(inst)) : undefined);
      expect(inst.tile.value.image?.icon).toBe(`${(lua('ChangeImageName') as string | undefined) ?? SKETCH_ID}.tex`);
      compared++;
    }
    // Every row, `master`, and the loads by item, by an unknown item and of an empty record.
    expect(compared).toBe(SPECIFIC_SKETCH_IDS.length + 5);
  } finally {
    s.dispose();
  }
});

it('is learned by the sculpting table, which gives it back when hammered', async () => {
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
  const s = await setup();
  vi.stubGlobal('window', new EventTarget());
  const dropLoot = vi.fn();
  mockDropLoot(dropLoot);
  const placement = managedBuildings(
    {
      scene: new THREE.Scene(),
      player: new THREE.Group(),
      camera: new THREE.PerspectiveCamera(),
      ground: new THREE.Group(),
      renderer: { domElement: new EventTarget() },
      dropLoot,
    } as unknown as WorldContext,
    { consume: () => false },
  );
  try {
    placement.spawn(SCULPTING_TABLE_ID);
    const { trader, craftingstation, workable } = [...placement.prefabs.instances(SCULPTING_TABLE_ID)][0]
      .components as SculptingTableInstance['components'] & Pick<PrefabInstance['components'], 'workable'>;
    const create = (itemId: string) => s.inventory.entities.create({ itemId, count: 1 }) as SketchInstance;
    // A held block does not stop it from taking sketches.
    expect(trader.AcceptGift({ prefab: 'marble', hasTag: () => false }, () => true)).toBe(true);
    expect(trader.AcceptGift(create(QUEEN), () => true)).toBe(true);
    expect(trader.AbleToAccept(create(QUEEN))).toEqual({ ok: false, reason: 'DUPLICATE' });
    expect(trader.AcceptGift(create('chesspiece_rook_sketch'), () => true)).toBe(true);
    expect(craftingstation.GetItems()).toEqual([QUEEN, 'chesspiece_rook_sketch']);

    const [{ record }] = placement.exportRecords();
    expect(record.components.craftingstation).toEqual({
      items: [QUEEN, 'chesspiece_rook_sketch'],
      recipes: ['chesspiece_beequeen_builder', 'chesspiece_rook_builder'],
      recipecraftinglimit: {},
    });
    const world = structuredClone(initialWorld) as unknown as { world: { entities: object } };
    world.world.entities = { [SCULPTING_TABLE_ID]: [record] };
    const saved = deserializeSave(JSON.stringify(world), SAVE_CATALOG);
    expect(saved.world.entities[SCULPTING_TABLE_ID]![0].components.craftingstation).toEqual(
      record.components.craftingstation,
    );

    workable!.WorkedBy({ PushEvent: vi.fn() } as never, 4);
    const dropped = dropLoot.mock.calls.flatMap(([items]) => (items as { itemId: string }[]).map(item => item.itemId));
    expect(dropped).toEqual(expect.arrayContaining(['marble', QUEEN, 'chesspiece_rook_sketch']));
  } finally {
    placement.dispose();
    s.dispose();
  }
});
