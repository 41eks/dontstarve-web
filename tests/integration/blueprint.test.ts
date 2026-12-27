import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { Builder } from '../../packages/componets/src/builder';
import { AllRecipes, GetValidRecipe } from '../../packages/componets/src/recipes';
import { STRINGS } from '../../packages/componets/src/stringutil';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import {
  BLUEPRINT_ID,
  type BlueprintInstance,
  CanBlueprintRandomRecipe,
  CanBlueprintSpecificRecipe,
  OnHaunt,
} from '../../packages/prefab/src/blueprint';
import { addComponent } from '../../packages/prefab/src/components';
import { BUNDLEWRAP_BLUEPRINT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/bundlewrap_blueprint.schema';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { ACTION_FNS } from '../../packages/stategraphs/src/actionfns';
import { collectInventoryActions } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);
const SPECIFIC = CONFIG.specific.prefab;
const NAMES: Readonly<Record<string, string>> = STRINGS.NAMES;
const rareName = (recipe: string) => NAMES.BLUEPRINT_RARE.replace('{item}', NAMES[recipe.toUpperCase()]);
const commonName = (name: string) => `${name} ${NAMES.BLUEPRINT}`;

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
    load(components: EntityPersistData, id = 'saved:blueprint') {
      world.restore(BLUEPRINT_ID, {
        id,
        transform: { position: [position.x, position.y, position.z], rotationY: 0 },
        components,
      });
      return world.entities.get(id) as BlueprintInstance;
    },
    spawn(prefab: string) {
      registry.spawn(prefab);
      return world.entities.get(`spawn:${prefab}`) as BlueprintInstance;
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

/** What the recorder kept of each scenario after fn: the writes, calls and results that tell the prefab's branches. */
interface Recording {
  readonly scenario: { readonly name: string };
  readonly operations: readonly { target: string; name: string; args: readonly unknown[] }[];
}
async function recordings(): Promise<(name: string) => Recording['operations']> {
  const snapshot = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/bundlewrap_blueprint.json', import.meta.url), 'utf8'),
  ) as { recordings: Recording[] };
  return name => snapshot.recordings.find(({ scenario }) => scenario.name === name)!.operations;
}
const last = (operations: Recording['operations'], name: string) => operations.filter(op => op.name === name).at(-1)!;

it('loads rare and common blueprints and keeps their art through tile sleep', async () => {
  const s = await setup();
  try {
    const rare = s.load({ recipetouse: 'bundlewrap', is_rare: true });
    const common = s.load({ recipetouse: 'rope' }, 'saved:common');
    await vi.waitFor(() => expect(rare.sprite.loaded && common.sprite.loaded).toBe(true));
    const check = () => {
      for (const [inst, art] of [
        [rare, CONFIG.rare],
        [common, CONFIG.common],
      ] as const) {
        expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
        expect(inst.sprite.sprite.value.source).toMatchObject({ bank: art.bank, buildArchive: art.archive });
        expect(inst.tile.value.image).toMatchObject({ icon: `${art.image}.tex` });
      }
    };
    check();
    expect(s.fetch.mock.calls.flat()).toContain('/dst/data/anim/blueprint_rare.zip');
    expect(rare.tile.value.name).toBe(rareName('bundlewrap'));
    expect(common.tile.value.name).toBe(commonName(NAMES.ROPE));
    // onload takes the burnable and propagator off a rare one.
    expect([rare.components.burnable, rare.components.propagator]).toEqual([undefined, undefined]);
    expect(common.components.burnable).toBeDefined();
    expect(common.components.fuel?.fuelvalue).toBe(CONFIG.fuel);
    expect([rare, common].map(inst => inst.components.inspectable!.getstatus!(inst, undefined as never))).toEqual([
      CONFIG.status.rare,
      CONFIG.status.common,
    ]);

    await s.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(rare.status.value).toBe('asleep'));
    await s.area.visit(position);
    await vi.waitFor(() => expect(rare.status.value).toBe('active'));
    check();

    // A recipe that is gone keeps its name out of the strings.
    expect(s.load({ recipetouse: 'no_such_recipe' }, 'saved:gone').tile.value.name).toBe(commonName(NAMES.UNKNOWN));
  } finally {
    s.dispose();
  }
});

it('spawns, gives and round-trips through c_save', async () => {
  const s = await setup();
  const owner = testPlayer({ inventory: s.inventory });
  try {
    expect(
      await executeDebugCommand(
        `c_spawn("${SPECIFIC}"); c_spawn("${BLUEPRINT_ID}"); c_give("${SPECIFIC}")`,
        s.inventory,
        prefab => s.registry.spawn(prefab),
      ),
    ).toMatchObject({ ok: true });
    const ground = s.world.entities.get(`spawn:${SPECIFIC}`) as BlueprintInstance;
    const any = s.world.entities.get(`spawn:${BLUEPRINT_ID}`) as BlueprintInstance;
    const held = s.inventory.getEntity(inventorySlotAddress(0)) as BlueprintInstance;
    for (const inst of [ground, held]) {
      expect(inst).toMatchObject({ prefab: BLUEPRINT_ID, recipetouse: 'bundlewrap', is_rare: true });
      expect(inst.tile.value.name).toBe(rareName('bundlewrap'));
    }
    const anyRecipe = any.recipetouse!;
    expect(CanBlueprintRandomRecipe(GetValidRecipe(anyRecipe)!)).toBe(true);

    let json = '';
    const before = s.registry.exportRecords();
    // Saved as the `blueprint` that SetPrefabName made it.
    expect(before[SPECIFIC]).toBeUndefined();
    expect(before[BLUEPRINT_ID]).toHaveLength(2);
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
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[BLUEPRINT_ID]).toEqual(before[BLUEPRINT_ID]);

    const heldId = held.id;
    for (const inst of [ground, any, held]) {
      inst.remove();
    }
    s.world.restoreEntities(saved.world.entities);
    loadSavedInventory(s.inventory, saved, SAVE_CATALOG.recipes);
    const [ground2, any2, held2] = [`spawn:${SPECIFIC}`, `spawn:${BLUEPRINT_ID}`, heldId].map(
      id => s.world.entities.get(id) as BlueprintInstance,
    );
    expect(ground2.position).toEqual(position);
    for (const inst of [ground2, held2]) {
      expect(inst).toMatchObject({ recipetouse: 'bundlewrap', is_rare: true });
      expect(inst.components.teacher.recipe).toBe('bundlewrap');
      expect(inst.tile.value).toMatchObject({
        name: rareName('bundlewrap'),
        image: { icon: `${CONFIG.rare.image}.tex` },
      });
      expect(inst.sprite.sprite.value.source).toMatchObject({ bank: CONFIG.rare.bank });
      expect(inst.components.burnable).toBeUndefined();
    }
    expect(any2.recipetouse).toBe(anyRecipe);
    expect(any2.is_rare).toBeFalsy();
  } finally {
    owner.remove();
    s.dispose();
  }
}, 60_000);

it('teaches as the recorded Lua does', async () => {
  const recorded = await recordings();
  const s = await setup();
  const doer = testPlayer({ inventory: s.inventory });
  const builder = addComponent(doer, 'builder', Builder, { findEntities: () => [] });
  const events: unknown[] = [];
  doer.ListenForEvent(
    'learnrecipe' as never,
    ((_: unknown, data: { recipe: string }) => {
      events.push(['learnrecipe', data.recipe]);
    }) as never,
  );
  doer.ListenForEvent(
    'unlockrecipe' as never,
    ((_: unknown, data: { recipe: string }) => {
      events.push(['unlocked', data.recipe]);
    }) as never,
  );
  try {
    /** One TEACH from the slot: its result as the recorder kept it, and whether the blueprint was used up. */
    const teach = (inst: BlueprintInstance) => {
      expect(collectInventoryActions(inst, doer, false)).toContain('TEACH');
      const result = ACTION_FNS.TEACH!.fn({ doer, invobject: inst } as never) as { success: boolean; reason?: string };
      return {
        taught: { ok: result.success, ...(result.reason === undefined ? {} : { reason: result.reason }) },
        removed: inst.isRemoved,
      };
    };
    const lua = (name: string) => ({
      taught: last(recorded(name), 'PushEvent').args[1],
      removed: recorded(name).some(op => op.name === 'Remove'),
    });
    const blueprint = () => s.inventory.entities.create({ itemId: SPECIFIC, count: 1 }) as BlueprintInstance;

    // Free building knows every recipe.
    expect(teach(blueprint())).toEqual(lua('teach-known'));
    builder.freebuildmode = false;
    const canLearn = vi.spyOn(builder, 'CanLearn').mockReturnValue(false);
    expect(teach(blueprint())).toEqual(lua('teach-cantlearn'));
    canLearn.mockRestore();
    const blank = blueprint();
    blank.components.teacher.SetRecipe(undefined);
    expect(teach(blank)).toEqual(lua('teach-no-recipe'));
    expect(events).toEqual([]);

    expect(builder.KnowsRecipe('bundlewrap')).toBe(false);
    expect(teach(blueprint())).toEqual(lua('teach'));
    expect(events).toEqual([
      ['unlocked', 'bundlewrap'],
      ['learnrecipe', 'bundlewrap'],
    ]);
    expect(builder.KnowsRecipe('bundlewrap')).toBe(true);
    expect(teach(blueprint())).toEqual(lua('teach-known'));
  } finally {
    doer.remove();
    s.dispose();
  }
});

it('picks and changes recipes from the recorded pool', async () => {
  const recorded = await recordings();
  const s = await setup();
  const ghost = testPlayer();
  const haunter = ghost as unknown as PrefabInstance;
  try {
    const pool = [...AllRecipes.values()].filter(CanBlueprintRandomRecipe);
    // haunt-common chose from every recipe but the one it had.
    const choosing = recorded('haunt-common').find(op => op.args[0] === 'choosing')!.args[1] as { from: number };
    expect(pool).toHaveLength(choosing.from + 1);
    for (const name of ['any', 'any-seed', 'haunt-common']) {
      expect(pool.map(recipe => recipe.name)).toContain(last(recorded(name), 'recipetouse').args[0]);
    }
    expect(pool.filter(recipe => !NAMES[recipe.name.toUpperCase()])).toEqual([]);
    expect(CanBlueprintSpecificRecipe(GetValidRecipe('bundlewrap')!)).toBe(true);
    expect(CanBlueprintRandomRecipe(GetValidRecipe('bundlewrap')!)).toBe(false);

    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const common = s.spawn(BLUEPRINT_ID);
    expect(common.recipetouse).toBe(pool[0].name);
    expect(common.tile.value.name).toBe(commonName(NAMES[pool[0].name.toUpperCase()]));
    // haunt-common-missed: the roll is over the chance.
    random.mockReturnValue(CONFIG.hauntRecipe.chance + 0.1);
    expect(OnHaunt(common, haunter)).toBe(false);
    expect(common.recipetouse).toBe(pool[0].name);
    // haunt-common: another recipe than its own, and the greater haunt value.
    random.mockReturnValue(0);
    common.components.hauntable!.DoHaunt(ghost as never);
    expect(common.recipetouse).toBe(pool[1].name);
    expect(common.components.teacher.recipe).toBe(pool[1].name);
    expect(common.tile.value.name).toBe(commonName(NAMES[pool[1].name.toUpperCase()]));
    // haunt-common-known: a haunter who knows every recipe changes nothing.
    addComponent(ghost, 'builder', Builder, { findEntities: () => [] });
    expect(OnHaunt(common, haunter)).toBe(false);
    // haunt-rare
    const rare = s.spawn(SPECIFIC);
    expect(OnHaunt(rare, haunter)).toBe(false);
    expect(rare.recipetouse).toBe('bundlewrap');
  } finally {
    ghost.remove();
    s.dispose();
  }
});
