import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { createMemo } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../componets/src/tileManager';
import { FRUITDRAGON_CONFIG as CONFIG } from '../src/generated/fruitdragon.schema';
import { FRUITDRAGON_ID as ID, FruitDragonInstance, fruitDragonPrefabs } from '../src/fruitdragon';
import { GRASSGEKKO_ID, GrassGekkoInstance, grassGekkoPrefabs } from '../src/grassgekko';
import { herdPrefabs } from '../src/herds';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const { tuning } = CONFIG;
const FRAME = 1 / 30;
/** AnimState:SetBuild as the dragon declares it to its display. */
const build = (inst: FruitDragonInstance) => {
  const declared = inst.sprite.sprite.value.appearance.get('archive-build');
  return declared?.kind === 'archive-build' ? declared.archive : undefined;
};

function setup(position: Vector3) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const unbindGrid = BindTileMapSize(8192);
  const tile = new TileTracker(() => position).tile.value;
  const displays = new PrefabDisplayGroup(new Scene());
  const scheduler = new GameTimeScheduler();
  const componentUpdates = new ComponentUpdates();
  const world = bindTestWorld(scheduler);
  const spawnLoot = vi.fn(() => undefined);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: key => createMemo(() => key.get() === tile),
  });
  prefabs.register(
    fruitDragonPrefabs({
      scheduler,
      componentUpdates,
      getWatchWorldContent: world.getWatchWorldContent,
      isWalkable: () => true,
      spawnLoot,
    }),
  );
  prefabs.register(
    grassGekkoPrefabs({
      scheduler,
      componentUpdates,
      getWatchWorldContent: world.getWatchWorldContent,
      getPlayers: () => [],
      isWalkable: () => true,
      spawnLoot,
      spawnPrefab: (prefab, at) => prefabs.spawn(prefab, at),
    }),
  );
  prefabs.register(herdPrefabs({ scheduler }));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.fruitDragons);
  const dragon = (at: Vector3) => {
    const inst = prefabs.spawn(ID, at);
    if (!(inst instanceof FruitDragonInstance)) {
      throw new Error('Expected a fruitdragon');
    }
    return inst;
  };
  return {
    registry,
    prefabs,
    scheduler,
    cycle: world.cycle,
    spawnLoot,
    dragon,
    gekko(at: Vector3) {
      const inst = prefabs.spawn(GRASSGEKKO_ID, at);
      if (!(inst instanceof GrassGekkoInstance)) {
        throw new Error('Expected a grassgekko');
      }
      return inst;
    },
    /** Game time in frames, so state timelines and animover run as they would each frame. */
    advance(seconds: number) {
      for (let t = 0; t < seconds - 1e-9; t += FRAME) {
        scheduler.advance(FRAME);
      }
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      componentUpdates.dispose();
      world.unbind();
      scheduler.dispose();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('spawns with c_spawn, refuses c_give, and c_save keeps a ripe dragon ripe', async () => {
  const position = new Vector3(3, 0, -6);
  const first = setup(position);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  let records;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, id => first.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const [spawned] = [...first.prefabs.instances(ID)].filter(inst => inst instanceof FruitDragonInstance);
    expect(CONFIG.tags.every(tag => spawned.hasTag(tag))).toBe(true);
    expect(spawned.sg.stateName).toBe('idle');

    spawned.MakeRipe(true);
    expect(build(spawned)).toBe(CONFIG.ripeBuild);
    expect(spawned.components.combat.defaultdamage).toBe(tuning.RIPE_DAMAGE);
    expect(spawned.components.inspectable.getstatus?.(spawned)).toBe('RIPE');

    let exported = '';
    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const saved = await executeDebugCommand('c_save()', inventory, undefined, () => {
      exported = serializeSave(
        template,
        {
          entities: { [ID]: first.registry.exportRecords()[ID] },
          inventory: inventory.exportSaved(),
          playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
          elapsedSeconds: first.scheduler.now,
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    records = deserializeSave(exported, SAVE_CATALOG).world.entities[ID];
    expect(records).toEqual([
      expect.objectContaining({
        components: expect.objectContaining({
          _is_ripe: true,
          health: { health: tuning.HEALTH, maxhealth: tuning.HEALTH },
        }),
      }),
    ]);
  } finally {
    first.dispose();
    inventory.dispose();
  }

  const second = setup(position);
  try {
    await second.registry.restoreAll({ [ID]: records! });
    const [restored] = [...second.prefabs.instances(ID)].filter(inst => inst instanceof FruitDragonInstance);
    expect(restored._is_ripe).toBe(true);
    expect(build(restored)).toBe(CONFIG.ripeBuild);
    expect(restored.components.combat.defaultdamage).toBe(tuning.RIPE_DAMAGE);
  } finally {
    second.dispose();
  }
});

it('wins a harmless challenge against another fruit dragon, which panics and loses its home', () => {
  const scene = setup(new Vector3(0, 0, 0));
  try {
    const winner = scene.dragon(new Vector3(0, 0, 0));
    const loser = scene.dragon(new Vector3(1, 0, 0));
    // Ripe challengers may win on their first challenge attack; math.random 0 also draws the fewest loops.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    winner.MakeRipe(true);
    winner.components.combat.SetTarget(loser);
    expect(winner._min_challenge_attacks).toBe(0);

    winner.PushEvent('doattack', { target: loser });
    scene.advance(FRAME);
    expect(winner.sg.stateName).toBe('challenge_attack_pre');
    // doattack suggests the challenger to the challenged dragon.
    expect(loser.components.combat.target).toBe(winner);

    scene.advance(3);
    // DoAttack(nil, nil, nil, nil, 0) hits for nothing.
    expect(loser.components.health.current.value).toBe(tuning.HEALTH);
    expect(loser.components.timer.TimerExists('panicing')).toBe(true);
    // combat.lua DoAttack pushes onattackother before GetAttacked: OnLostChallenge drops the loser's target, then the
    // harmless hit is blocked (no damage), and a panicking dragon's onblocked does not take the winner as its target.
    expect(loser.components.combat.target).toBeUndefined();
    expect(winner.components.combat.target).toBeUndefined();
    expect(['challenge_lose', 'idle']).toContain(loser.sg.stateName);
    expect(['challenge_win', 'idle']).toContain(winner.sg.stateName);
  } finally {
    scene.dispose();
  }
});

it('breathes a fire ring when ripe, lit from frame 16 to 37, then uses its plain attack on cooldown', () => {
  const scene = setup(new Vector3(0, 0, 0));
  try {
    const dragon = scene.dragon(new Vector3(0, 0, 0));
    const victim = scene.gekko(new Vector3(2, 0, 0));
    dragon.MakeRipe(true);

    dragon.PushEvent('doattack', { target: victim });
    scene.advance(FRAME);
    expect(dragon.sg.stateName).toBe('attack_fire');
    scene.advance(17 * FRAME);
    expect(dragon.light.json.value).toBeDefined();
    scene.advance(4 * FRAME);
    expect(dragon.components.timer.TimerExists('fire_cd')).toBe(true);
    expect(victim.components.health.current.value).toBeLessThan(victim.components.health.maximum.value);
    expect(victim.components.burnable.IsBurning()).toBe(true);
    scene.advance(17 * FRAME);
    expect(dragon.light.json.value).toBeUndefined();

    scene.advance(1);
    expect(dragon.sg.stateName).toBe('idle');
    dragon.PushEvent('doattack', { target: victim });
    scene.advance(FRAME);
    expect(dragon.sg.stateName).toBe('attack');
  } finally {
    scene.dispose();
  }
});

it('naps at night, unripening without a hot home and regenerating while asleep', () => {
  const scene = setup(new Vector3(0, 0, 0));
  try {
    const dragon = scene.dragon(new Vector3(0, 0, 0));
    dragon.MakeRipe(true);
    dragon.components.health.SetVal(tuning.HEALTH - 200);

    scene.cycle.set('night');
    scene.advance(tuning.NAP_REGEN_INTERVAL * 2 + CONFIG.sleeperTestPeriod * 2);
    expect(dragon.components.sleeper.IsAsleep()).toBe(true);
    // Sleeper_SleepTest queued the unripening; the sleep state's onsleep went to do_unripen.
    expect(dragon._is_ripe).toBe(false);
    expect(build(dragon)).toBe(CONFIG.build);
    expect(dragon.components.combat.defaultdamage).toBe(tuning.UNRIPE_DAMAGE);

    const asleep = dragon.components.health.current.value;
    scene.advance(4);
    expect(dragon.components.health.current.value).toBeCloseTo(asleep + 4 * tuning.NAP_REGEN_AMOUNT, 0);
  } finally {
    scene.dispose();
  }
});
