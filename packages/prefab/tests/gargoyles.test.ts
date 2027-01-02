import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import '../../../tests/fixtures/resetAnimationAssets';
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { generateRecordedLoot } from '../../../tests/fixtures/recordedLoot';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Health } from '../../componets/src/health';
import { LootDropper } from '../../componets/src/lootdropper';
import { MoonBeastSpawner } from '../../componets/src/moonbeastspawner';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Workable } from '../../componets/src/workable';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { GARGOYLE_CONFIGS, GARGOYLE_IDS, GargoyleInstance, gargoylePrefabs, type GargoyleId } from '../src/gargoyles';
import { MOONHOUND_ID, type HoundInstance, houndPrefabs } from '../src/hound';
import { InstanceAnimState } from '../src/instanceAnimState';
import { type PigmanInstance, pigmanPrefabs } from '../src/pigman';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntityPersistData, EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { TheSim } from '../src/TheSim';
import { worldFxPrefabs } from '../src/world_fx';

const position = new Vector3(3, 0, -6);

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const physics = new World();
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  const loot: string[] = [];
  mockItemSpawner(prefab => void loot.push(prefab));
  prefabs.register(gargoylePrefabs());
  prefabs.register(houndPrefabs());
  prefabs.register(worldFxPrefabs());
  prefabs.register(pigmanPrefabs({ physics } as Parameters<typeof pigmanPrefabs>[0]));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.gargoyles);
  return {
    area,
    fetch,
    loot,
    prefabs,
    registry,
    gargoyle(id: string) {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof GargoyleInstance)) {
        throw new Error(`Expected the gargoyle ${id} in the shared manager`);
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// First: what an earlier test left loading is not asked for again.
it('loads each statue by its work, asks for its art, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  try {
    const saved = (prefab: GargoyleId, workleft: number) => ({
      id: `saved:${prefab}:${workleft}`,
      prefab,
      transform: { position: [3, 0, -6] as const, rotationY: 0 },
      components: {
        workable: { maxwork: -1, workleft },
        savedrotation: { rotation: 90 },
        ...(GARGOYLE_CONFIGS[prefab].named && { named: { name: 'Porkchop' } }),
      },
    });
    await context.registry.restoreAll(
      Object.fromEntries(GARGOYLE_IDS.map(prefab => [prefab, [saved(prefab, 4), saved(prefab, 2)]])) as never,
    );
    const check = () => {
      for (const prefab of GARGOYLE_IDS) {
        const data = GARGOYLE_CONFIGS[prefab];
        for (const [workleft, clip] of [
          [4, data.initialClip],
          [2, data.clip.low],
        ] as const) {
          const inst = context.gargoyle(`saved:${prefab}:${workleft}`);
          expect(inst.sprite.sprite.value.clip).toMatchObject({ name: clip, loop: false });
          expect(inst.sprite.sprite.value.source).toMatchObject({ bank: data.bank, buildArchive: `${data.build}.zip` });
          expect(inst.listTags()).toEqual(expect.arrayContaining([...data.tags]));
          expect(inst.nameoverride).toBe(data.nameOverride);
          expect(inst.components.named?.name).toBe(data.named ? 'Porkchop' : undefined);
          expect(inst.components.workable.workleft.value).toBe(workleft);
          expect(inst.rotation).toBeCloseTo(90);
        }
      }
    };
    check();
    await vi.waitFor(() =>
      expect(GARGOYLE_IDS.every(prefab => context.gargoyle(`saved:${prefab}:4`).sprite.loaded)).toBe(true),
    );
    const art = GARGOYLE_IDS.flatMap(prefab => [...GARGOYLE_CONFIGS[prefab].archives]);
    await vi.waitFor(() =>
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining(art.map(archive => `/dst/data/anim/${archive}`)),
      ),
    );
    const inst = context.gargoyle('saved:gargoyle_houndatk:4');
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    scheduler.advance(1);
    await context.area.visit(position);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    check();
  } finally {
    context.dispose();
  }
});

interface SceneOperation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: unknown;
}
interface RecordedScene {
  name: string;
  steps: Record<string, unknown>[];
  operations: SceneOperation[];
}
async function recorded(profile: string, name: string): Promise<RecordedScene> {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  const scene = scenes.find(candidate => candidate.name === name);
  if (!scene) {
    throw new Error(`No scene ${profile}/${name}`);
  }
  return scene;
}

/** What both sides tell of an entity: its spawn, clips, sounds, states and the components' calls that the scenes record. */
const CALLS = [
  'SpawnPrefab',
  'AnimState:PlayAnimation',
  'SoundEmitter:PlaySound',
  'workable:SetWorkable',
  'lootdropper:SetChanceLootTable',
  'lootdropper:DropLoot',
  'entitytracker:TrackEntity',
  'health:Kill',
];
type Line = [line: string, tick: number];
const line = (entity: string, name: string, args: unknown[] = []) =>
  [
    entity,
    name,
    ...args
      .filter(arg => typeof arg === 'string' || typeof arg === 'boolean' || arg instanceof PrefabInstance)
      .map(arg => (arg instanceof PrefabInstance ? arg.entityId : arg)),
  ].join(' ');
const luaTrace = ({ operations }: RecordedScene, keeps: (entity: string, tick: number) => boolean): Line[] =>
  operations
    .filter(
      ({ entity, kind, name, tick }) => entity && keeps(entity, tick) && (kind === 'state' || CALLS.includes(name)),
    )
    .map(({ entity, kind, name, args, tick }) => [
      kind === 'state'
        ? line(entity!, 'state', [name])
        : line(
            entity!,
            name,
            args?.map(arg => (arg as { entity?: string } | null)?.entity ?? arg),
          ),
      tick,
    ]);

/** The same of the port, from now on. What a constructor does is in neither: its entity has no name yet. */
function trace(context: Context, named: [string, PrefabInstance][]) {
  const lines: Line[] = [];
  const names = new Map(named.map(([name, inst]) => [inst, name]));
  const counts = new Map<string, number>();
  /** Which way each entity was turned when it entered its first state. */
  const turned = new Map<PrefabInstance, number>();
  const clock = { tick: 0 };
  const tell = (inst: PrefabInstance | undefined, name: string, args: unknown[] = []) => {
    const entity = inst && names.get(inst);
    if (entity) {
      if (name === 'state' && !turned.has(inst)) {
        turned.set(inst, inst.rotation);
      }
      lines.push([
        line(
          entity,
          name,
          args.map(arg => (arg instanceof PrefabInstance ? names.get(arg) : arg)),
        ),
        clock.tick,
      ]);
    }
  };
  const owner = (owns: (inst: PrefabInstance) => boolean) => [...names.keys()].find(owns);
  const watch = (
    type: { prototype: object },
    method: string,
    name: string,
    owns: (inst: PrefabInstance) => unknown,
  ) => {
    const original = Reflect.get(type.prototype, method) as (...args: unknown[]) => unknown;
    vi.spyOn(type.prototype as Record<string, () => unknown>, method).mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      tell(
        owner(inst => owns(inst) === this),
        name,
        args,
      );
      return original.apply(this, args);
    } as never);
  };
  watch(InstanceAnimState, 'PlayAnimation', 'AnimState:PlayAnimation', inst => inst.AnimState);
  watch(SoundEmitter, 'PlaySound', 'SoundEmitter:PlaySound', inst => inst.SoundEmitter);
  watch(Workable, 'SetWorkable', 'workable:SetWorkable', inst => inst.components.workable);
  watch(LootDropper, 'SetChanceLootTable', 'lootdropper:SetChanceLootTable', inst => inst.components.lootdropper);
  watch(LootDropper, 'DropLoot', 'lootdropper:DropLoot', inst => inst.components.lootdropper);
  watch(EntityTracker, 'TrackEntity', 'entitytracker:TrackEntity', inst => inst.components.entitytracker);
  watch(Health, 'Kill', 'health:Kill', inst => inst.components.health);
  watch(StateGraphInstance, 'goToState', 'state', inst => (inst as HoundInstance).sg);
  // mockItemSpawner has put its mock there.
  const spawner = vi.mocked(TheSim.SpawnPrefab);
  const spawn = spawner.getMockImplementation()!;
  spawner.mockImplementation(((prefab: string, at: Vector3, skin?: string) => {
    const inst = spawn(prefab, at, skin) as PrefabInstance | undefined;
    if (inst) {
      const count = (counts.get(prefab) ?? 0) + 1;
      counts.set(prefab, count);
      names.set(inst, `${prefab}#${count}`);
      tell(inst, 'SpawnPrefab');
    }
    return inst;
  }) as never);
  return {
    lines,
    turned,
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        clock.tick += 1;
        scheduler.advance(1 / 30);
      }
    },
    spawned: (name: string) => [...names].find(([, id]) => id === name)?.[0],
    context,
  };
}
/** A state's own data is no part of the line. */
const stateless = (lines: readonly Line[]): Line[] =>
  lines.map(([text, tick]) => [text.replace(/( state \S+) .*$/, '$1'), tick]);

const standIn = (context: Context, id: string, at: Vector3) => {
  const inst = new PrefabInstance('moonbase', new SpriteState({ name: '', none: true }));
  inst.copyPosition(at);
  context.prefabs.track(inst);
  inst.entityId = id;
  inst.BindWorld({});
  return inst;
};

it.each(
  GARGOYLE_IDS.flatMap(prefab =>
    (['petrify-reanimate', 'petrify-asleep', 'mined-reanimate'] as const).map(name => [prefab, name] as const),
  ),
)('replays the recorded %s %s', async (prefab, name) => {
  const scene = await recorded(prefab, name);
  const context = await setup();
  try {
    const subject = context.prefabs.spawn(prefab, position) as GargoyleInstance;
    const base = standIn(context, 'base', new Vector3(6, 0, -6));
    const { lines, turned, advance, spawned } = trace(context, [
      ['subject', subject],
      ['base', base],
    ]);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { GenerateLoot } = LootDropper.prototype;
    const dropped = scene.operations.flatMap(({ entity, name: event, data }) =>
      entity === 'subject' && event === 'loot_prefab_spawned'
        ? [(data as { loot: { entity: string } }).loot.entity.split('#')[0]]
        : [],
    );
    vi.spyOn(LootDropper.prototype, 'GenerateLoot').mockImplementation(function (this: LootDropper) {
      return subject.components.lootdropper === this
        ? generateRecordedLoot(this, GenerateLoot, dropped)
        : GenerateLoot.call(this);
    });
    const saves: EntityPersistData[] = [];
    for (const step of scene.steps) {
      const [[kind, value]] = Object.entries(step) as [string, unknown][];
      const list = value as never[];
      if (kind === 'advance') {
        advance(value as number);
      } else if (kind === 'save') {
        saves.push(subject.GetPersistData());
      } else if (kind === 'face') {
        subject.setRotation(list[1]);
      } else if (kind === 'sleep') {
        vi.spyOn(subject, 'IsAsleep').mockReturnValue(true);
      } else if (kind === 'work') {
        subject.components.workable.WorkedBy({}, list[2]);
      } else if (kind === 'component' && list[0] === 'subject') {
        subject.components.named!.SetName(list[3]);
      } else if (kind === 'call' && list[1] === 'Petrify') {
        subject.Petrify();
      } else if (kind === 'call') {
        if (subject.components.workable.workleft.value > 2) {
          // math.random of the first wait, of the next one, and math.random(2), by the ticks the recording waited.
          const struggles = scene.operations.filter(op => op.name === 'SoundEmitter:PlaySound').map(({ tick }) => tick);
          const start = scene.operations.find(op => op.kind === 'step' && op.name === 'call' && op.tick > 0)!.tick;
          random
            .mockReturnValueOnce(((struggles[0] - start - 0.5) / 30 - 0.5) / 1.5)
            .mockReturnValueOnce(((struggles[1] - struggles[0] - 0.5) / 30 - 0.5) / 0.5)
            .mockReturnValueOnce(struggles.length > 3 ? 0.9 : 0.1);
        }
        subject.Reanimate(base);
      }
    }
    const creature = `${GARGOYLE_CONFIGS[prefab].reanimate.prefab}#1`;
    const over = scene.operations.find(op => op.entity === creature)?.tick ?? Infinity;
    // The creature goes its own way once it stands there.
    // What falls is compared below.
    const keeps =
      (last: number) =>
      (entity: string, tick: number): boolean =>
        entity === 'subject' || entity.startsWith('gargoyle_') || (entity === creature && tick <= last);
    expectNear(
      stateless(lines).filter(([text, tick]) => keeps(over + 1)(text.split(' ')[0], tick)),
      luaTrace(scene, keeps(over)),
      1,
    );
    const luaSaves = scene.operations.filter(op => op.kind === 'save');
    expect(saves).toHaveLength(luaSaves.length);
    saves.forEach(save => {
      expect(save).toEqual({
        ...(name === 'petrify-reanimate' && { savedrotation: { rotation: 90 } }),
        ...(name === 'petrify-reanimate' && subject.components.named && { named: { name: 'Porkchop' } }),
        workable: expect.objectContaining({ workleft: name === 'mined-reanimate' ? 2 : 4 }),
      });
    });
    if (name === 'petrify-asleep') {
      expect(subject.isRemoved).toBe(false);
      expect(subject.sprite.sprite.value.source).toMatchObject({ bank: GARGOYLE_CONFIGS[prefab].bank });
    } else {
      expect(context.loot.slice(0, dropped.length).sort()).toEqual([...dropped].sort());
      expect(subject.persists).toBe(false);
      expect(subject.hasTag('NOCLICK')).toBe(true);
      advance(60);
      expect(subject.isRemoved).toBe(true);
    }
    if (name === 'petrify-reanimate') {
      const inst = spawned(creature) as HoundInstance | PigmanInstance;
      expect(turned.get(inst)).toBeCloseTo(90);
      expect(inst.position.toArray()).toEqual(position.toArray());
      if ('named' in inst.components) {
        expect((inst.components.named as { name?: string }).name).toBe('Porkchop');
      }
    }
  } finally {
    context.dispose();
  }
});

it.each([
  ['gargoyle_houndatk', MOONHOUND_ID, false],
  ['gargoyle_houndatk', MOONHOUND_ID, true],
  ['gargoyle_werepigatk', 'moonpig', false],
  ['gargoyle_werepigatk', 'moonpig', true],
] as const)('%s: a %s (asleep: %s) leaves the recorded statue as the charge ends', async (profile, prefab, asleep) => {
  const scene = await recorded(profile, asleep ? 'creature-petrifies-asleep' : 'creature-petrifies');
  const statue = scene.operations.find(op => op.name === 'SpawnPrefab' && /^gargoyle_/.test(op.entity!))!;
  const id = statue.entity!.split('#')[0] as GargoyleId;
  const context = await setup();
  try {
    const creature = context.prefabs.spawn(prefab, position) as HoundInstance | PigmanInstance;
    creature.StopBrain('test');
    (creature as HoundInstance).sg.goToState('idle');
    creature.setRotation(90);
    if ('named' in creature.components) {
      creature.components.named.SetName('Porkchop');
    }
    const { lines, advance, spawned } = trace(context, [['subject', creature]]);
    const list = GARGOYLE_IDS.filter(other => GARGOYLE_CONFIGS[other].reanimate.prefab === prefab);
    vi.spyOn(Math, 'random').mockReturnValue((list.indexOf(id) + 0.5) / list.length);
    if (asleep) {
      vi.spyOn(creature, 'IsAsleep').mockReturnValue(true);
    }
    creature.PushEvent('moonpetrify');
    expect(creature.isRemoved).toBe(true);
    const inst = spawned(`${id}#1`) as GargoyleInstance;
    expect(inst.rotation).toBeCloseTo(90);
    expect(inst.position.toArray()).toEqual(position.toArray());
    expect(inst.components.named?.name).toBe(prefab === 'moonpig' ? 'Porkchop' : undefined);
    advance(scene.steps.reduce((ticks, step) => (typeof step.advance === 'number' ? step.advance : ticks), 0));
    const keeps = (entity: string) => entity.startsWith('gargoyle_');
    expectNear(
      lines.filter(([text]) => keeps(text)),
      luaTrace(scene, keeps).map(([text, tick]) => [text, tick - statue.tick]),
      1,
    );
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  const ids: Record<string, string> = {};
  try {
    for (const prefab of GARGOYLE_IDS) {
      const spawn = await executeDebugCommand(`c_spawn("${prefab}")`, inventory, p => context.registry.spawn(p));
      expect(spawn.ok).toBe(true);
      expect((await executeDebugCommand(`c_give("${prefab}")`, inventory)).ok).toBe(false);
      const inst = context.gargoyle(prefab);
      ids[prefab] = inst.entityId!;
      inst.setRotation(-45);
      inst.components.named?.SetName('Porkchop');
      inst.components.workable.WorkedBy({}, 2);
    }
    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll(Object.fromEntries(GARGOYLE_IDS.map(id => [id, entities[id]])) as never);
    for (const prefab of GARGOYLE_IDS) {
      const data = GARGOYLE_CONFIGS[prefab];
      const inst = restored.gargoyle(ids[prefab]);
      expect(inst.position.toArray()).toEqual(position.toArray());
      expect(inst.rotation).toBeCloseTo(-45);
      expect(inst.components.named?.name).toBe(data.named ? 'Porkchop' : undefined);
      expect(inst.components.workable.workleft.value).toBe(2);
      expect(inst.sprite.sprite.value.clip).toMatchObject({ name: data.clip.low, loop: false });
    }
  } finally {
    restored.dispose();
  }
});

it('comes back to life when a moonbase in range starts to charge', async () => {
  const context = await setup();
  try {
    const base = standIn(context, 'base', position);
    const spawner = addComponent(
      base as never,
      'moonbeastspawner',
      MoonBeastSpawner as never,
    ) as never as MoonBeastSpawner;
    const near = context.prefabs.spawn('gargoyle_houndatk', new Vector3(position.x + 2, 0, position.z));
    const far = context.prefabs.spawn(
      'gargoyle_hounddeath',
      new Vector3(position.x + spawner.range * 1.1, 0, position.z),
    );
    const reanimate = vi.spyOn(near as GargoyleInstance, 'Reanimate');
    spawner.Start();
    expect(reanimate).toHaveBeenCalledWith(base);
    expect((near as GargoyleInstance)._reanimatetask).toBeDefined();
    expect((far as GargoyleInstance)._reanimatetask).toBeUndefined();
  } finally {
    context.dispose();
  }
});
