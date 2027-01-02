import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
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
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { monkeyScenes } from './nightmare-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';
const instance = 'MonkeyInstance';
const master = (name, seed, options = {}) => ({
  name,
  seed,
  traceVoidReturns: true,
  master: true,
  stategraph: true,
  componentMethods: {
    equippable: ['IsEquipped'],
    locomotor: ['SetSlowMultiplier', 'SetTriggersCreep'],
    inventory: ['Equip', 'GiveItem', 'GetEquippedItem', 'FindItem'],
    weapon: ['SetDamage', 'SetRange', 'SetProjectile', 'SetOnProjectileLaunch'],
    combat: ['ValidateTarget', 'SetKeepTargetFunction'],
    thief: [],
    periodicspawner: ['SetPrefab', 'SetRandomTimes', 'SetDensityInRange', 'SetMinimumSpacing', 'Start'],
    areaaware: [],
    acidinfusible: ['SetFXLevel', 'SetMultipliers'],
  },
  queries: {
    combat: { ValidateTarget: false },
    equippable: { IsEquipped: false },
    inventory: { GetEquippedItem: 'nil', FindItem: 'nil' },
    timer: { TimerExists: false },
    health: { IsDead: false },
    knownlocations: { GetLocation: 'nil' },
  },
  ...options,
});
const replay = (steps, stategraphOnly = true) => ({
  actionResults: true,
  actions: ['PICKUP', 'EAT'],
  world: true,
  scheduler: true,
  stategraphOnly,
  startTick: 90,
  random: 0.5,
  entities: [{ id: 'fruit', pickableItem: true, prefab: 'cave_banana', position: [1, 0, 0] }],
  steps: [{ advance: 2 }, ...steps],
});
const done = [{ animationDone: 'animover' }, { advance: 2 }];
const profile = {
  brainConstants: {
    'brains/monkeybrain.lua': [
      'MAX_WANDER_DIST',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'SEE_ITEM_DISTANCE',
      'MIN_FOLLOW_DIST',
      'TARGET_FOLLOW_DIST',
      'MAX_FOLLOW_DIST',
      'TIME_BETWEEN_EATING',
      'LEASH_MAX_DIST',
      'LEASH_RETURN_DIST',
      'MAX_CHASE_DIST',
      'MAX_CHASE_TIME',
    ],
    'brains/nightmaremonkeybrain.lua': ['MAX_WANDER_DIST', 'MAX_CHASE_DIST', 'MAX_CHASE_TIME'],
  },
  file: 'prefabs/monkey.lua',
  scenes: [
    ...monkeyScenes,
    // It sinks until it has been washed ashore.
    ...standardScenes('monkey', {
      chains: ['combat', 'freeze', 'ignite', 'sinking'],
      sinkFor: 400,
      prefabFiles: [
        'prefabs/monkey.lua',
        'prefabs/monkeyprojectile.lua',
        'prefabs/poop.lua',
        'prefabs/meats.lua',
        'prefabs/veggies.lua',
        'prefabs/beardhair.lua',
        'prefabs/nightmarefuel.lua',
      ],
      animations: {
        kiki: ['kiki_basic.zip'],
        poop: ['poop.zip'],
        cave_banana: ['cave_banana.zip'],
        beardhair: ['beardhair.zip'],
        nightmarefuel: ['nightmarefuel.zip'],
        meat_small: ['meat_small.zip'],
      },
      extraModules: [
        'components/lootdropper',
        'behaviours/follow',
        'behaviours/faceentity',
        'behaviours/wander',
        'behaviours/runaway',
        'behaviours/doaction',
        'behaviours/chaseandattack',
        'behaviours/leash',
      ],
    }),
  ],
  requires: ['class', 'brain', 'behaviourtree', 'util', 'behaviours/faceentity', 'behaviours/follow'],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    [instance, '../monkey'],
    ['EntityPersistData', '../saveRecord'],
  ],
  replayAnimationSeconds: () => clipSeconds(bankClips('anim/kiki_basic.zip', 'kiki'), 'kiki'),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      tuning: ['MONKEY_FOLLOW_PLAYER_CHANCE', 'MONKEY_FOLLOW_PLAYER_WITH_BANANA_CHANCE'],
      steps: [{ save: true }],
    }),
    master('nightmare', 43, { steps: [{ call: ['OnLoad', { nightmare: true }] }, { save: true }] }),
    master('forced', 50, {
      queries: { timer: { TimerExists: true } },
      steps: [{ call: ['OnLoad', {}] }, { save: true }],
    }),
    master('dark', 49, { steps: [{ call: ['OnLoad', { nightmare: true }] }], replay: replay([{ advance: 9 }], false) }),
    master('walk', 51, {
      replay: replay([{ locomotor: ['WalkInDirection', 0] }, { advance: 2 }, ...done, { advance: 15 }]),
    }),
    master('eat', 48, { replay: replay([{ goToState: 'eat' }, { advance: 34 }, ...done]) }),
    master('events', 46, {
      replay: replay([
        { event: 'doattack', data: { target: 'fruit' }, dataTargets: ['target'] },
        { advance: 19 },
        ...done,
        { goToState: 'taunt' },
        { advance: 35 },
        ...done,
        { goToState: 'throw' },
        ...done,
      ]),
    }),
    master('brain', 45, { replay: replay([{ advance: 10 }], false) }),
    master('cancel', 47, {
      replay: replay([
        { bufferedAction: { name: 'PICKUP', target: 'fruit' } },
        { advance: 3 },
        { removeTarget: 'fruit' },
        { advance: 25 },
        ...done,
      ]),
    }),
    master('action', 44, {
      declarations: true,
      replay: replay([{ bufferedAction: { name: 'PICKUP', target: 'fruit' } }, { advance: 27 }, ...done]),
    }),
  ],
};
function config(snapshot) {
  const [client, m, n] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [animation] = animAssets(client);
  const clips = bankClips(animation, bank);
  const faces = facings(client);
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const get = (c, f) => args(m, 'components.' + c, f);
  return {
    brain: snapshot.declarations.brainConstants,
    acid: get('acidinfusible', 'SetMultipliers')[0],
    berserker: ops(n, 'components.acidinfusible', 'SetMultipliers').at(-1).args[0],
    chanceLoot: m.operations.find(op => op.name === 'SetSharedLootTable').args[1],
    forcedLoot: ops(snapshot.recordings[3], 'components.lootdropper', 'SetLoot').at(-1).args[0],
    spawn: {
      prefab: get('periodicspawner', 'SetPrefab')[0],
      times: get('periodicspawner', 'SetRandomTimes'),
      density: get('periodicspawner', 'SetDensityInRange'),
      spacing: get('periodicspawner', 'SetMinimumSpacing')[0],
    },
    prefab: snapshot.prefab,
    bank,
    animation,
    build: args(client, 'AnimState', 'SetBuild')[0],
    nightmareBuild: ops(n, 'AnimState', 'SetBuild').at(-1).args[0],
    colour: args(n, 'AnimState', 'SetMultColour'),
    archives: animAssets(client).map(path => path.slice(5)),
    damage: get('combat', 'SetDefaultDamage')[0],
    retarget: get('combat', 'SetRetargetFunction')[0],
    follow: m.tuning,
    projectile: args(m, 'components.weapon', 'SetProjectile', { entity: 2 })[0],
    weapons: [2, 3].map(entity => ({
      damage: args(m, 'components.weapon', 'SetDamage', { entity })[0],
      range: args(m, 'components.weapon', 'SetRange', { entity })[0],
    })),
    diet: get('eater', 'SetDiet'),
    initialClip,
    initialLoop,
    facings: faces,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: faces }),
    clipSeconds: clipSeconds(clips, bank),
    tags: tags(client),
    nightmareTags: tags(n).filter(t => !tags(m).includes(t)),
    mass: args(client, 'Physics', 'SetMass')[0],
    capsule: args(client, 'Physics', 'SetCapsule'),
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    components: firstArgs(ops(m, 'inst', 'AddComponent')),
    health: get('health', 'SetMaxHealth')[0],
    walkspeed: written(m, 'components.locomotor', 'walkspeed'),
    period: get('combat', 'SetAttackPeriod')[0],
    range: get('combat', 'SetRange')[0],
    loot: get('lootdropper', 'SetLoot')[0],
    propagator: propagator([m, n], 'small'),
  };
}
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      hasammo: { parameters: ['PrefabInstance'], returnType: 'boolean' },
      IsWorldNightmare: { parameters: ['PrefabInstance', 'WorldNightmarePhase'], returnType: 'boolean' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: persistRegistrations(instance),
  });
}
export default { prefab: 'monkey', profile, config, signatures };
