import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'FlowerEvilInstance';
const tuning = ['SANITY_TINY', 'SANITYAURA_SMALL'];
const SKILL = 'wendy_gravestone_1';
/** With the picking scenarios' 42 (f6), 43 (f2) and 44 (f8): f4, f7, f3, f1 and f5. */
const SEEDS = [46, 50, 51, 53, 55];
/** pickable.onpickedfn(inst, picker) with the scenario's `doer`. */
const pick = { field: ['pickable', 'onpickedfn', 'self', 'doer'] };

/**
 * prefabs/flower_evil.lua fn. The client returns at the pristine boundary, before any clip plays. MasterSim draws the
 * clip from `names`; the seeds together draw all eight. The first three scenarios also pick the flower: without a
 * picker and with one that has no skilltreeupdater, with an inactive skill, and with wendy_gravestone_1. `master`
 * saves, loads each kind of data onload tells apart, and saves again.
 */
const profile = {
  file: 'prefabs/flower_evil.lua',
  scenes: standardScenes('flower_evil', {
    chains: ['fire'],
    prefabFiles: ['prefabs/flower_evil.lua', 'prefabs/ash.lua'],
    animations: { flowers_evil: ['flowers_evil.zip'], ashes: ['ash.zip'] },
  }),
  // The scrapbook fields are only written while the scrapbook's data is being made.
  stubs: { 'flower_evil/scrapbook': 'CREATING_SCRAPBOOK_DATA = true' },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning,
      doer: { sanity: true },
      steps: [
        { save: true },
        { call: ['OnLoad'] },
        { call: ['OnLoad', { pickable: { caninteractwith: true } }] },
        { call: ['OnLoad', { anim: 'f3' }] },
        { save: true },
        { field: ['pickable', 'onpickedfn', 'self'] },
        pick,
      ],
    },
    {
      name: 'picked-without-skill',
      master: true,
      seed: 43,
      tuning,
      doer: { sanity: true, skills: ['wendy_gravestone_2'] },
      steps: [pick],
    },
    {
      name: 'picked-with-skill',
      master: true,
      seed: 44,
      tuning,
      doer: { sanity: true, skills: [SKILL] },
      steps: [pick],
    },
    ...SEEDS.map(seed => ({ name: `master-seed-${seed}`, master: true, seed })),
  ],
  typeImports: [
    [instance, '../flower_evil'],
    ['EntityPersistData', '../saveRecord'],
    ['PickActor', '@dontstarve-web/stategraphs/pick'],
  ],
};

const recordingNamed = (snapshot, name) => snapshot.recordings.find(({ scenario }) => scenario.name === name);
/** The sanity:DoDelta amounts on the scenario's `doer`, which is another entity than the flower. */
const sanityDeltas = recording =>
  ops(recording, 'components.sanity', 'DoDelta', { entity: null }).map(op => op.args[0]);
const skillsAsked = recording =>
  ops(recording, 'components.skilltreeupdater', 'IsActivated', { entity: null }).map(op => op.args[0]);

function config(snapshot) {
  const client = recordingNamed(snapshot, 'client');
  const master = recordingNamed(snapshot, 'master');
  const masters = snapshot.recordings.filter(({ scenario }) => scenario.master);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [rayTestOnBB] = args(client, 'AnimState', 'SetRayTestOnBB');
  const archives = animAssets(client);
  const [animation] = archives;
  if (
    archives.length !== 1 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    rayTestOnBB !== true ||
    ops(client, 'AnimState', 'PlayAnimation').length !== 0 ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported flower_evil art layout');
  }
  // names[math.random(#names)]: each construction plays its draw without a loop argument, and the seeds draw every name.
  const draws = masters.map(recording => {
    const [clip, ...rest] = ops(recording, 'AnimState', 'PlayAnimation')[0].args;
    if (rest.length !== 0 || written(recording, 'inst', 'animname', { line: 61 }) !== clip) {
      throw new Error(`Unexpected flower_evil clip in ${recording.scenario.name}`);
    }
    return clip;
  });
  const names = [...new Set(draws)].sort();
  const bankNames = [...bankClips(animation, bank).keys()].filter(name => /^f\d+$/.test(name)).sort();
  if (JSON.stringify(names) !== JSON.stringify(bankNames)) {
    throw new Error(`Expected the seeds to draw every flower_evil clip, got ${names}`);
  }
  // onload plays data.anim and leaves the draw alone without one; onsave writes the clip back.
  const saves = ops(master, 'inst', 'OnSave', { kind: 'return' }).map(op => op.args[0]);
  const plays = ops(master, 'AnimState', 'PlayAnimation').map(op => op.args);
  if (
    JSON.stringify(saves) !== JSON.stringify([{ anim: draws[0] }, { anim: 'f3' }]) ||
    JSON.stringify(plays) !== JSON.stringify([[draws[0]], ['f3']])
  ) {
    throw new Error(`Unexpected flower_evil save round trip: ${JSON.stringify({ saves, plays })}`);
  }
  const { SANITY_TINY, SANITYAURA_SMALL } = master.tuning;
  const picked = ['master', 'picked-without-skill', 'picked-with-skill'].map(name => {
    const recording = recordingNamed(snapshot, name);
    return [skillsAsked(recording), sanityDeltas(recording)];
  });
  if (
    JSON.stringify(picked) !==
    JSON.stringify([
      [[], [-SANITY_TINY]],
      [[SKILL], [-SANITY_TINY]],
      [[SKILL], [SANITY_TINY]],
    ])
  ) {
    throw new Error(`Unexpected flower_evil pick sanity: ${JSON.stringify(picked)}`);
  }
  const aura = written(master, 'components.sanityaura', 'aura');
  if (aura !== -SANITYAURA_SMALL) {
    throw new Error('Unexpected flower_evil sanity aura');
  }
  const [product, regrowTime] = args(master, 'components.pickable', 'SetUp');
  const pickable = name => written(master, 'components.pickable', name);
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    rayTestOnBB,
    names,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    pickupSound: written(client, 'inst', 'pickupsound'),
    scrapbook: {
      anim: written(master, 'inst', 'scrapbook_anim'),
      removedeps: written(master, 'inst', 'scrapbook_removedeps'),
    },
    sanityAura: aura,
    pickable: {
      product,
      regrowTime,
      picksound: pickable('picksound'),
      removeWhenPicked: pickable('remove_when_picked'),
      quickpick: pickable('quickpick'),
      wildfirestarter: pickable('wildfirestarter'),
    },
    pickSanity: { delta: -SANITY_TINY, skill: SKILL, skillDelta: SANITY_TINY },
    burnable: { fxLevel, burnTime, burnFx },
    propagator: propagator(masters, 'small'),
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance),
    localContracts: {
      fn: { parameters: [], returnType: instance },
      onpickedfn: { parameters: [instance, 'PickActor | undefined'], returnType: 'void' },
    },
  });
}

export default { prefab: 'flower_evil', profile, config, signatures };
