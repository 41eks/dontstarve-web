import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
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
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import '../../../tests/fixtures/resetAnimationAssets';
import { recordedScene, type Line, sceneLines, traceScene, type Watched } from '../../../tests/fixtures/sceneReplay';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { Burnable } from '../../componets/src/burnable';
import { DeathLootHandler } from '../../componets/src/deathloothandler';
import { LootDropper } from '../../componets/src/lootdropper';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Timer } from '../../componets/src/timer';
import { burnFxPrefabs } from '../src/burnFx';
import { corpsePrefabs, type HoundCorpseInstance, HOUNDCORPSE_ID } from '../src/corpses';
import { HOUNDCORPSE_CONFIG as CONFIG } from '../src/generated/houndcorpse.schema';
import { type HoundInstance, houndPrefabs } from '../src/hound';
import { InstanceAnimState } from '../src/instanceAnimState';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntityPersistData, EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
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
  prefabs.register(corpsePrefabs());
  prefabs.register(houndPrefabs());
  prefabs.register(worldFxPrefabs());
  prefabs.register(burnFxPrefabs());
  const { instance: killer } = createEmptyEntity('wilson');
  killer.addTag('player');
  killer.setPosition(500, 0, 500);
  addPlayer(killer);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.corpses);
  return {
    area,
    fetch,
    loot,
    killer,
    prefabs,
    registry,
    corpse(id: string = HOUNDCORPSE_ID) {
      return (prefabs.get(id) ?? prefabs.instances(id).next().value) as HoundCorpseInstance;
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// First: what an earlier test left loading is not asked for again.
it('loads a corpse with its art, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  try {
    const saved = (id: string, components: EntityPersistData) => ({
      id,
      prefab: HOUNDCORPSE_ID,
      transform: { position: [3, 0, -6] as const, rotationY: 0 },
      components: { build_hash: CONFIG.build, bank_hash: CONFIG.bank, ...components },
    });
    await context.registry.restoreAll({
      [HOUNDCORPSE_ID]: [
        saved('saved:whole', {
          corpse_loot: ['monstermeat'],
          timer: { timers: { revive_timer: { timeleft: 4, paused: false, initial_time: 4 } } },
        }),
        saved('saved:eaten', { meat: 3, noburn: true, nolunarmutate: true }),
      ],
    } as never);
    const whole = context.corpse('saved:whole');
    const eaten = context.corpse('saved:eaten');
    const check = () => {
      for (const inst of [whole, eaten]) {
        expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'corpse', loop: false });
        expect(inst.sprite.sprite.value.source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.buildArchive });
        expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      }
      expect(whole.WillMutate()).toBe(true);
      expect(whole.meat).toBe(18);
      expect(whole.corpse_loot).toEqual(['monstermeat']);
      expect([eaten.meat, eaten.meat_level, eaten.noburn, eaten.sg.mem.nolunarmutate]).toEqual([3, 3, true, true]);
      expect(eaten.components.burnable).toBeUndefined();
    };
    check();
    await vi.waitFor(() => expect(whole.sprite.loaded).toBe(true));
    await vi.waitFor(() =>
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining(CONFIG.archives.map(archive => `/dst/data/anim/${archive}`)),
      ),
    );
    await context.area.visit(new Vector3(400, 0, 400));
    expect(whole.IsAsleep()).toBe(true);
    await context.area.visit(position);
    expect(whole.IsAsleep()).toBe(false);
    check();
  } finally {
    context.dispose();
  }
});

/** What both sides tell of an entity beside its spawn and its states. */
const WATCHED: readonly Watched[] = [
  ['AnimState:PlayAnimation', InstanceAnimState, 'PlayAnimation', inst => inst.AnimState],
  ['SoundEmitter:PlaySound', SoundEmitter, 'PlaySound', inst => inst.SoundEmitter],
  ['timer:StartTimer', Timer, 'StartTimer', inst => (inst as HoundCorpseInstance).components.timer],
  ['burnable:Ignite', Burnable, 'Ignite', inst => (inst as HoundCorpseInstance).components.burnable],
  ['deathloothandler:StoreLoot', DeathLootHandler, 'StoreLoot', i => (i as HoundInstance).components.deathloothandler],
  ['lootdropper:DropLoot', LootDropper, 'DropLoot', inst => inst.components.lootdropper],
  ['Remove', PrefabInstance, 'remove', inst => inst],
];

/** The tick the recorded hounds die at, after which only the death and the corpse move them. */
const DEATH = 45;

it.each([
  ['hound-mutates', 0.3893],
  ['hound-mutates-asleep', 0.2384],
  ['hound-fades', 0.9],
  ['hound-fades-elsewhere', 0.1],
  ['corpse-sleeps-mutating', 0.5],
  ['corpse-burns', 0.6173],
  ['corpse-extinguished', 0.07],
  ['corpse-ruined', 0.5],
  ['corpse-fades', 0.5],
  ['corpse-eaten', 0.5],
] as const)('goes as recorded: %s', async (name, roll) => {
  const scene = await recordedScene(HOUNDCORPSE_ID, name);
  const context = await setup();
  try {
    worldMap({ GetLunacyAreaModifier: () => (name === 'hound-fades-elsewhere' ? 0 : 1) });
    const dies = name.startsWith('hound-');
    const subject = context.prefabs.spawn(dies ? 'hound' : HOUNDCORPSE_ID, position) as HoundCorpseInstance;
    const start = dies ? DEATH : 0;
    if (dies) {
      const hound = subject as unknown as HoundInstance;
      hound.StopBrain('test');
      hound.sg.goToState('idle');
    }
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    // The recorded hound had its loot by its own rolls.
    if (dies) {
      vi.spyOn(LootDropper.prototype, 'GenerateLoot').mockReturnValue(['monstermeat']);
    }
    const { lines, advance, spawned, turned } = traceScene(WATCHED, [
      ['subject', subject],
      ['killer', context.killer],
    ]);
    const named = (id: string) => (id === 'subject' ? subject : spawned(id)!) as HoundCorpseInstance;
    const saves: EntityPersistData[] = [];
    const statuses: unknown[] = [];
    let tick = 0;
    for (const step of scene.steps) {
      const [[kind, value]] = Object.entries(step) as [string, unknown][];
      const list = value as never[];
      if (kind === 'advance') {
        const until = tick + (value as number);
        // What the other hound of corpse-eaten does to it, when it did.
        for (const op of scene.operations.filter(
          op => op.name === 'chomped' && op.kind === 'event' && op.tick > tick && op.tick <= until,
        )) {
          advance(op.tick - Math.max(tick, start));
          tick = op.tick;
          subject.PushEvent('chomped', { amount: 1, eater: context.killer } as never);
        }
        advance(Math.max(0, until - Math.max(tick, start)));
        tick = until;
      } else if (kind === 'load') {
        subject.SetPersistData(list[1]);
      } else if (kind === 'save') {
        saves.push(named(value as string).GetPersistData());
      } else if (kind === 'face') {
        subject.setRotation(list[1]);
      } else if (kind === 'sleep') {
        const inst = named(value as string);
        vi.spyOn(inst, 'IsAsleep').mockReturnValue(true);
        inst.OnEntitySleep?.(inst);
      } else if (kind === 'hit') {
        (subject as unknown as HoundInstance).components.combat.GetAttacked(context.killer as never, 1000);
      } else if (kind === 'ignite') {
        subject.components.burnable!.Ignite(undefined, context.killer as never);
      } else if (kind === 'inspect') {
        statuses.push(subject.components.inspectable!.getstatus!(context.killer as never));
      } else if (kind === 'component') {
        subject.components.burnable!.Extinguish();
      } else if (kind === 'call') {
        const [, method, ...args] = list as unknown as [string, 'StartFadeTimer', number];
        subject[method](...args);
      } else {
        throw new Error(`Unknown step ${kind}`);
      }
    }
    const mutant = 'mutatedhound#1';
    const risen = scene.operations.find(op => op.entity === mutant)?.tick ?? Infinity;
    // The mutant goes its own way once it stands there: its howl is the last of the corpse's doing.
    const howls =
      scene.operations.find(op => op.entity === mutant && `${op.args?.[0]}`.endsWith('howl'))?.tick ?? risen;
    const recorded = scene.operations.slice(
      scene.operations.findIndex(op => op.kind === 'step' && op.name === 'hit') + 1,
    );
    const keeps =
      (shift: number, last: number) =>
      (entity: string, tick: number): boolean =>
        tick + shift >= start &&
        (entity === 'subject' || entity === 'houndcorpse#1' || (entity === mutant && tick + shift <= last));
    /** A corpse's ticks from its spawn: the hound's states before it are a tick apart each. */
    const sinceSpawn = (told: Line[]) => {
      const at = told.findIndex(([text]) => text === 'houndcorpse#1 SpawnPrefab');
      return told.map(([text, tick], i): Line => [text, at >= 0 && i > at ? tick - told[at][1] : tick]);
    };
    expectNear(
      sinceSpawn(
        lines
          .filter(([text, tick]) => keeps(start, howls + 1)(text.split(' ')[0], tick))
          .map(([text, tick]) => [text, tick + start]),
      ),
      sinceSpawn(sceneLines({ ...scene, operations: recorded }, WATCHED, keeps(0, howls))),
    );
    expect(saves.map(({ timer, ...save }) => ({ ...save, timer: timer !== undefined }))).toEqual(
      scene.operations
        .filter(op => op.kind === 'save')
        .map(({ value }) => {
          const { timer, ...save } = value as EntityPersistData;
          return { ...save, timer: timer !== undefined };
        }),
    );
    expect(statuses).toEqual(scene.operations.filter(op => op.kind === 'status').map(op => op.name));
    const dropped = scene.operations.flatMap(({ entity, name: event, data }) =>
      (entity === 'subject' || entity === 'houndcorpse#1') && event === 'loot_prefab_spawned'
        ? [(data as { loot: { entity: string } }).loot.entity.split('#')[0]]
        : [],
    );
    expect([...context.loot].sort()).toEqual(dropped.sort());
    if (name === 'hound-mutates') {
      expect(turned.get(spawned(mutant)!)).toBeCloseTo(90);
      expect(spawned(mutant)!.position.toArray()).toEqual(position.toArray());
    }
  } finally {
    context.dispose();
  }
});

it('leaves staler loot the less is left of it', async () => {
  const context = await setup();
  try {
    const inst = context.prefabs.spawn(HOUNDCORPSE_ID, position) as HoundCorpseInstance;
    inst.SetMeat(3);
    const SetPercent = vi.fn();
    inst.PushEvent('loot_prefab_spawned', { loot: { components: { perishable: { SetPercent } } } } as never);
    // The recorded perishchange of corpse-ruined.
    expect(SetPercent.mock.calls[0][0]).toBeCloseTo(0.49375);
  } finally {
    context.dispose();
  }
});

it('is eaten by a hound that has nothing to hunt', async () => {
  const context = await setup();
  try {
    const inst = context.prefabs.spawn(HOUNDCORPSE_ID, position) as HoundCorpseInstance;
    context.prefabs.spawn('hound', position.clone().add(new Vector3(3, 0, 0)));
    for (let tick = 0; tick < 300 && inst.meat === 18; tick++) {
      scheduler.advance(1 / 30);
    }
    expect(inst.meat).toBe(17);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and goes on mutating after c_save', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let records: readonly EntitySaveRecord[] = [];
  let id: string;
  try {
    const spawn = await executeDebugCommand(`c_spawn("${HOUNDCORPSE_ID}")`, inventory, p => context.registry.spawn(p));
    expect(spawn.ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${HOUNDCORPSE_ID}")`, inventory)).ok).toBe(false);
    const inst = context.corpse();
    id = inst.entityId!;
    inst.setRotation(-45);
    inst.corpse_loot = ['monstermeat', 'houndstooth'];
    inst.SetMeat(7);
    inst.SetNonGestaltCorpse();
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
      records = deserializeSave(json, SAVE_CATALOG).world.entities[HOUNDCORPSE_ID];
    });
    expect(command.ok).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [HOUNDCORPSE_ID]: records } as never);
    const inst = restored.corpse(id);
    expect(inst.position.toArray()).toEqual(position.toArray());
    expect(inst.rotation).toBeCloseTo(-45);
    expect([inst.meat, inst.meat_level]).toEqual([7, 2]);
    expect(inst.corpse_loot).toEqual(['monstermeat', 'houndstooth']);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'corpse', loop: false });
    for (let tick = 0; tick < 5 * 30 + 1 && !inst.IsMutating(); tick++) {
      scheduler.advance(1 / 30);
    }
    expect(inst.sg.stateName).toBe('corpse_prerift_mutate');
    expect(inst.GetPersistData()).toMatchObject({ is_reviving: true });
  } finally {
    restored.dispose();
  }
});
