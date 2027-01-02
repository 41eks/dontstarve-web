import { clipCatalog } from './clip-scan.mjs';
import {
  archiveName,
  animAssets,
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
import { assertChecks } from './hound-profile.mjs';
import { defineScene } from './scene-definition.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/** The hound bank's clips of a corpse and a mutation are beside the living hound's. */
const clips = () =>
  new Map(
    ['hound_basic', 'hound_basic_transformation'].flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'hound')]),
  );

/** Winter's and other events off, open lunar ground, and what a hound and the one that rises from it need. */
const scene = (name, seed, { entities, steps, lunacy = 1, ...options }) =>
  defineScene(name, seed, {
    entities,
    steps,
    lunacy,
    positions: true,
    noEvent: true,
    extraModules: ['tiledefs', 'recipes', 'behaviours/follow', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/corpses.lua',
      'prefabs/hound.lua',
      'prefabs/meats.lua',
      'prefabs/houndstooth.lua',
      'prefabs/character_fire.lua',
      'prefabs/fire.lua',
      'prefabs/firefx_light.lua',
    ],
    animations: {
      hound: ['hound_basic.zip', 'hound_basic_transformation.zip'],
      monstermeat: ['meat_monster.zip'],
      houndstooth: ['hounds_tooth.zip'],
      fire_large_character: ['fire_large_character.zip'],
    },
    calls: {
      timer: ['StartTimer', 'StopTimer'],
      lootdropper: ['DropLoot'],
      burnable: ['Ignite', 'Extinguish'],
      entitytracker: ['TrackEntity', 'ForgetEntity'],
      deathloothandler: ['StoreLoot'],
    },
    fields: { houndcorpse: ['meat', 'meat_level', 'persists', 'corpse_loot'], mutatedhound: ['persists'] },
    ...options,
  });

const player = {
  id: 'killer',
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 10,
  radius: 0.5,
  position: [12, 0, 0],
};
const hound = { id: 'subject', prefab: 'hound', position: [0, 0, 0] };
const corpse = { id: 'subject', prefab: 'houndcorpse', position: [0, 0, 0] };

const kill = { hit: ['subject', 'killer', 1000] };
/** The name hound.lua's corpse gets as it takes the dead hound's place. */
const made = 'houndcorpse#1';
const scenes = [
  // The mutation: a hound killed on lunar ground, its corpse, and the hound that rises from it.
  scene('hound-mutates', 43, {
    entities: [hound, player],
    steps: [{ advance: 45 }, { face: ['subject', 90] }, kill, { advance: 40 }, { save: made }, { advance: 260 }],
  }),
  // The roll is lost: it fades away as it always did.
  scene('hound-fades', 42, { entities: [hound, player], steps: [{ advance: 45 }, kill, { advance: 100 }] }),
  // No lunar ground.
  scene('hound-fades-elsewhere', 43, {
    lunacy: 0,
    entities: [hound, player],
    steps: [{ advance: 45 }, kill, { advance: 100 }],
  }),
  // It dies out of everyone's sight, and its corpse mutates there.
  scene('hound-mutates-asleep', 43, {
    entities: [hound, player],
    steps: [{ advance: 45 }, { sleep: 'subject' }, kill, { advance: 5 }, { sleep: made }, { advance: 200 }],
  }),
  // It falls asleep while the corpse is tearing apart.
  scene('corpse-sleeps-mutating', 42, {
    entities: [corpse],
    steps: [
      { advance: 2 },
      { call: ['subject', 'StartLunarMutation'] },
      { advance: 30 },
      { save: 'subject' },
      { sleep: 'subject' },
      { advance: 5 },
    ],
  }),
  // Lit before it rises: no mutation, and it is ash in the end.
  scene('corpse-burns', 42, {
    entities: [corpse, player],
    steps: [
      { advance: 2 },
      { call: ['subject', 'SetNonGestaltCorpse'] },
      { ignite: ['subject', 'killer'] },
      { advance: 5 },
      { inspect: ['subject', 'killer'] },
      { advance: 660 },
    ],
  }),
  scene('corpse-extinguished', 42, {
    entities: [corpse, player],
    steps: [
      { advance: 2 },
      { ignite: ['subject', 'killer'] },
      { advance: 20 },
      { component: ['subject', 'burnable', 'Extinguish'] },
      { advance: 60 },
    ],
  }),
  // Too little is left of it: fewer pieces of loot, and stale. 3 of its 18 are one of its two last levels' 12.
  scene('corpse-ruined', 42, {
    entities: [corpse],
    steps: [
      { load: ['subject', { meat: 3, corpse_loot: ['monstermeat', 'monstermeat', 'houndstooth'] }] },
      { advance: 2 },
      { call: ['subject', 'StartLunarMutation'] },
      { advance: 130 },
    ],
  }),
  // Kept for a while, it fades once that is over.
  scene('corpse-fades', 42, {
    entities: [corpse],
    steps: [
      { advance: 2 },
      { call: ['subject', 'StartFadeTimer', 2] },
      { advance: 30 },
      { save: 'subject' },
      { advance: 120 },
    ],
  }),
  // Another hound eats it down to nothing.
  scene('corpse-eaten', 42, {
    lunacy: 0,
    entities: [corpse, { id: 'eater', prefab: 'hound', position: [6, 0, 0] }],
    steps: [{ advance: 300 }, { save: 'subject' }, { advance: 2400 }],
  }),
];

const lua = body => ({ fixture: `local inst = ... ${body}` });
const componentMethods = {
  timer: ['StartTimer', 'StopTimer', 'TimerExists'],
  entitytracker: ['TrackEntity', 'GetEntity', 'ForgetEntity'],
  lootdropper: ['DropLoot'],
  burnable: ['IsBurning', 'SetOnIgniteFn', 'SetOnExtinguishFn', 'SetOnBurntFn'],
  hauntable: [],
  savedscale: [],
};
const base = {
  prefab: 'houndcorpse',
  master: true,
  stategraph: true,
  componentMethods,
  sourceComponents: ['timer', 'entitytracker'],
  // ErodeAway runs as a thread.
  instanceMethods: ['StartThread'],
  taskHandles: true,
  currentBuild: 'hound_ocean',
  currentBank: 'hound',
  spawnStubs: ['mutatedhound'],
};
/** CreateEntity's inst.persists, which the recorded entity does not start with. */
const persists = lua('inst.persists = true');
const master = (name, seed, steps, options = {}) => ({
  ...base,
  name,
  seed,
  ...(steps && { steps: [persists, ...steps] }),
  ...options,
});

const chomped = { event: 'chomped', data: { amount: 1 } };
const replay = (name, seed, { steps, ...options }) =>
  master(name, seed, [], {
    state: { isday: true },
    instanceQueries: { GetIsWet: false },
    animationFrames: Object.fromEntries([...clips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
    replay: {
      world: true,
      scheduler: true,
      stategraphOnly: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'mathutil'],
      entities: [],
      steps,
    },
    ...options,
  });

const scenarios = [
  { name: 'client', prefab: 'houndcorpse', master: false, seed: 42, componentMethods },
  master('master', 42, undefined, {
    tuning: [
      'CREATURE_CARCASS_MEAT_PER_LEVEL',
      'MED_BURNTIME',
      'SANITYAURA_MED',
      'PRERIFT_MUTATION_SPAWN_CHANCE',
      'PRERIFT_MUTATION_SPAWN_DELAY_BASE',
      'PRERIFT_MUTATION_SPAWN_DELAY_VARIANCE',
      'SPAWN_MUTATED_HOUNDS',
    ],
  }),
  // Eaten level by level, and its loot with it; at the last one it is gone. One kind of loot: pairs has no order here.
  master('meat', 43, [
    lua('inst:SetMeatPercent(1)'),
    lua('inst:SetMeatPercent(0.5)'),
    lua('inst.corpse_loot = { "monstermeat", "monstermeat", "monstermeat" } inst:SetMeatPercent(0.2)'),
    { event: ['chomped', { amount: 1 }] },
    { event: ['chomped', {}] },
    { save: true },
    lua('inst:SetMeat(0)'),
  ]),
  // A single piece of loot is there or not by the meat left: 1/18 and 6/18.
  master('loot-single', 44, [
    lua('inst:SetMeat(1) inst.corpse_loot = { "monstermeat" } inst:DropCorpseLoot() inst:DropCorpseLoot()'),
  ]),
  master('loot-whole', 45, [lua('inst.corpse_loot = { "monstermeat", "houndstooth" } inst:DropCorpseLoot()')]),
  master('load', 46, [
    {
      call: ['OnLoad', { build_hash: 'hound_red_ocean', bank_hash: 'hound', meat: 4.5, corpse_loot: ['monstermeat'] }],
    },
    { save: true },
    {
      call: [
        'OnLoad',
        { build: 'hound_ocean', bank: 'hound', nolunarmutate: true, no_destroy_on_burn: true, noburn: true },
      ],
    },
    { save: true },
  ]),
  // The saves are of a whole corpse without loot: as made, and mutating, whose state tag the stand-in graph answers for.
  master('load-reviving', 47, [
    { save: true },
    { call: ['OnLoad', { is_reviving: true }] },
    lua(`inst.sg = { mem = {}, HasState = function() return true end,
      HasStateTag = function(_, tag) return tag == "prerift_mutating" end }`),
    { save: true },
  ]),
  // A corpse that waits to fade is kept until its timer is over; then it fades if nothing else keeps it.
  master('fade', 48, [
    lua('inst:StartFadeTimer(5)'),
    lua('inst.components.timer:StopTimer("erode_timer")'),
    { event: ['timerdone', { name: 'erode_timer' }] },
    { task: true },
  ]),
  master('fade-kept', 49, [
    lua('inst:StartReviveMutateTimer(5) inst:StartFadeTimer(5)'),
    { event: ['timerdone', { name: 'erode_timer' }] },
    { task: true },
  ]),
  master('fade-loaded', 50, [lua('inst.components.timer:StartTimer("erode_timer", 5) inst:OnLoadPostPass({}, {})')]),
  master('made', 51, [
    lua('inst:SetCorpseData({ name = "Rex" }) inst:SetNonGestaltCorpse()'),
    lua('inst.nameread = inst.displaynamefn(inst)'),
    { event: ['timerdone', { name: 'revive_timer' }] },
  ]),
  master('made-asleep', 52, [{ event: ['timerdone', { name: 'revive_timer' }] }], { asleep: true }),
  master('burnt', 53, [
    { run: ['burnable', 'SetOnIgniteFn', 'self'] },
    lua('inst.corpse_loot = { "monstermeat" }'),
    { run: ['burnable', 'SetOnBurntFn', 'self'] },
  ]),
  master('extinguished', 54, [
    lua('inst.corpse_loot = { "monstermeat" }'),
    { run: ['burnable', 'SetOnExtinguishFn', 'self'] },
    { task: true },
  ]),
  master('sleeps', 56, [{ call: ['OnEntitySleep'] }, { call: ['OnEntityWake'] }]),
  master('status', 57, [lua('inst.status = inst.components.inspectable.getstatus(inst) or "none"')]),
  // Willow's corpses stay.
  master('burnt-kept', 55, [
    lua('inst.no_destroy_on_burn = true'),
    { run: ['burnable', 'SetOnBurntFn', 'self'] },
    { run: ['burnable', 'SetOnExtinguishFn', 'self'] },
  ]),
  // SGhound on the corpse: init lies down, a bite twitches it, and the mutation lets the hound out.
  replay('replay-chomped', 60, {
    declarations: true,
    steps: [
      { advance: 5 },
      chomped,
      { advance: 3 },
      chomped,
      { advance: 5 },
      chomped,
      { advance: 12 },
      { animationDone: 'animover' },
      { advance: 2 },
    ],
  }),
  replay('replay-mutate', 61, {
    steps: [
      { advance: 2 },
      { instanceCall: 'StartLunarMutation' },
      { advance: 106 },
      { animationDone: 'animover' },
      { advance: 2 },
    ],
  }),
];

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No houndcorpse scenario ${name}`);
    }
    return recording;
  };
  const inScene = name => {
    const recorded = snapshot.scenes.find(candidate => candidate.name === name);
    return recorded.operations;
  };
  const spawnedIn = name =>
    inScene(name)
      .filter(op => op.name === 'SpawnPrefab')
      .map(op => op.entity.split('#')[0]);
  const client = find('client');
  const master = find('master');
  const states = name =>
    find(name)
      .replay.operations.filter(op => op.kind === 'transition')
      .map(op => op.name)
      .join();
  const mode = facings(client);
  const bank = args(client, 'AnimState', 'SetBank')[0];
  const build = args(client, 'AnimState', 'SetBuild')[0];
  const sorted = new Map([...clips()].sort(([a], [b]) => a.localeCompare(b)));
  // The corpse's own clips: the living hound's are its schema's.
  const own = new Set(bankClips('anim/hound_basic_transformation.zip', bank).keys());
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips(), facings: mode });
  const [, offset, symbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [width, height] = args(client, 'DynamicShadow', 'SetSize');
  const { tuning } = master;
  const mutating = find('replay-mutate').replay.operations;
  const entered = mutating.find(op => op.kind === 'transition' && op.name === 'corpse_prerift_mutate').tick;
  const rises = mutating.find(op => op.name === 'SpawnPrefab').tick;
  assertChecks('houndcorpse', {
    'it is the hound, lying down': [
      bank === 'hound' && build === 'hound_ocean' && mode === 4,
      args(client, 'AnimState', 'PlayAnimation')[0] === 'corpse',
      args(client, 'AnimState', 'SetFinalOffset')[0] === 1,
      animAssets(client).map(archiveName).join() === 'hound_basic_transformation.zip',
    ],
    'it lies, twitches under a bite, and lets the hound out': [
      states('replay-chomped') === 'init,corpse_idle,corpse_hit,corpse_hit,corpse_idle',
      states('replay-mutate') === 'init,corpse_idle,corpse_prerift_mutate',
      rises - entered >= 104 && rises - entered <= 106,
    ],
    'killed on lunar ground a hound leaves it, and it mutates': [
      spawnedIn('hound-mutates').join() === 'houndcorpse,mutatedhound,monstermeat',
      spawnedIn('hound-mutates-asleep').slice(0, 2).join() === 'houndcorpse,mutatedhound',
      spawnedIn('corpse-sleeps-mutating').join() === 'mutatedhound',
    ],
    'without the roll, or the ground, there is none': [
      !spawnedIn('hound-fades').includes('houndcorpse'),
      !spawnedIn('hound-fades-elsewhere').includes('houndcorpse'),
    ],
    'fire ends it': [
      !spawnedIn('corpse-burns').includes('mutatedhound'),
      inScene('corpse-burns').some(op => op.entity === 'subject' && op.name === 'Remove'),
      inScene('corpse-extinguished').some(op => op.entity === 'subject' && op.name === 'Remove'),
    ],
    'eaten up, or kept no longer, it fades': [
      inScene('corpse-eaten').some(op => op.entity === 'subject' && op.name === 'Remove'),
      inScene('corpse-fades').some(op => op.entity === 'subject' && op.name === 'Remove'),
    ],
    'no rift mutation': [
      JSON.stringify(ops(master, 'inst', 'riftmutantprefab', { kind: 'write' })[0].args) === '[{"kind":"nil"}]',
    ],
  });
  return {
    prefab: snapshot.prefab,
    creature: written(client, 'inst', 'creature'),
    mutantPrefab: written(master, 'inst', 'mutantprefab'),
    mutatedTuning: written(master, 'inst', 'spawn_lunar_mutated_tuning'),
    // The dead hound's bank and build replace these; `corpse` and the mutation are in the corpse's own archive.
    archives: [...animAssets(client).map(archiveName), 'hound_basic.zip', `${build}.zip`],
    buildArchive: `${build}.zip`,
    bank,
    build,
    initialClip: 'corpse',
    facings: mode,
    finalOffset: 1,
    clips: Object.fromEntries(Object.entries(catalog.clips).filter(([name]) => own.has(name))),
    clipsNotInBank: catalog.clipsNotInBank,
    dynamicClips: catalog.dynamicClips,
    clipSeconds: Object.fromEntries(
      Object.entries(clipSeconds(sorted, snapshot.prefab)).filter(([name]) => own.has(name)),
    ),
    tags: tags(client),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetSphere')[0] },
    shadow: { width, height },
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      fxSymbol: symbol,
      fxOffset: offset,
    },
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    meatLevels: 3,
    tuning,
  };
}

// The port's own class and save record once it has them.
const instance = 'PrefabInstance';
const saved = 'EntityPersistData';
const call = (...parameters) => ({ parameters: [instance, ...parameters], returnType: 'void' });
const answers = (returnType, ...parameters) => ({ parameters: [instance, ...parameters], returnType });
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: [
      [instance, '../prefabInstance'],
      [saved, '../saveRecord'],
    ],
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      HasGestaltArriving: answers('boolean'),
      OnIgnited: call(),
      OnBurnt: call(),
      OnExtinguish: call(),
      GetStatus: answers('string | undefined'),
      DisplayNameFn: answers('string | undefined'),
      GetMutantPrefab: answers('string | undefined'),
      GetRiftMutantPrefab: answers('string | undefined'),
      SetAltBuild: call('string'),
      SetAltBank: call('string'),
      OnSave: call(saved),
      OnLoad: call(`${saved} | undefined`),
      OnLoadPostPass: call('ReadonlyMap<number, PrefabInstance>', `${saved} | undefined`),
      DoErode: call(),
      SetMeatLevel: call('number'),
      GetMeatPerLevel: answers('number'),
      GetMaxMeat: answers('number'),
      SetMeat: call('number'),
      SetMeatPercent: call('number'),
      GetMeatPercent: answers('number'),
      OnChomped: call('{ readonly amount?: number } | undefined'),
      DisableBurnable: call(),
      StartLunarMutation: call('boolean | undefined'),
      StartFadeTimer: call('number'),
      StartReviveMutateTimer: call('number'),
      OnEntitySleep: call(),
      OnEntityWake: call(),
      OnTimerDone: call('{ readonly name: string } | undefined'),
      SetNonGestaltCorpse: call(),
      SetCorpseData: call('unknown'),
      WillMutate: answers('boolean'),
      IsMutating: answers('boolean'),
      IsFading: answers('boolean'),
      CanErode: answers('boolean'),
      CheckPersist: call(),
      CancelPersistTask: call(),
      SetPersistSource: call('string', 'boolean'),
      RemovePersistSource: call('string'),
      OverrideCorpseLoot: answers('readonly [prefab: string, num: number]', 'string'),
      ProcessCorpseLoot: call(),
      DropCorpseLoot: call(),
      OnSpawnedLoot: call('{ readonly loot: PrefabInstance }'),
      MakeCreatureCorpse: { parameters: ['unknown'], returnType: 'unknown' },
    },
  });
}

export default {
  prefab: 'houndcorpse',
  profile: {
    file: 'prefabs/corpses.lua',
    requires: ['class', 'componentutil', 'util', 'simutil', 'easing', 'util/sourcemodifierlist'],
    // corpses.lua asks for the lines of each corpse, and its name is the living creature's.
    stubs: {
      // mainfunctions.lua 439-448.
      'houndcorpse/mainfunctions': `function ReplacePrefab(original_inst, name)
        local x, y, z = original_inst.Transform:GetWorldPosition()
        local replacement_inst = SpawnPrefab(name)
        replacement_inst.Transform:SetPosition(x, y, z)
        original_inst:Remove()
        return replacement_inst
      end`,
      // sourcemodifierlist.lua asks whether a source is an entity, to forget it with it: here it is the corpse itself.
      'houndcorpse/entityscript': 'EntityScript = { is_instance = function(source) return source.entity ~= nil end }',
      'houndcorpse/strings':
        'STRINGS = { UI = { OPTIONS = {} }, NAMES = { HOUND = "Hound" }, CHARACTERS = { GENERIC = require("speech_wilson") } }',
    },
    replayAnimationSeconds: () => clipSeconds(clips(), 'houndcorpse'),
    scenes,
    scenarios,
  },
  config,
  signatures,
};
