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
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { assertChecks, landClips } from './hound-profile.mjs';
import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { archives as pigArchives, pigClips } from './werepig-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/**
 * What the profiles of prefabs/gargoyles.lua share: the five statues makegargoyle(data) returns, each with the effect
 * makefx(data) returns for it. No stategraph, brain, child entity or skin.
 */
const instance = 'GargoyleInstance';
const FRAMES = 1 / 30;

/** What a moonhound and a moonpig need in a scene, and where their clips are. */
const CREATURES = {
  hound: {
    prefab: 'moonhound',
    clips: landClips,
    prefabFiles: ['prefabs/hound.lua', 'prefabs/meats.lua', 'prefabs/houndstooth.lua'],
    animations: { hound: ['hound_basic.zip'], monstermeat: ['meat_monster.zip'], houndstooth: ['hounds_tooth.zip'] },
  },
  werepig: {
    prefab: 'moonpig',
    clips: pigClips,
    prefabFiles: ['prefabs/pigman.lua', 'prefabs/meats.lua', 'prefabs/pigskin.lua'],
    animations: { pigman: pigArchives.map(name => `${name}.zip`), meat: ['meat.zip'], pigskin: ['pigskin.zip'] },
  },
};

const statueBank = name => `sculpture_${name}`;
const statueClips = name => bankClips(`anim/${statueBank(name)}.zip`, statueBank(name));
const moonbase = 'target:3,0,0';
const work = workleft => [{ set: ['workable', 'workleft', workleft] }, { work: ['SetOnWorkCallback', workleft, 1] }];
const load = workleft => [{ set: ['workable', 'workleft', workleft] }, { work: ['SetOnLoadFn'] }];
const petrify = { call: ['Petrify'] };
const reanimate = (base = moonbase) => ({ call: ['Reanimate', base] });
/** TUNING.GARGOYLE_MINE, which the recorded SetWorkLeft does not keep. */
const whole = { set: ['workable', 'workleft', 4] };
const task = { task: true };
/** The task of a Petrify that found it awake; the scene `petrify-asleep` has the real one. */
const petrifying = { fixture: 'local inst = ... inst._petrifytask = { Cancel = function() end }' };

function scenarios(prefab, { name, named }) {
  const creature = CREATURES[name].prefab;
  const master = (scenario, seed, steps, options = {}) => ({
    name: scenario,
    prefab,
    master: true,
    seed,
    taskHandles: true,
    animationLengths: clipSeconds(statueClips(name), prefab),
    spawnStubs: [`${prefab}_fx`, creature],
    creatureStubs: [creature],
    spawnComponents: { [creature]: ['entitytracker', 'health', ...(named ? ['named'] : [])] },
    componentMethods: { entitytracker: ['TrackEntity'], health: ['Kill'], named: ['SetName'] },
    ...(steps && { steps }),
    ...options,
  });
  const ownName = named ? [{ set: ['named', 'name', 'Porkchop'] }] : [];
  const effect = (scenario, options = {}) => ({
    name: scenario,
    prefab: `${prefab}_fx`,
    master: false,
    seed: 42,
    ...options,
  });
  return [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master', 42, undefined, { tuning: ['GARGOYLE_MINE', 'GARGOYLE_MINE_LOW', 'HAUNT_COOLDOWN_SMALL'] }),
    // Workable:WorkedBy lowers workleft and then calls onwork.
    master('mine', 43, [...work(3), ...work(2), ...work(1), ...work(0)]),
    master('load-whole', 44, load(3)),
    master('load-low', 45, load(2)),
    // The second Petrify finds the task and does nothing.
    master('petrify', 46, [petrify, petrify, task, task]),
    master('petrify-asleep', 47, [petrify], { asleep: true }),
    master('petrify-falls-asleep', 48, [petrifying, petrify], { asleep: true }),
    master('petrify-mined', 49, [petrify, ...work(0)]),
    // math.random(2) more struggles after the first: two with seed 52, one with seed 57.
    master('reanimate', 52, [whole, ...ownName, reanimate(), reanimate(), task, task, task, task]),
    master('reanimate-short', 57, [whole, ...ownName, reanimate('removed:3,0,0'), task, task, task]),
    master('reanimate-mined', 53, [whole, reanimate(), task, ...work(0)]),
    master('reanimate-petrifying', 54, [whole, petrify, reanimate()]),
    master('reanimate-broken', 55, [{ set: ['workable', 'workleft', 2] }, reanimate()]),
    effect('fx-client', { steps: [task] }),
    effect('fx-master', { master: true, steps: [{ taskAt: 0 }, { taskAt: 1 }] }),
    effect('fx-dedicated', { master: true, dedicated: true }),
  ];
}

/** A scene of real creatures, statues and a charging moonbase. */
function scene(title, seed, prefab, { name }, { entities, steps, fields = [] }) {
  const creature = CREATURES[name];
  const kept = ['components.workable.workleft', 'components.workable.workable', ...fields];
  return defineScene(title, seed, {
    entities,
    steps,
    positions: true,
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil', 'behaviours/follow', 'components/lootdropper'],
    prefabFiles: ['prefabs/gargoyles.lua', 'prefabs/moonrocknugget.lua', ...creature.prefabFiles],
    animations: {
      ...creature.animations,
      [statueBank(name)]: [`${statueBank(name)}.zip`],
      sculpture_fx: ['sculpture_fx.zip'],
      moonrocknugget: ['moonrock_nugget.zip'],
    },
    calls: {
      workable: ['WorkedBy', 'SetWorkable'],
      lootdropper: ['SetChanceLootTable', 'DropLoot'],
      entitytracker: ['TrackEntity'],
      health: ['Kill'],
    },
    fields: Object.fromEntries([[prefab, kept]]),
    noEvent: true,
  });
}

const player = {
  id: 'miner',
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 10,
  radius: 0.5,
  position: [2, 0, 0],
};
/** What moonbeastspawner.lua's Start passes to Reanimate: a moonbase that is charging. */
const base = {
  id: 'base',
  position: [6, 0, 0],
  tags: ['moonbase'],
  health: 1000,
  damage: 0,
  radius: 0.5,
  components: ['timer', 'workable'],
};
const charge = [
  { component: ['base', 'timer', 'StartTimer', 'mooncharge', 1000] },
  { component: ['base', 'workable', 'SetWorkLeft', 1000] },
];

function scenes(prefab, data) {
  const statue = { id: 'subject', prefab, position: [0, 0, 0] };
  const fields = data.named ? ['components.named.name'] : [];
  const named = data.named ? [{ component: ['subject', 'named', 'SetName', 'Porkchop'] }] : [];
  return [
    ...standardScenes(prefab, {
      chains: ['blast'],
      extraModules: ['components/lootdropper'],
      prefabFiles: ['prefabs/gargoyles.lua', 'prefabs/moonrocknugget.lua'],
      animations: {
        [statueBank(data.name)]: [`${statueBank(data.name)}.zip`],
        moonrocknugget: ['moonrock_nugget.zip'],
      },
    }),
    // It turns to stone in the creature's own pose, stands there, and breaks out of the stone for the moonbase.
    scene('petrify-reanimate', 42, prefab, data, {
      fields,
      entities: [statue, base],
      steps: [
        ...charge,
        ...named,
        { face: ['subject', 90] },
        { call: ['subject', 'Petrify'] },
        { advance: 5 },
        { save: 'subject' },
        { advance: 55 },
        { save: 'subject' },
        { call: ['subject', 'Reanimate', 'base'] },
        { advance: 150 },
      ],
    }),
    // Petrified again once no player is near, it is a statue at once.
    scene('petrify-asleep', 42, prefab, data, {
      entities: [statue],
      steps: [
        { call: ['subject', 'Petrify'] },
        { advance: 5 },
        { sleep: 'subject' },
        { call: ['subject', 'Petrify'] },
        { advance: 40 },
      ],
    }),
    // Mined down to GARGOYLE_MINE_LOW it is too broken to live again, and falls to pieces.
    scene('mined-reanimate', 42, prefab, data, {
      entities: [statue, base, player],
      steps: [
        { work: ['subject', 'miner', 1] },
        { advance: 5 },
        { work: ['subject', 'miner', 1] },
        { advance: 5 },
        { save: 'subject' },
        { call: ['subject', 'Reanimate', 'base'] },
        { advance: 70 },
      ],
    }),
  ];
}

const plays = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(op => [op.name.slice(0, 4), ...op.args]);
const sounds = recording =>
  ops(recording, 'SoundEmitter', 'PlaySound', { entity: null }).map(op => [op.entity === recording.entity, ...op.args]);
const delays = recording => firstArgs(ops(recording, 'inst', 'DoTaskInTime'));
const workable = recording => firstArgs(ops(recording, 'components.workable', 'SetWorkable'));
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
const within = (value, low, span) => value >= low && value < low + span;

function config(snapshot, data) {
  const { prefab } = snapshot;
  const { name, anim, named } = data;
  const creature = CREATURES[name];
  const find = scenario => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === scenario);
    if (!recording) {
      throw new Error(`No ${prefab} scenario ${scenario}`);
    }
    return recording;
  };
  const client = find('client');
  const master = find('master');
  const mine = find('mine');
  const petrified = find('petrify');
  const reanimated = find('reanimate');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const mode = facings(client);
  const bankTable = statueClips(name);
  const seconds = clipSeconds(bankTable, prefab);
  const { GARGOYLE_MINE, GARGOYLE_MINE_LOW } = master.tuning;
  const clip = { pre: `${anim}_pre`, low: `${anim}2`, transform: `transform_${anim}`, crumble: `transform_${anim}2` };

  // The pose of the living creature, which the statue takes before it turns to stone.
  const pose = {
    bank: ops(petrified, 'AnimState', 'SetBank')[1].args[0],
    build: ops(petrified, 'AnimState', 'SetBuild')[1].args[0],
    clip: plays(petrified)[1][1],
    archive: undefined,
    seconds: delays(petrified)[0],
  };
  // The creature's archive that has the clip: the statue draws nothing else of it.
  const creatureArchives = creature.animations[pose.bank].filter(archive =>
    bankClips(`anim/${archive}`, pose.bank).has(pose.clip),
  );
  if (creatureArchives.length !== 1) {
    throw new Error(`${prefab}: ${pose.clip} is in ${creatureArchives.length} archives`);
  }
  [pose.archive] = creatureArchives;
  const creatureCatalog = clipCatalog({
    plays: [{ clip: pose.clip, file: snapshot.file, line: 0, within: 'Petrify' }],
    bankClips: creature.clips(),
    facings: mode,
  });
  const [[creaturePrefab]] = ops(reanimated, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args);
  const spawned = ops(reanimated, 'sg', 'GoToState', { entity: null })[0];
  const [state, stateData] = spawned.args;
  const killed = ops(reanimated, 'components.health', 'Kill', { entity: spawned.entity }).length === 1;
  const tables = Object.fromEntries(
    ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(({ args: [table, rows] }) => [
      table,
      rows.map(([item, chance]) => ({ prefab: item, chance })),
    ]),
  );
  const [lootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const brokenTable = ops(find('reanimate-broken'), 'components.lootdropper', 'SetChanceLootTable')[1].args[0];
  const [, breakSound] = sounds(mine)[0];
  const [, shakeSound] = sounds(reanimated)[0];
  const [erodeDelay, erode] = ops(mine, 'inst', 'DoTaskInTime')[0].args;

  // The effect: a proxy for a second, whose local entity plays from the next tick until its clip is over.
  const effect = find('fx-client');
  const local = ops(effect, 'AnimState', 'PlayAnimation', { entity: null })[0];
  const fx = {
    prefab: effect.scenario.prefab,
    archives: animAssets(effect).map(archiveName),
    bank: ops(effect, 'AnimState', 'SetBank', { entity: local.entity })[0].args[0],
    build: ops(effect, 'AnimState', 'SetBuild', { entity: local.entity })[0].args[0],
    clip: local.args[0],
    sound: ops(effect, 'SoundEmitter', 'PlaySound', { entity: local.entity })[0].args[0],
    tags: tags(effect),
    proxySeconds: delays(find('fx-master'))[1],
  };
  const fxClips = bankClips(`anim/${fx.bank}.zip`, fx.bank);
  const fxCatalog = clipCatalog({
    plays: [{ clip: fx.clip, file: snapshot.file, line: local.source.line, within: 'PlayFX' }],
    bankClips: fxClips,
    facings: 1,
  });

  const [firstDelay, struggleDelay, againDelay, lastDelay] = delays(reanimated);
  assertChecks(prefab, {
    'the statue is its own bank and build': [
      same([bank, build], [statueBank(name), `${statueBank(name)}_moonrock_build`]),
      same(animAssets(client), [`anim/${bank}.zip`, `anim/${build}.zip`]),
      same([mode, args(client, 'AnimState', 'SetFinalOffset')], [4, [1]]),
      same(plays(client), [['Play', anim]]),
    ],
    'mined, it shows a whole and a low pose, and crumbles': [
      same(plays(mine).slice(1), [
        ['Play', anim],
        ['Play', clip.low],
        ['Play', clip.low],
        ['Play', clip.crumble],
      ]),
      ops(mine, 'components.lootdropper', 'DropLoot').length === 1,
      written(mine, 'inst', 'persists') === false,
      tags(mine).includes('NOCLICK'),
      same([erodeDelay, erode.name], [1, 'ErodeAway']),
    ],
    'a load restores the pose of its work': [
      same(plays(find('load-whole')).slice(1), [['Play', anim]]),
      same(plays(find('load-low')).slice(1), [['Play', clip.low]]),
    ],
    'petrifying is the pose, then the stone, then a statue that can be worked': [
      same(plays(petrified).slice(1), [
        ['Play', pose.clip],
        ['Play', clip.pre],
      ]),
      same(workable(petrified), [false, true]),
      same(delays(petrified), [pose.seconds, seconds[clip.pre]]),
      same(firstArgs(ops(petrified, 'global', 'SpawnPrefab', { entity: 0 })), [fx.prefab]),
    ],
    'asleep it is a statue at once': [
      same(plays(find('petrify-asleep')).slice(1), [['Play', anim]]),
      same(workable(find('petrify-asleep')), [true]),
      same(plays(find('petrify-falls-asleep')).at(-1), ['Play', anim]),
      ops(find('petrify-falls-asleep'), 'inst', '_petrifytask', { kind: 'write' }).length === 2,
    ],
    'mined while it turns to stone, or struggles, it crumbles and its task is cancelled': [
      ops(find('petrify-mined'), 'task', 'Cancel').length === 1,
      ops(find('reanimate-mined'), 'task', 'Cancel').length === 1,
      plays(find('reanimate-mined')).at(-1)[1] === clip.crumble,
    ],
    'it struggles two or three times and breaks out five frames before the last is over': [
      within(firstDelay, 0.5, 1.5),
      within(struggleDelay, 0.5, 0.5),
      againDelay === seconds[clip.pre],
      Math.abs(lastDelay - (seconds[clip.pre] - 5 * FRAMES)) < 1e-9,
      same(
        plays(reanimated).slice(1),
        [clip.pre, clip.pre, clip.pre, clip.transform].map(played => ['Play', played]),
      ),
      same(
        plays(find('reanimate-short')).slice(1),
        [clip.pre, clip.pre, clip.transform].map(played => ['Play', played]),
      ),
      same(sounds(reanimated).at(-1), [true, breakSound]),
    ],
    'the creature takes its name and follows a moonbase that is still there': [
      creaturePrefab === creature.prefab,
      ops(reanimated, 'components.entitytracker', 'TrackEntity', { entity: null }).length === 1,
      ops(find('reanimate-short'), 'components.entitytracker', 'TrackEntity', { entity: null }).length === 0,
      ops(reanimated, 'components.named', 'SetName', { entity: null }).length === (named ? 1 : 0),
    ],
    'a dead pose comes back to die': [killed === (stateData.dead === true), killed === (anim === 'death')],
    'mined to the low pose it does not live again': [
      plays(find('reanimate-broken')).at(-1)[1] === clip.crumble,
      brokenTable === `broken${name}_loot`,
    ],
    'the effect ends with its clip, and not on a dedicated server': [
      same(ops(effect, 'inst', 'ListenForEvent', { entity: local.entity })[0].args[0], 'animover'),
      same(delays(find('fx-dedicated')), [fx.proxySeconds]),
      written(find('fx-master'), 'inst', 'persists') === false,
    ],
    'the clips are in their banks': [
      Object.keys(creatureCatalog.clipsNotInBank).length === 0,
      Object.keys(fxCatalog.clipsNotInBank).length === 0,
    ],
  });

  const statuePlays = snapshot.clipPlays.filter(
    play => play.within !== 'PlayFX' && play.dynamic !== 'data.petrify_anim',
  );
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  return {
    prefab,
    nameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
    named,
    archives: animAssets(client).map(archiveName),
    bank,
    build,
    initialClip: anim,
    facings: mode,
    finalOffset: 1,
    ...clipCatalog({ plays: statuePlays, bankClips: bankTable, facings: mode }),
    clipSeconds: seconds,
    clip,
    tags: tags(client).filter(tag => tag !== '_named'),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    physics: { radius, height },
    work: { action: 'MINE', left: GARGOYLE_MINE, low: GARGOYLE_MINE_LOW },
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
    loot: { table: lootTable, entries: tables[lootTable] },
    brokenLoot: { table: brokenTable, entries: tables[brokenTable] },
    sounds: { break: breakSound, shake: shakeSound },
    erodeDelay,
    petrify: pose,
    reanimate: {
      prefab: creaturePrefab,
      state,
      data: stateData,
      // math.random() * span + base, in seconds.
      firstDelay: { base: 0.5, span: 1.5 },
      struggleDelay: { base: 0.5, span: 0.5 },
      struggles: 2,
      leadFrames: 5,
    },
    fx: { ...fx, clipSeconds: clipSeconds(fxClips, fx.prefab)[fx.clip] },
  };
}

const call = (...parameters) => ({ parameters, returnType: 'void' });
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: [
      ['GargoyleInstance', '../gargoyles'],
      ['PrefabInstance', '../prefabInstance'],
      ['WorkableOnFinishFn', '../../../componets/src/workable'],
      ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ],
    staticContracts: prefabContract(instance),
    registrations: workableRegistrations(instance),
    localContracts: {
      crumble: call(instance),
      onworkload: call(instance),
      OnSettled: call(instance),
      OnPetrified: call(instance),
      Petrify: call(instance),
      OnReanimate: call(instance, 'PrefabInstance | undefined'),
      Struggle: call(instance, 'PrefabInstance | undefined', 'number | undefined'),
      Reanimate: call(instance, 'PrefabInstance | undefined'),
      fn: { parameters: [], returnType: instance },
      PlayFX: call('PrefabInstance'),
      fn_L251C5: { parameters: [], returnType: 'PrefabInstance' },
    },
  });
}

/** The profile module of one statue, from its row of the file's `data` table, with more scenes. */
export const gargoyle = (data, more = []) => {
  const prefab = `gargoyle_${data.name}${data.anim}`;
  return {
    prefab,
    profile: {
      file: 'prefabs/gargoyles.lua',
      scenes: [...scenes(prefab, data), ...more],
      scenarios: scenarios(prefab, data),
      clipDomains: () => ({ 'data.anim': [data.anim], 'data.name': [data.name] }),
    },
    config: snapshot => config(snapshot, data),
    signatures,
  };
};

/** hound.lua and pigman.lua OnMoonPetrify, met by a real creature awake and asleep: the statue it draws takes its place. */
export const creaturePetrifies = (name, seed) => {
  const { prefab } = CREATURES[name];
  const creature = { id: 'subject', prefab, position: [3, 0, 2] };
  const moonpetrify = { push: ['subject', 'moonpetrify'] };
  const options = { entities: [creature] };
  // A moonhound appears taunting, and does not petrify while it is busy.
  const before = [{ advance: 45 }, { face: ['subject', 90] }];
  return [
    scene(
      'creature-petrifies',
      seed,
      prefab,
      { name },
      { ...options, steps: [...before, moonpetrify, { advance: 70 }] },
    ),
    scene(
      'creature-petrifies-asleep',
      seed + 1,
      prefab,
      { name },
      {
        ...options,
        steps: [...before, { sleep: 'subject' }, moonpetrify, { advance: 10 }],
      },
    ),
  ];
};
