import {
  animAssets,
  archiveName,
  args,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'FarmPlantInstance';
const component = (...values) => ({ component: values });
const run = (name, method, ...values) => ({ run: [name, method, ...values] });
const field = (...values) => ({ field: values });
const event = (name, data) => ({ event: [name, ...(data === undefined ? [] : [data])] });
const call = (...values) => ({ call: values });
const status = { returns: ['inspectable', 'getstatus'] };
const grow = component('growable', 'DoGrowth');
const stage = n => component('growable', 'SetStage', n);
const setupLoot = field('lootdropper', 'lootsetupfn', 'lootdropper');
const tend = field('farmplanttendable', 'ontendtofn', 'self', 'doer');

/** farm_plant_defs.lua PLANT_DEFS: the prefabs MakePlant builds, randomseed apart. */
const VEGGIES = [
  'asparagus',
  'garlic',
  'pumpkin',
  'corn',
  'onion',
  'potato',
  'dragonfruit',
  'pomegranate',
  'eggplant',
  'tomato',
  'watermelon',
  'pepper',
  'durian',
  'carrot',
];
const plant = name => `farm_plant_${name}`;
const RANDOMSEED = plant('randomseed');
const PLANT = plant('carrot');
const tuning = [
  'FARM_PLANT_RANDOMSEED_WEED_CHANCE',
  'SEED_WEIGHT_SEASON_MOD',
  'DAYLIGHT_SEARCH_RANGE',
  'FARM_PLANT_DEFENDER_SEARCH_DIST',
  'FARM_PLANT_KILLJOY_RADIUS',
  'FARM_PANT_OVERCROWDING_MAX_PLANTS',
  'FARM_PLANT_LONG_LIFE_MULT',
  'FARMPLANT_SPAWN_FRUITFLY_ON_WEED_CHANCE',
];
/** The world's farming_manager, whose nutrient and moisture calls are recorded. */
const FARMING = { farming_manager: ['CycleNutrientsAtPoint', 'AddSoilMoistureAtPoint'] };
const AUTUMN = { season: 'autumn', isnight: false };
/** Carrots do not grow well in summer. */
const SUMMER = { season: 'summer', isnight: false };
/** Four carrots around the plant satisfy its family; no killjoy is near. One list per checkpoint's two queries. */
const FAMILY = [[], [{}, {}, {}, {}]];
const LONELY = [[], [{}]];
const checkpoints = (n, queries) => Array.from({ length: n }, () => queries).flat();

/** A MasterSim plant: growable and farmplantstress run their own Lua, so the stages run their real callbacks. */
const master = (name, seed, steps = [], options = {}) => ({
  name,
  prefab: PLANT,
  master: true,
  seed,
  tuning,
  uiStrings: true,
  taskHandles: true,
  sortedChoices: true,
  removeInvalidates: true,
  state: AUTUMN,
  sourceComponents: ['growable', 'farmplantstress'],
  worldComponents: FARMING,
  componentMethods: { farmsoildrinker: ['CopyFrom', 'Reset', 'UpdateMoistureTime'] },
  spawnStubs: ['farm_plant_happy', 'farm_plant_unhappy', 'dirt_puff', 'farm_soil', 'ash', 'fruitfly', 'weed_'],
  queries: {
    burnable: { IsBurning: false },
    farmsoildrinker: { CalcPercentTimeHydrated: 1, GetMoistureRate: -0.0075 },
  },
  steps,
  ...options,
});
const seed = (name, value, steps, options = {}) => master(name, value, steps, { prefab: RANDOMSEED, ...options });

/**
 * prefabs/farm_plants.lua MakePlant(PLANT_DEFS.*) with prefabs/farm_plant_defs.lua: farm_plant_randomseed and the
 * fourteen veggies share one constructor. The plants have no stategraph or brain: their behaviour is the growth stages
 * and component callbacks, so the MasterSim scenarios' steps are its replays.
 */
const profile = {
  file: 'prefabs/farm_plants.lua',
  requires: ['class', 'util', 'mathutil', 'simutil', 'componentutil', 'vecutil'],
  scenarios: [
    ...[RANDOMSEED, ...VEGGIES.map(plant)].flatMap(prefab => [
      { name: `${prefab}-client`, prefab, master: false, seed: 42, uiStrings: true, state: AUTUMN },
      master(`${prefab}-master`, 42, [], { prefab }),
    ]),
    // The second seed's germination time and propagator values.
    master('second-seed', 43),
    // Tending, ignition and extinguishing, the callbacks other components call, and the save.
    master('callbacks', 44, [
      status,
      tend,
      { task: true },
      run('burnable', 'SetOnIgniteFn', 'self', 'self', 'doer'),
      { task: true },
      run('burnable', 'SetOnExtinguishFn', 'self'),
      event('on_planted', {}),
      { returns: ['farmsoildrinker', 'getdrinkratefn'] },
      field('farmsoildrinker', 'onsoilmoisturestatechangefn', 'self', true, false),
      run('plantresearchable', 'SetResearchFn', 'self'),
      { save: true },
    ]),
    master('burning', 45, [run('burnable', 'SetOnIgniteFn', 'self', 'self'), status], {
      queries: { burnable: { IsBurning: true }, farmsoildrinker: { CalcPercentTimeHydrated: 1, GetMoistureRate: 0 } },
    }),
    // Well tended through every stage: no stress, so the plant is oversized; then it rots and stops growing.
    master(
      'grow-oversized',
      46,
      [
        call('OnLoadPostPass'),
        ...Array.from({ length: 4 }, () => [tend, grow, status]).flat(),
        setupLoot,
        { save: true },
        grow,
        status,
        setupLoot,
        { save: true },
      ],
      { findEntitiesCalls: checkpoints(6, FAMILY) },
    ),
    // Low stress: happiness fails at each checkpoint. The normal plant rots and sows itself again (rot_to_sprout).
    master(
      'grow-low-stress',
      47,
      [grow, grow, grow, grow, status, setupLoot, grow, status, setupLoot, grow, status, { save: true }],
      { findEntitiesCalls: checkpoints(6, FAMILY) },
    ),
    // Moderate: happiness, family and season.
    master('grow-moderate-stress', 48, [grow, grow, grow, grow, setupLoot], {
      state: SUMMER,
      findEntitiesCalls: [...FAMILY, ...checkpoints(4, LONELY)],
      worldReturns: { CycleNutrientsAtPoint: false },
    }),
    // Every category fails: killjoys, family, overcrowding, season, moisture, nutrients and happiness.
    master('grow-high-stress', 49, [grow, grow, grow, grow, setupLoot], {
      state: SUMMER,
      findEntities: [{}],
      tilePlants: 11,
      worldReturns: { CycleNutrientsAtPoint: true },
      queries: { farmsoildrinker: { CalcPercentTimeHydrated: 0, GetMoistureRate: 0 } },
    }),
    // The defender call for a picker, the farm_soil left behind and the fruit fly of a rotten pick.
    master('pick-full', 50, [stage(5), field('pickable', 'onpickedfn', 'self', 'doer')], {
      tile: 'FARMING_SOIL',
      findEntities: [{ burning: true }, { burning: false }, {}],
    }),
    master('pick-rotten', 51, [stage(6), { ...field('pickable', 'onpickedfn', 'self', 'doer'), random: 0.01 }], {
      findEntities: [],
    }),
    // Dug: loot, the defenders and dirt_puff. Burnt: ash, loot and removal.
    master('dig', 52, [{ work: ['SetOnFinishCallback'], worker: 'doer' }], { findEntities: [{}] }),
    master('burnt', 53, [run('burnable', 'SetOnBurntFn', 'self')]),
    // Night: a seed in the dark pauses; daylight or a light within .7 of its radius keeps it growing; full grows on.
    master(
      'night',
      54,
      [
        { task: true },
        { watch: ['isnight', true] },
        { periodic: true },
        { periodic: true },
        { periodic: true },
        stage(5),
        { periodic: true },
        { watch: ['isnight', false] },
        { periodic: true },
      ],
      {
        findEntitiesCalls: [[], [{ position: [6, 0, 0], lightRadius: 10 }], [{ position: [8, 0, 0], lightRadius: 10 }]],
      },
    ),
    // Magic growth: water for the remaining time, a growth and the follow-up task until the plant can be picked.
    master('magic', 55, [
      field('growable', 'domagicgrowthfn', 'self'),
      { task: true },
      field('growable', 'domagicgrowthfn', 'self'),
      { task: true },
      { task: true },
      { save: true },
    ]),
    // A delayed magic growth that tends the plant, and a growable that cannot grow.
    master('magic-delayed', 56, [
      { set: ['inst', 'magic_growth_delay', 2] },
      { set: ['inst', 'magic_tending', true] },
      field('growable', 'domagicgrowthfn', 'self'),
      { save: true },
      { task: true },
      component('growable', 'StopGrowing'),
      field('growable', 'domagicgrowthfn', 'self'),
    ]),
    // Load: the saved fields before the components, the pending magic growth after them, and a reload replacing it.
    master('load', 57, [
      call('OnPreLoad', { is_oversized: true, no_oversized: true, scale: 0.9, long_life: true }),
      stage(5),
      call('OnLoad', { magicgrowthtime: 2, magic_tending: true }),
      call('OnLoad', { magicgrowthtime: 3 }),
      call('OnLoadPostPass'),
      { save: true },
      call('_activatefn'),
    ]),
    // While populating, a stage shows its crop_ loop at a random time.
    master('populating', 58, [{ populating: true }, stage(2)]),
    // The unidentified seed: its stage 1, and the plant it grows into with its drinker, stress and next growth.
    seed('seed-grow', 59, [status, tend, { ...grow, random: 0.5 }], { findEntitiesCalls: checkpoints(1, FAMILY) }),
    // In winter the good-season weights change.
    seed('seed-winter', 60, [{ ...grow, random: 0.21 }], {
      state: { season: 'winter', isnight: false },
      findEntitiesCalls: checkpoints(1, FAMILY),
    }),
    // One seed in five is a weed.
    seed('seed-weed', 61, [{ ...grow, random: 0.1 }]),
    // Identified by a farmplantidentifier, saved, and grown as that plant.
    seed(
      'seed-identified',
      62,
      [
        { ...call('BeIdentified', 'doer'), random: 0.5 },
        { save: true },
        call('OnLoad', { identified_plant_type: 'farm_plant_tomato' }),
        { save: true },
        grow,
      ],
      { findEntitiesCalls: checkpoints(1, FAMILY) },
    ),
    seed('seed-populating', 63, [{ populating: true }, stage(1)]),
    // Magic growth carries on, tended, in the plant the seed grew into.
    seed(
      'seed-magic',
      64,
      [
        call('OnLoad', { identified_plant_type: 'farm_plant_onion' }),
        { set: ['inst', 'magic_tending', true] },
        field('growable', 'domagicgrowthfn', 'self'),
      ],
      { findEntitiesCalls: checkpoints(1, FAMILY) },
    ),
    // Planted by a plantkin (long_life, which stretches the spoil time), and the loot marked from_plant.
    master(
      'plantkin',
      65,
      [
        event('on_planted', { doer: 'doer' }),
        stage(5),
        component('growable', 'StartGrowing'),
        event('loot_prefab_spawned', { loot: {} }),
        field('pickable', 'onpickedfn', 'self', 'doer'),
      ],
      { doer: { tags: ['plantkin'] }, findEntities: [{}] },
    ),
  ],
  typeImports: [
    [instance, '../farm_plants'],
    ['FarmPlantGrowthStage', '../farm_plants'],
    ['EntityPersistData', '../saveRecord'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
  ],
};

/** What PlayStageAnim's "grow_" and "crop_" follow, with the sprout a rotten plant sows itself as. */
const STAGE_CLIPS = [
  ...['seed', 'sprout', 'small', 'med', 'full', 'oversized', 'rot', 'rot_oversized'].flatMap(anim => [
    `grow_${anim}`,
    `crop_${anim}`,
  ]),
  'rot_to_sprout',
];

const recordingNamed = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

/** The recorded fields of one prefab: its art and its plant_def. */
function plantConfig(snapshot, prefab) {
  const client = recordingNamed(snapshot, `${prefab}-client`);
  const recording = recordingNamed(snapshot, `${prefab}-master`);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const def = written(recording, 'inst', 'plant_def');
  return {
    def: {
      prefab: def.prefab,
      bank,
      build,
      plantTypeTag: def.plant_type_tag,
      ...(def.is_randomseed ? { isRandomseed: true } : {}),
      ...(def.fireproof ? { fireproof: true } : {}),
      ...(def.product === undefined ? {} : { product: def.product, productOversized: def.product_oversized }),
      seed: def.seed,
      goodSeasons: def.good_seasons,
      growTime: def.grow_time,
      moisture: { drinkRate: def.moisture.drink_rate, minPercent: def.moisture.min_percent },
      nutrientConsumption: def.nutrient_consumption,
      maxKilljoysTolerance: def.max_killjoys_tolerance,
      familyMinCount: def.family_min_count,
      ...(def.family_check_dist === undefined ? {} : { familyCheckDist: def.family_check_dist }),
      ...(def.loot_oversized_rot === undefined ? {} : { lootOversizedRot: def.loot_oversized_rot }),
      ...(def.weight_data === undefined ? {} : { weightData: def.weight_data }),
      ...(def.sounds?.grow_oversized === undefined ? {} : { sounds: def.sounds }),
    },
    archives: [...new Set(animAssets(client).map(archiveName))],
  };
}

function config(snapshot) {
  const client = recordingNamed(snapshot, `${PLANT}-client`);
  const recording = recordingNamed(snapshot, `${PLANT}-master`);
  const plants = [RANDOMSEED, ...VEGGIES.map(plant)].map(prefab => plantConfig(snapshot, prefab));
  const banks = [...new Set(plants.map(({ def }) => def.bank))];
  const bankCatalog = Object.fromEntries(
    banks.map(bank => [bank, snapshotClips(snapshot, `anim/${bank}.zip`, bank, 1)]),
  );
  // PlayStageAnim builds its clip names, so the scan cannot check them: every stage must be in every veggie's bank.
  for (const { def } of plants) {
    const needed = def.isRandomseed ? ['sow', 'sow_idle'] : STAGE_CLIPS;
    const missing = needed.filter(clip => !(clip in bankCatalog[def.bank].clips));
    if (missing.length) {
      throw new Error(`${def.bank} has no ${missing.join(', ')} for ${def.prefab}`);
    }
  }
  const [soilSymbol, soilBuild, soilSourceSymbol] = args(client, 'AnimState', 'OverrideSymbol');
  // ReplaceWithPlant's OverrideSymbol on the plant it spawned (Lua 180).
  const [seedSymbol, seedBuild, seedSourceSymbol] = recordingNamed(snapshot, 'seed-grow').operations.find(
    ({ name, args: [symbol] }) => name === 'OverrideSymbol' && symbol === 'veggie_seed',
  ).args;
  const [workAction] = args(recording, 'components.workable', 'SetWorkAction');
  // Every veggie shares plantregistryinfo's stages, tags, burnable and tuning.
  return {
    prefab: snapshot.prefab,
    plants: Object.fromEntries(plants.map(({ def, archives }) => [def.prefab, { ...def, archives }])),
    // Several veggies draw their build over another one's bank.
    banks: bankCatalog,
    soilOverride: { symbol: soilSymbol, build: soilBuild, sourceSymbol: soilSourceSymbol },
    seedOverride: { symbol: seedSymbol, build: seedBuild, sourceSymbol: seedSourceSymbol },
    deploySmartRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadiusOverride: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
    tags: tags(client, snapshot.file).filter(tag => tag !== PLANT),
    nameoverride: written(recording, 'components.inspectable', 'nameoverride'),
    plantregistryinfo: written(recording, 'inst', 'plant_def').plantregistryinfo,
    tuning: recording.tuning,
    workable: {
      action: workAction.name.slice('ACTIONS.'.length),
      workLeft: args(recording, 'components.workable', 'SetWorkLeft')[0],
    },
    hauntable: { hauntValue: args(recording, 'components.hauntable', 'SetHauntValue')[0] },
    herdPrefab: args(recording, 'components.herdmember', 'SetHerdPrefab')[0],
    burnable: {
      fxLevel: args(recording, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(recording, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([recording, recordingNamed(snapshot, 'second-seed')], 'small'),
  };
}

const voidFn = (...rest) => ({ parameters: [instance, ...rest], returnType: 'void' });
const doer = 'unknown';
const stressTest = { parameters: [instance, 'boolean | undefined', 'boolean'], returnType: 'boolean' };
const timeFn = { parameters: [instance, 'number', 'FarmPlantGrowthStage'], returnType: 'number | undefined' };

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...workableRegistrations(instance),
      ...persistRegistrations(instance, ['OnSave', 'OnPreLoad', 'OnLoad', 'OnLoadPostPass']),
    ],
    localContracts: {
      PlaySound: voidFn('string'),
      call_for_reinforcements: voidFn(doer),
      IsTooDarkToGrow: { parameters: [instance], returnType: 'boolean' },
      UpdateGrowing: voidFn(),
      OnIsDark: voidFn(),
      dig_up: voidFn(doer),
      onburnt: voidFn(),
      onignite: voidFn('unknown', 'unknown'),
      onextinguish: voidFn(),
      on_happiness_changed: voidFn('boolean', doer),
      ontendto: { parameters: [instance, doer], returnType: 'boolean' },
      GetDrinkRate: { parameters: [instance], returnType: 'number' },
      OnSoilMoistureStateChange: voidFn('boolean', 'boolean'),
      pickfarmplant: { parameters: [], returnType: 'string' },
      ReplaceWithPlant: voidFn(),
      KillJoyStressTest: stressTest,
      FamilyStressTest: stressTest,
      OvercrowdingStressTest: stressTest,
      SeasonStressTest: stressTest,
      MoistureStressTest: stressTest,
      NutrientsStressTest: stressTest,
      HappinessStressTest: stressTest,
      MakeStressCheckpoint: voidFn('boolean | undefined'),
      PlaySowAnim: voidFn(),
      PlayStageAnim: voidFn('string', 'string | undefined'),
      OnPicked: voidFn(doer),
      MakePickable: voidFn('boolean', 'string | undefined'),
      MakeRotten: voidFn('boolean'),
      MakePlantedSeed: voidFn('boolean'),
      SetupLoot: { parameters: ['LootDropper'], returnType: 'void' },
      GetGerminationTime: timeFn,
      CalcGrowTime: { parameters: ['number', 'number', 'number', 'number'], returnType: 'number' },
      GetGrowTime: timeFn,
      GetSpoilTime: { parameters: [instance], returnType: 'number' },
      GetSelfRegrowTime: { parameters: [instance], returnType: 'number | undefined' },
      UpdateResearchStage: voidFn('number'),
      GetResearchStage: { parameters: [instance], returnType: 'number' },
      GetPlantRegistryKey: { parameters: [instance], returnType: 'string | undefined' },
      RepeatMagicGrowth: voidFn(),
      domagicgrowthfn: { parameters: [instance], returnType: 'boolean' },
      GetStatus: { parameters: [instance], returnType: 'string | undefined' },
      GetDisplayName: { parameters: [instance], returnType: 'string | undefined' },
      plantresearchfn: { parameters: [instance], returnType: '[string | undefined, number]' },
      PushFruitFlySpawnerEvent: voidFn(),
      OnLootPrefabSpawned: voidFn('{ loot?: unknown }'),
      on_planted: voidFn('{ doer?: unknown } | undefined'),
      randomseed_become_identified: { parameters: [instance, doer], returnType: 'string' },
      RandomSeedDescriptionFn: { parameters: [instance, doer], returnType: 'string | undefined' },
      OnSave: voidFn('EntityPersistData'),
      OnPreLoad: voidFn('EntityPersistData'),
      OnLoad: voidFn('EntityPersistData'),
      OnLoadPostPass: voidFn(),
      MakePlant: { parameters: ['unknown'], returnType: 'unknown' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'farm_plants', profile, config, signatures };
