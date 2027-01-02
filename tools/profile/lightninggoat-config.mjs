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
  tags,
  written,
} from './config-helpers.mjs';
import { lightninggoatScenes } from './lightninggoat-scenes.mjs';
import { byName, entered, replayOps } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'LightningGoatInstance';
const BANKS = ['lightning_goat_basic.zip', 'lightning_goat_actions.zip'];
const clips = () => new Map(BANKS.flatMap(archive => [...bankClips(`anim/${archive}`, 'lightning_goat')]));

const tuning = [
  'LIGHTNING_GOAT_HEALTH',
  'LIGHTNING_GOAT_DAMAGE',
  'LIGHTNING_GOAT_ATTACK_RANGE',
  'LIGHTNING_GOAT_ATTACK_PERIOD',
  'LIGHTNING_GOAT_WALK_SPEED',
  'LIGHTNING_GOAT_RUN_SPEED',
  'LIGHTNING_GOAT_TARGET_DIST',
  'LIGHTNING_GOAT_CHASE_DIST',
  'SALTLICK_LIGHTNINGGOAT_USES',
];
const componentMethods = {
  electricattacks: ['AddSource', 'RemoveSource'],
  herdmember: ['SetHerdPrefab', 'GetHerd'],
  saltlicker: ['SetUp'],
  timer: ['TimerExists'],
  inventory: ['IsInsulated'],
};
const queries = { health: { IsDead: false }, herdmember: { GetHerd: 'nil' } };
const status = { returns: ['inspectable', 'getstatus'] };
const strike = { event: ['lightningstrike'] };
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  uiStrings: true, // componentutil.lua reads UI labels
  tuning,
  componentMethods,
  stategraph: true,
  queries,
  ...options,
});
const player = { id: 'player', tags: ['_combat', '_health', 'character', 'player'], health: { dead: false } };
const replay = (name, seed, { declarations, freezable, charged, players = [], setup = [], ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    players,
    sourceComponents: ['knownlocations'],
    queries: {
      ...queries,
      freezable: freezable ?? { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx'],
    steps: [...(charged ? [{ call: ['setcharged', true] }] : []), ...setup],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 3,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });
const attacked = (id = 'player') => ({
  event: 'attacked',
  data: { attacker: id, damage: 10 },
  dataTargets: ['attacker'],
});
const doattack = { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] };

const profile = {
  file: 'prefabs/lightninggoat.lua',
  scenes: lightninggoatScenes,
  requires: [
    'class',
    'componentutil',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'behaviours/faceentity',
    'behaviours/attackwall',
    'behaviours/chaseandattack',
  ],
  brainConstants: {
    'brains/lightninggoatbrain.lua': [
      'WANDER_DIST_DAY',
      'WANDER_DIST_NIGHT',
      'MAX_CHASE_TIME',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'START_FACE_DIST',
      'KEEP_FACE_DIST',
    ],
  },
  scenarios: [
    { name: 'client', master: false, seed: 42, uiStrings: true },
    // Struck it is charged, and saved with what is left of it; each new day takes one away, and the third all of it.
    master('master', 42, {
      steps: [
        status,
        { save: true },
        strike,
        status,
        { save: true },
        { watch: ['cycles', 11] },
        { save: true },
        { watch: ['cycles', 12] },
        { watch: ['cycles', 13] },
        status,
        { save: true },
      ],
    }),
    // OnLoad charges it without the shocked state; a save without the charge leaves it plain.
    master('master-loaded', 43, {
      steps: [{ call: ['OnLoad', { charged: true, chargeleft: 2 }] }, { save: true }, { event: ['electrocute', {}] }],
    }),
    master('master-plain', 44, { steps: [{ call: ['OnLoad', {}] }, { save: true }] }),
    master('master-dead', 45, { queries: { ...queries, health: { IsDead: true } }, steps: [strike, { save: true }] }),
    // No target, no player: it idles, and bleats on the timeout (math.random() * 4 + 2).
    replay('replay-idle', 60, {
      declarations: true,
      steps: [{ advance: 122 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // Charged, the horn sounds each 44 frames and with the bleat.
    replay('replay-idle-charged', 61, {
      charged: true,
      stategraphOnly: true,
      steps: [{ advance: 122 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    replay('replay-taunt', 63, {
      charged: true,
      stategraphOnly: true,
      steps: [{ goToState: 'taunt' }, { advance: 102 }, { animationDone: 'animqueueover' }, { advance: 2 }],
    }),
    // doattack: atk hits at frame 12 without, and as electric with a charge.
    replay('replay-doattack', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [{ advance: 1 }, doattack, { advance: 31 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    replay('replay-doattack-charged', 65, {
      charged: true,
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [{ advance: 1 }, doattack, { advance: 31 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // Attacked it hits, targets and shares; the next blow within the recovery does not interrupt.
    replay('replay-attacked', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 5 },
        attacked(),
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A player 5 away strikes it: ChaseAndAttack walks there, and attacks within its range.
    replay('replay-chase', 67, {
      entities: [{ ...player, position: [7, 0, 0] }],
      steps: [
        { advance: 2 },
        attacked(),
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 10 },
        { animationDone: 'animover' },
        { advance: 10 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 5 },
      ],
    }),
    // A player it does not fight: it faces them, then runs away.
    replay('replay-face', 68, { players: [{ position: [6, 0, 0] }], steps: [{ advance: 20 }] }),
    replay('replay-electrocute', 69, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'electrocute', data: {} },
        { advance: 33 },
        { animationDone: 'animqueueover' },
        { advance: 2 },
      ],
    }),
    replay('replay-discharge', 70, {
      charged: true,
      stategraphOnly: true,
      steps: [{ goToState: 'discharge' }, { advance: 44 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    replay('replay-death', 71, {
      charged: true,
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 40 }],
    }),
    replay('replay-sleep', 72, {
      charged: true,
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 79 },
        { animationDone: 'animover' },
        { advance: 45 },
        { event: 'onwakeup' },
        { advance: 56 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 73, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-panic', 74, {
      steps: [{ advance: 2 }, { componentField: ['health', 'takingfiredamage', true] }, { advance: 20 }],
    }),
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    [instance, '../lightninggoat'],
    ['CombatInst', '../../../componets/src/combat'],
    ['EntityEventData', '../../../componets/src/entityEvents'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idle, loop] = args(client, 'AnimState', 'PlayAnimation');
  const bankClipTable = clips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: bankClipTable, facings: facings(client) });
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const calls = (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args);
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  const tables = Object.fromEntries(
    ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).map(({ args: [name, table] }) => [name, table]),
  );
  const lootTables = [
    ...new Set(firstArgs(ops(master, 'components.lootdropper', 'SetChanceLootTable', { kind: 'call' }))),
  ];
  const chargedBuild = firstArgs(ops(master, 'AnimState', 'SetBuild')).find(name => name !== build);
  const states = (name, expected) => entered(replay(name)).join() === expected;
  const saves = master.operations.filter(op => op.kind === 'return' && op.name === 'OnSave').map(op => op.args[0]);
  const lights = name => args(client, 'Light', name);
  const hits = name => replayOps(replay(name), 'components.combat', 'call', 'DoAttack').map(op => op.tick);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'lightning_goat bank and build, four-faced, idle_loop': [
      bank === 'lightning_goat' && build === 'lightning_goat_build',
      chargedBuild === 'lightning_goat_shocked_build',
      facings(client) === 4,
      idle === 'idle_loop' && loop === true,
      JSON.stringify(animAssets(client).map(archiveName).slice(2)) === JSON.stringify(BANKS),
    ],
    'SGlightninggoat and lightninggoatbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGlightninggoat',
      args(master, 'inst', 'SetBrain')[0] === 'brains/lightninggoatbrain.lua',
    ],
    'LIGHTNING_GOAT_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.LIGHTNING_GOAT_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.LIGHTNING_GOAT_DAMAGE,
      args(master, 'components.combat', 'SetRange')[0] === values.LIGHTNING_GOAT_ATTACK_RANGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.LIGHTNING_GOAT_ATTACK_PERIOD,
      retarget.name === 'RetargetFn',
      written(master, 'components.locomotor', 'walkspeed') === values.LIGHTNING_GOAT_WALK_SPEED,
      written(master, 'components.locomotor', 'runspeed') === values.LIGHTNING_GOAT_RUN_SPEED,
    ],
    'the charge is saved, and lasts three new days': [
      JSON.stringify(saves.map(saved => saved.chargeleft ?? 0)) === JSON.stringify([0, 3, 2, 0]),
      lootTables.join() === 'lightninggoat,chargedlightninggoat',
    ],
    // The scenes have what the hit is made of.
    'its attack hits at frame 12': ['doattack', 'doattack-charged'].flatMap(name => [
      states(name, 'idle,attack,idle'),
      hits(name).join() === '15',
    ]),
    'attacked, hit once within the recovery, and its target shared': [
      states('attacked', 'idle,hit,idle'),
      share?.[1] === 20 && share?.[2] === 3,
    ],
    'electrocute is the shocked state': [states('electrocute', 'idle,shocked,idle')],
    'discharge, taunt, death, sleep and freeze': [
      states('discharge', 'idle,discharge,idle'),
      states('taunt', 'idle,taunt,idle'),
      states('death', 'idle,death'),
      states('sleep', 'idle,sleep,sleeping,wake,idle'),
      states('freeze', 'idle,frozen,thaw,hit,idle'),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported lightninggoat configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [, burnOffset, burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    animationArchives: BANKS,
    bank,
    build: `${build}.zip`,
    chargedBuild: `${chargedBuild}.zip`,
    hiddenLayers: firstArgs(ops(client, 'AnimState', 'Hide')),
    facings: facings(client),
    idle,
    ...catalog,
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: { width: shadowWidth, height: shadowHeight },
    light: {
      radius: lights('SetRadius')[0],
      falloff: lights('SetFalloff')[0],
      intensity: lights('SetIntensity')[0],
      colour: lights('SetColour'),
    },
    locomotor: { walkspeed: values.LIGHTNING_GOAT_WALK_SPEED, runspeed: values.LIGHTNING_GOAT_RUN_SPEED },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    brainConstants: snapshot.declarations.brainConstants['brains/lightninggoatbrain.lua'],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.LIGHTNING_GOAT_HEALTH,
    combat: {
      damage: values.LIGHTNING_GOAT_DAMAGE,
      attackPeriod: values.LIGHTNING_GOAT_ATTACK_PERIOD,
      range: values.LIGHTNING_GOAT_ATTACK_RANGE,
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
      retarget: { period: retargetPeriod, dist: values.LIGHTNING_GOAT_TARGET_DIST },
      chaseDist: values.LIGHTNING_GOAT_CHASE_DIST,
      shareTarget: { range: share[1], max: share[2] },
    },
    chargeleft: saves[1].chargeleft,
    lootTables: Object.fromEntries(lootTables.map(name => [name, tables[name]])),
    sleeper: { resistance: args(master, 'components.sleeper', 'SetResistance')[0] },
    herdPrefab: args(master, 'components.herdmember', 'SetHerdPrefab')[0],
    saltlickUses: args(master, 'components.saltlicker', 'SetUp')[0],
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      fxSymbol: burnSymbol,
      fxOffset: burnOffset,
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol,
      shatterOffset,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: {
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      getstatus: { parameters: [instance], returnType: 'string | undefined' },
      setcharged: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      OnAttacked: { parameters: [instance, "EntityEventData['attacked']"], returnType: 'void' },
      onspawnedforhunt: { parameters: [instance, 'unknown'], returnType: 'void' },
      ...Object.fromEntries(
        ['discharge', 'ReduceCharges', 'OnElectrocute'].map(name => [
          name,
          { parameters: [instance], returnType: 'void' },
        ]),
      ),
      IsChargedGoat: { parameters: ['PrefabInstance'], returnType: 'boolean' },
    },
  });
}

export default { prefab: 'lightninggoat', profile, config, signatures, clips };
