import {
  animAssets,
  archiveName,
  args,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'AtriumRubbleInstance';
/** fn's SetAnimId(inst, math.random(2)): the preset each seed's draw must fall in. */
const ANIM_IDS = [1, 2];

const profile = {
  file: 'prefabs/atrium_rubble.lua',
  // componentutil.lua defines MakeRoseTarget_CreateFuel_IncreasedHorror; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // Seed 42 draws 2 (SetAnimId plays idle2); six inspections show getstatus's story line sequence.
    { name: 'master', master: true, seed: 42, inspections: 6 },
    // Seed 50 draws 1, which SetAnimId leaves on fn's idle1.
    { name: 'master-seed-50', master: true, seed: 50 },
    // OnLoad of both saved fields after a draw of 2: SetAnimId plays idle1, and getstatus keeps the loaded line.
    {
      name: 'master-load',
      master: true,
      seed: 42,
      instanceCalls: [['OnLoad', { animid: 1, storyprogress: 3 }]],
      inspections: 1,
    },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['AtriumRubbleAnimId', '../atrium_rubble'],
    [instance, '../atrium_rubble'],
  ],
};

/** The clip of each AnimState:PlayAnimation on the recorded entity, in order. */
const plays = recording => firstArgs(ops(recording, 'AnimState', 'PlayAnimation'));
/** getstatus's returns in the recording, in order. */
const statuses = recording => firstArgs(ops(recording, 'components.inspectable', 'getstatus', { kind: 'return' }));

function config(snapshot) {
  const [client, master, seed50, load] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const archives = animAssets(client);
  const animation = `anim/${bank}.zip`;
  if (bank !== build || archives.length !== 1 || archives[0] !== animation) {
    throw new Error('Unsupported atrium_rubble art layout');
  }
  // fn's PlayAnimation("idle1") without a loop argument; the client stops there.
  const clientPlays = ops(client, 'AnimState', 'PlayAnimation');
  const [initialClip, ...initialLoop] = clientPlays[0].args;
  if (clientPlays.length !== 1 || initialLoop.length) {
    throw new Error('Expected one PlayAnimation without a loop argument on the client');
  }
  if (
    ops(client, 'Transform', 'SetFourFaced').length ||
    ops(client, 'Transform', 'SetEightFaced').length ||
    ops(client, 'AnimState', 'SetFinalOffset').length
  ) {
    throw new Error('Unexpected atrium_rubble face mode or final offset');
  }
  // inst.animid = 1 before SetAnimId(inst, math.random(2)); a draw of 1 plays nothing more.
  const animIdWrites = recording => firstArgs(ops(recording, 'inst', 'animid', { kind: 'write' }));
  const [defaultAnimId] = animIdWrites(master);
  const draws = [master, seed50].map(recording => {
    const id = animIdWrites(recording).at(-1);
    const expected = id === defaultAnimId ? [initialClip] : [initialClip, `idle${id}`];
    if (!ANIM_IDS.includes(id) || JSON.stringify(plays(recording)) !== JSON.stringify(expected)) {
      throw new Error(`Unexpected atrium_rubble draw in ${recording.scenario.name}: ${id}, plays ${plays(recording)}`);
    }
    return id;
  });
  if (defaultAnimId !== ANIM_IDS[0] || new Set(draws).size !== ANIM_IDS.length) {
    throw new Error('Expected the scenarios to draw every atrium_rubble anim id');
  }
  if (JSON.stringify(plays(load)) !== JSON.stringify([initialClip, 'idle2', 'idle1'])) {
    throw new Error(`Unexpected atrium_rubble OnLoad plays: ${plays(load)}`);
  }
  // getstatus over fresh entities hands out LINE_1..LINE_n and wraps: n is NUM_STORY_LINES. The fresh entities are
  // other entities than the recorded one, so this reads every entity's returns.
  const sequence = firstArgs(ops(master, 'components.inspectable', 'getstatus', { kind: 'return', entity: null }));
  const storyLines = sequence.length - 1;
  const expectedStatuses = [...Array.from({ length: storyLines }, (_, i) => `LINE_${i + 1}`), 'LINE_1'];
  if (storyLines < 1 || JSON.stringify(sequence) !== JSON.stringify(expectedStatuses)) {
    throw new Error(`Unexpected atrium_rubble getstatus sequence: ${sequence}`);
  }
  if (JSON.stringify(statuses(load)) !== JSON.stringify(['LINE_3'])) {
    throw new Error(`Expected the loaded story line from getstatus, got ${statuses(load)}`);
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  if (!(physicsRadius > 0) || physicsHeight !== 2) {
    throw new Error('Expected atrium_rubble obstacle physics with the default height');
  }
  // atrium_rubble sets no Transform face mode, so every clip needs only its default facing.
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  // SetAnimId's "idle"..tostring(id) is dynamic: each id of the preset must name a bank clip.
  for (const id of ANIM_IDS) {
    if (!clips[`idle${id}`]) {
      throw new Error(`atrium_rubble's bank has no idle${id}`);
    }
  }
  return {
    archive: archiveName(animation),
    bank,
    initialClip,
    defaultAnimId,
    animIds: ANIM_IDS,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physicsRadius,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    scrapbook: {
      specialinfo: written(client, 'inst', 'scrapbook_specialinfo'),
      speechstatus: written(master, 'inst', 'scrapbook_speechstatus'),
    },
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
    storyLines,
    roseinspectable: {
      forcedInduceCooldownOnActivate: args(
        master,
        'components.roseinspectable',
        'SetForcedInduceCooldownOnActivate',
      )[0],
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string',
      },
      ...persistRegistrations(instance),
    ],
    localContracts: { SetAnimId: { parameters: [instance, 'AtriumRubbleAnimId'], returnType: 'void' } },
  });
}

export default { prefab: 'atrium_rubble', profile, config, signatures };
