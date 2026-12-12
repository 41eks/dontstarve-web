import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { smallHash } from '../../packages/animation/src/animationAssets';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { Repairer } from '../../packages/componets/src/repairer';
import { SpriteResources } from '../../packages/display/src';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { SavedTransform } from '../../packages/prefab/src/saveRecord';
import {
  SCULPTURE_KNIGHTBODY_CONFIG as SCULPTURE,
  SCULPTURE_KNIGHTBODY_ID,
  SculptureInstance,
} from '../../packages/prefab/src/sculptures';
import { STATUE_MARBLE_CONFIG as MARBLE, StatueMarbleInstance } from '../../packages/prefab/src/statue_marble';
import {
  STATUEMAXWELL_CONFIG as MAXWELL,
  STATUEMAXWELL_ID,
  StatueMaxwellInstance,
} from '../../packages/prefab/src/statuemaxwell';
import { TurfMap } from '../../packages/prefab/src/turfMap';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { registerStatues } from '../../src/scenePrefabs/terrain';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const worker = { getPosition: () => position };

interface LuaOperation {
  entity: number;
  target: string;
  kind: string;
  name: string;
  args: unknown[];
}
interface LuaRecording {
  scenario: { name: string };
  entity: number;
  operations: LuaOperation[];
}

/** The recorded Lua scenario's AnimState Play / Push calls on the prefab's own entity. */
async function luaAnimations(profile: string, scenario: string) {
  const snapshot: { recordings: LuaRecording[] } = JSON.parse(
    await readFile(new URL(`../../tools/lua-extractor/snapshots/${profile}.json`, import.meta.url), 'utf8'),
  );
  const recording = snapshot.recordings.find(candidate => candidate.scenario.name === scenario);
  if (!recording) {
    throw new Error(`Missing Lua scenario ${profile}/${scenario}`);
  }
  return recording.operations
    .filter(
      op =>
        op.entity === recording.entity &&
        op.target === 'AnimState' &&
        (op.name === 'PlayAnimation' || op.name === 'PushAnimation'),
    )
    .map(op => [op.name, ...op.args]);
}

/** The inst's AnimState Play / Push calls from now on, as the Lua snapshot spells them. */
function recordAnimations(inst: PrefabInstance) {
  const calls: unknown[][] = [];
  const play = inst.AnimState.PlayAnimation.bind(inst.AnimState);
  const push = inst.AnimState.PushAnimation.bind(inst.AnimState);
  vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((name, loop) => {
    calls.push(loop ? ['PlayAnimation', name, loop] : ['PlayAnimation', name]);
    play(name, loop);
  });
  vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((name, loop) => {
    // PushAnimation without a loop argument loops: the Lua recording omits the true the port passes.
    calls.push(loop ? ['PushAnimation', name] : ['PushAnimation', name, loop]);
    push(name, loop);
  });
  return calls;
}

const swapBuild = (inst: PrefabInstance) =>
  inst.AnimState.json.value.overrides.get(smallHash(MARBLE.swapSymbol))?.sources.map(({ archive }) => archive);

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
  const content = bindTestWorld(world.scheduler, area.query);
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  const dropped: string[] = [];
  registerStatues(
    { prefabs: world.prefabs, registry },
    {
      worldState: { scheduler: world.scheduler, getWatchWorldContent: content.getWatchWorldContent },
      groundItems: {
        spawnGroundItem: (definition, point, options) => {
          dropped.push(definition.itemId);
          return world.spawnGroundItem(definition, point, options);
        },
      },
      turfMap: new TurfMap(1000),
    },
  );
  const get = <T extends PrefabInstance>(type: abstract new (...args: never[]) => T, prefab: string, id?: string) => {
    const inst = id ? world.prefabs.get(id) : world.prefabs.instances(prefab).next().value;
    if (!(inst instanceof type)) {
      throw new Error(`Expected ${prefab} in the shared manager`);
    }
    return inst;
  };
  return {
    area,
    content,
    dropped,
    fetch,
    inventory,
    registry,
    world,
    command: (text: string, save?: () => void) =>
      executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save),
    marble: (prefab: string, id?: string) => get(StatueMarbleInstance, prefab, id),
    maxwell: (id?: string) => get(StatueMaxwellInstance, STATUEMAXWELL_ID, id),
    sculpture: (id?: string) => get(SculptureInstance, SCULPTURE_KNIGHTBODY_ID, id),
    save() {
      return serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: transform,
        },
        SAVE_CATALOG,
      );
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      content.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('restores saved statues and sculptures, their art and poses, and keeps them through tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  // doCharlieTest runs again after a load (OnLoad drops a saved charlie_test); 0.9 grows no vines.
  vi.spyOn(Math, 'random').mockReturnValue(0.9);
  try {
    await context.registry.restoreAll({
      statue_marble_muse: [
        { id: 'saved:muse', transform, components: { typeid: 1, workable: { maxwork: -1, workleft: 5 } } },
      ],
      [STATUEMAXWELL_ID]: [
        { id: 'saved:maxwell', transform, components: { statueMaxwell: { charlies_work: true, charlie_test: true } } },
      ],
      [SCULPTURE_KNIGHTBODY_ID]: [
        { id: 'saved:broken', transform, components: { workable: { maxwork: 10, workleft: 0 } } },
        { id: 'saved:fixed', transform, components: { workable: { maxwork: 10, workleft: 10 } } },
      ],
    });
    const muse = context.marble('statue_marble_muse', 'saved:muse');
    const maxwell = context.maxwell('saved:maxwell');
    const broken = context.sculpture('saved:broken');
    const fixed = context.sculpture('saved:fixed');
    context.world.scheduler.advance(0);
    const expectPoses = () => {
      // OnWorkLoad: workleft 5 is below two thirds of MARBLEPILLAR_MINE.
      expect(muse.sprite.sprite.value.clip).toMatchObject({ name: MARBLE.clips.med.name, loop: false });
      expect(swapBuild(muse)).toEqual([MARBLE.typeBuilds[1]]);
      expect(muse.components.inspectable.getstatus?.(muse)).toBe('TYPE1');
      expect(maxwell.sprite.sprite.value.clip).toMatchObject({ name: MAXWELL.clips.idle_full.name, loop: false });
      expect(maxwell.AnimState.json.value.overrideBuilds).toEqual([MAXWELL.vineBuild]);
      expect(maxwell.GetPersistData()).toMatchObject({ statueMaxwell: { charlies_work: true, charlie_test: true } });
      expect(broken.sprite.sprite.value.clip).toMatchObject({ name: SCULPTURE.clips.med.name, loop: false });
      expect(broken.components.inspectable.getstatus?.(broken)).toBe('UNCOVERED');
      expect(broken.hasTag(`repairable_${SCULPTURE.repairMaterial}`)).toBe(true);
      expect(fixed.sprite.sprite.value.clip).toMatchObject({ name: SCULPTURE.clips.fixed.name, loop: false });
      expect(fixed.components.inspectable.getstatus?.(fixed)).toBe('FINISHED');
      expect(fixed.components.lootdropper.chanceloottable).toBeUndefined();
    };
    expectPoses();
    expect(muse.listTags()).toEqual(expect.arrayContaining([...MARBLE.tags, 'MINE_workable']));
    expect(maxwell.listTags()).toEqual(expect.arrayContaining([...MAXWELL.tags, 'MINE_workable']));
    expect(fixed.listTags()).toEqual(expect.arrayContaining([...SCULPTURE.tags, 'MINE_workable']));
    expect(fixed.sprite.sprite.value).toMatchObject({ facingMode: SCULPTURE.facings, depthOffset: true });
    await vi.waitFor(() => expect([muse, maxwell, fixed].every(inst => inst.sprite.loaded)).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animationArchive: MARBLE.archive, bank: MARBLE.bank }),
        expect.objectContaining({ animationArchive: MAXWELL.archive, bank: MAXWELL.bank }),
        expect.objectContaining({ animationArchive: SCULPTURE.archive, bank: SCULPTURE.bank }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(
        [
          MARBLE.archive,
          MARBLE.typeBuilds[1],
          MAXWELL.archive,
          MAXWELL.build,
          MAXWELL.vineBuild,
          SCULPTURE.archive,
        ].map(archive => `/dst/data/anim/${archive}`),
      ),
    );

    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() =>
      expect([muse, maxwell, broken, fixed].map(inst => inst.status.value)).toEqual(Array(4).fill('asleep')),
    );
    await context.area.visit(position);
    await vi.waitFor(() =>
      expect([muse, maxwell, broken, fixed].map(inst => inst.status.value)).toEqual(Array(4).fill('active')),
    );
    expectPoses();
  } finally {
    context.dispose();
  }
});

it('round-trips spawned statues and an uncovered sculpture through c_save, and rejects c_give', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    // statue_marble_pawn's draw is overridden by SetStatueType(4); the Maxwell statue's test: vines, then 1 work.
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    expect(
      (
        await context.command(
          'c_spawn("statue_marble_pawn"); c_spawn("statuemaxwell"); c_spawn("sculpture_knightbody")',
        )
      ).ok,
    ).toBe(true);
    for (const prefab of ['statue_marble_pawn', 'statuemaxwell', 'sculpture_knightbody']) {
      expect((await context.command(`c_give("${prefab}")`)).ok).toBe(false);
    }
    const pawn = context.marble('statue_marble_pawn');
    const maxwell = context.maxwell();
    const sculpture = context.sculpture();
    expect(pawn.typeid).toBe(4);
    expect(swapBuild(pawn)).toEqual([MARBLE.typeBuilds[4]]);
    const charlie = recordAnimations(maxwell);
    context.world.scheduler.advance(0);
    expect(maxwell.AnimState.json.value.overrideBuilds).toEqual([MAXWELL.vineBuild]);
    expect(maxwell.components.workable.GetWorkLeft()).toBe(MAXWELL.workLeft - 1);
    expect(charlie).toEqual([
      ['PlayAnimation', MAXWELL.clips.hit_full.name],
      ['PushAnimation', MAXWELL.clips.idle_full.name],
    ]);

    pawn.components.workable.WorkedBy(worker, 5);
    expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('COVERED');
    sculpture.components.workable.WorkedBy(worker, SCULPTURE.coveredWork);
    expect(context.dropped).toContain('marble');
    expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('UNCOVERED');

    let json = '';
    const saved = await context.command('c_save()', () => (json = context.save()));
    expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true });
    await restored.registry.restoreAll(deserializeSave(json, SAVE_CATALOG).world.entities);
    restored.world.scheduler.advance(0);
    const restoredPawn = restored.marble('statue_marble_pawn', pawn.entityId);
    const restoredMaxwell = restored.maxwell(maxwell.entityId);
    const restoredSculpture = restored.sculpture(sculpture.entityId);
    for (const inst of [restoredPawn, restoredMaxwell, restoredSculpture]) {
      expect(inst.position.toArray()).toEqual(position.toArray());
    }
    expect(restoredPawn.GetPersistData()).toMatchObject({ typeid: 4, workable: { workleft: 5 } });
    expect(swapBuild(restoredPawn)).toEqual([MARBLE.typeBuilds[4]]);
    expect(restoredPawn.sprite.sprite.value.clip.name).toBe(MARBLE.clips.med.name);
    expect(restoredMaxwell.GetPersistData()).toMatchObject({
      statueMaxwell: { charlies_work: true, charlie_test: true },
    });
    expect(restoredMaxwell.AnimState.json.value.overrideBuilds).toEqual([MAXWELL.vineBuild]);
    // Workable has no savestate: the restored statue is back at full work, as in the source.
    expect(restoredMaxwell.components.workable.GetWorkLeft()).toBe(MAXWELL.workLeft - 1);
    expect(restoredSculpture.GetPersistData()).toMatchObject({ workable: { maxwork: SCULPTURE.maxWork, workleft: 0 } });
    expect(restoredSculpture.sprite.sprite.value.clip.name).toBe(SCULPTURE.clips.med.name);
    expect(restoredSculpture.components.inspectable.getstatus?.(restoredSculpture)).toBe('UNCOVERED');
  } finally {
    restored.dispose();
    context.dispose();
  }
});

it('follows the recorded Lua poses for mining, repair, the full-moon struggle and the shadow roar', async () => {
  const context = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    expect((await context.command('c_spawn("statue_marble"); c_spawn("statuemaxwell")')).ok).toBe(true);
    // statue_marble-work: OnWorked at 9, 6, 3 and 0; statuemaxwell-work at 8, 5, 2 and 0.
    const marble = context.marble('statue_marble');
    const marbleCalls = recordAnimations(marble);
    for (const work of [1, 3, 3, 3]) {
      marble.components.workable.WorkedBy(worker, work);
    }
    expect(marbleCalls).toEqual((await luaAnimations('statue_marble', 'statue_marble-work')).slice(1));
    expect(marble.isRemoved).toBe(true);
    expect(context.dropped).toEqual(expect.arrayContaining(['marble']));

    const maxwell = context.maxwell();
    // No vines at 0.9: the statue keeps its full work for statuemaxwell work's 8, 5, 2 and 0.
    vi.mocked(Math.random).mockReturnValue(0.9);
    context.world.scheduler.advance(0);
    vi.mocked(Math.random).mockReturnValue(0.25);
    const maxwellCalls = recordAnimations(maxwell);
    for (const work of [2, 3, 3, 2]) {
      maxwell.components.workable.WorkedBy(worker, work);
    }
    expect(maxwellCalls).toEqual((await luaAnimations('statuemaxwell', 'work')).slice(1));
    expect(maxwell.isRemoved).toBe(true);

    // uncover-repair-mine: uncover, repair with the knight's head (the bishop's is refused), mine back to the head.
    expect((await context.command('c_spawn("sculpture_knightbody")')).ok).toBe(true);
    const sculpture = context.sculpture();
    const sculptureCalls = recordAnimations(sculpture);
    sculpture.components.workable.WorkedBy(worker, SCULPTURE.coveredWork);
    const piece = (prefab: string) => {
      const item = { prefab, components: {} as { repairer?: Repairer }, remove: vi.fn(() => true), addTag: vi.fn() };
      item.components.repairer = new Repairer(item as never, SCULPTURE.repairMaterial, SCULPTURE.maxWork);
      return item;
    };
    expect(sculpture.components.repairable?.Repair(undefined, piece('sculpture_bishophead'))).toBe(false);
    const head = piece('sculpture_knighthead');
    expect(sculpture.components.repairable?.Repair(undefined, head)).toBe(true);
    expect(head.remove).toHaveBeenCalled();
    expect(sculpture.components.repairable).toBeUndefined();
    expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('FINISHED');
    sculpture.components.workable.WorkedBy(worker, 5);
    expect(sculptureCalls).toEqual((await luaAnimations('sculpture_knightbody', 'uncover-repair-mine')).slice(1));
    expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('UNCOVERED');

    // fullmoon-struggle: a repaired sculpture under the full moon jiggles after math.random(), then after the jiggle,
    // math.random() and 0.6 more; the moon setting stops it, and working it while it struggles reanimates it.
    expect(sculpture.components.repairable?.Repair(undefined, piece('sculpture_knighthead'))).toBe(true);
    sculptureCalls.length = 0;
    const struggle = sculptureCalls;
    context.content.cycle.set('night');
    context.content.moon.set({ phase: 'full', waxing: false });
    await vi.waitFor(() => expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('READY'));
    const jiggle = SCULPTURE.clips.jiggle.frames / 30;
    context.world.scheduler.advance(0.25);
    context.world.scheduler.advance(jiggle + 0.25 + SCULPTURE.struggle.extraDelay);
    expect(struggle).toEqual([
      ['PlayAnimation', SCULPTURE.clips.jiggle.name],
      ['PlayAnimation', SCULPTURE.clips.jiggle.name],
    ]);
    context.content.moon.set({ phase: 'threequarter', waxing: false });
    await vi.waitFor(() => expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('FINISHED'));
    context.content.moon.set({ phase: 'full', waxing: false });
    await vi.waitFor(() => expect(sculpture.components.inspectable.getstatus?.(sculpture)).toBe('READY'));
    sculpture.components.workable.WorkedBy(worker, 1);
    const lua = await luaAnimations('sculpture_knightbody', 'fullmoon-struggle');
    expect(struggle.at(-1)).toEqual(lua.at(-1));
    expect(sculpture.hasTag('NOCLICK')).toBe(true);
    expect(sculpture.persists).toBe(false);
    expect(sculpture.components.workable.CanBeWorked()).toBe(false);
    context.world.scheduler.advance(SCULPTURE.reanimate.erodeDelay + 1.5);
    expect(sculpture.isRemoved).toBe(true);

    // roar: shadowchessroar on a finished sculpture forces the shadow knight, which drops two gears.
    expect((await context.command('c_spawn("sculpture_knightbody")')).ok).toBe(true);
    const roared = [...context.world.prefabs.instances(SCULPTURE_KNIGHTBODY_ID)].find(inst => inst !== sculpture);
    if (!(roared instanceof SculptureInstance)) {
      throw new Error('Expected a second sculpture');
    }
    roared.components.workable.SetWorkLeft(SCULPTURE.maxWork);
    roared.components.workable.OnLoad({ workleft: SCULPTURE.maxWork });
    const roarCalls = recordAnimations(roared);
    const before = context.dropped.filter(id => id === 'gears').length;
    roared.PushEvent('shadowchessroar');
    expect(roarCalls).toEqual((await luaAnimations('sculpture_knightbody', 'roar')).slice(-1));
    expect(context.dropped.filter(id => id === 'gears').length - before).toBe(2);
  } finally {
    context.dispose();
  }
});
