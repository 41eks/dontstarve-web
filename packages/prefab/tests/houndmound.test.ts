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
import { recordedScene, sceneLines, traceScene, type Watched } from '../../../tests/fixtures/sceneReplay';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { ChildSpawner } from '../../componets/src/childspawner';
import { LootDropper } from '../../componets/src/lootdropper';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { corpsePrefabs, type HoundCorpseInstance } from '../src/corpses';
import { HOUNDMOUND_CONFIG as CONFIG } from '../src/generated/houndmound.schema';
import { type HoundInstance, houndPrefabs } from '../src/hound';
import { HOUNDMOUND_ID, type HoundmoundInstance, houndmoundPrefabs } from '../src/houndmound';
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
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new World(),
  });
  const loot: string[] = [];
  mockItemSpawner(prefab => void loot.push(prefab));
  prefabs.register(houndmoundPrefabs());
  prefabs.register(houndPrefabs());
  prefabs.register(corpsePrefabs());
  prefabs.register(worldFxPrefabs());
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  addPlayer(player);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.houndmounds);
  registry.registerPrefabs(PREFAB_DEFINITIONS.hounds);
  return {
    area,
    fetch,
    loot,
    player,
    prefabs,
    registry,
    world,
    spawn: () => prefabs.spawn(HOUNDMOUND_ID, position) as HoundmoundInstance,
    hounds: () => ['hound', 'icehound', 'firehound', 'mutatedhound'].flatMap(id => [...prefabs.instances(id)]),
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
it('loads a den with its art and its children, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  try {
    await context.registry.restoreAll({
      [HOUNDMOUND_ID]: [
        {
          id: 'saved:mound',
          prefab: HOUNDMOUND_ID,
          transform: { position: [3, 0, -6], rotationY: 0 },
          components: {
            health: { current: 120, maximum: CONFIG.health },
            childspawner: {
              childreninside: 2,
              childrenoutside: [],
              spawning: false,
              regening: true,
              queued_spawn: false,
              timetonextspawn: 0,
              timetonextregen: 170,
              emergencychildreninside: 0,
              otherchildreninside: { mutatedhound: 1 },
            },
          },
        },
      ],
    } as never);
    const inst = context.prefabs.get('saved:mound') as HoundmoundInstance;
    const check = () => {
      expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.components.health.currenthealth).toBe(120);
      expect(inst.components.childspawner.childname).toBe('hound');
    };
    check();
    expect(inst.components.childspawner.otherchildreninside).toEqual({ mutatedhound: 1 });
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, '/dst/data/anim/snow.zip']),
    );
    const play = vi.spyOn(SoundEmitter.prototype, 'PlaySound');
    const kill = vi.spyOn(SoundEmitter.prototype, 'KillSound');
    await context.area.visit(new Vector3(400, 0, 400));
    expect(inst.IsAsleep()).toBe(true);
    expect(kill).toHaveBeenCalledWith('loop');
    await context.area.visit(position);
    expect(inst.IsAsleep()).toBe(false);
    expect(play).toHaveBeenCalledWith(CONFIG.sounds.mound_LP.event, 'loop');
    check();
  } finally {
    context.dispose();
  }
});

/** What both sides tell of an entity beside its spawn. */
const WATCHED: readonly Watched[] = [
  ['AnimState:PlayAnimation', InstanceAnimState, 'PlayAnimation', inst => inst.AnimState],
  ['AnimState:PushAnimation', InstanceAnimState, 'PushAnimation', inst => inst.AnimState],
  ['childspawner:SpawnChild', ChildSpawner, 'SpawnChild', inst => inst.components.childspawner],
  ['childspawner:TakeOwnership', ChildSpawner, 'TakeOwnership', inst => inst.components.childspawner],
  ['childspawner:GoHome', ChildSpawner, 'GoHome', inst => inst.components.childspawner],
  ['childspawner:StartSpawning', ChildSpawner, 'StartSpawning', inst => inst.components.childspawner],
  ['childspawner:SetRareChild', ChildSpawner, 'SetRareChild', inst => inst.components.childspawner],
  ['lootdropper:DropLoot', LootDropper, 'DropLoot', inst => inst.components.lootdropper],
  ['Remove', PrefabInstance, 'remove', inst => inst],
];

it.each(['mound-releases', 'mound-guards', 'mound-killed', 'hounds-go-home', 'mutated-goes-home', 'mound-asleep'])(
  'goes as recorded: %s',
  async name => {
    const scene = await recordedScene(HOUNDMOUND_ID, name);
    const context = await setup();
    try {
      // Before the den is there: its childspawner keeps math.random from then on.
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const mound = context.spawn();
      const { childspawner } = mound.components;
      // What the recorded den drew: its number of hounds and the time to each next one.
      const fields = scene.states![0].entities[0].fields!;
      childspawner.SetMaxChildren(fields['components.childspawner.maxchildren'] as number);
      const times = scene.operations.flatMap(({ name: call, args }) =>
        call === 'worldsettingstimer:StartTimer' && args![0] === 'ChildSpawner_SpawnPeriod' ? [args![1] as number] : [],
      );
      vi.spyOn(childspawner, 'GetTimeToNextSpawn').mockImplementation(() => times.shift()!);
      // A hound that hunts goes its own way: the scenes here are the den's.
      context.player.setPosition(500, 0, 500);
      const entities: [string, PrefabInstance][] = [
        ['subject', mound],
        ['player', context.player],
      ];
      if (name === 'mutated-goes-home') {
        entities.push(['stray', context.prefabs.spawn('mutatedhound', position.clone().add(new Vector3(2, 0, 0)))!]);
        context.world.cycle.set('night');
      }
      const { lines, advance, spawned } = traceScene(WATCHED, entities);
      const named = (id: string) => entities.find(([known]) => known === id)?.[1] ?? spawned(id)!;
      const states: unknown[] = [];
      const saves: EntityPersistData[] = [];
      for (const step of scene.steps) {
        const [[kind, value]] = Object.entries(step) as [string, unknown][];
        const list = value as never[];
        if (kind === 'advance') {
          advance(value as number);
        } else if (kind === 'save') {
          saves.push(mound.GetPersistData());
        } else if (kind === 'hit') {
          mound.components.combat.GetAttacked(context.player as never, list[2]);
        } else if (kind === 'sleep') {
          const inst = named(value as string);
          vi.spyOn(inst, 'IsAsleep').mockReturnValue(true);
          inst.OnEntitySleep?.(inst);
          if (inst === mound) {
            childspawner.OnEntitySleep();
          }
        } else if (kind === 'wake') {
          vi.spyOn(mound, 'IsAsleep').mockReturnValue(false);
          mound.OnEntityWake!(mound);
          childspawner.OnEntityWake();
        } else if (kind === 'remove') {
          named(value as string).remove();
        } else if (kind === 'nextPhase') {
          context.world.cycle.set('dusk');
        } else if (kind === 'component') {
          const [, , method, ...args] = list as unknown as [string, string, 'SpawnChild', ...unknown[]];
          (childspawner[method] as (...given: unknown[]) => void)(
            ...args.map(arg => (arg === 'stray' ? named('stray') : arg)),
          );
        } else {
          throw new Error(`Unknown step ${kind}`);
        }
        states.push(
          mound.isValid()
            ? [
                childspawner.childreninside,
                childspawner.numchildrenoutside,
                childspawner.rarechildchance,
                childspawner.otherchildreninside && { ...childspawner.otherchildreninside },
              ]
            : undefined,
        );
      }
      // The den's own doing, and who comes and goes; what a hound does outside is hound.test.ts's.
      const first = scene.operations.findIndex(op => op.kind === 'step');
      const tells = ([text]: readonly [string, number]) =>
        text.startsWith('subject ') || / (SpawnPrefab|Remove)$/.test(text);
      const ofDen = (entity: string) => !/^(houndstooth|boneshard|collapse)/.test(entity);
      expectNear(
        lines.filter(([text]) => ofDen(text)).filter(tells),
        sceneLines({ ...scene, operations: scene.operations.slice(first + 1) }, WATCHED, ofDen).filter(tells),
      );
      expect(states).toEqual(
        scene.states!.map(({ entities: [{ fields: kept }] }) =>
          kept
            ? [
                kept['components.childspawner.childreninside'],
                kept['components.childspawner.numchildrenoutside'],
                kept['components.childspawner.rarechildchance'],
                kept['components.childspawner.otherchildreninside'],
              ]
            : undefined,
        ),
      );
      const kept = ({ childspawner: saved }: EntityPersistData) => ({
        childreninside: saved!.childreninside,
        // Lua leaves an empty list out.
        outside: saved!.childrenoutside !== undefined && saved!.childrenoutside.length !== 0,
        spawning: saved!.spawning,
        regening: saved!.regening,
        queued_spawn: saved!.queued_spawn,
        others: saved!.otherchildreninside !== undefined,
      });
      expect(saves.map(kept)).toEqual(
        scene.operations.filter(op => op.kind === 'save').map(({ value }) => kept(value as EntityPersistData)),
      );
      const dropped = scene.operations.flatMap(({ entity, name: event, data }) =>
        entity === 'subject' && event === 'loot_prefab_spawned'
          ? [(data as { loot: { entity: string } }).loot.entity.split('#')[0]]
          : [],
      );
      expect([...context.loot].sort()).toEqual(dropped.sort());
    } finally {
      context.dispose();
    }
  },
);

it.each([
  ['summer', 0.05, 'firehound'],
  ['winter', 0.05, 'icehound'],
  ['spring', 0.05, 'icehound'],
  ['summer', 0.9, 'hound'],
] as const)('sends its hounds out against who strikes it: in %s, rolling %d, a %s', async (season, roll, guard) => {
  const context = await setup();
  try {
    context.world.cycles.set(100);
    context.world.season.set({ ...context.world.season.value, season });
    const mound = context.spawn();
    const { childspawner, combat, hauntable } = mound.components;
    expect([childspawner.rarechild, childspawner.rarechildchance]).toEqual(
      season === 'spring' ? [undefined, 0] : [season === 'winter' ? 'icehound' : 'firehound', 0.2],
    );
    childspawner.SetRareChild(undefined, 0);
    context.player.setPosition(position.x + 2, 0, position.z);
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    vi.spyOn(combat, 'CanTarget').mockReturnValue(true);
    const inside = childspawner.childreninside;
    combat.GetAttacked(context.player as never, 10);
    expect(context.hounds().map(({ prefab }) => prefab)).toEqual(Array(inside).fill(guard));
    expect(childspawner.childreninside).toBe(0);
    for (const hound of context.hounds() as HoundInstance[]) {
      expect(hound.components.homeseeker!.home).toBe(mound);
    }
    // Empty, it has no hound to haunt out.
    expect(hauntable.onhaunt?.(mound as never, context.player as never)).toBeFalsy();
  } finally {
    context.dispose();
  }
});

it('takes back the hound that rises from a corpse of one of its own', async () => {
  const context = await setup();
  try {
    const mound = context.spawn();
    const corpse = context.prefabs.spawn('houndcorpse', position) as HoundCorpseInstance;
    corpse.components.entitytracker.TrackEntity('hound_home', mound);
    const mutant = context.prefabs.spawn('mutatedhound', position) as HoundInstance;
    mutant.LoadCorpseData!(corpse);
    expect(mutant.components.homeseeker!.home).toBe(mound);
    expect(mound.components.childspawner.childrenoutside.has(mutant)).toBe(true);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save with its hounds', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  try {
    const spawn = await executeDebugCommand(`c_spawn("${HOUNDMOUND_ID}")`, inventory, p => context.registry.spawn(p));
    expect(spawn.ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${HOUNDMOUND_ID}")`, inventory)).ok).toBe(false);
    const mound = [...context.prefabs.instances(HOUNDMOUND_ID)][0] as HoundmoundInstance;
    mound.components.health.SetVal(99);
    mound.components.childspawner.SetMaxChildren(3);
    mound.components.childspawner.SpawnChild();
    mound.components.childspawner.otherchildreninside = { mutatedhound: 1 };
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
    await restored.registry.restoreAll({
      [HOUNDMOUND_ID]: entities[HOUNDMOUND_ID],
      hound: entities.hound,
    } as never);
    const mound = [...restored.prefabs.instances(HOUNDMOUND_ID)][0] as HoundmoundInstance;
    expect(mound.position.toArray()).toEqual(position.toArray());
    expect(mound.components.health.currenthealth).toBe(99);
    const { childspawner } = mound.components;
    expect([childspawner.childreninside, childspawner.numchildrenoutside]).toEqual([2, 1]);
    expect(childspawner.otherchildreninside).toEqual({ mutatedhound: 1 });
    const [hound] = restored.hounds() as HoundInstance[];
    expect(hound.components.homeseeker!.home).toBe(mound);
    expect(mound.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
  } finally {
    restored.dispose();
  }
});
