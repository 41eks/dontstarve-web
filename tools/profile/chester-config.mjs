import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const archive = 'anim/chester.zip';
const tuning = [
  'CHESTER_HEALTH',
  'CHESTER_HEALTH_REGEN_AMOUNT',
  'CHESTER_HEALTH_REGEN_PERIOD',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_PANIC_TIME_SMALL',
  'HAUNT_SMALL',
];
const master = (name, seed, options = {}) => ({
  name,
  seed,
  master: true,
  stategraph: true,
  tuning,
  taskHandles: true,
  queries: {
    drownable: { GetFallingReason: 'nil' },
    sleeper: { IsAsleep: false },
    container: { IsOpen: false, GetNumSlots: 9, GetItemInSlot: 'nil' },
    follower: { IsNearLeader: false, GetLeader: 'nil' },
    burnable: { IsBurning: false },
  },
  ...options,
});
const replay = (name, seed, steps, options = {}) =>
  master(name, seed, {
    state: { isday: true },
    dedicated: true,
    traceVoidReturns: true,
    spawnStubs: ['chester_transform_fx'],
    replay: { world: true, startTick: 90, random: 0.5, requires: ['componentutil'], steps, ...options },
  });
const advance = advance => ({ advance });
const done = (animationDone = 'animover') => ({ animationDone });
const event = (event, data) => ({ event, ...(data && { data }) });

const profile = {
  file: 'prefabs/chester.lua',
  scenes: standardScenes('chester', {
    chains: ['combat', 'ignite'],
    prefabFiles: ['prefabs/chester.lua'],
    animations: { chester: ['chester.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/follow',
      'behaviours/wander',
      'behaviours/faceentity',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/leash',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'components/sleeper'],
  prefabFiles: ['prefabs/chesterlight.lua'],
  brainConstants: ['MIN_FOLLOW_DIST', 'TARGET_FOLLOW_DIST', 'MAX_FOLLOW_DIST', 'MAX_WANDER_DIST'],
  scenarios: [
    { name: 'client', seed: 42, master: false },
    master('master', 42, { declarations: true, skins: true, skinNames: true, steps: [{ save: true }] }),
    master('master-seed', 43, {
      steps: [
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        { event: ['stopfollowing'] },
        { event: ['startfollowing'] },
        { field: ['container', 'onopenfn', 'self'] },
        { field: ['container', 'onclosefn', 'self'] },
        { watch: ['isfullmoon', true] },
      ],
    }),
    master('load-snow', 44, {
      dedicated: true,
      steps: [{ call: ['OnPreLoad', { ChesterState: 'SNOW' }] }, { save: true }],
    }),
    master('load-shadow', 45, {
      dedicated: true,
      steps: [{ populating: true }, { call: ['OnPreLoad', { ChesterState: 'SHADOW' }] }, { save: true }],
    }),
    replay('replay-container', 46, [
      advance(9),
      done(),
      advance(2),
      { callback: 'container.onopenfn' },
      event('animover'),
      advance(6),
      done(),
      advance(10),
      done(),
      advance(2),
      { callback: 'container.onclosefn' },
      advance(11),
      done(),
      advance(2),
    ]),
    replay('replay-sleep-hit', 47, [
      event('gotosleep'),
      advance(15),
      done(),
      advance(3),
      event('onwakeup'),
      advance(14),
      done(),
      advance(2),
      event('attacked', { damage: 10 }),
      advance(10),
      done(),
      advance(2),
    ]),
    {
      ...replay('replay-electrocute', 55, [event('electrocute', {}), advance(25), advance(7), done(), advance(2)]),
      spawnStubs: ['electrocute_fx'],
    },
    replay('replay-death', 56, [event('death', { cause: 'unknown' }), advance(22), done(), advance(1)]),
    replay('replay-knockback', 48, [event('knockback'), advance(40), done(), advance(2)]),
    replay(
      'replay-snow-morph',
      51,
      [
        advance(5),
        { worldState: ['isfullmoon', true] },
        advance(9),
        done(),
        advance(9),
        done(),
        advance(9),
        done(),
        advance(62),
        done('animqueueover'),
        advance(2),
      ],
      { containerItems: Array(9).fill('bluegem') },
    ),
    {
      ...replay('replay-shadow-open', 52, [
        { callback: 'container.onopenfn' },
        advance(6),
        done(),
        advance(2),
        { callback: 'container.onclosefn' },
        advance(11),
        done(),
        advance(2),
      ]),
      steps: [{ populating: true }, { call: ['OnPreLoad', { ChesterState: 'SHADOW' }] }],
    },
    replay(
      'replay-follow',
      53,
      [advance(11), done(), advance(18), { removeTarget: 'leader' }, advance(12), done(), advance(2)],
      {
        leader: 'leader',
        entities: [{ id: 'leader', position: [15, 0, 0] }],
      },
    ),
    replay('replay-face', 54, [advance(18)], {
      leader: 'leader',
      entities: [{ id: 'leader', position: [6, 0, 0] }],
    }),
    replay('replay-wander', 49, [advance(5), done(), advance(3), done(), advance(17), done(), advance(2)], {
      locations: { home: [20, 0, 0] },
    }),
  ],
  replayAnimationSeconds: () => clipSeconds(bankClips(archive, 'chester'), 'chester'),
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['ChesterInstance', '../chester'],
    ['ChesterSwirl', '../chester'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const [client, normal, seed, snow, shadow] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const faceCount = facings(client);
  const [build] = args(client, 'AnimState', 'SetBuild');
  const periods = [normal, seed].map(recording => written(recording, 'components.sleeper', 'testperiod'));
  if (
    !animAssets(client).includes(archive) ||
    bank !== 'chester' ||
    faceCount !== 4 ||
    periods[0] === periods[1] ||
    periods.some(value => !(value >= 4 && value <= 8))
  ) {
    throw new Error('Unexpected Chester bank, facing or sleeper test period');
  }
  const bankClipsMap = bankClips(archive, bank);
  const lightPlays = snapshot.clipPlays.filter(play => play.file === 'prefabs/chesterlight.lua');
  const lightBank = bankClips('anim/cave_exit_lightsource.zip', 'cavelight');
  const shadowBreathBank = bankClips('anim/shadow_breath.zip', 'shadow_breath');
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const firstReplay = snapshot.recordings.find(recording => recording.replay);
  const initialClip = firstReplay.replay.operations.find(op => op.name === 'PlayAnimation').args[0];
  const skinSymbols = normal.skins[0].operations
    .filter(op => op.name === 'OverrideItemSkinSymbol')
    .map(op => op.args[0]);
  const skins = Object.fromEntries(
    normal.skins.map(({ name, operations }) => {
      const overrides = operations.filter(op => op.name === 'OverrideItemSkinSymbol');
      if (
        overrides.length !== 4 ||
        overrides.some(
          (op, index) =>
            op.args[0] !== skinSymbols[index] ||
            op.args[1] !== name ||
            op.args[2] !== skinSymbols[index] ||
            op.args[4] !== build,
        )
      ) {
        throw new Error(`Unexpected Chester skin overrides for ${name}`);
      }
      return [name, `dynamic/${name}.zip`];
    }),
  );
  const variant = (recording, label) => ({
    build: `${firstArgs(ops(recording, 'AnimState', 'SetBuild'))[0]}.zip`,
    icon: firstArgs(ops(recording, 'MiniMapEntity', 'SetIcon'))[0],
    ...(label && {
      state: label,
      build: `${firstArgs(ops(recording, 'AnimState', 'SetBuild')).at(-1)}.zip`,
      icon: firstArgs(ops(recording, 'MiniMapEntity', 'SetIcon')).at(-1),
      addTags: firstArgs(ops(recording, 'inst', 'AddTag')).slice(tags(client).length),
      removeTags: firstArgs(ops(recording, 'inst', 'RemoveTag')),
    }),
  });
  const physics = client.operations.filter(op => op.target === 'Physics');
  const art = clipCatalog({
    plays: snapshot.clipPlays.filter(play => !lightPlays.includes(play)),
    bankClips: bankClipsMap,
    facings: faceCount,
  });
  const lightArt = clipCatalog({ plays: lightPlays, bankClips: lightBank, facings: 1 });
  const missing = [
    ...Object.keys(art.clipsNotInBank).filter(name => name !== 'empty'),
    ...Object.keys(lightArt.clipsNotInBank),
  ];
  if (missing.length) {
    throw new Error(`Chester playback references missing mirrored clips: ${missing.join(', ')}`);
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    bank,
    facings: faceCount,
    ...art,
    light: {
      archive: 'cave_exit_lightsource.zip',
      bank: 'cavelight',
      ...lightArt,
      clipSeconds: clipSeconds(lightBank, 'chesterlight'),
    },
    shadowBreath: {
      archive: 'shadow_breath.zip',
      bank: 'shadow_breath',
      ...clipCatalog({
        plays: ['idle1', 'idle2', 'idle3'].map(clip => ({
          clip,
          file: profile.file,
          line: 322,
          within: 'CreateShadowBreath',
        })),
        bankClips: shadowBreathBank,
        facings: 1,
      }),
      clipSeconds: clipSeconds(shadowBreathBank, 'shadow_breath'),
    },
    initialState: graph.initialState,
    stateTags: Object.fromEntries(graph.states.map(state => [state.name, state.tags])),
    timelineFrames: Object.fromEntries(
      graph.states
        .filter(state => state.timeline.length)
        .map(state => [state.name, state.timeline.map(event => Math.round(event.seconds * 30))]),
    ),
    clipSeconds: clipSeconds(bankClipsMap, 'chester'),
    tags: tags(client),
    physics: {
      mass: physics.find(op => op.name === 'SetMass').args[0],
      radius: physics.find(op => op.name === 'SetCapsule').args[0],
      collisionMask: physics.findLast(op => op.name === 'SetCollisionMask').args,
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(normal, 'inst', 'SetStateGraph')[0],
    followerDistance: { wake: 14, sleep: 7 },
    containers: { normalSlots: 9, shadowSlots: 12 },
    transformFx: {
      archive: 'die.zip',
      bank: 'die_fx',
      ...clipCatalog({
        plays: [{ clip: 'small', file: 'fx.lua', line: 577, within: 'chester_transform_fx' }],
        bankClips: bankClips('anim/die.zip', 'die_fx'),
        facings: 1,
      }),
      clipSeconds: clipSeconds(bankClips('anim/die.zip', 'die_fx'), 'chester_transform_fx'),
    },
    initialClip,
    components: firstArgs(ops(normal, 'inst', 'AddComponent')),
    health: args(normal, 'components.health', 'SetMaxHealth')[0],
    regen: args(normal, 'components.health', 'StartRegen'),
    sounds: written(normal, 'inst', 'sounds'),
    walkspeed: written(normal, 'components.locomotor', 'walkspeed'),
    runspeed: written(normal, 'components.locomotor', 'runspeed'),
    sleepTestPeriod: { base: 6, variance: 2 },
    sleepResistance: args(normal, 'components.sleeper', 'SetResistance')[0],
    propagator: propagator([normal, seed], 'small'),
    burnable: {
      fxLevel: args(normal, 'components.burnable', 'SetFXLevel')[0],
      time: args(normal, 'components.burnable', 'SetBurnTime')[0],
      symbol: args(normal, 'components.burnable', 'AddBurnFX')[2],
    },
    skinSymbols,
    skins,
    variants: { NORMAL: variant(client), SNOW: variant(snow, 'SNOW'), SHADOW: variant(shadow, 'SHADOW') },
    brain: {
      ...snapshot.declarations.brainConstants,
      period: Number(
        snapshot.declarations.brains.modules.find(module => module.file === 'brains/chesterbrain.lua').trees[0].root
          .arguments[1].expression,
      ),
    },
    tuning: normal.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract('PrefabInstance'),
    registrations: [],
    localContracts: {
      OnOpen: { parameters: ['ChesterInstance'], returnType: 'void' },
      OnClose: { parameters: ['ChesterInstance'], returnType: 'void' },
      SetBuild: { parameters: ['ChesterInstance'], returnType: 'void' },
      CanMorph: { parameters: ['ChesterInstance'], returnType: '[canShadow: boolean, canSnow: boolean]' },
      CheckForMorph: { parameters: ['ChesterInstance'], returnType: 'void' },
      MorphChester: { parameters: ['ChesterInstance'], returnType: 'void' },
      ReleaseSwirl: { parameters: ['ChesterSwirl'], returnType: 'void' },
      OnLoadPostPass: { parameters: ['ChesterInstance'], returnType: 'void' },
      create_chester: { parameters: [], returnType: 'ChesterInstance' },
      OnSave: { parameters: ['ChesterInstance', 'EntityPersistData'], returnType: 'void' },
      OnPreLoad: { parameters: ['ChesterInstance', 'EntityPersistData'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'chester',
  profile,
  config,
  signatures,
  catalogSection: 'creatures',
  catalog: config => ({
    chester: {
      archive: config.archive,
      buildArchive: config.variants.NORMAL.build,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
};
