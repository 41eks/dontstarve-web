import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { beeQueenHivePrefabs } from '../src/beequeenhivegrown';
import { birdcagePrefabs } from '../src/birdcage';
import { caveinBoulderPrefabs } from '../src/cavein_boulder';
import { fossilStalkerPrefabs } from '../src/fossil_stalker';
import { furnitureTablePrefabs } from '../src/furniture_tables';
import { moonAltarPrefabs } from '../src/moon_altar';
import { moondialPrefabs } from '../src/moondial';
import { nightLightPrefabs } from '../src/nightlight';
import { saltBoxPrefabs } from '../src/saltbox';
import { supportPillarPrefabs } from '../src/support_pillar';
import { livingTreePrefabs } from '../src/livingtree';
import { monkeybarrelPrefabs } from '../src/monkeybarrel';
import { oceanTrawlerPrefabs } from '../src/ocean_trawler';
import { pineconeSaplingPrefabs } from '../src/pinecone_sapling';
import { plantNormalPrefabs } from '../src/plant_normal';
import { rockAvocadoBushPrefabs } from '../src/rock_avocado_bush';
import { stagehandPrefabs } from '../src/stagehand';
import { weedPlantPrefabs } from '../src/weed_plants';
import { bullkelpPlantPrefabs } from '../src/bullkelp_plant';
import { carrotPlantedPrefabs } from '../src/carrot_planted';
import { flowerEvilPrefabs } from '../src/flower_evil';
import { punchingBagPrefabs } from '../src/punchingbag';
import { houndmoundPrefabs } from '../src/houndmound';
import { slurtleholePrefabs } from '../src/slurtlehole';
import { beehivePrefabs } from '../src/beehive';
import { spiderdenPrefabs } from '../src/spiderden';
import { wasphivePrefabs } from '../src/wasphive';
import { reedsPrefabs } from '../src/reeds';
import { wormlightPlantPrefabs } from '../src/wormlight_plant';
import { catcoondenPrefabs } from '../src/catcoonden';
import { chesterPrefabs, getShadowContainer } from '../src/chester';
import { farmPlotPrefabs } from '../src/farmplot';
import { woodChairPrefabs } from '../src/furniture_chairs';
import { magicianChestPrefabs } from '../src/magician_chest';
import { mushroomLightPrefabs } from '../src/mushroom_light';
import { rabbitHousePrefabs } from '../src/rabbithouse';
import { resurrectionStatuePrefabs } from '../src/resurrectionstatue';
import { sewingMannequinPrefabs } from '../src/sewing_mannequin';
import { stickHeadPrefabs } from '../src/stickheads';
import { tentPrefabs } from '../src/tent';
import { boatPrefabs } from '../src/boat';
import { chessJunkPrefabs } from '../src/chessjunk';
import { cookPotPrefabs } from '../src/cook_pot';
import { daywalkerPillarPrefabs } from '../src/daywalker_pillar';
import { fireSuppressorPrefabs } from '../src/firesuppressor';
import { hotspringPrefabs } from '../src/hotspring';
import { iceBoxPrefabs } from '../src/icebox';
import { InstanceAnimState } from '../src/instanceAnimState';
import { fissurePrefabs } from '../src/nightmarefissure';
import { nightmareLightPrefabs } from '../src/nightmarelight';
import { pondPrefabs } from '../src/pond';
import type { PrefabInstance } from '../src/prefabInstance';
import { rockIcePrefabs } from '../src/rock_ice';
import { rockIceTemperaturePrefabs } from '../src/rock_ice_temperature';
import { petrifiedTreePrefabs, rockPrefabs } from '../src/rocks';
import { ruinsStatuePrefabs } from '../src/ruins_statue_mage';
import { sculpturePrefabs } from '../src/sculptures';
import { gargoylePrefabs } from '../src/gargoyles';
import { sharkboiIceHazardPrefabs } from '../src/sharkboi_ice_hazard';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { staffLightPrefabs } from '../src/stafflight';
import { statueMarblePrefabs } from '../src/statue_marble';
import { statueMaxwellPrefabs } from '../src/statuemaxwell';
import { TheWorld } from '../src/TheWorld';
import { trapStarfishPrefabs } from '../src/trap_starfish';
import { WORLD_TILES } from '../src/turfMap';
import { Update } from '../src/update';
import { winonaBatteryLowPrefabs } from '../src/winona_battery_low';
import { winonaBatterySparksRegistration } from '../src/winona_battery_sparks';
import { winonaSpotlightPrefabs } from '../src/winona_spotlight';
import { worldFxPrefabs } from '../src/world_fx';
import type { WorldContext } from '../src/worldContext';
import { Floater } from '../../componets/src/floater';
import { LootDropper } from '../../componets/src/lootdropper';
import { WalkablePlatformManager } from '../../componets/src/walkableplatform';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { generateRecordedLoot } from '../../../tests/fixtures/recordedLoot';
import '../../../tests/fixtures/resetAnimationAssets';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';

interface Operation {
  data?: { loot?: { entity: string } };
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
}
interface RecordedScene {
  name: string;
  entities: { id: string; prefab: string; position?: [number, number, number] }[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { entities: { entity: string; valid: boolean }[] }[];
}

const recorded = async (profile: string, name: string): Promise<RecordedScene> => {
  const file = new URL(`../../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  return scenes.find(scene => scene.name === name)!;
};

const LOOT = 'loot_prefab_spawned';
/** What happens to an entity that the scenes compare, in order. Ticks are left out: smoldering draws how long it takes. */
const EVENTS = [
  'worked',
  'workfinished',
  'onignite',
  'onburnt',
  'burntup',
  'onextinguish',
  'abandon_ship',
  'onsink',
  'dropitem',
  LOOT,
  'onremove',
];
const CLIPS = ['PlayAnimation', 'PushAnimation'];

/** What draws when it flops or flies about: its clips are not the recorded ones. */
const DRAWN_CLIPS = ['canary', 'carrat', 'pondfish', 'moonstorm_spark', 'trap_starfish'];
const isClip = (line: string) => CLIPS.some(method => line.startsWith(`${method} `));

/** The season of a scene, if not autumn. */
const SEASONS: Readonly<Record<string, 'winter'>> = { rock_ice: 'winter' };
/**
 * What is drawn before the bomb bursts and from then on, if not 0.5. The recorded hazard drew the medium boulder and all
 * the ice it can drop, the recorded spring does not sparkle before the scene ends, and the recorded ice boulder drops four of its ice.
 */
const DRAWS: Readonly<Record<string, readonly [before: number, after: number]>> = {
  sharkboi_ice_hazard: [0.49, 0.99],
  hotspring: [0.99, 0.99],
  rock_ice: [0.5, 0.4],
  // The recorded bush is not yet bearing.
  rock_avocado_bush: [0.1, 0.5],
  // Its fifth piece of loot is seeds in the recorded fire, and a potato in the recorded blast.
  'potato_oversized standard-fire': [0.9, 0.9],
  // Its fire gives hardly more than the least heat, and leaves it alive by half a point of health.
  'carrat standard-fire': [0.01, 0.5],
};

/**
 * Clips played as often as chance has it: a stagehand idles until the heat lights it, and the barrel shakes for each
 * monkey that comes out, which has no port.
 */
const TIMED_CLIPS: Readonly<Record<string, RegExp>> = {
  stagehand: /^PlayAnimation idle_loop_01$/,
  monkeybarrel: /^(PlayAnimation move[12]|PushAnimation idle)$/,
};

/**
 * A stagehand puts itself out and is lit again for as long as the star shines. How often is chance, as propagator.lua
 * draws anew what heat it takes each half second (CalculateHeatCap): rounds that are the same count once.
 */
const ROUND = ['onignite', 'PlayAnimation extinguish', 'onextinguish'];
const oneRound = (trace: readonly string[]): string[] => {
  const isRound = (at: number) => ROUND.every((line, index) => trace[at + index] === line);
  const kept: string[] = [];
  for (let at = 0; at < trace.length; ) {
    if (isRound(at) && isRound(at + ROUND.length)) {
      at += ROUND.length;
    } else {
      kept.push(trace[at]);
      at += 1;
    }
  }
  return kept;
};

/** Which gem a statue holds is drawn: the recorded one is not the replayed one. */
const drawn = (prefab: string) => prefab.replace(/^(red|blue|green|yellow|orange|purple)gem$/, 'gem');

const luaTrace = ({ operations }: RecordedScene, id: string): string[] =>
  operations.flatMap(({ entity, kind, name, args = [], data }) => {
    if (entity !== id) {
      return [];
    }
    const [target, method] = name.split(':');
    if (target === 'AnimState' && CLIPS.includes(method)) {
      return [`${method} ${String(args[0]).toLowerCase()}${args[1] === true ? ' loop' : ''}`];
    }
    if (kind !== 'event' || !EVENTS.includes(name)) {
      return [];
    }
    // The recording numbers what is spawned: cutstone#1.
    return [name === LOOT ? `${name} ${drawn(data!.loot!.entity.split('#')[0])}` : name];
  });

/**
 * The clips the source pushes without saying whether they loop. The engine decides that, so the port's choice is not
 * compared (lua-api-map.md).
 */
const pushedWithoutLoop = ({ operations }: RecordedScene, id: string): string[] =>
  operations
    .filter(({ entity, name, args }) => entity === id && name === 'AnimState:PushAnimation' && args?.length === 1)
    .map(({ args }) => `PushAnimation ${String(args![0]).toLowerCase()}`);

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Runs the recorded scene's entities and steps on the ported prefabs, and returns what happened to each entity. */
function replay(profile: string, { name: scene, entities, steps, operations }: RecordedScene) {
  const testWorld = bindTestWorld();
  if (SEASONS[profile]) {
    testWorld.season.set({ season: SEASONS[profile], progress: 0 });
  }
  const ocean = entities.some(({ prefab }) => prefab === 'boat' || prefab === 'bullkelp_plant');
  worldMap(ocean ? { IsVisualGroundAtPoint: () => false, GetTileAtPoint: () => WORLD_TILES.OCEAN_ROUGH } : {});
  const platforms = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  const world = {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    ground: new Group(),
    sprites: items.world.sprites,
    registerContainer: inventory.registerContainer.bind(inventory),
    unregisterContainer: inventory.unregisterContainer.bind(inventory),
    getShadowContainer: () => getShadowContainer(items.prefabs),
  } as unknown as WorldContext;
  for (const definitions of [
    boatPrefabs({}),
    worldFxPrefabs(),
    staffLightPrefabs(),
    cookPotPrefabs(world),
    fireSuppressorPrefabs(world),
    iceBoxPrefabs(world),
    ruinsStatuePrefabs(),
    chessJunkPrefabs(),
    beeQueenHivePrefabs(),
    daywalkerPillarPrefabs(world),
    fissurePrefabs({}),
    nightmareLightPrefabs({}),
    hotspringPrefabs({}),
    pondPrefabs(world),
    rockPrefabs(),
    petrifiedTreePrefabs(),
    rockIcePrefabs({ secondsUntilNextDay: () => 480 }),
    rockIceTemperaturePrefabs({ getLocalTemperature: () => 0 }),
    sculpturePrefabs(),
    gargoylePrefabs(),
    sharkboiIceHazardPrefabs(),
    statueMarblePrefabs(),
    statueMaxwellPrefabs(),
    trapStarfishPrefabs(),
    birdcagePrefabs(world),
    caveinBoulderPrefabs(),
    fossilStalkerPrefabs(),
    furnitureTablePrefabs(world),
    moonAltarPrefabs({}),
    moondialPrefabs(world),
    nightLightPrefabs(world),
    saltBoxPrefabs(world),
    supportPillarPrefabs(),
    livingTreePrefabs({ TheCamera: { GetRightVec: () => new Vector3(1, 0, 0) } as never, supportsOfflineSkins: false }),
    monkeybarrelPrefabs({}),
    oceanTrawlerPrefabs(world),
    pineconeSaplingPrefabs({}),
    plantNormalPrefabs({}),
    rockAvocadoBushPrefabs({}),
    stagehandPrefabs({ getLightLevel: () => 1 }),
    weedPlantPrefabs({}),
    catcoondenPrefabs({}),
    // For the shadow_container that the magician's chest opens.
    chesterPrefabs({ ...world, inventory } as never),
    farmPlotPrefabs({} as never),
    woodChairPrefabs(world),
    magicianChestPrefabs(world),
    mushroomLightPrefabs(world),
    rabbitHousePrefabs(world),
    resurrectionStatuePrefabs(world),
    sewingMannequinPrefabs(world),
    stickHeadPrefabs(world),
    tentPrefabs(world),
    bullkelpPlantPrefabs(world as never),
    carrotPlantedPrefabs({} as never),
    flowerEvilPrefabs({} as never),
    punchingBagPrefabs(world),
    slurtleholePrefabs({}),
    houndmoundPrefabs(),
    beehivePrefabs(),
    wasphivePrefabs(),
    spiderdenPrefabs({}),
    reedsPrefabs({} as never),
    wormlightPlantPrefabs({} as never),
    winonaSpotlightPrefabs(world),
    winonaBatteryLowPrefabs(world),
    winonaBatterySparksRegistration.create(),
  ]) {
    items.prefabs.register(definitions as never);
  }

  let burst = false;
  // From before the first of them is there: what it draws as it is made counts too.
  // Smoldering draws how long it takes: the same in each run. The chances of the loot fall as the recorded ones did.
  vi.spyOn(Math, 'random').mockImplementation(
    () => (DRAWS[`${profile} ${scene}`] ?? DRAWS[profile])?.[burst ? 1 : 0] ?? 0.5,
  );

  const insts = new Map<string, PrefabInstance>();
  const traces: Record<string, string[]> = {};
  for (const { id, prefab, position: [x, , z] = [0, 0, 0] } of entities) {
    const inst = SpawnPrefab(prefab, new Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z)));
    if (!inst) {
      throw new Error(`${prefab} is not registered`);
    }
    insts.set(id, inst);
    const trace: string[] = (traces[id] = []);
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
      if (EVENTS.includes(event)) {
        trace.push(event === LOOT ? `${event} ${drawn((data as { loot: PrefabInstance }).loot.prefab)}` : event);
      }
      PushEvent(event, data);
    }) as never);
  }
  // The recording has a floater's SetBankAndPlayAnimation under its own name, and not among the clips.
  let swapping = false;
  for (const method of ['SwitchToFloatAnim', 'SwitchToDefaultAnim'] as const) {
    const original = Floater.prototype[method];
    vi.spyOn(Floater.prototype, method).mockImplementation(function (this: Floater, force_switch) {
      swapping = true;
      original.call(this, force_switch);
      swapping = false;
    });
  }
  for (const method of CLIPS as ('PlayAnimation' | 'PushAnimation')[]) {
    const original = InstanceAnimState.prototype[method];
    vi.spyOn(InstanceAnimState.prototype, method).mockImplementation(function (this: InstanceAnimState, clip, loop) {
      for (const [id, inst] of insts) {
        if (inst.AnimState === this && !swapping) {
          // The bank of pond.lua has its "idle_nitre" as "Idle_Nitre", which is one name to the engine.
          traces[id].push(`${method} ${clip.toLowerCase()}${loop === true ? ' loop' : ''}`);
        }
      }
      original.call(this, clip, loop);
    });
  }

  const { GenerateLoot } = LootDropper.prototype;
  vi.spyOn(LootDropper.prototype, 'GenerateLoot').mockImplementation(function (this: LootDropper) {
    const id = [...insts].find(([, inst]) => inst.components.lootdropper === (this as unknown))?.[0];
    // What fell before DropLoot was spawned by itself, as the charcoal of a burnt tree.
    const dropped = operations.findIndex(({ entity, name }) => entity === id && name === 'lootdropper:DropLoot');
    const drops = operations.filter(({ entity, name }, index) => entity === id && name === LOOT && index > dropped);
    return generateRecordedLoot(
      this,
      GenerateLoot,
      drops.map(({ data }) => data!.loot!.entity.split('#')[0]),
    );
  });

  let tick = 0;
  const advance = (ticks: number) => {
    // hullhealth's leaks are not ported: the boat dies in the tick the recorded one does.
    const death = operations.find(({ entity, name }) => entity === 'boat' && name === 'death')?.tick;
    for (let i = 0; i < ticks; i++) {
      tick += 1;
      if (tick === death) {
        (insts.get('boat')!.components as { health: { Kill(): void } }).health.Kill();
      }
      scheduler.advance(1 / 30);
      Update(1 / 30);
      platforms.PostUpdate();
    }
  };
  const run: Record<string, (value: never) => void> = {
    advance,
    store: ([item, container]: [string, string]) =>
      void insts.get(container)!.components.container!.GiveItem(insts.get(item) as never),
    call: ([id, method]: [string, string]) => {
      const inst = insts.get(id) as unknown as Record<string, (inst: unknown) => void>;
      burst ||= method === 'ExplodeOnChew';
      inst[method](inst);
    },
    // The port keeps what the prefab itself saves under the prefab's name, beside its components.
    load: ([id, data]: [string, object]) => {
      const inst = insts.get(id)!;
      inst.SetPersistData({ ...data, [inst.prefab]: data } as never);
    },
    moveTo: ([id, x, y, z]: [string, number, number, number]) =>
      insts.get(id)!.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z)),
    // The leak's, above.
    health: () => {},
    leak: () => {},
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    // Nothing walks here, without physics: the recorded carrat had long run from where the bomb is put.
    if (scene === 'standard-fire' && profile === 'carrat' && kind === 'moveTo') {
      insts.get('subject')!.setPosition(dstUnitsToWorld(40), 0, 0);
    }
    run[kind](value as never);
  }
  const valid = Object.fromEntries([...insts].map(([id, inst]) => [id, inst.isValid()]));
  // Disposing the world removes what is left of it.
  const happened = structuredClone(traces);
  items.dispose();
  inventory.dispose();
  return { traces: happened, valid };
}

/**
 * The scenes of tools/profile/standard-scenes.mjs's chains, and the entities of each that the chain is about. Those of
 * pighouse are recorded but not here: pighouse.ts has no burnable, spawner or lights yet. Nor are those of
 * armor_lunarplant_husk, dead_sea_bones, decor_portraitframe, lunar_forge_kit, waxwelljournal and wx78module_taser, which
 * are not ported.
 */
const SCENES: readonly [profile: string, scene: string, entities: readonly string[]][] = [
  ['chessjunk1', 'standard-blast', ['subject', 'far']],
  ['cookpot', 'bomb-buildings', ['pot', 'near', 'far']],
  ['cookpot', 'star-burns', ['a', 'b', 'c']],
  ['firesuppressor', 'standard-blast', ['subject', 'far']],
  ['firesuppressor', 'standard-sinking', ['subject']],
  ['icebox', 'standard-blast', ['subject', 'far']],
  ['icebox', 'standard-sinking', ['subject']],
  ['ruins_statue_mage', 'standard-blast', ['subject', 'far']],
  ['beequeenhivegrown', 'standard-blast', ['subject', 'far']],
  ['daywalker_pillar', 'standard-blast', ['subject', 'far']],
  ['fissure', 'standard-blast', ['subject', 'far']],
  ['hotspring', 'standard-blast', ['subject', 'far']],
  ['pond_cave', 'standard-blast', ['subject', 'far']],
  ['rock1', 'standard-blast', ['subject', 'far']],
  ['rock_ice', 'standard-blast', ['subject', 'far']],
  ['rock_ice_temperature', 'standard-blast', ['subject', 'far']],
  ['rock_petrified_tree', 'standard-blast', ['subject', 'far']],
  ['sculpture_knightbody', 'standard-blast', ['subject', 'far']],
  ['gargoyle_houndatk', 'standard-blast', ['subject', 'far']],
  ['gargoyle_hounddeath', 'standard-blast', ['subject', 'far']],
  ['gargoyle_werepigatk', 'standard-blast', ['subject', 'far']],
  ['gargoyle_werepigdeath', 'standard-blast', ['subject', 'far']],
  ['gargoyle_werepighowl', 'standard-blast', ['subject', 'far']],
  // The size of the far one is drawn too: it is only checked to be still there.
  ['sharkboi_ice_hazard', 'standard-blast', ['subject']],
  ['statue_marble', 'standard-blast', ['subject', 'far']],
  ['statuemaxwell', 'standard-blast', ['subject', 'far']],
  ['trap_starfish', 'standard-blast', ['subject', 'far']],
  ['ruins_statue_mage', 'standard-sinking', ['subject']],
  ['nightmare_timepiece', 'standard-sinking', ['subject']],
  ['beef_bell', 'standard-sinking', ['subject']],
  ['bomb_lunarplant', 'standard-sinking', ['subject']],
  ['bundlewrap_blueprint', 'standard-sinking', ['subject']],
  ['chester_eyebone', 'standard-sinking', ['subject']],
  ['eyebrellahat', 'standard-sinking', ['subject']],
  ['fossil_piece', 'standard-sinking', ['subject']],
  ['glasscutter', 'standard-sinking', ['subject']],
  ['nightstick', 'standard-sinking', ['subject']],
  ['hambat', 'standard-sinking', ['subject']],
  ['hutch_fishbowl', 'standard-sinking', ['subject']],
  ['lunarplant_kit', 'standard-sinking', ['subject']],
  ['molehat', 'standard-sinking', ['subject']],
  ['moon_altar_crown', 'standard-sinking', ['subject']],
  ['moonstorm_spark', 'standard-sinking', ['subject']],
  ['multitool_axe_pickaxe', 'standard-sinking', ['subject']],
  ['mutator_water', 'standard-sinking', ['subject']],
  ['pickaxe_lunarplant', 'standard-sinking', ['subject']],
  ['pondfish', 'standard-sinking', ['subject']],
  ['pumpkin_bomb', 'standard-sinking', ['subject']],
  ['ruins_bat', 'standard-sinking', ['subject']],
  ['ruinshat', 'standard-sinking', ['subject']],
  ['sketch', 'standard-sinking', ['subject']],
  ['staff_tornado', 'standard-sinking', ['subject']],
  ['trap', 'standard-sinking', ['subject']],
  ['voidcloth_umbrella', 'standard-sinking', ['subject']],
  ['willow_ember', 'standard-sinking', ['subject']],
  ['wormlight_lesser', 'standard-sinking', ['subject']],
  ['canary', 'standard-sinking', ['subject']],
  ['bedroll_straw', 'standard-fire', ['subject', 'far']],
  ['bedroll_straw', 'standard-sinking', ['subject']],
  ['book_horticulture', 'standard-fire', ['subject', 'far']],
  ['book_horticulture', 'standard-sinking', ['subject']],
  ['book_moon', 'standard-fire', ['subject', 'far']],
  ['book_moon', 'standard-sinking', ['subject']],
  ['book_tentacles', 'standard-fire', ['subject', 'far']],
  ['book_tentacles', 'standard-sinking', ['subject']],
  ['bundle', 'standard-fire', ['subject', 'far']],
  ['bundle', 'standard-sinking', ['subject']],
  ['bundlewrap', 'standard-fire', ['subject', 'far']],
  ['bundlewrap', 'standard-sinking', ['subject']],
  ['fruitflyfruit', 'standard-fire', ['subject', 'far']],
  ['fruitflyfruit', 'standard-sinking', ['subject']],
  ['mandrake', 'standard-fire', ['subject', 'far']],
  ['mandrake', 'standard-sinking', ['subject']],
  ['oar', 'standard-fire', ['subject', 'far']],
  ['oar', 'standard-sinking', ['subject']],
  ['ocean_trawler_kit', 'standard-fire', ['subject', 'far']],
  ['ocean_trawler_kit', 'standard-sinking', ['subject']],
  ['wereitem_goose', 'standard-fire', ['subject', 'far']],
  ['wereitem_goose', 'standard-sinking', ['subject']],
  ['birdcage', 'standard-blast', ['subject', 'far']],
  ['birdcage', 'standard-sinking', ['subject']],
  ['cavein_boulder', 'standard-blast', ['subject', 'far']],
  // Not its standard-sinking: cavein_boulder.ts is not the heavy item yet that `submersible` leaves under water.
  ['fossil_stalker', 'standard-blast', ['subject', 'far']],
  ['fossil_stalker', 'standard-sinking', ['subject']],
  ['moon_altar', 'standard-blast', ['subject', 'far']],
  ['moon_altar', 'standard-sinking', ['subject']],
  ['moondial', 'standard-blast', ['subject', 'far']],
  ['moondial', 'standard-sinking', ['subject']],
  ['nightlight', 'standard-blast', ['subject', 'far']],
  ['nightlight', 'standard-sinking', ['subject']],
  ['saltbox', 'standard-blast', ['subject', 'far']],
  ['saltbox', 'standard-sinking', ['subject']],
  ['stone_table_round', 'standard-blast', ['subject', 'far']],
  ['stone_table_round', 'standard-sinking', ['subject']],
  ['stone_table_square', 'standard-blast', ['subject', 'far']],
  ['stone_table_square', 'standard-sinking', ['subject']],
  ['support_pillar', 'standard-blast', ['subject', 'far']],
  ['support_pillar', 'standard-sinking', ['subject']],
  ['livingtree', 'standard-blast', ['subject', 'far']],
  ['livingtree', 'standard-fire', ['subject', 'far']],
  ['monkeybarrel', 'standard-blast', ['subject', 'far']],
  ['monkeybarrel', 'standard-fire', ['subject', 'far']],
  ['ocean_trawler', 'standard-blast', ['subject', 'far']],
  ['ocean_trawler', 'standard-fire', ['subject', 'far']],
  ['pinecone_sapling', 'standard-blast', ['subject', 'far']],
  ['pinecone_sapling', 'standard-fire', ['subject', 'far']],
  ['plant_normal', 'standard-blast', ['subject', 'far']],
  ['plant_normal', 'standard-fire', ['subject', 'far']],
  ['rock_avocado_bush', 'standard-blast', ['subject', 'far']],
  ['rock_avocado_bush', 'standard-fire', ['subject', 'far']],
  ['stagehand', 'standard-blast', ['subject', 'far']],
  ['stagehand', 'standard-fire', ['subject', 'far']],
  ['weed_forgetmelots', 'standard-blast', ['subject', 'far']],
  ['weed_forgetmelots', 'standard-fire', ['subject', 'far']],
  ['catcoonden', 'standard-blast', ['subject', 'far']],
  ['catcoonden', 'standard-fire', ['subject', 'far']],
  ['catcoonden', 'standard-sinking', ['subject']],
  ['magician_chest', 'standard-blast', ['subject', 'far']],
  ['magician_chest', 'standard-fire', ['subject', 'far']],
  ['magician_chest', 'standard-sinking', ['subject']],
  ['mushroom_light', 'standard-blast', ['subject', 'far']],
  ['mushroom_light', 'standard-fire', ['subject', 'far']],
  ['mushroom_light', 'standard-sinking', ['subject']],
  ['mushroom_light2', 'standard-blast', ['subject', 'far']],
  ['mushroom_light2', 'standard-fire', ['subject', 'far']],
  ['mushroom_light2', 'standard-sinking', ['subject']],
  ['pighead', 'standard-blast', ['subject', 'far']],
  ['pighead', 'standard-fire', ['subject', 'far']],
  ['pighead', 'standard-sinking', ['subject']],
  ['potato_oversized', 'standard-blast', ['subject', 'far']],
  ['potato_oversized', 'standard-fire', ['subject', 'far']],
  // Not its standard-sinking: `submersible` does not leave it under water yet.
  ['rabbithouse', 'standard-blast', ['subject', 'far']],
  ['rabbithouse', 'standard-fire', ['subject', 'far']],
  ['rabbithouse', 'standard-sinking', ['subject']],
  ['resurrectionstatue', 'standard-blast', ['subject', 'far']],
  ['resurrectionstatue', 'standard-fire', ['subject', 'far']],
  ['resurrectionstatue', 'standard-sinking', ['subject']],
  ['sewing_mannequin', 'standard-blast', ['subject', 'far']],
  ['sewing_mannequin', 'standard-fire', ['subject', 'far']],
  ['sewing_mannequin', 'standard-sinking', ['subject']],
  ['siestahut', 'standard-blast', ['subject', 'far']],
  ['siestahut', 'standard-fire', ['subject', 'far']],
  ['siestahut', 'standard-sinking', ['subject']],
  ['slow_farmplot', 'standard-blast', ['subject', 'far']],
  ['slow_farmplot', 'standard-fire', ['subject', 'far']],
  ['slow_farmplot', 'standard-sinking', ['subject']],
  ['tent', 'standard-blast', ['subject', 'far']],
  ['tent', 'standard-fire', ['subject', 'far']],
  ['tent', 'standard-sinking', ['subject']],
  ['wood_chair', 'standard-blast', ['subject', 'far']],
  ['wood_chair', 'standard-fire', ['subject', 'far']],
  ['wood_chair', 'standard-sinking', ['subject']],
  ['wood_table_round', 'standard-blast', ['subject', 'far']],
  ['wood_table_round', 'standard-fire', ['subject', 'far']],
  ['wood_table_round', 'standard-sinking', ['subject']],
  ['wood_table_square', 'standard-blast', ['subject', 'far']],
  ['wood_table_square', 'standard-fire', ['subject', 'far']],
  ['wood_table_square', 'standard-sinking', ['subject']],
  ['punchingbag', 'standard-blast', ['subject', 'far']],
  ['punchingbag', 'standard-fire', ['subject', 'far']],
  ['punchingbag', 'standard-sinking', ['subject']],
  ['bullkelp_plant', 'standard-fire', ['subject', 'far']],
  ['carrat', 'standard-blast', ['subject', 'far']],
  ['carrat', 'standard-fire', ['subject', 'far']],
  ['carrat', 'standard-sinking', ['subject']],
  ['slurtlehole', 'standard-sinking', ['subject']],
  ['houndmound', 'standard-sinking', ['subject']],
  ['beehive', 'standard-sinking', ['subject']],
  ['wasphive', 'standard-sinking', ['subject']],
  ['spiderden', 'standard-sinking', ['subject']],
  ['carrot_planted', 'standard-fire', ['subject', 'far']],
  ['flower_evil', 'standard-fire', ['subject', 'far']],
  ['reeds', 'standard-fire', ['subject', 'far']],
  ['wormlight_plant', 'standard-fire', ['subject', 'far']],
  ['winona_spotlight', 'standard-blast', ['subject', 'far']],
  ['winona_spotlight', 'standard-fire', ['subject', 'far']],
  ['winona_spotlight', 'standard-sinking', ['subject']],
  ['winona_spotlight_item', 'standard-fire', ['subject', 'far']],
  ['winona_spotlight_item', 'standard-sinking', ['subject']],
  ['winona_battery_low', 'standard-blast', ['subject', 'far']],
  ['winona_battery_low', 'standard-fire', ['subject', 'far']],
  ['winona_battery_low', 'standard-sinking', ['subject']],
  ['winona_battery_low_item', 'standard-fire', ['subject', 'far']],
  ['winona_battery_low_item', 'standard-sinking', ['subject']],
];

describe.each(SCENES)('%s in %s', (profile, name, ids) => {
  it('goes through what the recorded one does, in its order', async () => {
    const scene = await recorded(profile, name);
    const { traces, valid } = replay(profile, scene);
    for (const id of ids) {
      const kept = (line: string) =>
        !(DRAWN_CLIPS.includes(profile) && isClip(line)) && !TIMED_CLIPS[profile]?.test(line);
      const loopless = pushedWithoutLoop(scene, id);
      const trace = traces[id].map(line => loopless.find(pushed => line === `${pushed} loop`) ?? line);
      expect(oneRound(trace.filter(kept)), id).toEqual(oneRound(luaTrace(scene, id).filter(kept)));
    }
    expect(valid).toEqual(Object.fromEntries(scene.states.at(-1)!.entities.map(row => [row.entity, row.valid])));
  });
});
