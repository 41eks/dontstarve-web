import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
const instance = 'CarratInstance';
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  traceVoidReturns: true,
  componentMethods: { eater: ['SetStrongStomach'], homeseeker: [], yotc_racestats: [] },
  ...options,
});
const banks = ['basic', 'yotc', 'exhausted_yotc', 'traits_yotc'].map(name => 'anim/carrat_' + name + '.zip');
const clips = () => new Map(banks.flatMap(path => [...bankClips(path, 'carrat')]));
const advance = advance => ({ advance });
const done = [{ animationDone: 'animover' }, advance(2)];
const queue = [{ animationDone: 'animqueueover' }, advance(2)];
const emerge = [advance(6), ...done];
const replay = (name, steps, entities, options = {}) =>
  master(name, 47, {
    queries: {
      freezable: { IsFrozen: name === 'freeze', IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx'],
    replay: {
      actionResults: true,
      traceEngineReturns: true,
      stategraphOnly: !entities,
      world: true,
      scheduler: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil'],
      entities: entities ?? [],
      steps,
      ...options,
    },
  });
const food = [{ id: 'bait', position: [0.5, 0, 0], tags: ['edible_VEGGIE'], food: true }];
const carratScenes = {
  noEvent: true,
  // SetSharedLootTable, which its file calls as it loads, and behaviours that other brains load.
  extraModules: ['components/lootdropper', 'behaviours/standstill', 'behaviours/avoidelectricfence'],
  prefabFiles: [
    'prefabs/carrat.lua',
    'prefabs/meats.lua',
    'prefabs/veggies.lua',
    'prefabs/seeds.lua',
    'prefabs/ash.lua',
    'prefabs/fx.lua',
  ],
  animations: {
    carrat: banks.map(path => path.slice('anim/'.length)),
    plant_meat: ['plant_meat.zip'],
    seeds: ['seeds.zip'],
    farm_plant_seeds: ['farm_plant_seeds.zip'],
    ashes: ['ash.zip'],
  },
};
const profile = {
  file: 'prefabs/carrat.lua',
  scenes: [
    ...standardScenes('carrat', { ...carratScenes, chains: ['combat', 'freeze', 'ignite', 'sinking'] }),
    // Only a burrowed one is dug, and takes the heat of a star.
    ...standardScenes('carrat', {
      ...carratScenes,
      chains: ['blast', 'fire'],
      prepare: [{ call: ['subject', 'GoToSubmerged'] }, { advance: 5 }],
    }),
  ],
  requires: ['class', 'brain', 'behaviourtree', 'util', 'behaviours/standstill', 'behaviours/avoidelectricfence'],
  typeImports: [
    [instance, '../carrat'],
    ['EntityPersistData', '../saveRecord'],
  ],
  brainConstants: [
    'AVOID_PLAYER_DIST',
    'AVOID_PLAYER_STOP',
    'SEE_BAIT_DIST',
    'MAX_WANDER_DIST',
    'RACE_WANDER_MAX_DIST',
    'RACE_WANDER_TIMES',
  ],
  replayAnimationSeconds: () => clipSeconds(clips(), 'carrat'),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      declarations: true,
      tuning: [
        'CARRAT',
        'HAUNT_TINY',
        'YOTC_RACER_DIRECTION_BAD',
        'YOTC_RACER_DIRECTION_GOOD',
        'YOTC_RACER_TRAINER_DIST',
        'YOTC_RACER_STAMINA_SLEEP_CHANCE',
        'YOTC_RACER_STAMINA_SLEEP_TIME',
        'YOTC_RACER_STAMINA_SLEEP_TIME_VAR',
      ],
      steps: [{ run: ['cookable', 'SetOnCookedFn', 'self'] }, { run: ['inventoryitem', 'SetOnDroppedFn', 'self'] }],
    }),
    master('master-seed', 43),
    master('colour', 44, {
      steps: [
        { call: ['OnLoad', { color: 'blue', is_burrowed: true }] },
        { save: true },
        { call: ['_setcolorfn', 'NEUTRAL'] },
      ],
    }),
    master('yotc', 45, {
      specialEvent: 'year_of_the_carrat',
      steps: [{ call: ['OnLoad', { color: 'green', beefalo_carrat: true, has_trained: true }] }, { save: true }],
    }),
    master('burrow', 46, {
      steps: [{ call: ['GoToSubmerged'] }, { save: true }, { call: ['GoToEmerged'] }, { save: true }],
    }),
    replay('emerge', [advance(1), { event: 'animover' }, ...emerge, { random: 0.8 }, advance(58), ...done]),
    replay('burrow-timeout', [...emerge, advance(3650), ...done]),
    replay('stun', [...emerge, { event: 'stunbomb' }, advance(185), { event: 'trapped' }, advance(35)]),
    replay('exhaustion', [...emerge, { event: 'yotc_racer_exhausted' }, advance(17), ...done, ...done, ...done]),
    replay('race-stun', [{ goToState: 'race_start_stunned' }, advance(11), ...done, ...done, ...queue]),
    replay('victory', [
      { goToState: 'endofrace_firstplace' },
      advance(27),
      ...queue,
      advance(125),
      advance(103),
      ...done,
    ]),
    replay('dig', [{ goToState: 'dug_up' }, advance(6), ...done, advance(182)]),
    replay('hit', [
      ...emerge,
      { event: 'attacked', data: { damage: 1 } },
      advance(2),
      ...done,
      { event: 'death' },
      advance(2),
    ]),
    replay(
      'flee',
      [...emerge, advance(10), ...done, advance(11), { removeTarget: 'hunter' }, advance(12), ...queue],
      [{ id: 'hunter', position: [2, 0, 0], tags: ['scarytoprey'] }],
    ),
    replay('eat', [...emerge, advance(38), ...queue, advance(32), ...done], food, { actions: ['EAT'] }),
    replay('invalid', [...emerge, advance(9), { removeTarget: 'bait' }, advance(27), ...queue], food, {
      actions: ['EAT'],
    }),
    replay('cancel', [...emerge, { event: 'trapped' }, advance(36)], food, { actions: ['EAT'] }),
    replay('walk', [
      ...emerge,
      { locomotor: ['WalkInDirection', 0] },
      advance(5),
      ...done,
      advance(12),
      { locomotor: ['Stop'] },
      advance(3),
      ...queue,
    ]),
    replay('fall', [{ goToState: 'fall' }, advance(2)]),
    replay('sleep', [
      ...emerge,
      { event: 'gotosleep' },
      advance(2),
      ...done,
      advance(12),
      { event: 'onwakeup' },
      advance(2),
      ...done,
    ]),
    replay('freeze', [
      ...emerge,
      { event: 'freeze' },
      advance(3),
      { event: 'onthaw' },
      advance(3),
      { event: 'unfreeze' },
      advance(3),
      ...done,
    ]),
    replay('shock', [...emerge, { event: 'electrocute', data: {} }, advance(40), ...done]),
  ],
};
function config(snapshot) {
  const [c, m, , colour, yotc, burrow] = snapshot.recordings;
  const bank = args(c, 'AnimState', 'SetBank')[0];
  const [initialClip, loop] = args(c, 'AnimState', 'PlayAnimation');
  const build = args(c, 'AnimState', 'SetBuild')[0] + '.zip';
  const paths = animAssets(c);
  const root = snapshot.declarations.brains.modules.find(x => x.file === 'brains/carratbrain.lua').trees[0].root;
  const replay = name => snapshot.recordings.find(r => r.scenario.name === name).replay.operations;
  const result = name => replay(name).find(o => o.kind === 'actionResult')?.args[0];
  if (
    bank !== 'carrat' ||
    facings(c) !== 6 ||
    !paths.includes('anim/' + build) ||
    !banks.every(path => paths.includes(path)) ||
    args(m, 'inst', 'SetStateGraph')[0] !== 'SGcarrat' ||
    args(m, 'inst', 'SetBrain')[0] !== 'brains/carratbrain.lua' ||
    !replay('eat').some(o => o.kind === 'transition' && o.name === 'submerged') ||
    result('eat') !== true ||
    result('invalid') !== false
  ) {
    throw Error('Unexpected carrat registration, bank, or EAT result');
  }
  const inventory = name => written(m, 'components.inventoryitem', name);
  const overrides = ops(colour, 'AnimState', 'OverrideSymbol');
  return {
    prefab: snapshot.prefab,
    bank,
    build,
    animations: banks.map(archiveName),
    initialClip,
    initialLoop: loop ?? false,
    facings: facings(c),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips(), facings: facings(c) }),
    clipSeconds: clipSeconds(clips(), bank),
    tags: tags(c),
    submergedRemove: firstArgs(ops(burrow, 'inst', 'RemoveTag')),
    emergedAdd: tags(burrow).filter((_, i) => i >= tags(m).length),
    symbols: firstArgs(overrides),
    swapBuild: overrides[0].args[1],
    colours: c.assets.filter(a => a.type === 'INV_IMAGE' && a.path.startsWith('carrat_')).map(a => a.path.slice(7)),
    eventBuild: args(yotc, 'AnimState', 'AddOverrideBuild')[0],
    sounds: written(m, 'inst', 'sounds'),
    mass: args(c, 'Physics', 'SetMass')[0],
    radius: args(c, 'Physics', 'SetCapsule')[0],
    shadow: args(c, 'DynamicShadow', 'SetSize'),
    brain: { ...snapshot.declarations.brainConstants, period: Number(root.arguments[1].expression) },
    tuning: m.tuning.CARRAT,
    race: Object.fromEntries(Object.entries(m.tuning).filter(([name]) => name.startsWith('YOTC_RACER_'))),
    diet: args(m, 'components.eater', 'SetDiet')[0].map(group => group.name),
    strongStomach: args(m, 'components.eater', 'SetStrongStomach')[0],
    inventory: {
      nobounce: inventory('nobounce'),
      canbepickedup: inventory('canbepickedup'),
      canbepickedupalive: inventory('canbepickedupalive'),
      sinks: args(m, 'components.inventoryitem', 'SetSinks')[0],
    },
    loot: args(m, 'global', 'SetSharedLootTable', { entity: 0 })[1],
    cookProduct: written(m, 'components.cookable', 'product'),
    burnTime: args(m, 'components.burnable', 'SetBurnTime')[0],
    burnFX: args(m, 'components.burnable', 'AddBurnFX'),
    fxLevel: args(m, 'components.burnable', 'SetFXLevel')[0],
    fireScale: written(m, 'components.health', 'fire_damage_scale'),
    hitSymbol: written(m, 'components.combat', 'hiteffectsymbol'),
    freezeSymbol: args(m, 'components.freezable', 'AddShatterFX')[2],
    propagator: propagator(snapshot.recordings.slice(1), 'small'),
    pickSound: written(burrow, 'components.pickable', 'picksound'),
    workLeft: args(burrow, 'components.workable', 'SetWorkLeft')[0],
    hauntValue: m.tuning.HAUNT_TINY,
  };
}
function signatures(snapshot) {
  const single = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      fn: { parameters: [], returnType: instance },
      go_to_submerged: single,
      go_to_emerged: single,
      on_dropped: single,
      on_submerged_ignite: single,
      on_submerged_picked: single,
      setbeefalocarratrat: single,
      on_submerged_haunt_fn: { parameters: [instance], returnType: 'boolean' },
      common_setcolor: { parameters: [instance, 'string | undefined'], returnType: 'void' },
      on_submerged_dug_up: { parameters: [instance, 'unknown'], returnType: 'void' },
      on_cooked_fn: { parameters: [instance, 'unknown', 'unknown'], returnType: 'void' },
      settrapdata: { parameters: [instance], returnType: '{ colour?: string }' },
      getcarratfromtrap: { parameters: [instance, '{ colour?: string }'], returnType: 'void' },
    },
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
  });
}
export default { prefab: 'carrat', profile, config, signatures };
