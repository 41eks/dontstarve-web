import { worldMap } from '../fixtures/worldMap';
import { mockFxSpawner } from '../fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, WORLD_SCALE } from '../../packages/animation/src/units';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { Combat } from '../../packages/componets/src/combat';
import { smallHash } from '../../packages/animation/src/animationArchive';
import { LocoMotor } from '../../packages/componets/src/locomotor';
import { PhysicsState } from '../../packages/componets/src/physicsState';
import { ElectricAttacks } from '../../packages/componets/src/electricattacks';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Follower } from '../../packages/componets/src/follower';
import { Health } from '../../packages/componets/src/health';
import { HomeSeeker } from '../../packages/componets/src/homeseeker';
import { Leader } from '../../packages/componets/src/leader';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { SpriteResources } from '../../packages/display/src';
import { inventorySlotAddress, type ItemEntity } from '../../packages/inventory/src';
import { addComponent } from '../../packages/prefab/src/components';
import { SpawnPrefab } from '../../packages/prefab/src/SpawnPrefab';
import { SPIDER_CONFIG as CONFIG } from '../../packages/prefab/src/generated/spider.schema';
import { SPIDER_WARRIOR_CONFIG as WARRIOR } from '../../packages/prefab/src/generated/spider_warrior.schema';
import { SPIDER_HEALER_CONFIG as HEALER } from '../../packages/prefab/src/generated/spider_healer.schema';
import { SPIDER_DROPPER_CONFIG as DROPPER } from '../../packages/prefab/src/generated/spider_dropper.schema';
import { SPIDER_HIDER_CONFIG as HIDER } from '../../packages/prefab/src/generated/spider_hider.schema';
import { SPIDER_SPITTER_CONFIG as SPITTER } from '../../packages/prefab/src/generated/spider_spitter.schema';
import { SPIDER_WATER_CONFIG as WATER } from '../../packages/prefab/src/generated/spider_water.schema';
import { SPIDER_MOON_CONFIG as MOON } from '../../packages/prefab/src/generated/spider_moon.schema';
import { MUTATOR_WATER_CONFIG as MUTATOR } from '../../packages/prefab/src/generated/mutator_water.schema';
import { ACTION_FNS, createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { GROUND_ART_DEFINITIONS } from '../../packages/prefab/src/groundItems';
import { CreateBufferedAction } from '../../packages/behaviours/src/bufferedaction';
import { UseShield } from '../../packages/behaviours/src/useshield';
import { Timer } from '../../packages/componets/src/timer';
import { SpiderWebSpitInstance, spiderWebSpitPrefabs } from '../../packages/prefab/src/spider_web_spit';
import {
  MOONSPIDER_SPIKE_ID,
  moonspiderSpikePrefabs,
  type MoonspiderSpikeInstance,
} from '../../packages/prefab/src/moonspider_spike';
import { LuaMath } from '../../packages/prefab/src/util';
import { Inventory } from '../../packages/componets/src/inventory';
import { LUA_EQUIPSLOTS } from '../../packages/inventory/src/creatureInventory';
import type { EquipmentKind } from '../../packages/inventory/src';
import type { EntitySaveRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpiderInstance } from '../../packages/prefab/src/spider';
import { SpriteState } from '../../packages/display/src/spriteState';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';
import type { SpiderGraph, SpiderStateName } from '../../packages/stategraphs/src/SGspider';
import { createSignal } from '../../packages/signals/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';
import { testPlayer } from '../fixtures/testPlayer';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const home = { name: 'home', x: 4, y: 0, z: -5 };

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
  const worldContent = bindTestWorld(area.query);
  // Night: ShouldSleep holds off until a test sets the day.
  worldContent.cycle.set('night');
  const light = { level: 0 };
  /** TheWorld.Map: land everywhere, or ocean everywhere while `ocean.value` is set. */
  const ocean = { value: false };
  worldMap({
    IsAboveGroundAtPoint: (_x, _y, _z, allow_water) => !ocean.value || allow_water === true,
    IsLandTileAtPoint: () => !ocean.value,
    IsOceanTileAtPoint: () => ocean.value,
    IsOceanAtPoint: () => ocean.value,
    IsPassableAtPoint: (_x, _y, _z, allow_water) => !ocean.value || allow_water === true,
    IsVisualGroundAtPoint: () => !ocean.value,
    GetTile: () => 0,
    GetTileAtPoint: () => 0,
  });
  /**
   * SpawnPrefab of a transient fx.lua prefab: its ID, point, Transform:SetScale, the game time it was spawned at and
   * AnimState:SetScale.
   */
  const fxSpawns: [string, Vector3, readonly number[] | undefined, number, readonly number[] | undefined][] = [];
  mockFxSpawner((prefab, at) => {
    const spawned: (typeof fxSpawns)[number] = [prefab, at.clone(), undefined, scheduler.now, undefined];
    fxSpawns.push(spawned);
    const inst = new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));
    vi.spyOn(inst, 'setScale').mockImplementation(((...scale: number[]) => void (spawned[2] = scale)) as never);
    vi.spyOn(inst.AnimState, 'SetScale').mockImplementation(
      ((...scale: number[]) => void (spawned[4] = scale)) as never,
    );
    return inst;
  });
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
    { cameraHeading: createSignal(0) },
    () => light.level,
  );
  // spider_web_spit.lua's spits, which the spitter's weapon spawns through the world's SpawnPrefab.
  world.prefabs.register(spiderWebSpitPrefabs());
  // moonspider_spike.lua's spikes, which the moon spider's DoSpikeAttack spawns: each with the game time it was made
  // and its AnimState:OverrideSymbol calls.
  const spikes: [MoonspiderSpikeInstance, number, string[][]][] = [];
  const spike = moonspiderSpikePrefabs()[MOONSPIDER_SPIKE_ID];
  world.prefabs.register({
    [MOONSPIDER_SPIKE_ID]: {
      ...spike,
      fn: (at, sprites) => {
        const inst = spike.fn(at, sprites);
        const overrides: string[][] = [];
        const overrideSymbol = inst.AnimState.OverrideSymbol.bind(inst.AnimState);
        vi.spyOn(inst.AnimState, 'OverrideSymbol').mockImplementation((...args) => {
          overrides.push(args);
          overrideSymbol(...args);
        });
        spikes.push([inst, scheduler.now, overrides]);
        return inst;
      },
    },
  });
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    fetch,
    fxSpawns,
    inventory,
    light,
    ocean,
    registry,
    spikes,
    world,
    worldContent,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    spider(id?: string, prefab: string = CONFIG.prefab) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(prefab).next().value;
      if (!(inst instanceof SpiderInstance)) {
        throw new Error('Expected a spider in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      worldContent.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * spider.lua's prefabs, whose create_common is the same: the spider, warrior, dropper, healer, hider, spitter, water and
 * moon spider, each with the ANIM archive that holds its bank (the hider's spider_hider bank is in ds_spider_caves, the
 * spitter's spider_spitter bank in ds_spider2_caves, the moon spider's spider_moon bank in ds_spider_moon).
 */
const PREFABS = [
  [CONFIG.prefab, CONFIG, CONFIG.animationArchives[0]],
  [WARRIOR.prefab, WARRIOR, WARRIOR.animationArchives[0]],
  [DROPPER.prefab, DROPPER, DROPPER.animationArchives[0]],
  [HEALER.prefab, HEALER, HEALER.animationArchives[0]],
  [HIDER.prefab, HIDER, HIDER.buildArchive],
  [SPITTER.prefab, SPITTER, SPITTER.buildArchive],
  [WATER.prefab, WATER, WATER.animationArchives[0]],
  [MOON.prefab, MOON, MOON.animationArchives[1]],
] as const;

const saved = (id: string, maxhealth: number = CONFIG.health): EntitySaveRecord => ({
  id,
  transform,
  components: {
    perishable: { time: CONFIG.perishTime, paused: true },
    health: { health: 80, maxhealth },
    knownlocations: { locations: [home] },
  },
});

it.each(PREFABS)(
  'loads a saved %s idle and looping, with its tags, bank, build and requested art',
  async (prefab, config, animationArchive) => {
    const context = await setup();
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    try {
      await context.registry.restoreAll({ [prefab]: [saved(`saved:${prefab}`, config.health)] });
      const spider = context.spider(`saved:${prefab}`);
      const sprite = () => spider.sprite.sprite.value;
      expect(spider.prefab).toBe(prefab);
      expect(spider.listTags()).toEqual(expect.arrayContaining([...config.tags]));
      expect(spider.components.health.maxhealth).toBe(config.health);
      expect(spider.components.health.currenthealth).toBe(80);
      expect(spider.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
      expect(spider.components.perishable.timer.value.status).toBe('paused');
      expect(spider.sg.stateName).toBe('idle');
      expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
      // create_common's AnimState:SetBank(bank) and SetBuild(build), over the prefab's ANIM archives.
      expect(sprite().source).toMatchObject({ bank: config.bank, buildArchive: config.buildArchive });
      await vi.waitFor(() => expect(spider.sprite.loaded).toBe(true));
      expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
        expect.arrayContaining([
          // Every ANIM archive the spider declared, whichever holds its bank.
          expect.objectContaining({
            buildArchives: expect.arrayContaining([config.buildArchive]),
            bank: config.bank,
          }),
        ]),
      );
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining([`/dst/data/anim/${animationArchive}`, `/dst/data/anim/${config.buildArchive}`]),
      );

      // Asleep in its tile, it keeps its clip and health; woken, it is idle again in the same art.
      await context.area.visit(new Vector3(250, 0, 250));
      await vi.waitFor(() => expect(spider.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(spider.status.value).toBe('active'));
      expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
      expect(spider.components.health.currenthealth).toBe(80);
    } finally {
      context.dispose();
    }
  },
);

it('cowers in strong light, and sleeps by day and wakes at dusk with SGspider sleep states', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider")')).ok).toBe(true);
    const spider = context.spider();
    spider.StopBrain('test');
    context.light.level = 1;
    (spider.sg as SpiderGraph).goToState('idle');
    expect(spider.AnimState.IsCurrentAnimation(CONFIG.clips.cower.name)).toBe(true);
    scheduler.advance(CONFIG.clipSeconds.cower);
    expect(spider.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.cower_loop.name, loop: true });
    context.light.level = 0;
    (spider.sg as SpiderGraph).goToState('idle');
    expect(spider.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });

    // ShouldSleep: TheWorld.state.iscaveday with nothing to keep it awake; the sleeper test runs each period.
    context.worldContent.cycle.set('day');
    for (let i = 0; i < 40 && spider.sg.stateName !== 'sleeping'; i++) {
      scheduler.advance(1);
    }
    expect(spider.components.sleeper?.IsAsleep()).toBe(true);
    expect(spider.components.inventoryitem.canbepickedup).toBe(true);
    // OnIsCaveDay(false): the dusk wakes it at once.
    context.worldContent.cycle.set('dusk');
    expect(spider.components.sleeper?.IsAsleep()).toBe(false);
    expect(spider.components.inventoryitem.canbepickedup).toBe(false);
  } finally {
    context.dispose();
  }
});

it('gives a spider warrior create_warrior stats and wakes it by day for a target within its wake radius', async () => {
  const context = await setup();
  const player = new PrefabInstance('player', new SpriteState({ name: '', none: true }));
  try {
    expect((await context.command('c_spawn("spider_warrior")')).ok).toBe(true);
    const warrior = context.spider(undefined, WARRIOR.prefab);
    const { combat, health, locomotor, sanityaura } = warrior.components;
    expect(warrior.hasTag('spider_warrior')).toBe(true);
    expect(health.maxhealth).toBe(WARRIOR.health);
    expect(combat.defaultdamage).toBe(WARRIOR.combat.damage);
    // SetAttackPeriod(SPIDER_WARRIOR_ATTACK_PERIOD + math.random() * 2) per spawn.
    expect(combat.min_attack_period).toBeGreaterThanOrEqual(WARRIOR.combat.attackPeriod.base);
    expect(combat.min_attack_period).toBeLessThan(
      WARRIOR.combat.attackPeriod.base + WARRIOR.combat.attackPeriod.random,
    );
    expect([combat.attackrange, combat.hitrange]).toEqual([
      dstUnitsToWorld(WARRIOR.combat.attackRange),
      dstUnitsToWorld(WARRIOR.combat.hitRange),
    ]);
    expect([locomotor.walkspeed, locomotor.runspeed]).toEqual([
      dstUnitsToWorld(WARRIOR.locomotor.walkspeed),
      dstUnitsToWorld(WARRIOR.locomotor.runspeed),
    ]);
    expect(sanityaura.aura).toBe(WARRIOR.sanityAura);
    expect(warrior.recipe).toBe(WARRIOR.recipe);
    expect(warrior.SoundPath(warrior, 'Jump')).toBe(`${WARRIOR.soundPath}Jump`);

    // ShouldSleep by day with nothing near; ShouldWake's spider_warrior branch: FindTarget within its wake radius.
    warrior.StopBrain('test');
    context.worldContent.cycle.set('day');
    for (let i = 0; i < 40 && !warrior.components.sleeper?.IsAsleep(); i++) {
      scheduler.advance(1);
    }
    expect(warrior.components.sleeper?.IsAsleep()).toBe(true);
    for (const tag of ['_combat', '_health', 'character', 'player']) {
      player.addTag(tag);
    }
    addComponent(player, 'health', Health).SetMaxHealth(100);
    addComponent(player, 'combat', Combat);
    const sleeper = warrior.components.sleeper!;
    expect(sleeper.waketestfn(warrior, 'day')).toBe(false);
    player.copyPosition(position.clone().add(new Vector3(dstUnitsToWorld(WARRIOR.combat.wakeRadius - 1), 0, 0)));
    context.world.prefabs.track(player);
    // Before any retarget gives it a combat target, the wake test finds the player itself.
    expect(warrior.components.combat.target).toBeUndefined();
    expect(sleeper.waketestfn(warrior, 'day')).toBe(true);
    for (let i = 0; i < 40 && sleeper.IsAsleep(); i++) {
      scheduler.advance(1);
    }
    expect(sleeper.IsAsleep()).toBe(false);
  } finally {
    player.remove();
    context.dispose();
  }
});

it('gives a spider dropper the warrior stats under its spider_warrior tag, and mutator_dropper', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider_dropper")')).ok).toBe(true);
    const dropper = context.spider(undefined, DROPPER.prefab);
    const { combat, health, locomotor, sanityaura } = dropper.components;
    expect(dropper.hasTag('spider_warrior')).toBe(true);
    expect(health.maxhealth).toBe(DROPPER.health);
    expect(combat.defaultdamage).toBe(DROPPER.combat.damage);
    expect(combat.min_attack_period).toBeGreaterThanOrEqual(DROPPER.combat.attackPeriod.base);
    expect(combat.min_attack_period).toBeLessThan(
      DROPPER.combat.attackPeriod.base + DROPPER.combat.attackPeriod.random,
    );
    expect([combat.attackrange, combat.hitrange]).toEqual([
      dstUnitsToWorld(DROPPER.combat.attackRange),
      dstUnitsToWorld(DROPPER.combat.hitRange),
    ]);
    expect([locomotor.walkspeed, locomotor.runspeed]).toEqual([
      dstUnitsToWorld(DROPPER.locomotor.walkspeed),
      dstUnitsToWorld(DROPPER.locomotor.runspeed),
    ]);
    expect(sanityaura.aura).toBe(DROPPER.sanityAura);
    expect(dropper.recipe).toBe(DROPPER.recipe);
    // SoundPath treats it as a warrior.
    expect(dropper.SoundPath(dropper, 'scream')).toBe(`${WARRIOR.soundPath}scream`);
  } finally {
    context.dispose();
  }
});

it('gives a spider healer create_healer stats and its heal on the cooldown its last DoHeal started', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider_healer")')).ok).toBe(true);
    const healer = context.spider(undefined, HEALER.prefab);
    const { combat, health, locomotor, sanityaura } = healer.components;
    expect(healer.hasTag('spider_healer')).toBe(true);
    expect(health.maxhealth).toBe(HEALER.health);
    expect(combat.defaultdamage).toBe(HEALER.combat.damage);
    expect(combat.min_attack_period).toBe(HEALER.combat.attackPeriod);
    expect([locomotor.walkspeed, locomotor.runspeed]).toEqual([
      dstUnitsToWorld(HEALER.locomotor.walkspeed),
      dstUnitsToWorld(HEALER.locomotor.runspeed),
    ]);
    expect(sanityaura.aura).toBe(HEALER.sanityAura);
    expect(healer.recipe).toBe(HEALER.recipe);
    expect(healer.SoundPath(healer, 'heal')).toBe(`${HEALER.soundPath}heal`);

    // healtime is not saved and starts unset; DoHeal sets it, and doattack attacks until the cooldown has passed.
    healer.StopBrain('test');
    const target = new PrefabInstance('target', new SpriteState({ name: '', none: true }));
    target.copyPosition(position);
    context.world.prefabs.track(target);
    healer.DoHeal!(healer);
    expect(healer.healtime).toBe(scheduler.now);
    // SG events are buffered until the graph next updates, as SGManager handles them.
    healer.PushEvent('doattack', { target });
    context.world.update(1 / 30);
    expect(healer.sg.stateName).toBe('attack');
    scheduler.advance(HEALER.heal.cooldown);
    // idle's random timeout may have gone to taunt meanwhile, which is busy and ignores doattack.
    (healer.sg as SpiderGraph).goToState('idle');
    healer.PushEvent('doattack', { target });
    context.world.update(1 / 30);
    expect(healer.sg.stateName).toBe('heal');
    target.remove();
  } finally {
    context.dispose();
  }
});

it('gives a spider hider create_hider stats, and its shield takes a quarter of the damage', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider_hider")')).ok).toBe(true);
    const hider = context.spider(undefined, HIDER.prefab);
    const { combat, health, locomotor, sanityaura } = hider.components;
    expect(health.maxhealth).toBe(HIDER.health);
    expect([combat.defaultdamage, combat.min_attack_period]).toEqual([HIDER.combat.damage, HIDER.combat.attackPeriod]);
    expect([locomotor.walkspeed, locomotor.runspeed]).toEqual([
      dstUnitsToWorld(HIDER.locomotor.walkspeed),
      dstUnitsToWorld(HIDER.locomotor.runspeed),
    ]);
    expect(sanityaura.aura).toBe(HIDER.sanityAura);
    expect(hider.recipe).toBe(HIDER.recipe);
    expect(hider.SoundPath(hider, 'scream')).toBe(`${HIDER.soundPath}scream`);

    // health:SetAbsorptionAmount(SPIDER_HIDER_SHELL_ABSORB) in shield, 0 once it leaves.
    hider.StopBrain('test');
    const graph = hider.sg as SpiderGraph;
    graph.goToState('shield');
    expect(hider.AnimState.IsCurrentAnimation(HIDER.clips.hide.name)).toBe(true);
    scheduler.advance(HIDER.clipSeconds.hide + 1 / 30);
    expect(hider.AnimState.IsCurrentAnimation(HIDER.clips.hide_loop.name)).toBe(true);
    health.DoDelta(-100);
    expect(health.currenthealth).toBe(HIDER.health - 100 * (1 - HIDER.shellAbsorb));
    graph.goToState('shield_end');
    health.DoDelta(-100);
    expect(health.currenthealth).toBe(HIDER.health - 100 * (1 - HIDER.shellAbsorb) - 100);
  } finally {
    context.dispose();
  }
});

it('gives a moon spider create_moon stats, and its spike hits through the spider combat and breaks', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider_moon")')).ok).toBe(true);
    const moon = context.spider(undefined, MOON.prefab);
    moon.StopBrain('test');
    const { combat, health, locomotor, sanityaura } = moon.components;
    expect(['spider_moon', 'lunar_aligned', 'soulless'].every(tag => moon.hasTag(tag))).toBe(true);
    expect(health.maxhealth).toBe(MOON.health);
    expect([combat.defaultdamage, combat.min_attack_period]).toEqual([MOON.combat.damage, MOON.combat.attackPeriod]);
    expect([combat.attackrange, combat.hitrange]).toEqual([
      dstUnitsToWorld(MOON.combat.attackRange),
      dstUnitsToWorld(MOON.combat.hitRange),
    ]);
    expect([locomotor.walkspeed, locomotor.runspeed]).toEqual([
      dstUnitsToWorld(MOON.locomotor.walkspeed),
      dstUnitsToWorld(MOON.locomotor.runspeed),
    ]);
    expect(sanityaura.aura).toBe(MOON.sanityAura);
    expect(moon.recipe).toBe(MOON.recipe);
    expect((moon.sg as SpiderGraph).mem).toMatchObject({ nocorpse: true, nolunarmutate: true });
    // spider_moon_common_init: the spider_white web symbol and Transform:SetScale(1.25, 1.25, 1.25).
    expect(moon.scale.toArray()).toEqual([MOON.scale, MOON.scale, MOON.scale]);
    expect(moon.AnimState.json.value.overrides.get(smallHash(MOON.webSymbol.symbol))?.sources).toEqual([
      { archive: MOON.webSymbol.archive, symbol: smallHash(MOON.webSymbol.symbol) },
    ]);

    // moonspider_spike.lua: StartAttack after math.random() * .25 s hits what stands on the spike through the spider's
    // combat at SPIDER_MOON_SPIKE_DAMAGE, then KillSpike after 2 + math.random() * .5 s hits again, plays spike_pst
    // and removes the spike two frames after it ends. Neither hit changes the spider's own damage.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const target = new PrefabInstance('target', new SpriteState({ name: '', none: true }));
    target.copyPosition(position);
    target.addTag('_combat');
    addComponent(target, 'health', Health).SetMaxHealth(100);
    addComponent(target, 'combat', Combat);
    context.world.prefabs.track(target);
    const spike = context.world.prefabs.spawn(MOONSPIDER_SPIKE_ID, position.clone()) as MoonspiderSpikeInstance;
    spike.SetOwner!(spike, moon);
    expect(spike.spider).toBe(moon);
    scheduler.advance(4 / 30); // 0.25 * 0.5 s, on a whole tick.
    expect(spike.AnimState.IsCurrentAnimation('spike_pre')).toBe(true);
    expect(target.components.health!.currenthealth).toBe(100 - MOON.spikeDamage);
    expect(combat.defaultdamage).toBe(MOON.combat.damage);
    scheduler.advance(68 / 30); // 2 + 0.5 * 0.5 s.
    expect(spike.AnimState.IsCurrentAnimation('spike_pst')).toBe(true);
    expect(target.components.health!.currenthealth).toBe(100 - 2 * MOON.spikeDamage);
    scheduler.advance(spike.AnimState.GetCurrentAnimationLength() + 2 / 30);
    expect(spike.isRemoved).toBe(true);
    target.remove();
  } finally {
    context.dispose();
  }
});

it('flies the spitter spit, which hits through the holder combat, and the acid spit puffs where it lands', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("spider_spitter")')).ok).toBe(true);
    const spitter = context.spider(undefined, SPITTER.prefab);
    spitter.StopBrain('test');
    const { combat, inventory } = spitter.components;
    const target = context.world.prefabs.spawn(
      CONFIG.prefab,
      spitter
        .getPosition()
        .clone()
        .add(new Vector3(dstUnitsToWorld(4), 0, 0)),
    );
    if (!(target instanceof SpiderInstance)) {
      throw new Error('Expected a target spider');
    }
    target.StopBrain('test');
    const { health } = target.components;
    // spitter_attack's frame 21 with the weapon equipped: DoAttack launches the spit (weapon.lua LaunchProjectile).
    const spit = (prefab: string) => {
      inventory.Equip(spitter.weapon!);
      combat.DoAttack(target);
      const inst = context.world.prefabs.instances(prefab).next().value;
      if (!(inst instanceof SpiderWebSpitInstance)) {
        throw new Error(`Expected a ${prefab}`);
      }
      // DelayVisibility(projectiledelay) hides it as it leaves the spitter.
      expect(inst.IsVisible()).toBe(false);
      let ticks = 0;
      while (!inst.isRemoved && ticks < 30) {
        context.world.update(1 / 30);
        ticks++;
      }
      inventory.Unequip('hand');
      return { inst, ticks };
    };
    const plain = spit(SPITTER.weapon.projectile);
    expect(plain.inst.isRemoved).toBe(true);
    // Four units at speed 20 less the hit distance 1: it lands on the fifth tick.
    expect(plain.ticks).toBeLessThanOrEqual(6);
    expect(health.currenthealth).toBe(CONFIG.health - SPITTER.weapon.damage);
    expect(context.fxSpawns).toEqual([]);

    // Acid rain infuses the spitter (acidinfusible's OnInfuse), whose weapon then throws the acid spit, hitting with the
    // infusion's damage multiplier; its hit puffs round_puff_fx_sm at the target.
    spitter.components.acidinfusible.OnInfusedDirty(true, false);
    const acid = spit(SPITTER.weapon.acidProjectile);
    expect(acid.inst.isRemoved).toBe(true);
    const multiplier = spitter.components.acidinfusible.damagemult!;
    expect(multiplier).toBeGreaterThan(1);
    expect(health.currenthealth).toBe(CONFIG.health - SPITTER.weapon.damage - SPITTER.weapon.damage * multiplier);
    expect(context.fxSpawns.map(([prefab, at]) => [prefab, at.toArray()])).toEqual([
      ['round_puff_fx_sm', target.getPosition().toArray()],
    ]);
  } finally {
    context.dispose();
  }
});

it.each(PREFABS)(
  'round-trips a spawned %s and a held one through c_save, perishing only while held',
  async (prefab, config) => {
    const context = await setup();
    const restored = await setup();
    try {
      expect((await context.command(`c_spawn("${prefab}"); c_give("${prefab}")`)).ok).toBe(true);
      const spider = context.spider(undefined, prefab);
      expect(spider.position.toArray()).toEqual(position.toArray());
      expect(spider.sg.stateName).toBe('idle');
      spider.components.health.DoDelta(-30);
      spider.components.knownlocations.RememberLocation('home', home);
      // The water spider's timer.lua: SGspider_water's eat cooldown is saved with it.
      spider.components.timer?.StartTimer('eat_cooldown', WATER.eatCooldown);
      const held = context.inventory.getEntity(inventorySlotAddress(0));
      expect(held).toBeInstanceOf(SpiderInstance);
      if (!(held instanceof SpiderInstance)) {
        throw new Error('Expected a held spider from c_give');
      }
      expect(spider.components.perishable.timer.value.status).toBe('paused');
      expect(held.components.perishable.timer.value.status).toBe('perishing');
      held.components.perishable.SetPercent(0.5);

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
      const save = deserializeSave(json, SAVE_CATALOG);
      await restored.registry.restoreAll(save.world.entities);
      loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
      const restoredSpider = restored.spider(spider.entityId);
      expect(restoredSpider.position.toArray()).toEqual(position.toArray());
      expect(restoredSpider.prefab).toBe(prefab);
      expect(restoredSpider.components.health.currenthealth).toBe(config.health - 30);
      expect(restoredSpider.components.knownlocations.GetLocation('home')).toMatchObject({
        x: home.x,
        y: home.y,
        z: home.z,
      });
      expect(restoredSpider.sg.stateName).toBe('idle');
      expect(restoredSpider.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
      expect(restoredSpider.components.perishable.timer.value.status).toBe('paused');
      if (prefab === WATER.prefab) {
        expect(restoredSpider.components.timer?.GetTimeLeft('eat_cooldown')).toBeCloseTo(WATER.eatCooldown, 1);
      }
      const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
      expect(restoredHeld).toBeInstanceOf(SpiderInstance);
      expect(restoredHeld?.prefab).toBe(prefab);
      expect(restoredHeld?.id).toBe(held.id);
      expect(restoredHeld?.components.perishable.GetPercent()).toBeCloseTo(0.5, 2);
      expect(restoredHeld?.components.perishable.timer.value.status).toBe('perishing');
    } finally {
      restored.dispose();
      context.dispose();
    }
  },
);

it('follows Webber for his food with two of the spiders around, but not one that has a leader', async () => {
  const context = await setup();
  try {
    for (let i = 0; i < 5; i++) {
      await context.registry.spawn(CONFIG.prefab);
    }
    const spiders = [...context.world.prefabs.instances(CONFIG.prefab)] as SpiderInstance[];
    const [spider, led, ...others] = spiders;
    const tags = ['spiderwhisperer', 'monster'];
    const at = position.clone().add(new Vector3(3, 0, 0));
    const other = testPlayer({ tags, position: at });
    addComponent(other as unknown as PrefabInstance, 'leader', Leader).AddFollower(led);
    const webber = testPlayer({ tags, position: at, inventory: context.inventory });
    const { followers } = addComponent(webber as unknown as PrefabInstance, 'leader', Leader);
    const makefriend = vi.fn();
    webber.ListenForEvent('makefriend', makefriend);
    context.inventory.GiveItem(SpawnPrefab('monstermeat') as ItemEntity);
    const food = context.inventory.getEntity(inventorySlotAddress(0))!;
    expect(spider.components.trader.AcceptGift(webber as never, food)).toBe(true);
    expect(followers.has(spider)).toBe(true);
    expect(others.filter(v => followers.has(v))).toHaveLength(CONFIG.trader.followerCount);
    expect([followers.size, led.components.follower.GetLeader()]).toEqual([1 + CONFIG.trader.followerCount, other]);
    expect(makefriend).toHaveBeenCalledTimes(1);
  } finally {
    context.dispose();
  }
});
it('wears the hat a player gives it, and keeps it on through c_save', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("spider"); c_give("footballhat")')).ok).toBe(true);
    const spider = context.spider();
    const player = testPlayer({ inventory: context.inventory, position: position.clone().add(new Vector3(3, 0, 0)) });
    const hat = context.inventory.getEntity(inventorySlotAddress(0));
    if (!hat) {
      throw new Error('Expected a hat from c_give');
    }
    // spider.lua ShouldAcceptItem takes any head item from a giver; OnGetItemFromPlayer equips it and shows the hat.
    expect(spider.components.trader.AcceptGift(player as never, hat)).toBe(true);
    expect(spider.components.inventory.GetEquippedItem('head')).toBe(hat);
    expect(context.inventory.getEntity(inventorySlotAddress(0))).toBeFalsy();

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
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    const restoredSpider = restored.spider(spider.entityId);
    const restoredHat = restoredSpider.components.inventory.GetEquippedItem('head');
    expect(restoredHat).toMatchObject({ prefab: 'footballhat', id: hat.id });
  } finally {
    restored.dispose();
    context.dispose();
  }
});

/** prefabs/spider_mutators.lua's recordings: CanMutate's return and what Mutate writes on the spider and the item. */
const mutatorRecordings: Record<string, { operations: SpiderRecording['operations'] & { entity?: number }[] }> =
  Object.fromEntries(
    (
      JSON.parse(
        await readFile(new URL('../../tools/profile/snapshots/mutator_water.json', import.meta.url), 'utf8'),
      ) as { recordings: (SpiderRecording & { scenario: { name: string } })[] }
    ).recordings.map(r => [r.scenario.name, r]),
  );
const recordedMutate = (name: string) => {
  const ops = mutatorRecordings[name].operations as {
    kind: string;
    entity?: number;
    target?: string;
    name: string;
    args?: unknown[];
    returns?: unknown[];
  }[];
  return {
    canMutate: ops.find(o => o.kind === 'return' && o.name === 'CanMutate')?.args?.[0],
    target: ops.find(o => o.kind === 'write' && o.entity === 2 && o.name === 'mutation_target')?.args?.[0],
    gaveGiver: (
      ops.find(o => o.kind === 'write' && o.entity === 2 && o.name === 'mutator_giver')?.args?.[0] as {
        kind: string;
      }
    )?.kind,
    pushed: ops.some(o => o.entity === 2 && o.name === 'PushEvent' && o.args?.[0] === 'mutate'),
    used: ops.some(o => o.entity === 1 && o.target === 'components.stackable' && o.name === 'Get'),
  };
};

it('spawns mutator_water with spider_mutators.lua components and keeps a ground and a held stack through c_save', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("mutator_water"); c_give("mutator_water", 3)')).ok).toBe(true);
    const mutator = context.world.prefabs.instances(MUTATOR.prefab).next().value as ItemEntity;
    expect(mutator.listTags()).toEqual(expect.arrayContaining([...MUTATOR.tags]));
    expect(mutator.sprite.sprite.value.clip).toMatchObject({ name: MUTATOR.clips.water.name, loop: false });
    // MakeMutatorFn's extra_data bank and build, which the ground item declares.
    expect(GROUND_ART_DEFINITIONS[MUTATOR.prefab]).toMatchObject({
      bank: MUTATOR.bank,
      buildArchives: [MUTATOR.archive],
    });
    const { edible, spidermutator, fuel, burnable, propagator, hauntable, stackable } = mutator.components;
    expect([edible!.foodtype, edible!.secondaryfoodtype]).toEqual([
      MUTATOR.edible.foodType,
      MUTATOR.edible.secondaryFoodType,
    ]);
    expect([edible!.healthvalue, edible!.hungervalue, edible!.sanityvalue]).toEqual([
      MUTATOR.edible.health,
      MUTATOR.edible.hunger,
      MUTATOR.edible.sanity,
    ]);
    expect(spidermutator!.mutation_target).toBe(MUTATOR.mutationTarget);
    expect(fuel!.fuelvalue).toBe(MUTATOR.fuel);
    // MakeSmallBurnable(inst, SMALL_BURNTIME) without MakeSmallPropagator, and MakeHauntableLaunch.
    expect(burnable).toBeDefined();
    expect(propagator).toBeUndefined();
    expect(hauntable).toBeDefined();
    expect(stackable.maxsize).toBe(20);
    const held = context.inventory.getEntity(inventorySlotAddress(0))!;
    expect([held.prefab, held.components.stackable.stacksize]).toEqual([MUTATOR.prefab, 3]);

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
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const restoredMutator = restored.world.prefabs.get(mutator.entityId!) as ItemEntity;
    expect(restoredMutator.prefab).toBe(MUTATOR.prefab);
    expect(restoredMutator.position.toArray()).toEqual(mutator.position.toArray());
    expect(restoredMutator.components.spidermutator!.mutation_target).toBe(MUTATOR.mutationTarget);
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0))!;
    expect([restoredHeld.prefab, restoredHeld.id, restoredHeld.components.stackable.stacksize]).toEqual([
      MUTATOR.prefab,
      held.id,
      3,
    ]);
  } finally {
    restored.dispose();
    context.dispose();
  }
});

it('mutates a spider as spidermutator.lua records it, by its EAT, OnEat and the player MUTATE_SPIDER', async () => {
  const context = await setup();
  try {
    expect(
      (
        await context.command(
          'c_spawn("spider"); c_spawn("spider"); c_spawn("spider"); c_spawn("spider_water"); c_give("mutator_water", 6)',
        )
      ).ok,
    ).toBe(true);
    const [spider, eating, fed] = [...context.world.prefabs.instances(CONFIG.prefab)] as SpiderInstance[];
    for (const inst of [eating, fed]) {
      inst.StopBrain('test');
    }
    const water = context.spider(undefined, WATER.prefab);
    spider.StopBrain('test');
    water.StopBrain('test');
    const stack = context.inventory.getEntity(inventorySlotAddress(0))!;
    const mutator = stack.components.spidermutator!;
    const player = testPlayer({ inventory: context.inventory, position: position.clone().add(new Vector3(3, 0, 0)) });

    // master-same-target: CanMutate is false for a spider of its own target.
    expect(mutator.CanMutate(water)).toBe(recordedMutate('master-same-target').canMutate);
    // master-skip-event: the fields only, no mutate event; one of the stack is used.
    const skip = recordedMutate('master-skip-event');
    mutator.Mutate(spider, true);
    expect([spider.mutation_target, spider.mutator_giver === undefined ? 'nil' : 'entity']).toEqual([
      skip.target,
      skip.gaveGiver,
    ]);
    context.world.update(1 / 30);
    expect(spider.sg.stateName === 'mutate').toBe(skip.pushed);
    expect(stack.components.stackable.stacksize).toBe(skip.used ? 5 : 6);

    // master: CanMutate, then Mutate(doer, false, catcher) writes the giver and pushes mutate; the mutate state goes
    // on to mutate_pst on the spider_water it spawns, which follows the giver (SGspider.lua 630-631).
    const recorded = recordedMutate('master');
    expect(mutator.CanMutate(spider)).toBe(recorded.canMutate);
    expect(collectUseItemActions(stack, player as never, spider, false)).toContain('MUTATE_SPIDER');
    expect(
      ACTION_FNS.MUTATE_SPIDER.fn(
        createBufferedAction('MUTATE_SPIDER', { target: spider, doer: player, invobject: stack }),
      ),
    ).toBe(true);
    expect([spider.mutation_target, spider.mutator_giver === player ? 'reference' : 'nil']).toEqual([
      recorded.target,
      recorded.gaveGiver,
    ]);
    expect(stack.components.stackable.stacksize).toBe(recorded.used ? 4 : 5);
    context.world.update(1 / 30);
    expect(spider.sg.stateName).toBe('mutate');
    scheduler.advance(CONFIG.clipSeconds.mutate_pre + 0.25 + 2 / 30);
    expect(spider.isRemoved).toBe(true);
    const mutated = [...context.world.prefabs.instances(WATER.prefab)].find(inst => inst !== water) as SpiderInstance;
    expect(mutated.sg.stateName).toBe('mutate_pst');
    expect(mutated.components.follower.GetLeader()).toBe(player);
    expect(context.fxSpawns.map(([prefab]) => prefab)).toContain('spider_mutate_fx');
    // MUTATE_SPIDER on a spider of its own target fails as SAMETYPE.
    expect(
      ACTION_FNS.MUTATE_SPIDER.fn(
        createBufferedAction('MUTATE_SPIDER', { target: water, doer: player, invobject: stack }),
      ),
    ).toBe(false);

    // SGspider's EAT on a mutator (Lua 6-12): Mutate(inst, true), then the mutate state; SGspider_water's EAT on its
    // own kind of mutator eats it as food.
    eating.PushBufferedAction(CreateBufferedAction(eating, stack, 'EAT'));
    expect(eating.sg.stateName).toBe('mutate');
    expect([eating.mutation_target, eating.mutator_giver]).toEqual([MUTATOR.mutationTarget, undefined]);
    expect(stack.components.stackable.stacksize).toBe(3);
    water.PushBufferedAction(CreateBufferedAction(water, stack, 'EAT'));
    expect(water.sg.stateName).toBe('eat');
    // spider.lua OnEat (366-370): a spider that eats a mutator (eater.lua Eat pushes oneat) mutates with the event.
    expect(fed.components.eater.Eat(stack)).toBe(true);
    expect(fed.mutation_target).toBe(MUTATOR.mutationTarget);
    context.world.update(1 / 30);
    expect(fed.sg.stateName).toBe('mutate');
  } finally {
    context.dispose();
  }
});

interface ReplayEntity {
  id: string;
  position: [number, number, number];
  tags: string[];
  food?: boolean;
  prefab?: string;
  timeAlive?: number;
  health?: { dead: boolean; doDelta?: boolean };
  electricattacks?: boolean;
  /** leader.lua with these followers (replay entity ids). */
  leader?: { followers: string[] };
  /** combat.lua with this target (a replay entity id). */
  combat?: { target?: string };
  /** An ocean fish's oceanfishable.lua, hooked on no rod. */
  oceanfishable?: boolean;
}

/** replay-world.lua's oceanfishable: an ocean fish no rod has hooked. */
class OceanFishableStandIn {
  GetRod(): undefined {
    return undefined;
  }
}
/** A replay fish, whose oceanfishable SGspider_water's eat state reads. */
type ReplayFish = PrefabInstance & { readonly components: { oceanfishable?: OceanFishableStandIn } };
/** A replay attacker whose attacks are electric (commonstates.lua attack_can_electrocute). */
type ElectricAttacker = PrefabInstance & {
  readonly components: PrefabInstance['components'] & { electricattacks?: ElectricAttacks };
};
interface SpiderRecording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      lightLevel?: number;
      /** Physics:SetMotorVel calls are recorded. */
      motorVel?: boolean;
      leader?: string;
      home?: string;
      locations?: Record<string, [number, number, number]>;
      entities: ReplayEntity[];
      steps: {
        advance?: number;
        event?: string;
        data?: Record<string, unknown>;
        dataTargets?: string[];
        animationDone?: string;
        goToState?: SpiderStateName;
        /** goToState's data: a replay entity, as spitter_attack takes its target. */
        dataTarget?: string;
        /** The replay entity stands at a new point (DST units from the replay origin). */
        moveTarget?: [string, number, number, number];
        /** combat:SetTarget of a replay entity, or false to clear it. */
        target?: string | false;
        /** The replay entity leaves the world. */
        removeTarget?: string;
        /** TheWorld.Map is ocean everywhere, or land everywhere again. */
        ocean?: boolean;
        /** A component method of the spider, with its arguments. */
        componentCall?: [string, string, ...unknown[]];
        /** inst.components[component][field] = value. */
        componentField?: [string, string, unknown];
        /** inst[field] = value, as spidermutator.lua's Mutate sets mutation_target. */
        instanceField?: [string, unknown];
      }[];
    };
    state?: { iscaveday?: boolean };
    // simutil.lua AllPlayers.
    players?: { position: [number, number, number] }[];
    queries?: {
      freezable?: { IsFrozen: boolean };
      trader?: { IsTryingToTradeWithMe: boolean };
      acidinfusible?: { IsInfused: boolean };
    };
    steps?: { run: string[] }[];
  };
  replay?: {
    secondsPerTick: number;
    operations: {
      kind: string;
      entity?: number;
      target?: string;
      name: string;
      tick: number;
      args: unknown[];
      function?: { name?: string; file?: string };
      returns?: unknown[];
      caller?: { file?: string; function?: number };
    }[];
  };
  /** The construction's calls, before the replay starts. */
  operations: { kind: string; target?: string; name: string; args: unknown[] }[];
}
const replays = await Promise.all(
  PREFABS.map(async ([prefab]) => {
    const snapshot: { recordings: SpiderRecording[] } = JSON.parse(
      await readFile(new URL(`../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'),
    );
    return snapshot.recordings.filter(r => r.replay).map(r => [prefab, r.scenario.name, r] as const);
  }),
);
it.each(replays.flat())('replays %s %s against the Lua recording', async (prefab, _name, r) => {
  const context = await setup();
  const input = r.scenario.replay!;
  const { operations, secondsPerTick: dt } = r.replay!;
  const targets = new Map<string, PrefabInstance>();
  const calls: LuaCall[] = [];
  let stop = () => {};
  const at = (p: readonly [number, number, number]) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  try {
    scheduler.advance(input.startTick * dt);
    context.worldContent.cycle.set(r.scenario.state?.iscaveday ? 'day' : 'night');
    context.light.level = input.lightLevel ?? 0;
    const entities: ReplayEntity[] = [
      ...(r.scenario.players ?? []).map((p, i) => ({ id: `player${i}`, position: p.position, tags: ['player'] })),
      ...input.entities,
    ];
    for (const e of entities) {
      const entity: PrefabInstance = e.food
        ? context.world.prefabs.spawn(e.prefab ?? 'monstermeat', at(e.position))
        : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
      if (!e.food) {
        entity.copyPosition(at(e.position));
        context.world.prefabs.track(entity);
      }
      for (const tag of e.tags) {
        entity.addTag(tag);
      }
      if (e.health) {
        const health = addComponent(entity, 'health', Health);
        health.SetMaxHealth(100);
        // The replay's dead target: health:IsDead() is true, as replay-world.lua answers it.
        if (e.health.dead) {
          vi.spyOn(health, 'IsDead').mockReturnValue(true);
        }
        addComponent(entity, 'combat', Combat);
      }
      if (e.oceanfishable) {
        addComponent(entity as ReplayFish, 'oceanfishable', OceanFishableStandIn);
      }
      if (e.electricattacks) {
        addComponent(entity as ElectricAttacker, 'electricattacks', ElectricAttacks).AddSource(entity);
      }
      targets.set(e.id, entity);
    }
    // replay-world.lua: leader.lua's followers and combat.lua's target, once every replay entity exists.
    for (const e of entities) {
      const entity = targets.get(e.id)!;
      if (e.leader) {
        const leader = addComponent(entity, 'leader', Leader);
        for (const id of e.leader.followers) {
          leader.followers.add(targets.get(id)!);
          leader.numfollowers++;
        }
        // The replay entities have no follower component for the list to let go of.
        vi.spyOn(leader, 'RemoveAllFollowers').mockImplementation(() => {});
      }
      if (e.combat?.target) {
        entity.components.combat!.SetTarget(targets.get(e.combat.target) as never);
      }
    }
    // spider.lua's math.random() and the light at its point, as the recording fixes them before the spider spawns.
    vi.spyOn(SpiderInstance.prototype, 'random').mockReturnValue(input.random);
    vi.spyOn(Math, 'random').mockReturnValue(input.random);
    // replay.lua traceRandom: the bounded math.random draws (shuffleArray's and DoSpikeAttack's) the recording made, in
    // its order; math.random() without bounds is the replay's fixed value.
    const bounded = operations
      .filter(o => o.kind === 'call' && o.name === 'math.random')
      .map(o => ({ args: o.args, result: o.returns![0] as number }));
    vi.spyOn(LuaMath, 'random').mockImplementation((m?: number, n?: number) => {
      if (m === undefined) {
        return input.random;
      }
      const draw = bounded.shift();
      expect(draw?.args, 'math.random bounds').toEqual(n === undefined ? [m] : [m, n]);
      return draw!.result;
    });
    // The Lua engine delivers completion explicitly. Pause only the clip clock, leaving all SG timers on the scheduler.
    let done = false,
      tick = 0;
    const animations: [AnimPlayback, string, string, boolean][] = [];
    const play = AnimPlayback.prototype.PlayAnimation;
    vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
      done = false;
      animations.push([this, 'PlayAnimation', clip, loop === true]);
      play.call(this, clip, loop);
      this.pause();
    });
    const push = AnimPlayback.prototype.PushAnimation;
    vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
      animations.push([this, 'PushAnimation', clip, loop === true]);
      push.call(this, clip, loop);
    });
    vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
    // warrior_attack's engine and component calls, with their ticks: Lua records them on the spider's own objects.
    const calls_: [object, string, unknown[], number][] = [];
    const spyCalls = <T extends object>(proto: T, names: readonly (keyof T & string)[]) => {
      for (const name of names) {
        const original = proto[name] as (...args: unknown[]) => unknown;
        vi.spyOn(proto, name as never).mockImplementation(function (this: object, ...args: unknown[]) {
          calls_.push([this, name, args, tick]);
          return original.apply(this, args);
        } as never);
      }
    };
    spyCalls(PhysicsState.prototype, ['SetMotorVelOverride', 'ClearMotorVelOverride']);
    spyCalls(LocoMotor.prototype, ['EnableGroundSpeedMultiplier']);
    spyCalls(Combat.prototype, ['DoAttack']);
    spyCalls(Health.prototype, ['SetAbsorptionAmount']);
    // behaviours/useshield.lua's node: its status after each visit.
    const shieldVisits: string[] = [];
    const visit = UseShield.prototype.Visit;
    vi.spyOn(UseShield.prototype, 'Visit').mockImplementation(function (this: UseShield) {
      visit.call(this);
      shieldVisits.push(String(this.status));
    });
    spyCalls(Inventory.prototype, ['Equip', 'Unequip']);
    spyCalls(Timer.prototype, ['StartTimer']);
    spyCalls(OceanFishableStandIn.prototype, ['GetRod']);
    // SGspider_water's own Physics:SetMotorVel, apart from the locomotor's (Lua's locomotor sets its motor itself).
    let locomoting = 0;
    const setMotorSpeed = LocoMotor.prototype.SetMotorSpeed;
    vi.spyOn(LocoMotor.prototype, 'SetMotorSpeed').mockImplementation(function (this: LocoMotor, speed) {
      locomoting++;
      try {
        setMotorSpeed.call(this, speed);
      } finally {
        locomoting--;
      }
    });
    const setMotorVel = PhysicsState.prototype.SetMotorVel;
    vi.spyOn(PhysicsState.prototype, 'SetMotorVel').mockImplementation(function (this: PhysicsState, ...args) {
      if (!locomoting) {
        calls_.push([this, 'SetMotorVel', args, tick]);
      }
      setMotorVel.apply(this, args);
    });
    const sounds: [SoundEmitter, string, number][] = [];
    vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
      sounds.push([this, path, tick]);
    } as never);
    // replay-world.lua: follower:GetLeader() is the replay leader from the start, which follows no SetLeader.
    if (input.leader) {
      const leader = targets.get(input.leader);
      vi.spyOn(Follower.prototype, 'GetLeader').mockImplementation(() => leader as never);
    }
    // DoHeal's component calls, in the same ordered trace as the ported Lua functions.
    const traceMethod = <T extends object>(proto: T, names: readonly (keyof T & string)[], self = false) => {
      for (const name of names) {
        const original = proto[name] as (...args: unknown[]) => unknown;
        vi.spyOn(proto, name as never).mockImplementation(function (this: object, ...args: unknown[]) {
          const call: LuaCall = { name, args: self ? [this, ...args] : args, depth: 0 };
          calls.push(call);
          const returns = original.apply(this, args);
          call.returns = returns;
          return returns;
        } as never);
      }
    };
    traceMethod(Leader.prototype, ['IsFollower', 'IsTargetedByFollowers']);
    traceMethod(Combat.prototype, ['TargetIs']);
    traceMethod(Health.prototype, ['DoDelta'], true);
    stop = traceLuaCalls(call => calls.push(call));
    expect((await context.command(`c_spawn("${prefab}")`)).ok).toBe(true);
    const inst = context.spider(undefined, prefab);
    // The warriors' SetAttackPeriod(base + math.random() * 2) (spider.lua 795) draws from the recording's seeded
    // math.random, which the replay fixes only after construction: the replay takes the period the recording drew.
    const period = r.operations.find(o => o.target === 'components.combat' && o.name === 'SetAttackPeriod')?.args[0];
    if (typeof period === 'number') {
      inst.components.combat!.SetAttackPeriod(period);
    }
    // SetHappyFace's symbol override, on this spider's AnimState.
    const overrideSymbol = inst.AnimState.OverrideSymbol.bind(inst.AnimState);
    vi.spyOn(inst.AnimState, 'OverrideSymbol').mockImplementation((...args) => {
      calls_.push([inst.AnimState, 'OverrideSymbol', args, tick]);
      overrideSymbol(...args);
    });
    // amphibiouscreature.lua's SetBank and the water spider's SetBuild, as it enters and leaves the ocean.
    const setBank = inst.AnimState.SetBank.bind(inst.AnimState);
    vi.spyOn(inst.AnimState, 'SetBank').mockImplementation(bank => {
      calls_.push([inst.AnimState, 'SetBank', [bank], tick]);
      setBank(bank);
    });
    const setBuild = inst.AnimState.SetBuild.bind(inst.AnimState);
    vi.spyOn(inst.AnimState, 'SetBuild').mockImplementation(build => {
      calls_.push([inst.AnimState, 'SetBuild', [build.replace(/\.zip$/, '')], tick]);
      setBuild(build);
    });
    inst.animstate.pause();
    // spitter_attack's ForceFacePoint, on this spider. The Lua stand-in records it only there (combat.lua 739's turn
    // in StartAttack goes through its own StartAttack), so the turns made in other states are not compared.
    const forceFacePoint = inst.ForceFacePoint.bind(inst) as (point: Vector3) => void;
    vi.spyOn(inst, 'ForceFacePoint').mockImplementation(((point: Vector3) => {
      if (inst.sg.stateName === 'spitter_attack') {
        calls_.push([inst, 'ForceFacePoint', [point.clone()], tick]);
      }
      forceFacePoint(point);
    }) as never);
    // The end of DoHeal, so that the calls it makes are told from the attacks after it.
    const doHeal = inst.DoHeal;
    if (doHeal) {
      vi.spyOn(inst, 'DoHeal').mockImplementation(healer => {
        doHeal(healer);
        calls.push({ name: 'DoHeal:end', args: [], depth: 0 });
      });
    }
    if (input.stategraphOnly) {
      inst.StopBrain('replay');
    }
    for (const e of input.entities.filter(e => e.timeAlive !== undefined)) {
      vi.spyOn(targets.get(e.id) as ItemEntity, 'GetTimeAlive').mockReturnValue(e.timeAlive!);
    }
    if (input.home) {
      const den = targets.get(input.home)!;
      den.components.childspawner = { GoHome: () => true } as never;
      addComponent(inst, 'homeseeker', HomeSeeker).SetHome(den);
    }
    for (const [key, p] of Object.entries(input.locations ?? {})) {
      inst.components.knownlocations.RememberLocation(key, at(p));
    }
    if (r.scenario.queries?.freezable?.IsFrozen) {
      vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
    }
    // spiderbrain.lua Is_AcidInfusedSpitter: the replay's acidinfusible answers IsInfused without infusing.
    if (r.scenario.queries?.acidinfusible?.IsInfused) {
      vi.spyOn(inst.components.acidinfusible, 'IsInfused').mockReturnValue(true);
    }
    if (r.scenario.queries?.trader?.IsTryingToTradeWithMe) {
      vi.spyOn(inst.components.trader, 'IsTryingToTradeWithMe').mockReturnValue(true);
    }
    if (r.scenario.steps?.some(step => step.run[0] === 'hauntable')) {
      const ghost = new PrefabInstance('ghost', new SpriteState({ name: '', none: true }));
      ghost.addTag('playerghost');
      inst.components.hauntable.DoHaunt(ghost as never);
    }
    // EntityScript:SetStateGraph enters idle inside create_common, before its follower exists (entityscript.lua
    // 1157); the replay starts the graph's init -> idle once the spider is built. Enter it again there and record
    // from that entry, as the recording does.
    animations.length = 0;
    sounds.length = 0;
    calls_.length = 0;
    const states: string[] = [],
      entries: number[] = [];
    // SGspider, or SGspider_water for the water spider: the replay names its states.
    const graph = inst.sg as unknown as { goToState(name: string, data?: unknown): void };
    inst.sg.onNewState(({ name }) => {
      states.push(name);
      entries.push(tick);
    });
    graph.goToState('idle');
    // replay.lua: a replay action is already within reach, so the locomotor hands it to the entity at once.
    const intent = vi
      .spyOn(inst.components.locomotor, 'PushAction')
      .mockImplementation(action => inst.PushBufferedAction(action as never));
    const perform = inst.PerformBufferedAction.bind(inst),
      commitTicks: number[] = [];
    vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
      commitTicks.push(tick);
      return perform();
    });
    for (const step of input.steps) {
      if (step.advance) {
        for (let i = 0; i < step.advance; i++) {
          tick++;
          context.world.update((input.startTick + tick) * dt - scheduler.now);
        }
      } else if (step.event) {
        const data = step.data && { ...step.data };
        for (const key of step.dataTargets ?? []) {
          data![key] = targets.get(String(data![key]));
        }
        inst.PushEvent(step.event, data);
      } else if (step.animationDone) {
        done = true;
        inst.PushEvent(step.animationDone);
      } else if (step.goToState) {
        graph.goToState(
          step.goToState,
          step.dataTarget !== undefined ? targets.get(step.dataTarget) : (step as { data?: unknown }).data,
        );
      } else if (step.moveTarget) {
        const [id, ...p] = step.moveTarget;
        targets.get(id)!.copyPosition(at(p));
      } else if (step.target !== undefined) {
        inst.components.combat.SetTarget(step.target === false ? undefined : (targets.get(step.target) as never));
      } else if (step.removeTarget) {
        targets.get(step.removeTarget)!.remove();
      } else if (step.ocean !== undefined) {
        context.ocean.value = step.ocean;
      } else if (step.componentCall) {
        const [name, method, ...args] = step.componentCall;
        const component = (inst.components as unknown as Record<string, Record<string, (...a: unknown[]) => void>>)[
          name
        ];
        component[method](...args);
      } else if (step.componentField) {
        const [name, field, value] = step.componentField;
        (inst.components as unknown as Record<string, Record<string, unknown>>)[name][field] = value;
      } else if (step.instanceField) {
        const [field, value] = step.instanceField;
        (inst as unknown as Record<string, unknown>)[field] = value;
      }
    }
    const self = operations.find(o => o.kind === 'transition' && o.name === 'init')!.entity;
    const own = operations.filter(o => o.entity === self);
    expect(states).toEqual(own.filter(o => o.kind === 'transition' && o.name !== 'init').map(o => o.name));
    // Lua buffers a brain's event (doattack, locomote) for the graph's next update, as SGManager updates before
    // BrainManager in a tick, so a state the brain starts may begin a tick later there than here. Each state begins
    // within a tick of Lua's, and what its timeline and handlers do is compared by the ticks since that state began.
    const entriesLua = own.filter(o => o.kind === 'transition' && o.name !== 'init').map(o => o.tick);
    for (const [i, at] of entries.entries()) {
      expect(Math.abs(at - entriesLua[i]), `${states[i]} at ${at}, Lua ${entriesLua[i]}`).toBeLessThanOrEqual(1);
    }
    const sinceEntry = (at: number, ticks: number[]) => at - Math.max(...ticks.filter(t => t <= at));
    // A call made within a tick of a state change may fall on either side of it (Lua's SGManager handles the buffered
    // animover before the new state's onupdate, as moving's last dash SetMotorVel shows), so a call on the same tick
    // as Lua's, give or take one, is on time too.
    const sameTiming = (at: number, atLua: number, what: string) =>
      expect(
        Math.min(Math.abs(at - atLua), Math.abs(sinceEntry(at, entries) - sinceEntry(atLua, entriesLua))),
        `${what} at ${at}, Lua ${atLua}`,
      ).toBeLessThanOrEqual(1);
    expect(animations.filter(([playback]) => playback === inst.animstate).map(([, ...call]) => call)).toEqual(
      own
        .filter(o => o.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(o.name))
        .map(o => [o.name, o.args[0], o.args[1] === true]),
    );
    // Timeline frames land within a tick of Lua's: the brain's first move enters its state a tick later, and Lua's
    // timeinstate sums dt in floats (moving's frame 3 fires 4 ticks in on one entry and 3 on the next). Compare the
    // sounds in order, each within a tick, before the recording's last tick lets one fall either side of its end.
    const before = tick - 1;
    // DoHeal (prefabs/spider.lua 480-510) against the recording: each function it calls with its arguments and
    // return value, the health:DoDelta it makes on each spider and the FX it spawns, in order.
    const entityId = (x: unknown): unknown =>
      x === inst
        ? 'inst'
        : x === inst.components.health
          ? 'inst.health'
          : x instanceof Health
            ? `${[...targets].find(([, e]) => e.components.health === x)?.[0]}.health`
            : Array.isArray(x)
              ? x.map(entityId)
              : x === undefined
                ? 'nil'
                : ([...targets].find(([, e]) => e === x)?.[0] ?? x);
    const luaValue = (x: unknown): unknown => {
      const v = x as { kind?: string; entity?: number; id?: string } | unknown[];
      if (Array.isArray(v)) {
        return v.map(luaValue);
      }
      if (v && typeof v === 'object') {
        return v.kind === 'nil' ? 'nil' : v.kind === 'reference' && v.entity === self ? 'inst' : (v.id ?? v.kind);
      }
      return v;
    };
    const HEAL_FUNCTIONS = [
      'DoHeal',
      'SpawnHealFx',
      'GetOtherSpiders',
      'IsFollower',
      'TargetIs',
      'IsTargetedByFollowers',
    ];
    const isMethod = (name: string) => ['IsFollower', 'TargetIs', 'IsTargetedByFollowers'].includes(name);
    const healLua = own
      .filter(
        o =>
          (o.kind === 'functionCall' &&
            HEAL_FUNCTIONS.includes(o.name) &&
            (o.name === 'DoHeal' || o.caller?.function === 480)) ||
          (o.kind === 'call' && o.name === 'DoDelta'),
      )
      .map(o =>
        o.kind === 'call'
          ? ['DoDelta', o.target === 'components.health' ? 'inst.health' : o.target!.slice(7), ...o.args]
          : [
              o.name,
              ...(isMethod(o.name) ? o.args.slice(1) : o.args).map(luaValue),
              o.returns?.length ? luaValue(o.returns[0]) : 'nil',
            ],
      );
    let healing = 0;
    const healTs = calls
      .filter(call => {
        if (call.name === 'DoHeal' || call.name === 'DoHeal:end') {
          healing = call.name === 'DoHeal' ? 1 : 0;
          return healing > 0;
        }
        return healing > 0 && HEAL_FUNCTIONS.concat('DoDelta').includes(call.name);
      })
      .map(call =>
        call.name === 'DoDelta'
          ? ['DoDelta', entityId(call.args[0]), ...call.args.slice(1)]
          : [call.name, ...call.args.map(entityId), entityId(call.returns)],
      );
    expect(healTs).toEqual(healLua);
    // SpawnPrefab of each heal FX, at the spider it heals (DST units from the replay origin) and at its scale.
    const fxLua = operations
      .filter(
        o =>
          o.kind === 'call' &&
          o.target === 'global' &&
          o.name === 'SpawnPrefab' &&
          String(o.args[0]).startsWith('spider_heal_'),
      )
      .map(o => {
        const fx = (o.args[1] as { entity: number }).entity;
        const at = (name: string) => operations.find(t => t.entity === fx && t.name === name)!.args;
        return [o.args[0], at('SetPosition'), at('SetScale')];
      });
    expect(
      context.fxSpawns
        .filter(([prefab]) => prefab.startsWith('spider_heal_'))
        .map(([prefab, at, scale]) => [
          prefab,
          at
            .clone()
            .sub(position)
            .divideScalar(WORLD_SCALE)
            .toArray()
            .map(v => Math.round(v * 1e6) / 1e6 + 0),
          scale,
        ]),
    ).toEqual(fxLua);
    // DoSpikeAttack (prefabs/spider.lua 439-466): the point it spikes around, then each moonspider_spike it spawns, where
    // (DST units from the replay origin), its SetOwner and its spike symbol, at Lua's timing.
    const fromOrigin = (v: { x: number; y: number; z: number }) =>
      new Vector3(v.x, v.y, v.z)
        .sub(position)
        .divideScalar(WORLD_SCALE)
        .toArray()
        .map(c => Math.round(c * 1e6) / 1e6 + 0);
    expect(
      calls.filter(c => c.name === 'DoSpikeAttack').map(c => [entityId(c.args[0]), fromOrigin(c.args[1] as Vector3)]),
    ).toEqual(
      own
        .filter(o => o.kind === 'functionCall' && o.name === 'DoSpikeAttack')
        .map(o => {
          const { x, y, z } = o.args[1] as { x: number; y: number; z: number };
          return [luaValue(o.args[0]), [x, y, z]];
        }),
    );
    const spikesLua = operations.filter(
      o => o.kind === 'call' && o.target === 'global' && o.name === 'SpawnPrefab' && o.args[0] === MOONSPIDER_SPIKE_ID,
    );
    expect(
      context.spikes.map(([spike, , overrides]) => [
        fromOrigin(spike.position),
        entityId(spike.spider),
        overrides[0] ?? 'nil',
      ]),
    ).toEqual(
      spikesLua.map(o => {
        const entity = (o.args[1] as { entity: number }).entity;
        const on = (name: string) => operations.find(t => t.entity === entity && t.name === name);
        return [
          on('SetPosition')!.args.map(c => Math.round((c as number) * 1e6) / 1e6 + 0),
          luaValue(on('SetOwner')!.args[0]),
          on('OverrideSymbol')?.args ?? 'nil',
        ];
      }),
    );
    for (const [i, [, now]] of context.spikes.entries()) {
      sameTiming(Math.round(now / dt) - input.startTick, spikesLua[i].tick, 'moonspider_spike');
    }
    expect(bounded, 'unused math.random draws').toEqual([]);
    // SGspider_water's FX (the hop splash, the wake, the eating splash, the mutate puff), in order and at Lua's timing,
    // with the wake's AnimState:SetScale.
    const WATER_FX = ['splash_green', 'ocean_splash_small1', 'spider_mutate_fx', 'boat_water_fx'];
    const waterFxLua = operations.filter(
      o =>
        (o.kind === 'call' &&
          o.target === 'global' &&
          o.name === 'SpawnPrefab' &&
          WATER_FX.includes(String(o.args[0]))) ||
        // spider.lua's PushWaterFx takes its wake, of boat_water_fx's art, from a pool instead.
        (o.kind === 'functionCall' && o.function?.name === '_waterfxpool_restartfn'),
    );
    const waterFxTs = context.fxSpawns.filter(([prefab]) => WATER_FX.includes(prefab));
    expect(waterFxTs.map(([prefab, , , , animScale]) => [prefab, animScale])).toEqual(
      waterFxLua.map(o => {
        const pooled = o.kind === 'functionCall';
        const fx = (o.args[pooled ? 0 : 1] as { entity: number }).entity;
        return [
          pooled ? 'boat_water_fx' : o.args[0],
          operations.find(t => t.entity === fx && t.name === 'SetScale')?.args,
        ];
      }),
    );
    for (const [i, [prefab, , , now]] of waterFxTs.entries()) {
      sameTiming(Math.round(now / dt) - input.startTick, waterFxLua[i].tick, prefab);
    }
    const playedTs = sounds.filter(([emitter, , at]) => emitter === inst.SoundEmitter && at < before);
    const playedLua = own.filter(o => o.target === 'SoundEmitter' && o.name === 'PlaySound' && o.tick < before);
    expect(playedTs.map(([, path]) => path)).toEqual(playedLua.map(o => o.args[0]));
    for (const [i, [, path, at]] of playedTs.entries()) {
      sameTiming(at, playedLua[i].tick, path);
    }
    const targetId = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
    // The leap's motor override (DST units in Lua, world units here), ground speed multiplier, DoAttack and the symbol
    // overrides (SetHappyFace, the frozen states), in order and
    // each at Lua's timing.
    const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
    const owners = new Map<object, string>([
      [inst.physics, 'Physics'],
      [inst.components.locomotor, 'components.locomotor'],
      [inst.components.combat, 'components.combat'],
      [inst.components.health, 'components.health'],
      [inst.AnimState, 'AnimState'],
      [inst.components.inventory, 'components.inventory'],
      ...(inst.components.timer ? [[inst.components.timer, 'components.timer'] as const] : []),
      ...[...targets]
        .map(([id, e]) => [id, (e as ReplayFish).components.oceanfishable] as const)
        .filter((entry): entry is readonly [string, OceanFishableStandIn] => entry[1] !== undefined)
        .map(([id, fishable]) => [fishable, `target.${id}.oceanfishable`] as const),
    ]);
    const engineTs = calls_
      .filter(([owner, name, , at]) => owners.has(owner) && at < before && (name !== 'SetMotorVel' || input.motorVel))
      .map(([owner, name, args, at]) => ({
        call: [
          owners.get(owner),
          name,
          name === 'SetMotorVelOverride' || name === 'SetMotorVel'
            ? (args as number[]).map(v => round(v / WORLD_SCALE))
            : name === 'DoAttack'
              ? [targetId(args[0])]
              : name === 'Equip'
                ? [args[0] === inst.weapon ? 'weapon' : args[0]]
                : name === 'Unequip'
                  ? [LUA_EQUIPSLOTS[args[0] as EquipmentKind]]
                  : args,
        ],
        at,
      }));
    const engineLua = own
      .filter(
        o =>
          o.tick <= tick &&
          ((o.target === 'Physics' && ['SetMotorVelOverride', 'ClearMotorVelOverride'].includes(o.name)) ||
            (o.target === 'components.locomotor' && o.name === 'EnableGroundSpeedMultiplier') ||
            (o.target === 'components.combat' && o.name === 'DoAttack') ||
            (o.target === 'components.health' && o.name === 'SetAbsorptionAmount') ||
            (o.target === 'components.inventory' && ['Equip', 'Unequip'].includes(o.name)) ||
            (o.target === 'components.timer' && o.name === 'StartTimer') ||
            (o.target?.startsWith('target.') && o.name === 'GetRod') ||
            (o.target === 'Physics' && o.name === 'SetMotorVel' && input.motorVel) ||
            (o.target === 'AnimState' && ['OverrideSymbol', 'SetBank', 'SetBuild'].includes(o.name))),
      )
      .map(o => ({
        call: [
          o.target,
          o.name,
          // MakeWeapon's weapon, an entity of its own in the recording.
          o.name === 'Equip' ? ['weapon'] : o.name === 'SetMotorVel' ? (o.args as number[]).map(round) : o.args,
        ],
        at: o.tick,
      }));
    // A call on the recording's last ticks may fall either side of the cut, as the sounds' may.
    expect(engineTs.length).toBeGreaterThanOrEqual(engineLua.filter(c => c.at < before).length);
    expect(engineTs.map(c => c.call)).toEqual(engineLua.slice(0, engineTs.length).map(c => c.call));
    // spitter_attack faces its target each tick: the points it faces (DST units from the replay origin), each run of
    // the same point once, and the first and last at Lua's timing.
    const faced = <T>(points: T[], key: (point: T) => string) =>
      points.filter((point, i) => i === 0 || key(point) !== key(points[i - 1]));
    const facedTs = calls_
      .filter(([owner, name, , at]) => owner === inst && name === 'ForceFacePoint' && at < before)
      .map(([, , [point], at]) => ({
        point: (point as Vector3).clone().sub(position).divideScalar(WORLD_SCALE).toArray().map(round).join(),
        at,
      }));
    const facedLua = own
      .filter(o => o.target === 'inst' && o.name === 'ForceFacePoint' && o.tick < before)
      .map(o => {
        const { x, y, z } = o.args[0] as { x: number; y: number; z: number };
        return { point: [x, y, z].map(round).join(), at: o.tick };
      });
    expect(faced(facedTs, f => f.point).map(f => f.point)).toEqual(faced(facedLua, f => f.point).map(f => f.point));
    if (facedLua.length) {
      sameTiming(facedTs[0].at, facedLua[0].at, 'the first ForceFacePoint');
      sameTiming(facedTs.at(-1)!.at, facedLua.at(-1)!.at, 'the last ForceFacePoint');
    }
    for (const [i, { call, at }] of engineTs.entries()) {
      sameTiming(at, engineLua[i].at, JSON.stringify(call));
    }
    expect(intent.mock.calls.map(([act]) => [act?.action, targetId(act?.target)])).toEqual(
      own.filter(o => o.kind === 'actionIntent').map(o => [o.name.slice(8), (o.args[0] as { target?: string }).target]),
    );
    for (const [i, op] of own.filter(o => o.kind === 'actionCommit').entries()) {
      sameTiming(commitTicks[i], op.tick, op.name);
    }
    // UseShield's status after each visit, each run of the same status once.
    const runs = (values: string[]) => values.filter((value, i) => value !== values[i - 1]);
    expect(runs(shieldVisits)).toEqual(
      runs(
        own.filter(o => o.kind === 'visit' && o.name === 'UseShield').map(o => (o.args[0] as { after: string }).after),
      ),
    );
    // spiderbrain.lua's acid-infused spitter functions: what each returned, in order, each run of the same result once
    // (the brain's ticks need not fall on the same frames).
    const allPlayers = (r.scenario.players ?? []).map((_, i) => targets.get(`player${i}`));
    // The replay spider's own calls: the spider do_mutate spawns is a stub in the recording, with no brain.
    const ownCall = (c: LuaCall) => c.args.includes(inst);
    for (const fn of [
      'Is_AcidInfusedSpitter',
      'AcidInfusedSpitter_ShouldRunAway',
      'AcidInfusedSpitter_GetFaceTargetFn',
      'AcidInfusedSpitter_KeepFaceTargetFn',
    ]) {
      const asLua = (value: unknown) =>
        value === undefined ? 'nil' : typeof value === 'boolean' ? value : (targetId(value) ?? typeof value);
      const fromLua = (value: { id?: string; kind?: string } | boolean | undefined) =>
        value === undefined || (typeof value === 'object' && value.kind === 'nil')
          ? 'nil'
          : typeof value === 'boolean'
            ? value
            : (value.id ?? value.kind);
      const results = <T>(values: T[]) => values.filter((v, i) => i === 0 || v !== values[i - 1]);
      // The recording's AllPlayers players and its stubbed moonspider_spikes are not among the entities its
      // FindEntities answers with, so RunAway's hunter search (FindEntity's AcidInfusedSpitter_ShouldRunAway, whose
      // function hunterparams filter no tags) meets them only here.
      const searched = (c: LuaCall) =>
        !(
          fn === 'AcidInfusedSpitter_ShouldRunAway' &&
          (allPlayers.includes(c.args[0] as PrefabInstance) || context.spikes.some(([spike]) => spike === c.args[0]))
        );
      expect(
        results(calls.filter(c => c.name === fn && searched(c) && ownCall(c)).map(c => asLua(c.returns))),
        fn,
      ).toEqual(
        results(
          own
            .filter(
              o => o.kind === 'functionCall' && o.function?.name === fn && o.function.file === 'brains/spiderbrain.lua',
            )
            .map(o => fromLua(o.returns?.[0] as never)),
        ),
      );
    }
    // The brain's first decision at each spiderbrain.lua gate: the same target, or none.
    const brainFile = prefab === WATER.prefab ? 'brains/spider_waterbrain.lua' : 'brains/spiderbrain.lua';
    for (const [fn, file] of [
      ...['GetTraderFn', 'EatFishAction', 'EatFoodAction', 'GoHomeAction', 'InvestigateAction', 'GetLeader'].map(
        fn => [fn, brainFile] as const,
      ),
      ['WarriorRetarget', 'prefabs/spider.lua'] as const,
      ['WaterRetarget', 'prefabs/spider.lua'] as const,
    ]) {
      const expected = own.find(o => o.kind === 'functionCall' && o.function?.name === fn && o.function.file === file);
      const actual = calls.find(c => c.name === fn && ownCall(c));
      expect(actual === undefined, fn).toBe(expected === undefined);
      if (expected && actual) {
        const returned = expected.returns?.[0] as
          | { id?: string; kind?: string; class?: string; entity?: number }
          | undefined;
        const value = actual.returns;
        expect(
          value === undefined
            ? 'nil'
            : value instanceof BufferedAction
              ? 'BufferedAction'
              : (targetId(value) ?? typeof value),
          fn,
        ).toBe(
          returned === undefined || returned.kind === 'nil'
            ? 'nil'
            : returned.class === 'BufferedAction'
              ? 'BufferedAction'
              : // simutil.lua AllPlayers are the replay's first entities, before the spider.
                (returned.id ??
                (returned.kind === 'reference' && returned.entity !== self
                  ? `player${returned.entity! - 1}`
                  : typeof returned)),
        );
      }
    }
  } finally {
    stop();
    for (const entity of targets.values()) {
      entity.remove();
    }
    context.dispose();
  }
});
