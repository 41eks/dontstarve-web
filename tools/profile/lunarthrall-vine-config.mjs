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

const PREFAB = 'lunarthrall_plant_vine_end';
const VINE = 'lunarthrall_plant_vine';
const BIG = 'lunarthrall_plant_vine_big';
const instance = 'LunarThrallVineEndInstance';
const nubInstance = 'LunarThrallVineInstance';
const thinClips = () => bankClips(`anim/${VINE}.zip`, VINE);
const bigClips = () => bankClips(`anim/${BIG}.zip`, BIG);
const frames = Object.fromEntries([...thinClips()].map(([clip, { entries }]) => [clip, entries[0].frames]));

const tuning = [
  'LUNARTHRALL_PLANT_VINE_HEALTH',
  'LUNARTHRALL_PLANT_ATTACK_PERIOD',
  'LUNARTHRALL_PLANT_END_DAMAGE',
  'LUNARTHRALL_PLANT_END_PLANAR_DAMAGE',
  'LUNARTHRALL_PLANT_VINE_ATTACK_RANGE',
  'LUNARTHRALL_PLANT_VINE_INITIATE_ATTACK',
  'LUNARTHRALL_PLANT_CLOSEDIST',
  'LUNARTHRALL_PLANT_MOVEDIST',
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
    componentMethods: {
      colouradder: ['AttachChild'],
      health: ['Kill'],
      burnable: ['Ignite'],
      planarentity: [],
      freezable: ['SpawnShatterFX', 'SetRedirectFn'],
    },
    ...options,
  });
/** A MasterSim replay on open ground with math.random() fixed at .5; the vine stands at the origin, turned to +x. */
const replay = (name, seed, { declarations, prefab, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(prefab ? { prefab } : {}),
    sourceComponents: ['timer'],
    spawnStubs: ['electrocute_fx'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      stategraphOnly: true,
      vine: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'physics', 'mathutil', 'simutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });
const player = (x, extra = {}) => ({
  id: 'player',
  position: [x, 0, 0],
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  combatant: true,
  ...extra,
});
/** inst.parentplant, which fights `target`; the vine is spawned two units from it. */
const plant = (parentPlant = { target: 'player' }) => ({
  id: 'plant',
  position: [-2, 0, 0],
  tags: ['lunarthrall_plant'],
  parentPlant,
});
const item = (id, position, extra = {}) => ({ id, position, tags: ['_inventoryitem'], item: {}, ...extra });
const head = (extra = {}) => ({ id: 'head', position: [2, 0, 0], tags: ['lunarthrall_plant_end'], head: extra });

const done = { animationDone: 'animover' };
/** A clip of `ticks` frames, played to its end. */
const play = ticks => [{ advance: ticks }, done];
/** Retarget takes the "nub" tag off a new vine and has it choose a tick later. */
const spawned = [{ removeStateTag: 'nub' }, { advance: 1 }, { instanceCall: 'ChooseAction' }];
const SPAWN = frames.spawn;
/** nub_retract, back to the last nub, and the nub_idle after it, whose end chooses again. */
const back = [...play(frames.retract), ...play(frames.idle)];
/** One step of the vine: nub_spawn, which leaves a nub behind. */
const steps = count => Array.from({ length: count }, () => play(SPAWN)).flat();
const attackedBy = (attacker, extra = {}) => ({
  event: 'attacked',
  data: { attacker, damage: 10, ...extra },
  dataTargets: ['attacker'],
});

/**
 * A vine without a plant withdraws at once, so these are of one that a plant sent out at the player next to it: `name`,
 * with `steps` from when it is out.
 */
const SENT = 'lunarthrall_plant_vine_end#1';
const [plantFight] = standardScenes('lunarthrall_plant', {
  chains: ['combat'],
  prefabFiles: [
    'prefabs/character_fire.lua',
    'prefabs/fire.lua',
    'prefabs/firefx_light.lua',
    'prefabs/smoke_plant.lua',
    'prefabs/fx.lua',
    'prefabs/lunarthrall_plant.lua',
    'prefabs/lunarplant_husk.lua',
    'prefabs/meats.lua',
  ],
  animations: {
    fire_large_character: ['fire_large_character.zip'],
    planar_resist_fx: ['planar_resist_fx.zip'],
    lunarplant_husk: ['lunarplant_husk.zip'],
    lunarthrall_plant: ['lunarthrall_plant_front.zip'],
    lunarthrall_plant_back: ['lunarthrall_plant_back.zip'],
    lunarthrall_plant_vine: ['lunarthrall_plant_vine.zip'],
    lunarthrall_plant_vine_big: ['lunarthrall_plant_vine_big.zip'],
    plant_meat: ['plant_meat.zip'],
  },
  extraModules: ['components/lootdropper'],
});
const withVine = (name, steps) => ({
  ...plantFight,
  name,
  entities: plantFight.entities.filter(({ id }) => id === 'subject' || id === 'attacker'),
  steps: [{ advance: 60 }, ...steps],
});
const vineScenes = [
  // Struck, it strikes back; once it is dead, the plant is tired, rests and wakes.
  withVine('vine-combat', [
    { attack: ['attacker', SENT] },
    { advance: 60 },
    { health: [SENT, 1] },
    { hit: [SENT, 'attacker', 34] },
    { advance: 360 },
  ]),
  withVine('vine-ignite', [{ ignite: [SENT, 'attacker'] }, { advance: 480 }]),
];

/**
 * prefabs/lunarthrall_plant.lua vineendfn, the vine a deadly brightshade fights with, and vinefn, the nubs it leaves on
 * its way, both on SGlunarthrall_plant_vine. Neither has a brain, a skin or a save record.
 */
const profile = {
  file: 'prefabs/lunarthrall_plant.lua',
  scenes: vineScenes,
  // Its freezable hands the cold to the plant, which freezes for it.
  standardSceneReferences: { freeze: 'lunarthrall_plant' },
  requires: ['class', 'util', 'mathutil', 'simutil'],
  replayAnimationSeconds: () => clipSeconds(thinClips(), PREFAB),
  scenarios: [
    base('client', 42, { master: false }),
    base('client-nub', 42, { master: false, prefab: VINE }),
    master('master', 42),
    master('master-nub', 43, { prefab: VINE }),
    // In reach: out of the ground, a strike, idle until the next one is due, then a second strike.
    replay('replay-attack', 60, {
      declarations: true,
      entities: [player(2.5), { ...player(3.5), id: 'near' }, { ...player(5), id: 'far' }, plant()],
      steps: [...spawned, ...play(23), { advance: 1 }, ...play(51), ...play(40), { advance: 20 }],
    }),
    // Ten away: three nubs towards the target, up beside it; the second nub is weak, being over 4 from the plant.
    replay('replay-chase', 61, {
      entities: [
        player(10),
        plant(),
        item('log', [0.3, 0, 0]),
        item('stone', [0, 0, 0.4], { item: { nobounce: true } }),
      ],
      steps: [...spawned, ...steps(3), ...play(23), { advance: 20 }],
    }),
    // Out of reach for good: seven nubs, up, two seconds of idling, then back nub by nub and gone.
    replay('replay-retreat', 62, {
      entities: [player(40), plant()],
      steps: [
        ...spawned,
        ...steps(7),
        ...play(23),
        ...play(40),
        { advance: 25 },
        done,
        ...play(22),
        ...Array.from({ length: 6 }, () => back).flat(),
        ...play(frames.retract),
        { advance: 1 },
      ],
    }),
    // The target leaves: the vine goes home.
    replay('replay-return', 63, {
      entities: [player(10), plant()],
      steps: [
        ...spawned,
        ...steps(2),
        { removeTarget: 'player' },
        ...play(SPAWN),
        ...back,
        ...play(frames.retract),
        { advance: 1 },
      ],
    }),
    // Without a target a vine that has not moved leaves at once.
    replay('replay-no-target', 64, { entities: [plant({})], steps: [...spawned, { advance: 1 }] }),
    // No step is taken towards water.
    replay('replay-ocean', 65, {
      entities: [player(10), plant()],
      steps: [{ ocean: true }, ...spawned, ...play(23), { advance: 3 }],
    }),
    // Hit: it avoids the target for 2.5 seconds, drawing back, then comes again. The frozen plant breaks free.
    replay('replay-hit', 66, {
      entities: [player(6), plant({ target: 'player', frozen: true })],
      steps: [
        ...spawned,
        ...steps(2),
        ...play(23),
        attackedBy('player'),
        ...play(22),
        ...back,
        ...play(2),
        { advance: 75 },
        done,
        { advance: 3 },
      ],
    }),
    // The plant freezes and thaws it; its weak nub follows.
    replay('replay-frozen', 67, {
      entities: [player(12), plant()],
      steps: [
        ...spawned,
        ...steps(2),
        { advance: 1 },
        { goToState: 'sync_frozen' },
        { advance: 3 },
        { stateMemory: ['thawing', true] },
        { goToState: 'sync_thaw' },
        { advance: 3 },
        { goToState: 'hit' },
        ...play(10),
      ],
    }),
    replay('replay-frozen-broken', 68, {
      entities: [player(12), plant()],
      steps: [
        ...spawned,
        ...steps(2),
        { advance: 1 },
        { goToState: 'sync_frozen' },
        { advance: 3 },
        { goToState: 'hit' },
        { advance: 2 },
      ],
    }),
    // A shock of its own goes on to the plant and the nubs; one the plant passed on stays with it.
    replay('replay-electrocute', 69, {
      entities: [player(6), plant()],
      steps: [
        ...spawned,
        ...steps(2),
        ...play(23),
        { event: 'electrocute', data: {} },
        { advance: 20 },
        done,
        { advance: 1 },
      ],
    }),
    replay('replay-electrocute-synced', 70, {
      entities: [player(6), plant()],
      steps: [
        ...spawned,
        ...steps(2),
        ...play(23),
        { event: 'electrocute', data: { synced: true, noburn: true } },
        { advance: 20 },
      ],
    }),
    // Killed itself: death. Killed through its weak nub: death2, and that nub dies with it.
    replay('replay-death', 71, {
      entities: [player(12), plant()],
      steps: [
        ...spawned,
        ...steps(4),
        { componentCall: ['health', 'SetCurrentHealth', 0] },
        { event: 'death', data: {} },
        { advance: 20 },
      ],
    }),
    replay('replay-death-by-nub', 72, {
      entities: [player(12), plant()],
      steps: [
        ...spawned,
        ...steps(4),
        // inst.GUID is the recorded entity: 3 is the second nub, the weak one.
        { instanceField: ['indirectdamage', 3] },
        { componentCall: ['health', 'SetCurrentHealth', 0] },
        { event: 'death', data: {} },
        { advance: 20 },
      ],
    }),
    replay('replay-removed', 73, {
      entities: [player(12), plant()],
      steps: [...spawned, ...steps(2), { advance: 1 }, { event: 'onremove' }, { advance: 10 }],
    }),
    // A nub's own graph: what the vine's movetail sends it to.
    replay('replay-nub', 74, {
      prefab: VINE,
      entities: [player(10), head({ target: 'player' })],
      steps: [
        { goToState: 'nub_forward' },
        ...play(12),
        ...play(2),
        { goToState: 'nub_reverse' },
        ...play(12),
        { advance: 1 },
      ],
    }),
    // A weak nub: struck, frozen, shocked and killed.
    replay('replay-weak-nub', 75, {
      prefab: VINE,
      entities: [player(10), head({ target: 'player' })],
      steps: [
        { instanceCall: 'makeweak', args: ['head'] },
        { goToState: 'nub_idle' },
        attackedBy('player'),
        ...play(10),
        { goToState: 'sync_frozen' },
        { advance: 3 },
        { stateMemory: ['thawing', true] },
        { goToState: 'sync_thaw' },
        { advance: 3 },
        { goToState: 'hit' },
        ...play(10),
        { event: 'electrocute', data: { noburn: true, synced: true } },
        { advance: 20 },
        done,
        { advance: 1 },
        { goToState: 'death' },
        { advance: 2 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../lunarthrall_plant_vine'],
    [nubInstance, '../lunarthrall_plant_vine'],
  ],
};

const SEEDS = ['master-nub', 'master'];
const states = (recordings, name) => entered(recordings[name]).join(' ');

/** A constructor's freezable, burnable and appearance, which both vines set alike. */
const body = (client, recorded) => {
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [fire, fireOffset, fireSymbol] = args(recorded, 'components.burnable', 'AddBurnFX');
  return {
    initialClip,
    loop,
    facings: facings(client),
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    scale: args(client, 'AnimState', 'SetScale')[0],
    combatFxHeight: written(recorded, 'inst', 'override_combat_fx_height'),
    freezable: {
      shatterFxLevel: args(recorded, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: ops(recorded, 'components.freezable', 'SetResistance').at(-1).args[0],
    },
    burnable: {
      fxLevel: args(recorded, 'components.burnable', 'SetFXLevel')[0],
      burnTime: ops(recorded, 'components.burnable', 'SetBurnTime').at(-1).args[0],
      canlight: written(recorded, 'components.burnable', 'canlight'),
      prefab: fire,
      offset: fireOffset,
      ...(typeof fireSymbol === 'string' ? { symbol: fireSymbol } : {}),
    },
    burnOnElectrocute: written(recorded, 'sg.mem', 'burn_on_electrocute'),
  };
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master: recorded } = recordings;
  const nubClient = recordings['client-nub'];
  const { tuning: values } = recorded;
  const plays = snapshot.clipPlays.filter(
    play => ['vinefn', 'vineendfn'].includes(play.within) || !play.file.startsWith('prefabs/'),
  );
  const thin = clipCatalog({ plays, bankClips: thinClips(), facings: facings(client) });
  const big = clipCatalog({ plays, bankClips: bigClips(), facings: facings(client) });
  const replayed = name => recordings[name].replay.operations;
  const queries = name =>
    replayed(name)
      .filter(op => op.name === 'FindEntities')
      .map(op => op.args[0]);
  const toss = queries('replay-chase').find(query => query.must?.includes('_inventoryitem'));
  const near = queries('replay-chase').find(query => query.oneOf);
  const attack = queries('replay-attack').find(query => query.must?.includes('_combat'));
  const launch = replayed('replay-chase').filter(op => op.name === 'Launch2');
  const nubsOf = name => replayed(name).filter(op => op.args[0] === VINE && op.name === 'SpawnPrefab').length;
  const weakNubs = name => replayed(name).filter(op => op.name === 'makeweak' && op.kind === 'functionCall').length;
  const struck = replayed('replay-attack')
    .filter(op => op.name === 'DoAttack')
    .map(op => op.args[0]);
  const last = name =>
    replayed(name).filter(op => op.target === 'inst' && op.entity === 1 && op.name === 'Remove').length;
  const deaths = name =>
    replayed(name)
      .filter(op => op.entity === 1 && op.name === 'PlayAnimation')
      .at(-1).args[0];
  const look = body(client, recorded);
  assertChecks(PREFAB, {
    'the assets': [
      JSON.stringify(animAssets(client).map(archiveName)) === JSON.stringify([`${VINE}.zip`, `${BIG}.zip`]),
    ],
    'both vines are built alike': [
      JSON.stringify(look) === JSON.stringify(body(nubClient, recordings['master-nub'])),
      look.facings === 6,
      look.loop === true,
    ],
    'an attack in reach': [
      states(recordings, 'replay-attack') === 'nub_idle emerge idle attack idle idle attack',
      JSON.stringify(struck) === '["player","near","player"]' ||
        JSON.stringify(struck) === '["player","near","player","near"]',
    ],
    'a chase leaves nubs': [nubsOf('replay-chase') === 3, weakNubs('replay-chase') === 1, launch.length === 1],
    'at most seven nubs, then back home': [nubsOf('replay-retreat') === 7, last('replay-retreat') === 1],
    'home without a target': [
      last('replay-return') === 1,
      last('replay-no-target') === 1,
      nubsOf('replay-ocean') === 0,
    ],
    'a death by the nub': [
      deaths('replay-death') === 'death',
      deaths('replay-death-by-nub') === 'death2',
      replayed('replay-death-by-nub').some(op => op.entity === 3 && op.name === 'GoToState' && op.args[0] === 'death'),
    ],
    'a nub alone': [
      states(recordings, 'replay-nub') === 'nub_idle nub_forward nub_idle nub_reverse nub_idle',
      states(recordings, 'replay-weak-nub') ===
        'nub_idle nub_idle hit sync_frozen sync_thaw hit nub_idle electrocute electrocute_pst nub_idle death',
    ],
    'every clip a replay plays': Object.values(recordings)
      .flatMap(({ replay: played }) => played?.operations ?? [])
      .filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation')
      .map(op => Object.hasOwn(thin.clips, op.args[0]) || Object.hasOwn(big.clips, op.args[0])),
  });
  return {
    prefab: PREFAB,
    ...look,
    archive: `${args(client, 'AnimState', 'SetBuild')[0]}.zip`,
    bank: args(client, 'AnimState', 'SetBank')[0],
    ...thin,
    clipSeconds: clipSeconds(new Map([...thinClips()].sort(([a], [b]) => a.localeCompare(b))), PREFAB),
    // setweakstate and makeweak: the arched vine that can be struck, with a bank that times its clips differently.
    weak: {
      archive: `${BIG}.zip`,
      bank: BIG,
      ...big,
      clipSeconds: clipSeconds(new Map([...bigClips()].sort(([a], [b]) => a.localeCompare(b))), PREFAB),
      radius: near.radius,
      oneOf: near.oneOf,
    },
    tags: tags(client),
    nub: {
      prefab: VINE,
      nameOverride: args(nubClient, 'inst', 'SetPrefabNameOverride')[0],
      tags: tags(nubClient),
      limit: nubsOf('replay-retreat'),
    },
    stategraph: args(recorded, 'inst', 'SetStateGraph')[0],
    health: args(recorded, 'components.health', 'SetMaxHealth')[0],
    fireDamageScale: written(recorded, 'components.health', 'fire_damage_scale'),
    combat: {
      damage: args(recorded, 'components.combat', 'SetDefaultDamage')[0],
      attackPeriod: values.LUNARTHRALL_PLANT_ATTACK_PERIOD,
      initiateRange: values.LUNARTHRALL_PLANT_VINE_INITIATE_ATTACK,
      closeDist: values.LUNARTHRALL_PLANT_CLOSEDIST,
      attack: { radius: attack.radius, must: attack.must, cant: attack.cant },
    },
    moveDist: values.LUNARTHRALL_PLANT_MOVEDIST,
    planarDamage: args(recorded, 'components.planardamage', 'SetBaseDamage')[0],
    toss: { must: toss.must, cant: toss.cant },
    propagator: propagator(
      SEEDS.map(name => recordings[name]),
      'small',
    ),
    components: firstArgs(ops(recorded, 'inst', 'AddComponent')),
    nubComponents: firstArgs(ops(recordings['master-nub'], 'inst', 'AddComponent')),
    tuning: values,
  };
}

function signatures(snapshot) {
  const none = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      { target: 'inst', name: 'OnRemoveEntity', kind: 'write', parameters: [nubInstance], returnType: 'void' },
    ],
    localContracts: {
      makeweak: { parameters: [nubInstance, `${instance} | undefined`], returnType: 'void' },
      OnWeakVineAttacked: { parameters: [nubInstance], returnType: 'void' },
      vine_onremoveentity: { parameters: [nubInstance], returnType: 'void' },
      ChooseAction: none,
      removetail: none,
      setweakstate: { parameters: [instance, 'boolean'], returnType: 'void' },
      vinefn: { parameters: [], returnType: nubInstance },
      vineendfn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: PREFAB, profile, config, signatures };
