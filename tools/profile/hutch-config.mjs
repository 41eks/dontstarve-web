import {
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

const archive = 'anim/hutch.zip';
const lightArchive = 'anim/hutch_lightfx_base.zip';
const trailArchive = 'anim/lavae_move_fx.zip';
const tuning = [
  'HUTCH_HEALTH',
  'HUTCH_HEALTH_REGEN_AMOUNT',
  'HUTCH_HEALTH_REGEN_PERIOD',
  'HUTCH_PRICKLY_DAMAGE',
  'SANITYAURA_MED',
  'ACID_INFUSION_MULT',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_PANIC_TIME_SMALL',
  'HAUNT_SMALL',
];
const master = (name, seed, options = {}) => ({
  name,
  seed,
  master: true,
  cave: true,
  stategraph: true,
  tuning,
  taskHandles: true,
  sourceComponents: ['amorphous'],
  queries: {
    container: { IsOpen: false, FindItem: 'nil' },
    follower: { IsNearLeader: false, GetLeader: 'nil' },
    burnable: { IsBurning: false },
    drownable: { GetFallingReason: 'nil' },
  },
  ...options,
});
const replay = (name, seed, steps, options = {}) =>
  master(name, seed, {
    state: { isday: true },
    dedicated: true,
    traceVoidReturns: true,
    spawnStubs: ['chester_transform_fx', 'electrocute_fx'],
    replay: { world: true, startTick: 90, random: 0.5, requires: ['componentutil'], steps, ...options },
  });
const advance = advance => ({ advance });
const done = (animationDone = 'animover') => ({ animationDone });
const event = (event, data) => ({ event, ...(data && { data }) });
const open = value => ({ container: { open: value } });
const slot = (slot, item) => ({ container: { slot, ...(item && { item }) } });
const batteries = {
  mutableContainer: 9,
  entities: [
    { id: 'lightbulb', position: [0, 0, 0], tags: ['lightbattery'] },
    { id: 'spear', position: [0, 0, 0], tags: ['pointy'], finiteuses: 1 },
    { id: 'onemanband', position: [0, 0, 0], tags: ['band'], fueled: true },
  ],
};
const loadForm = form => [
  { component: ['amorphous', 'OnLoad', { form }] },
  { call: ['OnLoadPostPass'] },
  { component: ['amorphous', 'OnSave'], capture: true },
];
const profile = {
  file: 'prefabs/hutch.lua',
  scenes: standardScenes('hutch', {
    chains: ['combat', 'ignite'],
    prefabFiles: ['prefabs/hutch.lua', 'prefabs/lavae_move_fx.lua', 'prefabs/impact.lua'],
    animations: { hutch: ['hutch.zip'], hutch_lightfx_base: ['hutch_lightfx_base.zip'] },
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
  prefabFiles: ['prefabs/lavae_move_fx.lua'],
  prefabConstants: ['WAKE_TO_FOLLOW_DISTANCE', 'SLEEP_NEAR_LEADER_DISTANCE'],
  brainConstants: ['MIN_FOLLOW_DIST', 'TARGET_FOLLOW_DIST', 'MAX_FOLLOW_DIST', 'MAX_WANDER_DIST'],
  scenarios: [
    { name: 'client', seed: 81, master: false },
    master('master', 81, { declarations: true, skins: true, skinNames: true }),
    master('master-seed', 82),
    master('load-fugu', 83, {
      populating: true,
      steps: loadForm('FUGU'),
      skins: true,
      skinNames: true,
      skinComponents: [['amorphous', 'OnLoad', { form: 'FUGU' }]],
    }),
    master('load-music', 84, {
      populating: true,
      steps: loadForm('MUSIC'),
      skins: true,
      skinNames: true,
      skinComponents: [['amorphous', 'OnLoad', { form: 'MUSIC' }]],
    }),
    master('client-glow', 85, {
      master: false,
      prefab: 'hutch_music_light_fx',
      steps: [{ event: ['fxdirty'] }, { periodic: true }, { event: ['animdirty'] }],
    }),
    replay(
      'replay-open-close',
      86,
      [advance(8), done(), open(true), advance(6), done(), advance(2), open(false), advance(12), done(), advance(2)],
      batteries,
    ),
    replay(
      'replay-fugu',
      87,
      [
        open(true),
        slot(1, 'lightbulb'),
        slot(2, 'spear'),
        open(false),
        advance(42),
        done(),
        advance(2),
        event('onreflectdamage', {}),
        slot(2),
        advance(42),
        done(),
        advance(2),
      ],
      batteries,
    ),
    replay(
      'replay-music',
      88,
      [
        slot(1, 'lightbulb'),
        slot(2, 'onemanband'),
        advance(42),
        done(),
        advance(2),
        open(true),
        advance(6),
        done(),
        advance(2),
        open(false),
        advance(12),
        done(),
        advance(2),
        slot(1),
        advance(42),
        done(),
        advance(2),
      ],
      batteries,
    ),
    replay(
      'replay-morph-interrupted',
      89,
      [
        slot(1, 'lightbulb'),
        slot(2, 'spear'),
        advance(4),
        event('attacked', { damage: 10 }),
        advance(12),
        done(),
        advance(2),
      ],
      batteries,
    ),
    replay(
      'replay-follow-slime',
      90,
      [
        advance(11),
        done(),
        advance(16),
        done(),
        advance(16),
        { removeTarget: 'leader' },
        advance(16),
        done(),
        advance(2),
      ],
      {
        leader: 'leader',
        entities: [{ id: 'leader', position: [15, 0, 0] }],
      },
    ),
    replay('replay-face', 91, [advance(18)], { leader: 'leader', entities: [{ id: 'leader', position: [6, 0, 0] }] }),
    replay('replay-wander', 92, [advance(5), done(), advance(3), done(), advance(17), done()], {
      locations: { home: [20, 0, 0] },
    }),
    replay('replay-sleep-hit', 93, [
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
    replay('replay-electrocute', 94, [event('electrocute', {}), advance(25), advance(7), done(), advance(2)]),
    replay('replay-knockback', 95, [event('knockback'), advance(40), done(), advance(2)]),
    replay('replay-death', 96, [event('death', { cause: 'unknown' }), advance(22), done(), advance(2)], batteries),
  ],
  replayAnimationSeconds: () => clipSeconds(bankClips(archive, 'hutch'), 'hutch'),
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    ['HutchInstance', '../hutch'],
    ['HutchGlow', '../hutch'],
    ['ItemEntity', '@dontstarve-web/inventory'],
  ],
};

function config(snapshot) {
  const [client, normal, seed, fugu, music, light] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const faceCount = facings(client);
  const periods = [normal, seed].map(recording => written(recording, 'components.sleeper', 'testperiod'));
  if (faceCount !== 4 || periods[0] === periods[1] || periods.some(period => period < 4 || period > 8)) {
    throw new Error('Unexpected Hutch face mode or sleeper period');
  }
  const bankArt = bankClips(archive, bank);
  const lightBank = light.operations.find(op => op.target === 'AnimState' && op.name === 'SetBank').args[0];
  const lightArt = bankClips(lightArchive, lightBank);
  const trailBank = 'lava_trail_fx';
  const trailArt = bankClips(trailArchive, trailBank);
  const glowPlays = snapshot.clipPlays.filter(play => play.file === profile.file);
  const plays = snapshot.clipPlays.filter(
    play => play.file !== profile.file && play.file !== 'prefabs/lavae_move_fx.lua',
  );
  const art = clipCatalog({ plays, bankClips: bankArt, facings: faceCount });
  // STATE_TO_FXANIM at hutch.lua:472 and OnAnimDirty's playback at :595.
  const glowAnimations = {
    walk: 'walk1_loop',
    walk_start: 'walk1_pre',
    walk_stop: 'walk1_pst',
    morph: 'transition',
    death: 'death',
    hit: 'hit',
    idle: 'idle_loop',
  };
  const glow = clipCatalog({
    plays: [
      ...glowPlays,
      ...Object.values(glowAnimations).map(clip => ({
        clip,
        file: profile.file,
        line: 595,
        within: 'OnAnimDirty',
      })),
    ],
    bankClips: lightArt,
    facings: 1,
  });
  const trail = clipCatalog({
    plays: Array.from({ length: 7 }, (_, i) => ({
      clip: `trail${i + 1}`,
      file: 'prefabs/lavae_move_fx.lua',
      line: 19,
      within: 'PlayFX',
    })),
    bankClips: trailArt,
    facings: 1,
  });
  const replayPlays = snapshot.recordings
    .flatMap(recording => recording.replay?.operations ?? [])
    .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name));
  clipCatalog({
    plays: replayPlays.map(op => ({ clip: op.args[0], file: op.source.file, line: op.source.line, within: 'replay' })),
    bankClips: bankArt,
    facings: faceCount,
  });
  for (const operation of replayPlays) {
    const clip = operation.args[0];
    if (![art, glow, trail].some(catalog => clip in catalog.clips) && clip !== 'empty') {
      throw new Error(`Hutch replay played absent clip ${clip}`);
    }
  }
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const final = (recording, target, name) => ops(recording, target, name).at(-1)?.args;
  const variant = recording => ({
    build: `${final(recording, 'AnimState', 'SetBuild')[0]}.zip`,
    icon: final(recording, 'MiniMapEntity', 'SetIcon')[0],
    light: {
      radius: final(recording, 'Light', 'SetRadius')[0],
      intensity: final(recording, 'Light', 'SetIntensity')[0],
      falloff: final(recording, 'Light', 'SetFalloff')[0],
      color: final(recording, 'Light', 'SetColour'),
    },
  });
  const skins = Object.fromEntries(normal.skins.map(({ name }) => [name, `dynamic/${name}.zip`]));
  const skinSymbols = normal.skins[0].operations
    .filter(op => op.name === 'OverrideItemSkinSymbol')
    .map(op => op.args[0]);
  if (skinSymbols.length !== 8 || Object.keys(skins).length !== 2) {
    throw new Error('Hutch skins did not apply their eight recorded symbols');
  }
  const skinSuffix = recording => {
    const suffix = recording.skins[0].operations
      .find(op => op.name === 'OverrideItemSkinSymbol')
      .args[2].slice('base'.length);
    for (const { name, operations } of recording.skins) {
      const overrides = operations.filter(op => op.name === 'OverrideItemSkinSymbol');
      const fallback = variant(recording).build.slice(0, -4);
      if (
        overrides.length !== skinSymbols.length ||
        overrides.some(
          (op, i) =>
            op.args[0] !== skinSymbols[i] ||
            op.args[1] !== name ||
            op.args[2] !== skinSymbols[i] + suffix ||
            op.args[4] !== fallback,
        )
      ) {
        throw new Error(`Unexpected Hutch skin overrides on ${recording.scenario.name}: ${name}`);
      }
    }
    return suffix;
  };
  const impactArt = clipCatalog({
    plays: [{ clip: 'idle', file: 'prefabs/impact.lua', line: 21, within: 'PlayImpactAnim' }],
    bankClips: bankClips('anim/impact.zip', 'impact'),
    facings: 1,
  });
  if (
    Object.keys(glow.clipsNotInBank).length ||
    Object.keys(trail.clipsNotInBank).length ||
    Object.keys(impactArt.clipsNotInBank).length
  ) {
    throw new Error('A Hutch FX references a clip absent from the mirrored bank');
  }
  return {
    prefab: snapshot.prefab,
    archive: 'hutch.zip',
    bank,
    facings: faceCount,
    ...art,
    clipSeconds: clipSeconds(bankArt, bank),
    initialState: graph.initialState,
    initialClip: replayPlays[0].args[0],
    stateTags: Object.fromEntries(graph.states.map(state => [state.name, state.tags])),
    timelineFrames: Object.fromEntries(
      graph.states
        .filter(state => state.timeline.length)
        .map(state => [state.name, state.timeline.map(entry => Math.round(entry.seconds * 30))]),
    ),
    tags: tags(client),
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      collisionMask: final(client, 'Physics', 'SetCollisionMask'),
    },
    hiddenLayer: args(client, 'AnimState', 'Hide')[0],
    stategraph: args(normal, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(normal, 'inst', 'AddComponent')),
    health: args(normal, 'components.health', 'SetMaxHealth')[0],
    regen: args(normal, 'components.health', 'StartRegen'),
    walkspeed: written(normal, 'components.locomotor', 'walkspeed'),
    runspeed: written(normal, 'components.locomotor', 'runspeed'),
    sleepTestPeriod: { base: 6, variance: 2 },
    sleepResistance: args(normal, 'components.sleeper', 'SetResistance')[0],
    sounds: written(normal, 'inst', 'sounds'),
    propagator: propagator([normal, seed], 'small'),
    burnable: {
      fxLevel: args(normal, 'components.burnable', 'SetFXLevel')[0],
      time: args(normal, 'components.burnable', 'SetBurnTime')[0],
      symbol: args(normal, 'components.burnable', 'AddBurnFX')[2],
    },
    forms: {
      FUGU: { ...variant(fugu), itemTags: ['lightbattery', 'pointy'], skinSuffix: skinSuffix(fugu) },
      MUSIC: { ...variant(music), itemTags: ['lightbattery', 'band'], skinSuffix: skinSuffix(music) },
      NORMAL: { ...variant(normal), itemTags: [], skinSuffix: skinSuffix(normal) },
    },
    skinSymbols,
    skins,
    glow: {
      archive: 'hutch_lightfx_base.zip',
      bank: lightBank,
      ...glow,
      stateClips: glowAnimations,
      clipSeconds: clipSeconds(lightArt, lightBank),
    },
    trail: {
      archive: 'lavae_move_fx.zip',
      bank: trailBank,
      build: 'lavae_move_fx',
      ...trail,
      clipSeconds: clipSeconds(trailArt, trailBank),
    },
    impact: { archive: 'impact.zip', bank: 'impact', ...impactArt },
    tuning: normal.tuning,
    followerDistance: snapshot.prefabConstants,
    brain: {
      ...snapshot.declarations.brainConstants,
      period: Number(snapshot.declarations.brains.modules[0].trees[0].root.arguments[1].expression),
    },
  };
}

export default {
  prefab: 'hutch',
  profile,
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: profile.typeImports,
      staticContracts: prefabContract('PrefabInstance'),
      registrations: [],
      localContracts: {
        OnOpen: { parameters: ['HutchInstance'], returnType: 'void' },
        OnClose: { parameters: ['HutchInstance'], returnType: 'void' },
        OnStartFollowing: { parameters: ['HutchInstance'], returnType: 'void' },
        OnStopFollowing: { parameters: ['HutchInstance'], returnType: 'void' },
        CheckBattery: { parameters: ['HutchInstance'], returnType: 'void' },
        FindBattery: {
          parameters: ['HutchInstance', '(item: ItemEntity) => boolean'],
          returnType: 'ItemEntity | undefined',
        },
        SetBuild: { parameters: ['HutchInstance'], returnType: 'void' },
        SetNormalLight: { parameters: ['HutchInstance'], returnType: 'void' },
        SetDimLight: { parameters: ['HutchInstance'], returnType: 'void' },
        SetMusicLight: { parameters: ['HutchInstance'], returnType: 'void' },
        LightBattery: { parameters: ['ItemEntity'], returnType: 'boolean' },
        DamageReflectBattery: { parameters: ['ItemEntity'], returnType: 'boolean' },
        MusicBattery: { parameters: ['ItemEntity'], returnType: 'boolean' },
        OnLoadPostPass: { parameters: ['HutchInstance'], returnType: 'void' },
        CreateGroundGlow: { parameters: ['HutchInstance', 'number'], returnType: 'HutchGlow' },
        create_hutch: { parameters: [], returnType: 'HutchInstance' },
      },
    }),
  catalogSection: 'creatures',
  catalog: config => ({
    hutch: {
      archive: config.archive,
      buildArchive: config.forms.NORMAL.build,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
};
