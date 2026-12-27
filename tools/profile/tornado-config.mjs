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
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, reader } from './hound-profile.mjs';
import { entered } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'TornadoInstance';
const file = 'prefabs/staff_tornado.lua';
const clips = () => bankClips('anim/tornado.zip', 'tornado');
const tuning = ['TORNADO_WALK_SPEED', 'TORNADO_DAMAGE', 'TORNADO_LIFETIME', 'PVP_DAMAGE_MOD'];

const master = (name, options = {}) => ({
  name,
  prefab: 'tornado',
  master: true,
  seed: 42,
  tuning,
  stategraph: true,
  taskHandles: true,
  ...options,
});

/** SGtornado, and tornadobrain unless `stategraphOnly`, from tick 90. The tornado stands at the origin. */
const replay = (name, { declarations, pvp, random = 0.5, entities = [], ...options }) =>
  master(name, {
    ...(declarations && { declarations }),
    ...(pvp && { pvp }),
    sourceComponents: ['knownlocations'],
    uiStrings: true, // componentutil.lua reads UI labels.
    spawnStubs: ['collapse_small'],
    replay: {
      world: true,
      scheduler: true,
      locations: 'source',
      sortOneOf: true, // SGtornado.lua fills TARGET_TAGS with pairs().
      random,
      startTick: 90,
      requires: ['componentutil', 'simutil', 'mathutil'],
      entities,
      ...options,
    },
  });
/** staff_tornado.lua spawntornado: where the tornado goes. */
const goTo = (x, y, z) => ({ componentCall: ['knownlocations', 'RememberLocation', 'target', { vector: [x, y, z] }] });
const done = (event = 'animqueueover') => ({ animationDone: event });
const casterIs = (id, isPlayer) => [
  { instanceField: ['WINDSTAFF_CASTER', id] },
  { instanceField: ['WINDSTAFF_CASTER_ISPLAYER', isPlayer] },
];

const mob = (id, position, struck = {}, extra = {}) => ({
  id,
  position,
  tags: ['_combat'],
  health: { dead: false },
  struck: { combat: {}, ...struck },
  ...extra,
});
const work = (id, position, action, left = 5, extraTags = []) => ({
  id,
  position,
  tags: [`${action}_workable`, ...extraTags],
  struck: { work: { action, left } },
});
/** The caster and the others the tornado can or cannot hit, within 3 of it unless said otherwise. */
const crowd = () => [
  mob('caster', [0.5, 0, 0], {}, { tags: ['_combat', 'player'] }),
  mob('pig', [1, 0, 0]),
  mob('player2', [0, 0, 1.2], {}, { tags: ['_combat', 'player'] }),
  mob('possessed', [0, 0, 1.4], {}, { tags: ['_combat', 'possessedbody'] }),
  mob('corpse', [1.5, 0, 0], {}, { health: { dead: true } }),
  mob('ghost', [0, 0, 1.6], { combat: { canBeAttacked: false } }),
  mob('victim', [1.7, 0, 0], { combat: { dies: true } }),
  mob('bubble', [0, 0, 1.8], { combat: { removed: true } }),
  mob('pet', [1.9, 0, 0], { follower: { leader: 'caster', keepleaderonattacked: true } }),
  mob('ally', [0, 0, 2], { follower: { leader: 'caster', keepleaderonattacked: false } }),
  mob('immune', [2.1, 0, 0], {}, { tags: ['_combat', 'tornado_immune'] }),
  mob('held', [0, 0, 2.2], {}, { tags: ['_combat', 'INLIMBO'] }),
  work('tree', [2.3, 0, 0], 'CHOP'),
  work('grave', [0, 0, 2.4], 'DIG'),
  work('chest', [2.5, 0, 0], 'HAMMER'),
  work('rock', [0, 0, 2.6], 'MINE', 2),
  work('stump', [2.7, 0, 0], 'DIG', 0),
  { ...work('hive', [0, 0, 2.8], 'NET'), tags: ['CHOP_workable', 'NET_workable'] },
  mob('far', [3.1, 0, 0]),
];

const profile = {
  file,
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'castspell'],
  stubs: {
    castspell: "ACTIONS.CASTSPELL = { kind = 'symbol', name = 'ACTIONS.CASTSPELL', distance = 20 }; return true",
  },
  replayAnimationSeconds: () => clipSeconds(clips(), 'tornado'),
  scenarios: [
    { name: 'client', prefab: 'tornado', master: false, seed: 42 },
    master('master', { skins: true }),
    // fans.lua perdfan shortens the life; the lifetime's task then despawns it.
    master('master-duration', { steps: [{ call: ['SetDuration', 2] }, { taskAt: 2 }] }),
    // Animation completion follows the bank frame counts: tornado_pre 6, tornado_loop 72, tornado_pst 11. An animover
    // pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    // Cast at a target 10 away: empty, spawn and at once run_start, run. The target within 1: run_stop, idle, and then
    // Wander's waits and walks.
    replay('replay-chase', {
      declarations: true,
      steps: [
        goTo(10, 0, 0),
        { advance: 12 },
        done(),
        { advance: 8 },
        done(),
        { advance: 8 },
        goTo(0.5, 0, 0),
        { advance: 40 },
        done(),
        { advance: 30 },
      ],
    }),
    // Without a known target the leash fails and Wander has no home to stay near.
    replay('replay-wander', { random: 0.25, steps: [{ advance: 90 }] }),
    // Between the leash's 3 and the wander's 2: Wander walks home without running.
    replay('replay-wander-home', { steps: [goTo(2.5, 0, 0), { advance: 45 }] }),
    // spawn's own end, which a run replaces with run_start before tornado_pre completes, then the walk loop.
    replay('replay-spawn', {
      stategraphOnly: true,
      steps: [
        { goToState: 'spawn' },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 6 },
        done('animover'),
        { advance: 8 },
        done(),
        { advance: 8 },
        { locomotor: ['Stop'] },
        { advance: 2 },
        done(),
        { advance: 2 },
      ],
    }),
    // staff_tornado.lua SetDuration: a new life replaces the old one, then tornado_pst and Remove.
    replay('replay-lifetime', {
      stategraphOnly: true,
      steps: [
        { instanceCall: 'SetDuration', args: [2] },
        { advance: 10 },
        { instanceCall: 'SetDuration', args: [1] },
        { advance: 32 },
        done('animover'),
        { advance: 1 },
      ],
    }),
    // destroystuff for a player, for a player with PvP, for another caster and for none.
    replay('replay-destroy-player', {
      stategraphOnly: true,
      entities: crowd(),
      steps: [...casterIs('caster', true), { locomotor: ['WalkInDirection', 0] }, { advance: 7 }],
    }),
    replay('replay-destroy-pvp', {
      stategraphOnly: true,
      pvp: true,
      entities: crowd(),
      steps: [...casterIs('caster', true), { goToState: 'idle' }, { advance: 1 }],
    }),
    replay('replay-destroy-creature', {
      stategraphOnly: true,
      entities: crowd(),
      steps: [...casterIs('pig', false), { goToState: 'idle' }, { advance: 1 }],
    }),
    replay('replay-destroy-unowned', {
      stategraphOnly: true,
      entities: crowd(),
      steps: [{ goToState: 'idle' }, { advance: 1 }],
    }),
    // The running states hit only at their fifth frame.
    replay('replay-destroy-run', {
      stategraphOnly: true,
      entities: [work('tree', [1, 0, 0], 'CHOP', 20)],
      steps: [
        { locomotor: ['RunInDirection', 0] },
        { advance: 8 },
        done(),
        { advance: 8 },
        { locomotor: ['Stop'] },
        { advance: 8 },
        done(),
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [[instance, '../tornado']],
};

function config(snapshot) {
  const { client, master: server } = reader(snapshot);
  const recorded = name => snapshot.recordings.find(recording => recording.scenario.name === name);
  const { tuning: values } = server;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const catalog = clipCatalog({
    plays: snapshot.clipPlays.filter(play => play.within !== 'staff_fn'),
    bankClips: clips(),
    facings: facings(client),
  });
  const [skin] = server.skins;
  const [lifetime] = args(server, 'inst', 'DoTaskInTime');
  const states = name => entered(recorded(name)).join();
  assertChecks('tornado', {
    'one archive': [animAssets(client).map(archiveName).includes(`${bank}.zip`), bank === build],
    'SGtornado from empty, and tornadobrain': [
      args(server, 'inst', 'SetStateGraph')[0] === 'SGtornado',
      graph.initialState === 'empty',
      args(server, 'inst', 'SetBrain')[0] === 'brains/tornadobrain.lua',
    ],
    'one skin of the whole build': [
      server.skins.length === 1,
      skin.operations.find(op => op.name === 'SetSkin').args[1] === build,
    ],
    'the tuned life': [lifetime === values.TORNADO_LIFETIME],
    'spawns, runs to its target and wanders there': [
      states('replay-chase').startsWith('empty,spawn,run_start,run,run,run_stop,walk_start,walk'),
      states('replay-lifetime') === 'empty,despawn',
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive: `${bank}.zip`,
    bank,
    build,
    facings: facings(client),
    ...catalog,
    initialClips: ['PlayAnimation', 'PushAnimation'].map(name => args(client, 'AnimState', name)[0]),
    clipSeconds: clipSeconds(new Map([...clips()].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    sound: args(client, 'SoundEmitter', 'PlaySound'),
    skins: { [skin.name]: `dynamic/${skin.operations.find(op => op.name === 'SetSkin').args[0]}.zip` },
    stategraph: args(server, 'inst', 'SetStateGraph')[0],
    brain: args(server, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(server, 'inst', 'AddComponent')),
    walkspeed: written(server, 'components.locomotor', 'walkspeed'),
    runspeed: written(server, 'components.locomotor', 'runspeed'),
    lifetime,
    damage: values.TORNADO_DAMAGE,
    pvpDamageMod: values.PVP_DAMAGE_MOD,
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ontornadolifetime: inst,
      SetDuration: { parameters: [instance, 'number'], returnType: 'void' },
      tornado_fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'tornado', profile, config, signatures };
