import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { configureVeggieEntity } from '../../packages/prefab/src/veggies';
import { testItem } from '../fixtures/testInventory';
import { CreateBufferedAction } from '../../packages/behaviours/src/bufferedaction';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';
import { performPickupAction } from '../../packages/stategraphs/src/pickup';
import { addComponent } from '../../packages/prefab/src/components';
import { Combat } from '../../packages/componets/src/combat';
import { Health } from '../../packages/componets/src/health';
import { StateGraphInstance } from '../../packages/stategraphs/src/stategraph';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpriteState, PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { bunnymanRegistration, BunnymanInstance } from '../../packages/prefab/src/bunnyman';
import { BUNNYMAN_CONFIG as CONFIG } from '../../packages/prefab/src/generated/bunnyman.schema';
import { PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { createClusterSaveZip } from '../../src/save/download';
import { serializeSave } from '../../src/save/serialize';
import { createPickupInventory } from '../fixtures/pickupFixture';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const spawnPosition = new Vector3(120, 0, -80);

let unbindMap: () => void;
beforeEach(() => {
  unbindMap = BindTileMapSize(2 ** 13);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  unbindMap();
  vi.unstubAllGlobals();
});

function setup() {
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);

  const active = createSignal(true);
  const sources = bindTestWorld();
  const bag = createPickupInventory();
  const physics = new World();
  const originTile = new TileTracker(() => new Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics,
    tickingarea: tile => createMemo(() => active.get() && tile.get() !== originTile),
  });
  const registry = new EntityRegistry([], prefabs, () => spawnPosition);
  const world = {
    getWatchWorldContent: sources.getWatchWorldContent,
    dropItem: vi.fn(),
    spawnItem: bag.entities.create.bind(bag.entities),
    restoreItem: bag.entities.restore.bind(bag.entities),
    getPoopPositions: () => [],
    isWalkable: () => true,
    FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }),
    spawnLoot: vi.fn(),
  };
  registerPrefabFamily({ prefabs, registry }, bunnymanRegistration, world);
  return {
    active,

    physics,
    definition: bunnymanRegistration.create(world)[ID],
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      bag.dispose();
      sources.unbind();
    },
  };
}

function getBunnyman(value: PrefabInstance | undefined): BunnymanInstance {
  if (!(value instanceof BunnymanInstance)) {
    throw new Error('The bunnyman is missing');
  }
  return value;
}

it('restores forced nightmare appearance and timer across tile sleep and wake', async () => {
  const world = setup();
  const record: EntitySaveRecord = {
    id: 'bunnyman-test',
    transform: { position: [120, 0, -80], rotationY: 0 },
    components: {
      health: { health: 175, maxhealth: CONFIG.health },
      named: { name: CONFIG.names[0] },
      timer: { timers: { forcenightmare: { timeleft: 30, initial_time: 30, paused: false } } },
    },
  };
  try {
    const {
      world: { entities },
    } = JSON.parse(await readFile(new URL('../../public/saves/Cluster_1/Caves.json', import.meta.url), 'utf8'));
    const legacy: EntitySaveRecord = entities[ID].find((r: EntitySaveRecord) => r.components.vampire);
    await world.registry.restoreAll({ [ID]: [record, legacy] });
    const legacyInst = getBunnyman(world.prefabs.get(legacy.id));
    const { inventory: legacyInventory, ...legacyState } = legacy.components;
    expect(legacyInst.GetPersistData()).toMatchObject(legacyState);
    expect(legacyInst.components.inventory.GetItems().length).toBe(Object.keys(legacyInventory?.items ?? {}).length);
    expect(legacyInst.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.clips.idle_loop.name, loop: true },
      source: { bank: CONFIG.bank, buildArchive: `${CONFIG.build}.zip` },
    });
    const inst = getBunnyman(world.prefabs.get(record.id));
    inst.components.acidinfusible.OnInfusedDirty(true, false);
    const smoke = [...(inst.children ?? [])].find(
      child => child instanceof PrefabInstance && child.prefab === 'acidsmoke_fx',
    );
    expect(smoke).toBeInstanceOf(PrefabInstance);
    if (!(smoke instanceof PrefabInstance)) {
      throw new Error('Missing acid smoke child');
    }
    expect(smoke.status.value).toBe(inst.status.value);
    for (let i = 0; i < 2; i++) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining(CONFIG.tags.filter(tag => tag !== '_named')));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: CONFIG.clips.idle_loop.name, loop: true },
        source: { bank: CONFIG.bank, buildArchive: `${CONFIG.override[2]}.zip` },
      });
      expect(inst.GetPersistData()).toMatchObject(record.components);
      if (i === 0) {
        world.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        expect(smoke.status.value).toBe('asleep');
        world.active.set(true);
        await settle();
        expect(inst.status.value).toBe('active');
        expect(smoke.status.value).toBe('active');
      }
    }
    for (const archive of [...CONFIG.animationArchives, `${CONFIG.override[2]}.zip`]) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/' + archive));
    }
  } finally {
    world.dispose();
  }
});
type Operation = { kind: string; name: string; tick: number; args: unknown[] };
type Step = {
  advance?: number;
  event?: string;
  goToState?: 'funnyidle' | 'refuse' | 'abandon' | 'attack' | 'eat';
  animationDone?: string;
  locomotor?: ['WalkInDirection' | 'RunInDirection', number] | ['Stop'];
  bufferedAction?: { name: 'PICKUP' | 'EAT' };
  removeTarget?: string;
  target?: string;
};
type Recording = {
  scenario: { name: string; replay?: { steps: Step[]; startTick: number; stategraphOnly: boolean } };
  replay?: { operations: Operation[]; secondsPerTick: number };
};
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/bunnyman.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };
it.each(
  recordings
    .filter(r =>
      [
        'master',
        'walk',
        'run',
        'pickup',
        'cancel',
        'eat',
        'attack',
        'cheer',
        'idle-variants',
        'sleep',
        'timeout',
        'brain',
      ].includes(r.scenario.name),
    )
    .map(r => [r.scenario.name, r] as const),
)('replays Lua bunnyman %s', async (_name, recording) => {
  const world = setup();
  const input = recording.scenario.replay!;
  const { operations, secondsPerTick: dt } = recording.replay!;
  const fruit = testItem({ itemId: 'carrot', count: 1 });
  configureVeggieEntity(fruit);
  const target = new PrefabInstance('replay-target', new SpriteState({ name: '', none: true }));
  try {
    scheduler.advance(input.startTick * dt);
    const transition = vi.spyOn(StateGraphInstance.prototype, 'goToState');
    const { PlayAnimation } = AnimPlayback.prototype;
    const play = vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (
      this: AnimPlayback,
      ...args
    ) {
      PlayAnimation.apply(this, args);
      this.pause();
    });
    const push = vi.spyOn(AnimPlayback.prototype, 'PushAnimation');
    await world.registry.spawn(ID);
    const inst = getBunnyman([...world.prefabs.instances(ID)][0]);
    const offset = inst
      .getPosition()
      .clone()
      .add(new Vector3(dstUnitsToWorld(1), 0, 0));
    fruit.setPosition(offset.x, offset.y, offset.z);
    target.copyPosition(offset);
    world.prefabs.track(target);
    const targetHealth = addComponent(target, 'health', Health, 100);
    addComponent(target, 'combat', Combat);
    const attacks: number[] = [];
    const attack = inst.components.combat.DoAttack.bind(inst.components.combat);
    vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((...args) => {
      attacks.push(tick);
      return attack(...args);
    });
    vi.spyOn(inst, 'random').mockReturnValue(0.5);
    if (input.stategraphOnly) {
      inst.StopBrain('replay');
    }
    const perform = inst.PerformBufferedAction.bind(inst);
    const commits: number[] = [];
    const wanderResults: string[] = [];
    let tick = 0;
    const commit = vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
      commits.push(tick);
      return perform();
    });
    for (const step of input.steps) {
      if (step.advance) {
        for (let i = 0; i < step.advance; i++) {
          scheduler.advanceTo((input.startTick + ++tick) * dt);
          if (
            !input.stategraphOnly &&
            operations.some(op => op.tick === tick && op.kind === 'visit' && op.name === 'Wander')
          ) {
            const nodes = [inst.brain!.bt!.root];
            for (const node of nodes) {
              nodes.push(...(node.children ?? []));
            }
            wanderResults.push(nodes.find(node => node.name === 'Wander')?.lastresult ?? '');
          }
        }
      } else if (step.event) {
        inst.PushEvent(step.event);
      } else if (step.locomotor) {
        if (step.locomotor[0] === 'Stop') {
          inst.components.locomotor.Stop();
        } else {
          inst.components.locomotor[step.locomotor[0]](step.locomotor[1]);
        }
      } else if (step.goToState) {
        inst.sg.goToState(step.goToState);
      } else if (step.animationDone === 'animqueueover') {
        // The looping idle never ends its queue: the recording calls it done.
        vi.spyOn(inst.animstate, 'AnimDone').mockReturnValueOnce(true);
        inst.PushEvent('animqueueover');
      } else if (step.animationDone) {
        if (inst.animstate.animation.value.loop) {
          vi.spyOn(inst.animstate, 'AnimDone').mockReturnValueOnce(true);
        }
        inst.animstate.resume();
        inst.animstate.SetTime(inst.animstate.length - dt / 2);
      } else if (step.target) {
        inst.components.combat.SetTarget(target);
      } else if (step.bufferedAction) {
        inst.PushBufferedAction(
          step.bufferedAction.name === 'EAT'
            ? CreateBufferedAction(inst, fruit, 'EAT')
            : new BufferedAction(
                'PICKUP',
                () => performPickupAction(fruit, inst),
                () => fruit.isValid(),
                { target: fruit, doer: inst },
              ),
        );
      } else if (step.removeTarget) {
        fruit.remove();
      }
    }
    const expected = operations.filter(o => o.kind === 'transition').map(o => o.name);
    expect(transition.mock.calls.map(([state]) => state)).toEqual(
      expected.filter(
        state =>
          !input.steps.some(
            s => s.bufferedAction && (s.bufferedAction.name === 'PICKUP' ? state === 'pickup' : state === 'eat'),
          ),
      ),
    );
    expect(play.mock.calls.slice(1).map(([clip, loop]) => [clip, !!loop])).toEqual(
      operations.filter(o => o.name === 'PlayAnimation').map(o => [o.args[0], !!o.args[1]]),
    );
    expect(push.mock.calls).toEqual(operations.filter(o => o.name === 'PushAnimation').map(o => o.args));
    expect(commits).toEqual(operations.filter(o => o.kind === 'actionCommit').map(o => o.tick));
    expect(attacks).toEqual(operations.filter(o => o.name === 'DoAttack').map(o => o.tick));
    expect(wanderResults).toEqual(
      operations
        .filter(op => op.kind === 'visit' && op.name === 'Wander')
        .map(op => (op.args[0] as { after: string }).after),
    );
    if (attacks.length) {
      expect(targetHealth.GetPercent()).toBeCloseTo((100 - CONFIG.damage) / 100);
    }
    if (commits.length) {
      expect(commit.mock.results[0]?.value === true).toBe(operations.find(o => o.kind === 'actionResult')?.args[0]);
    }
  } finally {
    vi.restoreAllMocks();
    world.dispose();
    if (!fruit.isRemoved) {
      fruit.remove();
    }
  }
});
it('round trips c_spawn and c_save with the forced nightmare timer', async () => {
  const world = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("bunnyman")', inventory, id => world.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("bunnyman")', inventory)).ok).toBe(false);
    const inst = getBunnyman([...world.prefabs.instances(ID)][0]);
    expect(CONFIG.names).toContain(inst.components.named.name);
    inst.PushEvent('ms_forcenightmarestate', { duration: 40 });
    inst.components.named.SetName(CONFIG.names[1]);
    let zip: Uint8Array | undefined;
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, async () => {
          const json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: world.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 40,
              playerTransform: { position: [120, 0, -80], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
          zip = await createClusterSaveZip(json, 'forest');
        })
      ).ok,
    ).toBe(true);
    const entries = unzipSync(zip!);
    const text = strFromU8(entries['Cluster_1/Master.json']);
    const { session } = JSON.parse(text) as { session: { playerFile: string } };
    const { player } = JSON.parse(strFromU8(entries[`Cluster_1/${session.playerFile}`])) as { player: unknown };
    const saved = deserializeSave(text, SAVE_CATALOG, player);
    const record = saved.world.entities[ID]![0];
    await reload.registry.restoreAll({ [ID]: [record] });
    const restored = getBunnyman(reload.prefabs.get(record.id));
    expect(record.id).toBe(world.registry.exportRecords()[ID]![0].id);
    expect(restored.position.toArray()).toEqual(inst.position.toArray());
    expect(restored.GetPersistData()).toMatchObject(record.components);
    expect(restored.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.clips.idle_loop.name, loop: true },
      source: { bank: CONFIG.bank, buildArchive: `${CONFIG.override[2]}.zip` },
    });
  } finally {
    world.dispose();
    reload.dispose();
    inventory.dispose();
  }
}, 20_000);
