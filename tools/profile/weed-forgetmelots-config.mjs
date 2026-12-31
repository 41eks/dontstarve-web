import {
  animAssets,
  archiveName,
  args,
  bankClips,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'WeedPlantInstance';
const component = (...values) => ({ component: values });
const run = (name, method, ...values) => ({ run: [name, method, ...values] });
const field = (...values) => ({ field: values });
const event = (name, data) => ({ event: [name, ...(data === undefined ? [] : [data])] });
const call = (...values) => ({ call: values });
const status = { returns: ['inspectable', 'getstatus'] };
const grow = component('growable', 'DoGrowth');
const tuning = [
  'TOTAL_DAY_TIME',
  'FARM_PLANT_PHYSICS_RADIUS',
  'FARM_PLANT_DEFENDER_SEARCH_DIST',
  'FARM_PLANT_CONSUME_NUTRIENT_LOW',
  'FARM_PLANT_DRINK_LOW',
  'SEED_CHANCE_VERYCOMMON',
  'HAUNT_TINY',
];
const WEED = { prefab: 'weed_forgetmelots' };
/** The bank's frame counts, for PlayStageAnim's SetFrame(math.random(GetCurrentAnimationNumFrames()) - 1). */
const animationFrames = () =>
  Object.fromEntries(
    [...bankClips('anim/weed_forgetmelots.zip', 'weed_forgetmelots')].map(([name, { entries }]) => [
      name,
      entries[0].frames,
    ]),
  );
/** The world's farming_manager, whose nutrient and moisture calls are recorded. */
const FARMING = { farming_manager: ['CycleNutrientsAtPoint', 'AddSoilMoistureAtPoint'] };

/** A MasterSim weed: growable runs its own Lua, so SetStage and DoGrowth run the GROWTH_STAGES callbacks. */
const master = (name, seed, steps = [], options = {}) => ({
  name,
  ...WEED,
  master: true,
  seed,
  tuning,
  uiStrings: true,
  taskHandles: true,
  sourceComponents: ['growable'],
  worldComponents: FARMING,
  // What the weed spawns, including the weed OnTrySpread plants and the respawner a dug weed may leave.
  spawnStubs: ['farm_plant_happy', 'dirt_puff', 'farm_soil', 'ash', 'weed_forgetmelots'],
  queries: { burnable: { IsBurning: false }, farmsoildrinker: { GetMoistureRate: 0.25 } },
  steps,
  ...options,
});

/**
 * prefabs/weed_plants.lua MakeWeed(WEED_DEFS.weed_forgetmelots) with prefabs/weed_defs.lua. The weed has no stategraph
 * or brain: its behaviour is the growth stages, the spread timer and its component callbacks, so the MasterSim
 * scenarios' steps are its replays.
 */
const profile = {
  file: 'prefabs/weed_plants.lua',
  requires: ['class', 'util', 'mathutil', 'simutil', 'componentutil', 'vecutil'],
  scenes: standardScenes('weed_forgetmelots', {
    chains: ['blast', 'fire'],
    prefabFiles: ['prefabs/weed_plants.lua', 'prefabs/forgetmelots.lua', 'prefabs/ash.lua', 'prefabs/fx.lua'],
    animations: {
      weed_forgetmelots: ['weed_forgetmelots.zip'],
      forgetmelots: ['forgetmelots.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', ...WEED, master: false, seed: 42, uiStrings: true },
    // Construction (stage 1, grow_small), GetStatus, tending, on_planted, ignite and extinguish, save and load.
    master('master', 42, [
      status,
      field('farmplanttendable', 'ontendtofn', 'self', 'doer'),
      { task: true },
      event('on_planted', { in_soil: false }),
      event('on_planted', { in_soil: true }),
      run('burnable', 'SetOnIgniteFn', 'self'),
      run('burnable', 'SetOnExtinguishFn', 'self'),
      { save: true },
      call('OnPreLoad', { from_seed: true, mature: true }),
      call('OnLoad', { magicgrowthtime: 2, magic_tending: true }),
      { save: true },
      // A second load cancels the pending magic growth task; the loaded task then grows and tends the weed.
      call('OnLoad', { magicgrowthtime: 3, magic_tending: true }),
      { task: true },
      // The callbacks other components call: farmsoildrinker's drink rate and plantresearchable's research key.
      { returns: ['farmsoildrinker', 'getdrinkratefn'] },
      run('plantresearchable', 'SetResearchFn', 'self'),
    ]),
    // GetStatus while burning.
    master('master-burning', 42, [status], { queries: { burnable: { IsBurning: true } } }),
    // The second seed's grow time and propagator values.
    master('master-seed-43', 43),
    // small → med → full → bolting: the nutrients each pregrowfn consumes, the pickable at full and the spread timer.
    master('master-grow', 44, [grow, status, grow, status, grow, status, { save: true }]),
    // Picked at full: the defender call, stage 1 as `mature` (crop_picked), then picked_to_med.
    master(
      'master-pick',
      45,
      [component('growable', 'SetStage', 3), field('pickable', 'onpickedfn', 'self', 'doer'), grow],
      {
        findEntities: [{ tags: ['farm_plant_defender'] }],
      },
    ),
    // Bolting's spread on open ground: no soil in reach, a tillable point, a new weed planted outside soil.
    master('master-spread', 46, [component('growable', 'SetStage', 4), event('timerdone', { name: 'spread' })], {
      canTill: true,
      findEntitiesCalls: [[], []],
    }),
    // A farm_soil in reach: the new weed takes its place and the soil is removed.
    master('master-spread-soil', 47, [component('growable', 'SetStage', 4), event('timerdone', { name: 'spread' })], {
      findEntitiesCalls: [[{ position: [3, 0, 0] }], []],
    }),
    // Nowhere to spread: three untillable points, the retry delay without the doubling.
    master(
      'master-spread-blocked',
      48,
      [component('growable', 'SetStage', 4), event('timerdone', { name: 'spread' })],
      {
        canTill: false,
        findEntitiesCalls: [[]],
      },
    ),
    // Dug while bolting on farming soil: loot, the defender search, dirt_puff, a broken farm_soil, the respawner roll.
    master('master-dig', 49, [component('growable', 'SetStage', 4), { work: ['SetOnFinishCallback'], random: 0.1 }], {
      tile: 'FARMING_SOIL',
      findEntities: [],
    }),
    // Dug small off farming soil: no soil and no respawner.
    master('master-dig-small', 50, [{ work: ['SetOnFinishCallback'] }], { findEntities: [] }),
    // Burnt: ash, loot and removal.
    master('master-burnt', 51, [run('burnable', 'SetOnBurntFn', 'self')]),
    // Magic growth: moisture for the remaining time, a growth, then the follow-up task until the pickable stage.
    master('master-magic', 52, [field('growable', 'domagicgrowthfn', 'self'), { task: true }]),
    // While populating, a stage plays its crop_ loop at a random frame.
    master('master-populating', 53, [{ populating: true }, component('growable', 'SetStage', 2)], {
      animationFrames: animationFrames(),
    }),
  ],
  typeImports: [
    [instance, '../weed_plants'],
    ['WeedGrowthStage', '../weed_plants'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
  ],
};

const recordingNamed = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

function config(snapshot) {
  const client = recordingNamed(snapshot, 'client');
  const master = recordingNamed(snapshot, 'master');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [soilSymbol, soilBuild, soilSourceSymbol] = args(client, 'AnimState', 'OverrideSymbol');
  const archives = [...new Set(animAssets(client))];
  const animation = `anim/${bank}.zip`;
  if (bank !== build || loop !== undefined || archives.join() !== `${animation},anim/${soilBuild}.zip`) {
    throw new Error('Unsupported weed_forgetmelots art layout');
  }
  const def = written(master, 'inst', 'weed_def');
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft');
  const [hauntValue] = args(master, 'components.hauntable', 'SetHauntValue');
  const [picksound] = args(recordingNamed(snapshot, 'master-grow'), 'components.pickable', 'picksound', {
    kind: 'write',
  });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    soilArchive: `${soilBuild}.zip`,
    bank,
    build,
    initialClip,
    soilOverride: { symbol: soilSymbol, build: soilBuild, sourceSymbol: soilSourceSymbol },
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    deploySmartRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadiusOverride: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
    tags: tags(client, snapshot.file),
    nameoverride: written(master, 'components.inspectable', 'nameoverride'),
    scrapbookAnim: written(master, 'inst', 'scrapbook_anim'),
    // weed_defs.lua WEED_DEFS.weed_forgetmelots: grow times per stage (seconds), the spread settings, the nutrients
    // each growth cycles, farmsoildrinker's drink rate, the picked product and the tags that mark the same weed.
    def: {
      growTime: def.grow_time,
      spread: def.spread,
      nutrientConsumption: def.nutrient_consumption,
      drinkRate: def.moisture.drink_rate,
      product: def.product,
      sameweedtags: def.sameweedtags,
      seedWeight: def.seed_weight,
      researchStages: def.plantregistryinfo.length,
    },
    defenderSearchDist: master.tuning.FARM_PLANT_DEFENDER_SEARCH_DIST,
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    hauntable: { hauntValue },
    burnable: { fxLevel, burnTime, burnFx },
    propagator: propagator([master, recordingNamed(snapshot, 'master-seed-43')], 'small'),
    pickable: { picksound },
  };
}

const voidFn = (...rest) => ({ parameters: [instance, ...rest], returnType: 'void' });
const doer = 'unknown';

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...workableRegistrations(instance),
      ...persistRegistrations(instance, ['OnSave', 'OnPreLoad', 'OnLoad']),
    ],
    localContracts: {
      ontendto: { parameters: [instance, doer], returnType: 'boolean' },
      call_for_reinforcements: voidFn(doer),
      UpdateResearchStage: voidFn('number'),
      GetResearchStage: { parameters: [instance], returnType: 'number' },
      GetPlantRegistryKey: { parameters: [instance], returnType: 'string' },
      ConsumeNutrients: voidFn(),
      TryGrowResume: voidFn(),
      dig_up: voidFn(doer),
      onburnt: voidFn(),
      onignite: voidFn('unknown', 'unknown'),
      onextinguish: voidFn(),
      GetDrinkRate: { parameters: [instance], returnType: 'number' },
      SetupLoot: { parameters: [`LootDropper`], returnType: 'void' },
      PlayStageAnim: voidFn('string', 'string | undefined'),
      OnPickablePicked: voidFn(doer),
      MakePickable: voidFn('boolean'),
      GetGrowTime: { parameters: [instance, 'number', 'WeedGrowthStage'], returnType: 'number | undefined' },
      MakePlantedSeed: voidFn('boolean'),
      UpdateSpreading: voidFn('WeedGrowthStage'),
      MakeFull: voidFn('boolean'),
      OnTrySpread: { parameters: [instance], returnType: 'number' },
      domagicgrowthfn: { parameters: [instance], returnType: 'boolean' },
      GetStatus: { parameters: [instance], returnType: 'string | undefined' },
      GetDisplayName: { parameters: [instance], returnType: 'string | undefined' },
      plantresearchfn: { parameters: [instance], returnType: '[string, number]' },
      OnSave: voidFn('EntityPersistData'),
      OnPreLoad: voidFn('EntityPersistData'),
      OnLoad: voidFn('EntityPersistData'),
      MakeWeed: { parameters: ['unknown'], returnType: 'unknown' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'weed_forgetmelots', profile, config, signatures };
