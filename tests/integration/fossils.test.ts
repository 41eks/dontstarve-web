import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
import { prefabDisplay, SpriteResources } from '../../packages/display/src';
import { createDeployMap } from '../../packages/prefab/src/deployMap';
import { prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { TurfMap } from '../../packages/prefab/src/turfMap';
import { FOSSIL_PIECE_CONFIG as PIECE, FossilPieceInstance } from '../../packages/prefab/src/fossil_piece';
import { FOSSIL_STALKER_CONFIG as MOUND, FossilStalkerInstance } from '../../packages/prefab/src/fossil_stalker';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { registerFossilStalkers } from '../../src/scenePrefabs/terrain';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  const collapse = vi.fn();
  registerFossilStalkers(
    { prefabs: world.prefabs, registry },
    {
      worldState: { scheduler: world.scheduler },
      worldFx: { collapse },
      groundItems: {
        spawnGroundItem: (definition, point, options) => world.spawnGroundItem(definition, point, options),
      },
    },
  );
  return {
    area,
    collapse,
    fetch,
    inventory,
    registry,
    world,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    piece(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(PIECE.prefab).next().value;
      if (!(inst instanceof FossilPieceInstance)) {
        throw new Error('Expected fossil_piece in the shared manager');
      }
      return inst;
    },
    mound(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(MOUND.prefab).next().value;
      if (!(inst instanceof FossilStalkerInstance)) {
        throw new Error('Expected fossil_stalker in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      world.dispose();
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

it('restores both fossil poses, then reloads their art and the parented ripples after tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({
      [PIECE.prefab]: [{ id: 'saved:piece', transform, components: { fossiltype: 4, stackable: { stack: 3 } } }],
      [MOUND.prefab]: [
        {
          id: 'saved:mound',
          transform,
          components: { fossilStalker: { moundsize: 6, wrong: true }, workable: { workleft: 6, maxwork: 8 } },
        },
      ],
    });
    const piece = context.piece('saved:piece');
    const mound = context.mound('saved:mound');
    const pieceDisplay = prefabDisplay(piece.transform.model)!;
    const expectPose = () => {
      expect(piece.sprite.sprite.value.clip).toMatchObject({ name: PIECE.clips.f4.name, loop: false });
      expect(piece.fossiltype).toBe(4);
      expect(piece.components.stackable.stacksize).toBe(3);
      expect(mound.sprite.sprite.value.clip).toMatchObject({ name: MOUND.clips['2_6'].name, loop: false });
      expect(mound.GetPersistData()).toMatchObject({ fossilStalker: { moundsize: 6, form: 2 } });
      expect(mound.components.workable.GetWorkLeft()).toBe(6);
    };
    expectPose();
    expect(piece.hasTag('tradable')).toBe(true);
    expect(piece.hasTag('work_fossil')).toBe(true);
    expect(mound.listTags()).toEqual(expect.arrayContaining([...MOUND.tags, 'HAMMER_workable', 'repairable_fossil']));
    const floater = piece.components.floater!;
    expect([floater.xscale, floater.yscale, floater.zscale]).toEqual(PIECE.floater.scale);
    floater.BindWorld({ isOceanAtPoint: () => true });
    floater.OnLandedServer();
    const ripples = [...piece.sprite.peekFx().values()];
    const children = ripples.map(({ display }) => {
      const child = display && prefabInstance(display.model);
      if (!child) {
        throw new Error('Expected a ripple child entity');
      }
      return child;
    });
    expect(children.map(child => child.listTags())).toEqual(
      PIECE.effects.map(effect => expect.arrayContaining([...effect.tags])),
    );
    expect(children.every(child => !child.persists)).toBe(true);
    expect(ripples.map(ripple => ripple.sprite.sprite.value.clip)).toEqual(
      PIECE.effects.map(effect => expect.objectContaining({ name: effect.clip, loop: true })),
    );
    await vi.waitFor(() => expect(pieceDisplay.fxRenderEntries.value).toHaveLength(2));
    await vi.waitFor(() => expect(mound.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining(
        [PIECE, MOUND, ...PIECE.effects].map(({ archive, bank }) =>
          expect.objectContaining({ animationArchive: archive, buildArchives: [archive], bank }),
        ),
      ),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `/dst/data/anim/${PIECE.archive}`,
        `/dst/data/anim/${MOUND.archive}`,
        '/dst/data/anim/float_fx.zip',
      ]),
    );
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect([piece.status.value, mound.status.value]).toEqual(['asleep', 'asleep']));
    expect(children.map(child => child.status.value)).toEqual(['asleep', 'asleep']);
    await vi.waitFor(() => expect(pieceDisplay.fxRenderEntries.value).toHaveLength(0));
    await context.area.visit(position);
    await vi.waitFor(() => expect([piece.status.value, mound.status.value]).toEqual(['active', 'active']));
    expect(children.map(child => child.status.value)).toEqual(['active', 'active']);
    await vi.waitFor(() => expect(pieceDisplay.fxRenderEntries.value).toHaveLength(2));
    expectPose();
  } finally {
    context.dispose();
  }
});

it('round-trips spawned fossils and repairs the mound using a held fossil stack', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect(
      (await context.command('c_spawn("fossil_piece"); c_spawn("fossil_stalker"); c_give("fossil_piece", 8)')).ok,
    ).toBe(true);
    expect((await context.command('c_give("fossil_stalker")')).ok).toBe(false);
    const piece = context.piece();
    const mound = context.mound();
    expect(PIECE.types).toContain(piece.fossiltype);
    expect(piece.sprite.sprite.value.clip.name).toBe(PIECE.typeClips[piece.fossiltype - 1]);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held).toBeInstanceOf(FossilPieceInstance);
    if (!(held instanceof FossilPieceInstance)) {
      throw new Error('Expected held fossil_piece from c_give');
    }
    for (let i = 0; i < 7; i++) {
      expect(mound.components.repairable.Repair(undefined, held)).toBe(true);
    }
    expect(mound.components.repairable.Repair(undefined, held)).toBe(false);
    expect(held.components.stackable.stacksize).toBe(1);
    expect(mound.components.workable.GetWorkLeft()).toBe(8);
    expect(MOUND.poses[7]).toContain(mound.sprite.sprite.value.clip.name);
    const expectedMoundPose = mound.sprite.sprite.value.clip.name;

    let json = '';
    expect(
      (
        await context.command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: transform,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(saved.world.entities);
    loadSavedInventory(restored.inventory, saved, SAVE_CATALOG.recipes);
    const restoredPiece = restored.piece(piece.id);
    const restoredMound = restored.mound(mound.entityId);
    expect(restoredPiece.position.toArray()).toEqual(position.toArray());
    expect(restoredMound.position.toArray()).toEqual(position.toArray());
    expect(restoredPiece.GetPersistData()).toMatchObject({ fossiltype: piece.fossiltype });
    expect(restoredMound.GetPersistData()).toMatchObject({
      fossilStalker: { moundsize: 8 },
      workable: { maxwork: 8, workleft: 8 },
    });
    expect(restoredMound.sprite.sprite.value.clip.name).toBe(expectedMoundPose);
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(FossilPieceInstance);
    expect(restoredHeld?.id).toBe(held.id);
    expect(restoredHeld?.GetPersistData()).toMatchObject({ fossiltype: held.fossiltype });
    expect(restoredHeld?.components.stackable.stacksize).toBe(1);

    restoredMound.components.workable.WorkedBy({ getPosition: () => position }, 1);
    expect(restoredMound.isRemoved).toBe(true);
    expect(restored.collapse).toHaveBeenCalledWith('small', position, 'rock');
    expect([...restored.world.prefabs.instances(PIECE.prefab)].filter(inst => !inst.inlimbo)).toHaveLength(9);

    const point = new Vector3(40, 0, -6);
    const map = createDeployMap({
      turf: new TurfMap(1000),
      ents: restored.world.prefabs,
      spawnPrefab: (id, at) => restored.registry.SpawnPrefab(id, at),
    });
    const doer = { position, PushEvent: vi.fn() };
    expect(restoredHeld?.components.deployable?.Deploy(point, doer, map)).toBe(true);
    expect(restoredHeld?.isRemoved).toBe(true);
    const deployed = restored.mound();
    expect(deployed.position.toArray()).toEqual(point.toArray());
    expect(deployed.sprite.sprite.value.clip.name).toBe(MOUND.initialClip);
    expect(deployed.components.workable.GetWorkLeft()).toBe(1);
  } finally {
    restored.dispose();
    context.dispose();
  }
});
