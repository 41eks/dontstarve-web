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
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName, entered } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const PREFAB = 'lunarthrall_plant';
const BACK = 'lunarthrall_plant_back';
const VINE = 'lunarthrall_plant_vine_end';
const instance = 'LunarThrallPlantInstance';
const frontClips = () => bankClips('anim/lunarthrall_plant_front.zip', 'lunarthrall_plant');
const backClips = () => bankClips('anim/lunarthrall_plant_back.zip', 'lunarthrall_plant_back');
const SIZES = ['short', 'med', 'tall'];
const frames = Object.fromEntries([...frontClips()].map(([clip, { entries }]) => [clip, entries[0].frames]));

const tuning = [
  'LUNARTHRALL_PLANT_HEALTH',
  'LUNARTHRALL_PLANT_RANGE',
  'LUNARTHRALL_PLANT_GIVEUPRANGE',
  'LUNARTHRALL_PLANT_DAMAGE',
  'LUNARTHRALL_PLANT_PLANAR_DAMAGE',
  'LUNARTHRALL_PLANT_MOVEDIST',
  'LUNARTHRALL_PLANT_VINE_LIMIT',
  'LUNARTHRALL_PLANT_REST_TIME',
  'LUNARTHRALL_PLANT_WAKE_TIME',
  'PLANTMOB_BURNTIME_MULT',
  'PLANTMOB_FIRE_DAMAGE_SCALE',
];
const base = (name, seed, options = {}) => ({ name, seed, animationFrames: frames, ...options });
const master = (name, seed, options = {}) =>
  base(name, seed, {
    master: true,
    stategraph: true,
    tuning,
    uiStrings: true, // componentutil.lua reads UI labels.
    componentMethods: { colouradder: ['AttachChild'], health: ['Kill'], burnable: ['Ignite'], planarentity: [] },
    ...options,
  });
/**
 * A MasterSim replay on open ground at tick 90 with math.random() fixed at .5: the retarget task runs at ticks 15, 45,
 * 75, and the graph starts in idle. A vine's own graph and components are lunarthrall_plant_vine_end's, another prefab
 * of the file, so an entity with `vine` stands in for it (replay.thrall).
 */
const replay = (name, seed, { declarations, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    sourceComponents: ['entitytracker'],
    spawnStubs: ['electrocute_fx'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      oldTarget: true,
      thrall: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'physics', 'mathutil', 'simutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });
const player = (position, extra = {}) => ({
  id: 'player',
  position,
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  combatant: true,
  ...extra,
});
const vine = (id = 'vine', stateTags = []) => ({ id, position: [2, 0, 0], tags: [], vine: { stateTags } });
/** The bush infest takes: GetVisualBB's height picks targetsize below 2, below 4 and above. */
const bush = (height, parts = { pickable: true, growable: true }) => ({
  id: 'bush',
  position: [0, 0, 0],
  tags: ['plant'],
  plant: { height, ...parts },
});
/** Another plant within 15 that fights `target` already. */
const plant = (id, target) => ({ id, position: [6, 0, 0], tags: ['lunarthrall_plant'], thrallTarget: target });
const done = { animationDone: 'animover' };
const attackedBy = (attacker, extra = {}) => ({
  event: 'attacked',
  data: { attacker, damage: 10, ...extra },
  dataTargets: ['attacker'],
});
const killVine = (id = 'vine') => ({ targetCall: [id, 'health', 'Kill'] });
/** The retarget at tick 15 spawns the vine; its death leaves the plant without vines: tired_pre (14 frames), tired. */
const tire = [{ advance: 20 }, killVine(), { advance: 14 }, done, { advance: 2 }];

/**
 * prefabs/lunarthrall_plant.lua fn, with the back and the flame it creates, and SGlunarthrall_plant. The plant has no
 * brain and no skin. The file's other prefabs, lunarthrall_plant_vine and lunarthrall_plant_vine_end, are out of scope.
 */
const profile = {
  file: 'prefabs/lunarthrall_plant.lua',
  scenes: standardScenes('lunarthrall_plant', {
    burnFor: 960,
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: [
      'prefabs/fx.lua',
      'prefabs/lunarthrall_plant.lua',
      'prefabs/lunarplant_husk.lua',
      'prefabs/meats.lua',
    ],
    animations: {
      plant_meat: ['plant_meat.zip'],
      planar_resist_fx: ['planar_resist_fx.zip'],
      lunarplant_husk: ['lunarplant_husk.zip'],
      lunarthrall_plant: ['lunarthrall_plant_front.zip'],
      lunarthrall_plant_back: ['lunarthrall_plant_back.zip'],
      lunarthrall_plant_vine: ['lunarthrall_plant_vine.zip'],
      lunarthrall_plant_vine_big: ['lunarthrall_plant_vine_big.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  requires: ['class', 'util', 'mathutil', 'simutil'],
  replayAnimationSeconds: () => clipSeconds(frontClips(), PREFAB),
  // infest sets targetsize to one of these.
  clipDomains: () => ({ 'inst.targetsize': SIZES }),
  scenarios: [
    base('client', 42, { master: false }),
    base('client-back', 42, { master: false, prefab: BACK }),
    master('master', 42),
    // Three more draws of the frame, the tint and the mirroring of spawnback.
    master('master-seed-1', 43),
    master('master-seed-2', 44),
    master('master-seed-3', 45),
    master('dedicated', 46, { dedicated: true }),
    replay('replay-idle', 60, { declarations: true, steps: [{ advance: 40 }, done, { advance: 3 }] }),
    // lunarthrall_plantspawner.lua SpawnPlant: infest, then playSpawnAnimation.
    replay('replay-infest-short', 61, {
      entities: [bush(1.5)],
      steps: [
        { instanceCall: 'infest', args: ['bush'] },
        { instanceCall: 'playSpawnAnimation' },
        { advance: 83 },
        done,
        { advance: 2 },
        { event: 'onremove' },
      ],
    }),
    replay('replay-infest-med', 62, {
      entities: [bush(3, {})],
      steps: [{ instanceCall: 'infest', args: ['bush'] }, { advance: 2 }, { event: 'onremove' }],
    }),
    // A load's OnLoadPostPass infests what entitytracker.lua found again; death forgets the plant on it.
    replay('replay-infest-tall', 63, {
      entities: [bush(5)],
      steps: [
        { instanceCall: 'OnLoadPostPass' },
        { componentCall: ['entitytracker', 'TrackEntity', 'targetplant', 'bush'] },
        { instanceCall: 'OnLoadPostPass' },
        { advance: 40 },
        done,
        { advance: 2 },
        { event: 'death', data: {} },
        { advance: 75 },
        done,
        { advance: 1 },
      ],
    }),
    // Hit while awake: hit goes to attack, which strikes at frames 4, 5 and 6, each target once.
    replay('replay-attacked', 64, {
      stategraphOnly: true,
      entities: [player([3, 0, 0]), { ...player([30, 0, 0]), id: 'other' }, vine()],
      steps: [
        attackedBy('player'),
        { advance: 10 },
        // The other attacker waits for targetswitched; busy: no hit.
        attackedBy('other'),
        { advance: 15 },
        done,
        { advance: 2 },
        { componentCall: ['timer', 'StopTimer', 'targetswitched'] },
        attackedBy('other'),
        { advance: 2 },
      ],
    }),
    // The vine: spawned, killed, 5.5 seconds of rest, 4 seconds of waking, then attack and a new vine.
    replay('replay-vine', 65, {
      entities: [player([10, 0, 0]), vine(), vine('vine2')],
      steps: [
        ...tire,
        { advance: 26 },
        done,
        { advance: 2 },
        { advance: 125 },
        { advance: 6 },
        done,
        { advance: 2 },
        { advance: 115 },
        { advance: 25 },
        done,
        { advance: 40 },
      ],
    }),
    // A vine that leaves alive gives the limit back, so the next retarget spawns another.
    replay('replay-vine-removed', 66, {
      entities: [player([10, 0, 0]), vine(), vine('vine2')],
      steps: [{ advance: 20 }, { instanceCall: 'vineremoved', args: ['vine'] }, { advance: 30 }],
    }),
    // Hit while tired: tired_hit, back to tired; and while waking, back to tired_wake.
    replay('replay-tired-hit', 67, {
      entities: [player([10, 0, 0]), vine()],
      steps: [
        ...tire,
        attackedBy('player'),
        { advance: 12 },
        done,
        { advance: 2 },
        { advance: 140 },
        attackedBy('player'),
        { advance: 12 },
        done,
        { advance: 2 },
      ],
    }),
    // No vine: three plants near fight the player already.
    replay('replay-crowded', 68, {
      entities: [player([10, 0, 0]), plant('a', 'player'), plant('b', 'player'), plant('c', 'player'), vine()],
      steps: [{ advance: 20 }],
    }),
    replay('replay-two-near', 69, {
      entities: [player([10, 0, 0]), plant('a', 'player'), plant('b', 'player'), vine()],
      steps: [{ advance: 20 }],
    }),
    // No vine over the sea, nor while frozen, nor with no_targeting.
    replay('replay-ocean', 70, {
      entities: [player([10, 0, 0]), vine()],
      steps: [{ ocean: true }, { advance: 20 }],
    }),
    replay('replay-no-targeting', 71, {
      entities: [player([10, 0, 0]), vine()],
      steps: [{ instanceField: ['no_targeting', true] }, { advance: 20 }],
    }),
    replay('replay-frozen', 72, {
      entities: [player([10, 0, 0]), vine()],
      steps: [
        { event: 'freeze' },
        { advance: 20 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 27 },
        done,
        { advance: 2 },
      ],
    }),
    // Frozen with a vine out: the vine freezes, thaws and is hit in step.
    replay('replay-frozen-vine', 73, {
      entities: [player([10, 0, 0]), vine()],
      steps: [
        { advance: 20 },
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 2 },
      ],
    }),
    // Broken out of the ice before the thaw: frozen's onexit clears the ice and frees the vine.
    replay('replay-frozen-broken', 74, {
      entities: [player([10, 0, 0]), vine()],
      steps: [{ advance: 20 }, { event: 'freeze' }, { advance: 3 }, { event: 'unfreeze' }, { advance: 2 }],
    }),
    // Freezing while tired: OnFreeze cancels the rest and gives the vine limit back.
    replay('replay-frozen-tired', 75, {
      entities: [player([10, 0, 0]), vine()],
      steps: [...tire, { event: 'freeze' }, { advance: 3 }, { event: 'unfreeze' }, { advance: 2 }],
    }),
    // Electrocuted: the vine with it, shock_loop until the timeout, then shock_pst goes straight to attack.
    replay('replay-electrocute', 76, {
      entities: [player([10, 0, 0]), vine()],
      steps: [{ advance: 20 }, { event: 'electrocute', data: {} }, { advance: 40 }],
    }),
    // A synced shock does not retaliate; the vine already in electrocute only has its flash left alone.
    replay('replay-electrocute-synced', 77, {
      entities: [player([10, 0, 0]), vine('vine', ['electrocute'])],
      steps: [
        { advance: 20 },
        { event: 'electrocute', data: { synced: true, noburn: true } },
        { advance: 40 },
        done,
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute-tired', 78, {
      entities: [player([10, 0, 0]), vine()],
      steps: [
        ...tire,
        { event: 'electrocute', data: { noburn: true } },
        { advance: 40 },
        done,
        { advance: 2 },
        // Waking by now: shock_pst goes back to tired_wake.
        { advance: 115 },
        { event: 'electrocute', data: { noburn: true } },
        { advance: 40 },
        done,
        { advance: 2 },
      ],
    }),
    // An electric hit is a shock, not a hit; ice breaks it off before the timeout.
    replay('replay-electric-hit', 81, {
      entities: [player([10, 0, 0], { electric: true }), vine()],
      steps: [attackedBy('player', { stimuli: 'electric' }), { advance: 4 }, { event: 'freeze' }, { advance: 2 }],
    }),
    // Burning death with a vine out: the vine dies too, the back chars and the plant leaves when its clip ends.
    replay('replay-death', 79, {
      burning: true,
      entities: [player([10, 0, 0]), vine()],
      steps: [{ advance: 20 }, { event: 'death', data: {} }, { advance: 71 }, done, { advance: 1 }],
    }),
    // keeptargetfn: within 22, alive, with health.
    replay('replay-keep-target', 80, {
      stategraphOnly: true,
      entities: [
        player([21, 0, 0]),
        { ...player([23, 0, 0]), id: 'far' },
        { ...player([5, 0, 0], { health: { dead: true } }), id: 'dead' },
      ],
      steps: ['player', 'far', 'dead'].map(id => ({
        run: ['combat', 'SetKeepTargetFunction', 'self', `target:${id}`],
        capture: true,
      })),
    }),
  ],
  typeImports: [
    [instance, '../lunarthrall_plant'],
    ['LunarThrallVineEndInstance', '../lunarthrall_plant_vine'],
    ['LunarThrallTarget', '../lunarthrall_plant'],
    ['CombatInst', '../../../componets/src/combat'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

const SEEDS = ['master', 'master-seed-1', 'master-seed-2', 'master-seed-3', 'dedicated'];
const only = (recording, target, name, entity) => args(recording, target, name, { entity });
const states = (recordings, name) => entered(recordings[name]).join(' ');

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master: recorded, dedicated } = recordings;
  const { tuning: values } = recorded;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const child = recordings['client-back'];
  const [backBank] = args(child, 'AnimState', 'SetBank');
  const [backBuild] = args(child, 'AnimState', 'SetBuild');
  // CreateFlame's entity is the second created; a dedicated server creates none.
  const flame = 2;
  const back = 3;
  const [flameClip, flameLoop] = only(recorded, 'AnimState', 'PlayAnimation', flame);
  const followed = only(recorded, 'Follower', 'FollowSymbol', flame);
  const [fire, fireOffset, fireSymbol] = args(recorded, 'components.burnable', 'AddBurnFX');
  const [, , shatterSymbol] = args(recorded, 'components.freezable', 'AddShatterFX');
  const plays = snapshot.clipPlays.filter(play => !['vinefn', 'ChooseAction', 'vineendfn'].includes(play.within));
  const own = plays.filter(play => play.target !== 'inst.back');
  const backPlays = plays.filter(play => play.target === 'inst.back');
  const frontCatalog = clipCatalog({ plays: own, bankClips: frontClips(), facings: facings(client) });
  const backCatalog = clipCatalog({ plays: backPlays, bankClips: backClips(), facings: facings(child) });
  const tints = SEEDS.map(name => written(recordings[name], 'inst', 'tintcolor'));
  const mirrored = SEEDS.map(name => ops(recordings[name], 'AnimState', 'SetScale').length > 0);
  const vineReplay = recordings['replay-vine'].replay.operations;
  const delays = vineReplay.filter(op => op.name === 'DoTaskInTime' && op.args[0] > 0).map(op => op.args[0]);
  const queries = vineReplay.filter(op => op.name === 'FindEntities').map(op => op.args[0]);
  const aoe = recordings['replay-attacked'].replay.operations.filter(
    op => op.name === 'FindEntities' && op.source.file.startsWith('stategraphs/'),
  );
  const kept = recordings['replay-keep-target'].replay.operations
    .filter(op => op.kind === 'return' && op.name === 'SetKeepTargetFunction')
    .map(op => op.args[0]);
  const spawned = name => recordings[name].replay.operations.filter(op => op.args[0] === VINE).length;
  assertChecks(PREFAB, {
    'the assets': [
      JSON.stringify(animAssets(client).map(archiveName)) ===
        '["lunarthrall_plant_front.zip","lunarthrall_plant_back.zip"]',
    ],
    'the initial clip': [loop === true, flameLoop === true, facings(client) === 1],
    'the tint between .6 and 1': [
      tints.every(tint => tint >= 0.6 && tint <= 1),
      new Set(tints).size === tints.length,
      mirrored.includes(true),
      mirrored.includes(false),
    ],
    'no flame on a dedicated server': [ops(dedicated, 'Follower', 'FollowSymbol', { entity: flame }).length === 0],
    'idle repeats': [states(recordings, 'replay-idle') === 'idle idle'],
    'the size of the plant infested': [
      written(recordings['replay-infest-short'], 'inst', 'targetsize') === 'med',
      states(recordings, 'replay-infest-short') === 'idle spawn idle',
      states(recordings, 'replay-infest-tall') === 'idle idle death',
    ],
    'a hit attacks': [states(recordings, 'replay-attacked') === 'idle hit attack idle hit attack'],
    'no vine left: tired, wake, attack': [
      states(recordings, 'replay-vine') === 'idle tired_pre tired tired tired_wake tired_wake attack idle',
      delays.length === 2,
      delays[1] === values.LUNARTHRALL_PLANT_WAKE_TIME,
    ],
    'a hit while tired': [
      states(recordings, 'replay-tired-hit') === 'idle tired_pre tired hit tired tired_wake hit tired_wake',
    ],
    'three plants on the target spawn no vine': [spawned('replay-crowded') === 0, spawned('replay-two-near') === 1],
    'no vine over the sea or without targeting': [spawned('replay-ocean') === 0, spawned('replay-no-targeting') === 0],
    'the ice': [
      states(recordings, 'replay-frozen-vine') === 'idle frozen thaw hit attack',
      states(recordings, 'replay-frozen-broken') === 'idle frozen hit attack',
      states(recordings, 'replay-frozen-tired') === 'idle tired_pre tired frozen hit attack',
    ],
    'the shock': [
      states(recordings, 'replay-electrocute') === 'idle electrocute electrocute_pst attack',
      states(recordings, 'replay-electrocute-synced') === 'idle electrocute electrocute_pst idle',
      states(recordings, 'replay-electric-hit') === 'idle electrocute frozen',
      states(recordings, 'replay-electrocute-tired') ===
        'idle tired_pre tired electrocute electrocute_pst tired tired_wake electrocute electrocute_pst tired_wake',
    ],
    'a target kept within the give up range': [JSON.stringify(kept) === '[true,false,false]'],
    // The shock clips come from functions (SGlunarthrall_plant.lua 390), which the clip scan lists as computed.
    'every clip a replay plays': Object.values(recordings)
      .flatMap(({ replay: played }) => played?.operations ?? [])
      .filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation')
      .map(op => Object.hasOwn((op.entity === 1 ? frontCatalog : backCatalog).clips, op.args[0])),
    'one bank of clips in two builds': [
      Object.keys(frontCatalog.clips)
        .filter(clip => clip !== 'scrapbook')
        .every(clip => Object.hasOwn(backCatalog.clips, clip)),
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive: `${build}.zip`,
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    ...frontCatalog,
    // The logical clock's lengths, for the front and the back alike: both banks time the same clips the same way.
    clipSeconds: clipSeconds(new Map([...frontClips()].sort(([a], [b]) => a.localeCompare(b))), PREFAB),
    tags: tags(client),
    sizes: SIZES,
    targetsize: written(recorded, 'inst', 'targetsize'),
    physics: {
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      radiusOverride: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
    },
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
    },
    combatFx: {
      size: written(recorded, 'inst', 'override_combat_fx_size'),
      height: written(recorded, 'inst', 'override_combat_fx_height'),
    },
    back: {
      prefab: BACK,
      archive: `${backBuild}.zip`,
      bank: backBank,
      build: backBuild,
      finalOffset: only(recorded, 'AnimState', 'SetFinalOffset', back)[0],
      tags: tags(child),
      ...backCatalog,
    },
    flame: {
      clip: flameClip,
      loop: flameLoop,
      colour: only(recorded, 'AnimState', 'SetMultColour', flame),
      lightOverride: only(recorded, 'AnimState', 'SetLightOverride', flame)[0],
      symbol: followed[1],
      followFrame: followed[5],
    },
    // spawnback: tintcolor = .6 + math.random()*.4, and SetScale(-1,1) on both half the time.
    tint: { min: 0.6, variance: 0.4 },
    // OnDeath's burnt back, while burning.
    burntColour: only(
      { ...recordings['replay-death'], operations: recordings['replay-death'].replay.operations },
      'AnimState',
      'SetMultColour',
      back,
    ),
    stategraph: args(recorded, 'inst', 'SetStateGraph')[0],
    health: values.LUNARTHRALL_PLANT_HEALTH,
    fireDamageScale: written(recorded, 'components.health', 'fire_damage_scale'),
    combat: {
      damage: args(recorded, 'components.combat', 'SetDefaultDamage')[0],
      retargetPeriod: args(recorded, 'components.combat', 'SetRetargetFunction')[0],
      range: values.LUNARTHRALL_PLANT_RANGE,
      giveUpRange: values.LUNARTHRALL_PLANT_GIVEUPRANGE,
      retargetTags: { must: queries[0].must, cant: queries[0].cant },
      crowd: { radius: queries[1].radius, must: queries[1].must, count: 3 },
      // OnAttacked: one switch of target in this many seconds.
      targetSwitchTime: args(
        { ...recordings['replay-attacked'], operations: recordings['replay-attacked'].replay.operations.slice(0, 40) },
        'components.timer',
        'StartTimer',
      )[1],
      aoe: { queryRadius: aoe[0].args[0].radius, must: aoe[0].args[0].must, cant: aoe[0].args[0].cant },
    },
    planarDamage: args(recorded, 'components.planardamage', 'SetBaseDamage')[0],
    loot: args(recorded, 'components.lootdropper', 'SetLoot')[0],
    vine: {
      prefab: VINE,
      limit: values.LUNARTHRALL_PLANT_VINE_LIMIT,
      moveDist: values.LUNARTHRALL_PLANT_MOVEDIST,
      // vinekilled: TUNING.LUNARTHRALL_PLANT_REST_TIME + math.random()*1, recorded with random() at .5.
      restTime: {
        base: values.LUNARTHRALL_PLANT_REST_TIME,
        variance: 2 * (delays[0] - values.LUNARTHRALL_PLANT_REST_TIME),
      },
      wakeTime: values.LUNARTHRALL_PLANT_WAKE_TIME,
    },
    freezable: {
      shatterFxLevel: args(recorded, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: ops(recorded, 'components.freezable', 'SetResistance').at(-1).args[0],
      ...(typeof shatterSymbol === 'string' ? { shatterSymbol } : {}),
    },
    burnable: {
      fxLevel: args(recorded, 'components.burnable', 'SetFXLevel')[0],
      burnTime: ops(recorded, 'components.burnable', 'SetBurnTime').at(-1).args[0],
      canlight: written(recorded, 'components.burnable', 'canlight'),
      prefab: fire,
      offset: fireOffset,
      symbol: fireSymbol,
    },
    propagator: propagator(
      ['master', 'master-seed-1'].map(name => recordings[name]),
      'large',
    ),
    burnOnElectrocute: written(recorded, 'sg.mem', 'burn_on_electrocute'),
    components: firstArgs(ops(recorded, 'inst', 'AddComponent')),
    tuning: values,
  };
}

function signatures(snapshot) {
  const none = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', ...none },
      {
        target: 'components.combat',
        name: 'SetRetargetFunction',
        kind: 'call',
        parameters: [instance],
        returnType: 'CombatInst | undefined',
      },
      {
        target: 'components.combat',
        name: 'SetKeepTargetFunction',
        kind: 'call',
        parameters: [instance, 'CombatInst'],
        returnType: 'boolean',
      },
    ],
    localContracts: {
      customPlayAnimation: { parameters: [instance, 'string', 'boolean | undefined'], returnType: 'void' },
      customPushAnimation: { parameters: [instance, 'string', 'boolean | undefined'], returnType: 'void' },
      customSetRandomFrame: none,
      back_onentityreplicated: { parameters: ['PrefabInstance'], returnType: 'void' },
      back_onremoveentity: { parameters: ['PrefabInstance'], returnType: 'void' },
      backfn: { parameters: [], returnType: 'PrefabInstance' },
      spawnback: none,
      infest: { parameters: [instance, 'LunarThrallTarget | undefined'], returnType: 'void' },
      deinfest: none,
      playSpawnAnimation: none,
      vineremoved: { parameters: [instance, 'LunarThrallVineEndInstance', 'boolean | undefined'], returnType: 'void' },
      vinekilled: { parameters: [instance, 'LunarThrallVineEndInstance'], returnType: 'void' },
      killvines: none,
      // freezable.lua AddColdness: self.redirectfn(self.inst, coldness, freezetime, nofreeze) replaces the call when true.
      vine_addcoldness: {
        parameters: ['LunarThrallVineEndInstance', 'number', 'number | undefined', 'boolean | undefined'],
        returnType: 'boolean',
      },
      Retarget: { parameters: [instance], returnType: 'CombatInst | undefined' },
      OnWakeTask: none,
      OnRestTask: none,
      CreateFlame: { parameters: [], returnType: 'PrefabInstance' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: PREFAB, profile, config, signatures };
