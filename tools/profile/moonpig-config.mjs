import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, reader } from './hound-profile.mjs';
import { entered } from './spider-profile.mjs';
import {
  archives,
  attacked,
  attackedNow,
  over,
  pigClips,
  player,
  sharedStates,
  werepigReplay,
} from './werepig-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PigmanInstance';
const componentMethods = {
  bloomer: [],
  combat: ['ResetCooldown', 'SetNoAggroTags'],
  eater: ['SetStrongStomach'],
  entitytracker: ['GetEntity'],
  freezable: ['SetDefaultWearOffTime'],
  health: ['Kill'],
  inventory: ['DropEverything', 'TransferInventory'],
  named: ['PickNewName', 'SetName'],
  spawnfader: [],
};
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'moonpig',
  master: true,
  seed,
  stategraph: true,
  stringTable: 'PIGNAMES',
  state: { isday: true },
  componentMethods,
  ...options,
});
const replay = (name, seed, { declarations, ...options }) =>
  master(name, seed, {
    sourceComponents: ['entitytracker'],
    ...(declarations ? { declarations } : {}),
    ...werepigReplay(options),
  });
const settle = [{ advance: 1 }];
/** A charging moonbase: moonbase.lua has a workable and a timer and no combat. */
const base = (position, charging = true) => ({
  id: 'base',
  position,
  tags: ['moonbase'],
  noncombat: true,
  workable: 'HAMMER',
  worked: true,
  timers: charging ? ['mooncharge'] : [],
});
/** moonbeastspawner.lua DoSpawn tracks the moonbase on what it spawns. */
const track = { componentCall: ['entitytracker', 'TrackEntity', 'moonbase', 'base'] };

/** pigman.lua OnMoonPetrify names what it spawns. */
const gargoyles = {
  spawn: ['gargoyle_'],
  spawnComponents: Object.fromEntries(['atk', 'death', 'howl'].map(anim => [`gargoyle_werepig${anim}`, ['named']])),
};

const profile = {
  file: 'prefabs/pigman.lua',
  scenes: standardScenes('moonpig', {
    // Without a moonbase it dies after 5 s, and is out of the circle of `ignite` before that lights it. On fire it only panics.
    chains: ['combat', 'freeze', 'setOnFire'],
    prefabFiles: ['prefabs/pigman.lua', 'prefabs/meats.lua', 'prefabs/pigskin.lua'],
    animations: { pigman: archives.map(name => `${name}.zip`), meat: ['meat.zip'], pigskin: ['pigskin.zip'] },
  }),
  requires: [
    'class',
    'componentutil',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'worldtiledefs',
    'behaviours/follow',
    'behaviours/faceentity',
  ],
  typeImports: [
    ['PigmanInstance', '../pigman'],
    ['PrefabInstance', '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
  brainConstants: {
    'brains/moonbeastbrain.lua': [
      'WORK_DIST',
      'LOST_DIST',
      'RETURN_DIST',
      'BASE_DIST',
      'LOST_TIME',
      'AGGRO_TIME',
      'PETRIFY_TIME',
      'PETRIFY_TIME_VAR',
    ],
  },
  replayAnimationSeconds: () => clipSeconds(pigClips(), 'moonpig'),
  scenarios: [
    { name: 'client', prefab: 'moonpig', master: false, seed: 42, uiStrings: true, componentMethods },
    master('master', 42, {
      uiStrings: true,
      tuning: [
        'WEREPIG_DAMAGE',
        'WEREPIG_HEALTH',
        'WEREPIG_ATTACK_PERIOD',
        'WEREPIG_RUN_SPEED',
        'WEREPIG_WALK_SPEED',
        'MOONPIG_AGGRO_DIST',
        'MOONPIG_RETURN_DIST',
        'MOONPIG_FREEZE_WEAR_OFF_TIME',
        'PIG_TARGET_DIST',
        'GARGOYLE_REANIMATE_DELAY',
      ],
      queries: { entitytracker: { GetEntity: 'nil' } },
    }),
    replay('replay-charge', 60, {
      declarations: true,
      entities: [base([10, 0, 0])],
      spawn: ['mining_fx'],
      steps: [
        track,
        ...settle,
        { advance: 5 },
        { moveTarget: ['base', 2, 0, 0] },
        { advance: 28 },
        over('animqueueover'),
        { advance: 10 },
      ],
    }),
    replay('replay-charge-howl', 61, {
      entities: [base([2, 0, 0])],
      spawn: ['mining_fx'],
      steps: [track, { random: 0.2 }, { advance: 27 }, over('animqueueover'), { advance: 26 }, over(), { advance: 2 }],
    }),
    replay('replay-chase', 62, {
      entities: [base([5, 0, 0]), { ...player, position: [8, 0, 0] }],
      steps: [
        track,
        attackedNow,
        { advance: 51 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 40 },
        over('animqueueover'),
        { advance: 10 },
      ],
    }),
    replay('replay-attacked', 63, {
      entities: [base([2, 0, 0]), { ...player, position: [2, 0, 1] }],
      spawn: ['mining_fx'],
      steps: [track, attackedNow, ...settle, attacked(), { advance: 13 }, over(), { advance: 40 }],
    }),
    replay('replay-aggro-dist', 64, {
      entities: [base([16, 0, 0]), { ...player, position: [5, 0, 0] }],
      steps: [track, attackedNow, { advance: 100 }],
    }),
    replay('replay-lost', 65, { steps: [{ advance: 160 }] }),
    replay('replay-petrify', 66, {
      entities: [base([5, 0, 0], false)],
      ...gargoyles,
      steps: [track, { advance: 100 }],
    }),
    replay('replay-petrify-busy', 67, {
      entities: [base([5, 0, 0], false)],
      ...gargoyles,
      steps: [
        track,
        { goToState: 'howl' },
        { event: 'moonpetrify' },
        { advance: 1 },
        { brainCall: 'ForcePetrify' },
        { advance: 28 },
        over(),
        { advance: 10 },
      ],
    }),
    replay('replay-wall', 68, {
      entities: [
        base([5, 0, 0]),
        { id: 'wall', position: [1, 0, 0], tags: ['wall', '_combat', '_health'], health: { dead: false } },
        {
          id: 'bones',
          position: [0, 0, 1],
          tags: ['playerskeleton', 'HAMMER_workable'],
          noncombat: true,
          workable: 'HAMMER',
          worked: true,
        },
      ],
      steps: [track, ...settle, { advance: 20 }],
    }),
    replay('replay-reanimate', 69, {
      stategraphOnly: true,
      steps: [
        { goToState: 'reanimate', data: { anim: 'were_atk_reanimate' } },
        { advance: 30 },
        over(),
        { advance: 2 },
      ],
    }),
    replay('replay-reanimate-howl', 70, {
      stategraphOnly: true,
      steps: [{ goToState: 'reanimate', data: { anim: 'howl', frame: 29 } }, { advance: 30 }, over(), { advance: 2 }],
    }),
    replay('replay-reanimate-dead', 71, {
      stategraphOnly: true,
      steps: [
        { goToState: 'reanimate', data: { anim: 'death', frame: 13, dead: true } },
        { event: 'death', data: {} },
        { advance: 30 },
      ],
    }),
    replay('replay-moontransformed', 72, {
      stategraphOnly: true,
      entities: [{ id: 'old', position: [0, 0, 0], tags: ['werepig'], prefab: 'pigman', named: 'Porkchop' }],
      steps: [...settle, { event: 'moontransformed', data: { old: 'old' }, dataTargets: ['old'] }, { advance: 2 }],
    }),
    ...sharedStates(replay, 80, settle),
  ],
};

function config(snapshot) {
  const { client, master: m, replay: run, calls, spawned } = reader(snapshot);
  const states = name => entered(run(name)).join();
  assertChecks('moonpig', {
    'the raid leashes to the base and works it': [
      states('charge') === 'idle,run_start,workmoonbase,idle,workmoonbase',
      states('charge-howl').startsWith('idle,workmoonbase,howl'),
      spawned('charge').includes('mining_fx'),
    ],
    'attacked hits, targets and shares': [
      states('attacked').includes('hit'),
      calls('attacked', 'components.combat', 'ShareTarget').length === 2,
    ],
    'it keeps to its base': [calls('aggro-dist', 'components.combat', 'DoAttack').length === 0],
    'a lost base kills it after five seconds': [calls('lost', 'components.health', 'Kill').length >= 1],
    'the end of the charge petrifies it once it is not busy': [
      spawned('petrify').some(name => name.startsWith('gargoyle_werepig')),
      spawned('petrify-busy').filter(name => name.startsWith('gargoyle_werepig')).length === 1,
    ],
    'it attacks walls and destroys skeletons': [
      calls('wall', 'components.combat', 'DoAttack').length === 1,
      run('wall').replay.operations.some(op => op.target === 'target.bones.workable'),
    ],
    'reanimate howls, or dies with the dead pose': [
      states('reanimate').startsWith('idle,reanimate'),
      states('reanimate-dead') === 'idle,reanimate,death',
    ],
    'the shared states': [
      states('attack') === 'idle,attack,idle',
      states('attack-howl') === 'idle,attack,howl,idle',
      states('hit') === 'idle,hit,idle',
      states('sleep') === 'idle,sleep,sleeping,wake,idle',
      states('freeze') === 'idle,frozen,thaw,hit,idle',
      states('electrocute') === 'idle,electrocute,electrocute_pst,idle',
      states('knockback') === 'idle,knockback,idle',
      states('death') === 'idle,death',
    ],
    'a transformed werepig hands over its name and inventory, and howls': [
      states('moontransformed') === 'idle,howl',
      calls('moontransformed', 'target.old.inventory', 'TransferInventory').length === 1,
    ],
  });
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const files = animAssets(client).map(archiveName);
  const animations = archives.map(name => files.find(path => path === `${name}.zip`));
  if (animations.includes(undefined)) {
    throw new Error('Missing moonpig animation archive');
  }
  const last = (target, name) => ops(m, target, name).at(-1).args;
  const lastWritten = (target, name) => ops(m, target, name, { kind: 'write' }).at(-1).args[0];
  return {
    prefab: snapshot.prefab,
    nameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
    animations,
    bank,
    build,
    buildArchive: files.find(file => file === `${build}.zip`),
    initialClip,
    initialLoop,
    hidden: firstArgs(ops(client, 'AnimState', 'Hide')),
    facings: facings(client),
    mass: args(client, 'Physics', 'SetMass')[0],
    capsule: args(client, 'Physics', 'SetCapsule'),
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    tags: tags(client),
    components: firstArgs(ops(m, 'inst', 'AddComponent')),
    stategraph: args(m, 'inst', 'SetStateGraph')[0],
    brain: args(m, 'inst', 'SetBrain')[0],
    health: last('components.health', 'SetMaxHealth')[0],
    combat: {
      damage: last('components.combat', 'SetDefaultDamage')[0],
      attackPeriod: last('components.combat', 'SetAttackPeriod')[0],
      retargetPeriod: last('components.combat', 'SetRetargetFunction')[0],
      noAggroTags: last('components.combat', 'SetNoAggroTags')[0],
    },
    runspeed: lastWritten('components.locomotor', 'runspeed'),
    walkspeed: lastWritten('components.locomotor', 'walkspeed'),
    sanityAura: written(m, 'components.sanityaura', 'aura'),
    sleeperResistance: last('components.sleeper', 'SetResistance')[0],
    freezeWearOffTime: args(m, 'components.freezable', 'SetDefaultWearOffTime')[0],
    diet: args(m, 'components.eater', 'SetDiet'),
    loot: last('components.lootdropper', 'SetLoot')[0],
    names: written(m, 'components.named', 'possiblenames'),
    propagator: propagator(snapshot.recordings.slice(1), 'small'),
    gargoyles: ['gargoyle_werepigatk', 'gargoyle_werepigdeath', 'gargoyle_werepighowl'],
    tuning: m.tuning,
    brainConstants: Object.values(snapshot.declarations.brainConstants)[0],
    clipSeconds: clipSeconds(pigClips(), bank),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: pigClips(), facings: facings(client) }),
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  const own = {
    IsNearMoonBase: { parameters: [instance, 'number'], returnType: 'boolean' },
    MoonpigRetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
    MoonpigKeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
    WerepigKeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
    WerepigSleepTest: { parameters: [instance], returnType: 'boolean' },
    WerepigWakeTest: { parameters: [instance], returnType: 'boolean' },
    OnMoonPetrify: inst,
    OnMoonTransformed: { parameters: [instance, '{ readonly old: PigmanInstance }'], returnType: 'void' },
    moon: { parameters: [], returnType: instance },
  };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: own,
  });
}

export default { prefab: 'moonpig', profile, config, signatures };
