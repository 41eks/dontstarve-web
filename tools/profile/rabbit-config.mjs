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

const instance = 'RabbitInstance';
const lootdropper = "RabbitInstance['components']['lootdropper']";
/** IsCrazyGuy's guy: a chef, murderer or incinerating doer, which may be absent. */
const crazyGuy = 'RabbitObserver | undefined';
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, ...options });
const profile = {
  file: 'prefabs/rabbit.lua',
  scenes: standardScenes('rabbit', {
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    prefabFiles: ['prefabs/rabbit.lua', 'prefabs/meats.lua', 'prefabs/ash.lua'],
    animations: { rabbit: ['ds_rabbit_basic.zip'], meat_small: ['meat_small.zip'] },
    extraModules: ['components/lootdropper', 'behaviours/wander', 'behaviours/runaway'],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util'],
  brainConstants: [
    'STOP_RUN_DIST',
    'SEE_PLAYER_DIST',
    'AVOID_PLAYER_DIST',
    'AVOID_PLAYER_STOP',
    'SEE_BAIT_DIST',
    'MAX_WANDER_DIST',
  ],
  replayAnimationSeconds: () => clipSeconds(bankClips('anim/ds_rabbit_basic.zip', 'rabbit'), 'rabbit'),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      state: { iswinter: false },
      tuning: [
        'RABBIT_HEALTH',
        'RABBIT_RUN_SPEED',
        'RABBIT_PERISH_TIME',
        'HAUNT_COOLDOWN_MEDIUM',
        'HAUNT_PANIC_TIME_SMALL',
        'BEARDLING_SANITY',
        'DAPPER_BEARDLING_SANITY',
      ],
      // OnAttacked sends the rabbits around it home; OnLoad without the forcenightmare timer leaves it a rabbit.
      findEntities: [{}, {}],
      steps: [{ event: ['attacked', { damage: 10 }] }, { call: ['OnLoad'] }],
    }),
    // A second seed draws different MakeSmallPropagator values, checked against the preset's ranges.
    master('master-seed', 43),
    // OnWake in winter turns the rabbit white at once; the season's end schedules BecomeRabbit, and OnSleep stops it.
    master('master-winter', 44, {
      state: { iswinter: true },
      steps: [
        { call: ['OnEntityWake'] },
        { watch: ['iswinter', false] },
        { task: true },
        { watch: ['iswinter', true] },
        { call: ['OnEntitySleep'] },
      ],
    }),
    // A trap's beardlingtime makes restoredatafromtrap run BecomeBeardling, which writes beardsounds.
    master('master-beardling', 47, { steps: [{ call: ['restoredatafromtrap', { beardlingtime: 10 }] }] }),
    master('replay-food', 45, {
      declarations: true,
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        actions: ['EAT'],
        entities: [
          { id: 'planted-carrot', position: [0.2, 0, 0], tags: ['edible_VEGGIE', 'planted'], food: true },
          { id: 'bait', position: [0.5, 0, 0], tags: ['edible_VEGGIE'], food: true },
        ],
        steps: [{ advance: 125 }],
      },
    }),
    master('replay-held-bait', 48, {
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        actions: ['EAT'],
        entities: [{ id: 'bait', position: [0.5, 0, 0], tags: ['edible_VEGGIE'], food: true }],
        steps: [{ advance: 2 }, { holdTarget: 'bait' }, { advance: 123 }],
      },
    }),
    master('replay-drop-hit', 49, {
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        requires: ['componentutil'],
        entities: [],
        steps: [
          { drop: true },
          { advance: 2 },
          { event: 'attacked', data: { damage: 10 } },
          { advance: 3 },
          { animationDone: 'animover' },
          { advance: 2 },
        ],
      },
    }),
    master('replay-flee', 46, {
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        entities: [{ id: 'hunter', position: [2, 0, 0], tags: ['scarytoprey'] }],
        steps: [
          { advance: 2 },
          { event: 'animover' },
          { advance: 1 },
          { animationDone: 'animover' },
          { advance: 3 },
          { event: 'trapped' },
          { advance: 3 },
        ],
      },
    }),
  ],
  typeImports: [
    [instance, '../rabbit'],
    ['RabbitObserver', '../rabbit'],
    ['EntityEventData', '../../../componets/src/entityEvents'],
  ],
};

/** The scenario's SetBuild after construction: the build its season gives the rabbit. */
function seasonBuild(recording, build) {
  const builds = firstArgs(ops(recording, 'AnimState', 'SetBuild')).filter(name => name !== build);
  if (new Set(builds).size !== 1) {
    throw new Error(`Expected one seasonal rabbit build in ${recording.scenario.name}`);
  }
  return builds[0];
}

function config(snapshot) {
  const [client, master, seed, winter, beardling, food] = snapshot.recordings;
  const brain = snapshot.declarations.brains;
  const distances = snapshot.declarations.brainConstants;
  const root = brain.modules.find(module => module.file === 'brains/rabbitbrain.lua').trees[0].root;
  const period = Number(root.arguments[1].expression);
  const queries = ops(food.replay, 'TheSim', 'FindEntities', { kind: 'query', entity: food.entity }).map(
    op => op.args[0],
  );
  const hunter = queries.find(query => query.radius === distances.AVOID_PLAYER_DIST);
  const bait = queries.find(query => query.radius === distances.SEE_BAIT_DIST);
  if (
    root.call !== 'PriorityNode' ||
    !(period > 0) ||
    !hunter?.must?.length ||
    !hunter.cant?.length ||
    !bait?.cant?.length
  ) {
    throw new Error('Missing rabbit brain priorities or query filters');
  }
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  const overrides = ops(client, 'AnimState', 'SetClientsideBuildOverride').map(op => op.args);
  const winterBuild = seasonBuild(winter, build);
  const beardBuild = overrides[0][2];
  if (
    initialLoop !== undefined ||
    facings(client) !== 4 ||
    archiveName(animation) !== 'ds_rabbit_basic.zip' ||
    overrides.length !== 2 ||
    overrides.some(([mode, , to]) => mode !== 'insane' || to !== beardBuild) ||
    JSON.stringify(overrides.map(([, from]) => from)) !== JSON.stringify([build, winterBuild]) ||
    !archives.includes(`anim/${build}.zip`) ||
    !archives.includes(`anim/${winterBuild}.zip`) ||
    !archives.includes(`anim/${beardBuild}.zip`) ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGrabbit'
  ) {
    throw new Error('Unsupported rabbit art configuration');
  }
  // inst.sounds is reset to nil, then BecomeRabbit sets the rabbit's; winter's BecomeWinterRabbit sets its own.
  const sounds = ops(master, 'inst', 'sounds', { kind: 'write' }).map(op => op.args[0]);
  const winterSounds = ops(winter, 'inst', 'sounds', { kind: 'write' }).map(op => op.args[0]);
  if (sounds.length !== 2 || sounds[0]?.kind !== 'nil' || winterSounds.length !== 4) {
    throw new Error(`Unexpected rabbit sound assignments ${JSON.stringify([sounds, winterSounds])}`);
  }
  // BecomeBeardling's inst.sounds = beardsounds, after the construction's nil and BecomeRabbit.
  const beardSounds = ops(beardling, 'inst', 'sounds', { kind: 'write' }).map(op => op.args[0]);
  if (beardSounds.length !== 3) {
    throw new Error(`Unexpected beardling sound assignments ${JSON.stringify(beardSounds)}`);
  }
  const [pickedUp, pickedUpAlive, override, nobounce] = [
    'canbepickedup',
    'canbepickedupalive',
    'grabbableoverridetag',
    'nobounce',
  ].map(name => written(master, 'components.inventoryitem', name));
  const [, , burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const { tuning } = master;
  const bank_clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    winterBuild: `${winterBuild}.zip`,
    beardBuild: `${beardBuild}.zip`,
    initialClip,
    initialLoop: initialLoop === true,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), 'rabbit'),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    sounds: sounds[1],
    winterSounds: winterSounds[2],
    beardSounds: beardSounds[2],
    runspeed: written(master, 'components.locomotor', 'runspeed'),
    brain: {
      period,
      nearHunter: { see: distances.AVOID_PLAYER_DIST, safe: distances.AVOID_PLAYER_STOP },
      farHunter: { see: distances.SEE_PLAYER_DIST, safe: distances.STOP_RUN_DIST },
      hunter: { tags: hunter.must, notags: hunter.cant },
      bait: { see: distances.SEE_BAIT_DIST, notags: bait.cant },
      wanderDistance: distances.MAX_WANDER_DIST,
    },
    diet: args(master, 'components.eater', 'SetDiet'),
    inventoryitem: {
      canbepickedup: pickedUp,
      canbepickedupalive: pickedUpAlive,
      grabbableoverridetag: override,
      nobounce,
      sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    },
    health: tuning.RABBIT_HEALTH,
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    sleeperWatchLight: written(master, 'components.sleeper', 'watchlight'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      symbol: burnSymbol,
    },
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0], symbol: shatterSymbol },
    propagator: propagator([master, seed], 'small'),
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      cooldown: written(master, 'components.hauntable', 'cooldown'),
    },
    // MakeHauntablePanic without a panictime panics for HAUNT_PANIC_TIME_SMALL.
    hauntPanicTime: tuning.HAUNT_PANIC_TIME_SMALL,
    tuning: {
      RABBIT_PERISH_TIME: tuning.RABBIT_PERISH_TIME,
      RABBIT_RUN_SPEED: tuning.RABBIT_RUN_SPEED,
      BEARDLING_SANITY: tuning.BEARDLING_SANITY,
      DAPPER_BEARDLING_SANITY: tuning.DAPPER_BEARDLING_SANITY,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      IsNormalRabbit: { parameters: [instance], returnType: 'boolean' },
      IsWinterRabbit: { parameters: [instance], returnType: 'boolean' },
      IsForcedNightmare: { parameters: [instance], returnType: 'boolean' },
      SetRabbitLoot: { parameters: [lootdropper], returnType: 'void' },
      LootSetupFunction: { parameters: [lootdropper], returnType: 'void' },
      BecomeRabbit: { parameters: [instance], returnType: 'void' },
      BecomeWinterRabbit: { parameters: [instance], returnType: 'void' },
      OnIsWinter: { parameters: [instance, 'boolean'], returnType: 'void' },
      OnAttacked: { parameters: [instance, "EntityEventData['attacked']"], returnType: 'void' },
      OnDropped: { parameters: [instance], returnType: 'void' },
      CalcSanityAura: { parameters: [instance, 'unknown'], returnType: 'number' },
      IsCrazyGuy: { parameters: [crazyGuy], returnType: 'boolean' },
      GetCookProductFn: { parameters: [instance, 'unknown', crazyGuy], returnType: 'string' },
      OnCookedFn: { parameters: [instance, 'unknown', crazyGuy], returnType: 'void' },
      getmurdersound: { parameters: [instance, crazyGuy], returnType: 'string' },
      getincineratesound: { parameters: [instance, crazyGuy], returnType: 'string' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...persistRegistrations(instance, ['OnLoad']),
      { target: 'inst', name: 'OnEntityWake', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', parameters: [instance], returnType: 'void' },
    ],
  });
}

export default { prefab: 'rabbit', profile, config, signatures };
