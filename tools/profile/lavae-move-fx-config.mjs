import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'LavaeMoveFx';
const entity = 'PrefabInstance';
const file = 'prefabs/lavae_move_fx.lua';
const clips = () => bankClips('anim/lavae_move_fx.zip', 'lava_trail_fx');

/** SetVariation, then OnRandDirty and the PlayFX it schedules, as the server and its own client do in one process. */
const play = (variation, scale) => [
  { call: ['SetVariation', variation, scale] },
  { event: ['randdirty'] },
  { taskAt: 0 },
];

/**
 * lavae_move_fx.lua registers lavae_move_fx and hutch_move_fx on one common_fn: the trail puff SGlavae.lua and
 * SGchester.lua SpawnMoveFx leave. hutch_move_fx differs by its scale range and its colour.
 */
const profile = {
  file,
  requires: ['class', 'util'],
  scenarios: [
    { name: 'client', prefab: 'lavae_move_fx', master: false, seed: 42 },
    { name: 'master', prefab: 'lavae_move_fx', master: true, seed: 42, steps: play(3, 0.9) },
    // The scale is sent in eight steps and clamped to them.
    { name: 'master-large', prefab: 'lavae_move_fx', master: true, seed: 42, steps: play(7, 2) },
    { name: 'master-hutch', prefab: 'hutch_move_fx', master: true, seed: 42, steps: play(1, 0.3) },
  ],
  clipDomains: () => ({ variation: ['1', '2', '3', '4', '5', '6', '7'] }),
  typeImports: [
    [instance, '../lavae_move_fx'],
    [entity, '../prefabInstance'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master, 'master-large': large, 'master-hutch': hutch } = recordings;
  const fx = (recording, target, name) => args(recording, target, name, { entity: 2 });
  const art = clips();
  const variations = 7;
  const plays = Array.from({ length: variations }, (_, i) => ({
    clip: `trail${i + 1}`,
    file,
    line: ops(master, 'AnimState', 'PlayAnimation', { entity: 2 })[0].source.line,
    loop: false,
  }));
  const range = recording => ({
    minScale: written(recording, 'inst', '_min_scale'),
    maxScale: written(recording, 'inst', '_max_scale'),
  });
  const [removeDelay] = args(master, 'inst', 'DoTaskInTime', { line: 75 });
  assertChecks('lavae_move_fx', {
    'the bank and the build of one archive': [
      animAssets(client).map(archiveName).join() === 'lavae_move_fx.zip',
      fx(master, 'AnimState', 'SetBank')[0] === 'lava_trail_fx',
      fx(master, 'AnimState', 'SetBuild')[0] === 'lavae_move_fx',
    ],
    'the variation picks the clip': [
      fx(master, 'AnimState', 'PlayAnimation')[0] === 'trail3',
      fx(large, 'AnimState', 'PlayAnimation')[0] === 'trail7',
      fx(hutch, 'AnimState', 'PlayAnimation')[0] === 'trail1',
    ],
    'eight scale steps': [
      Math.abs(fx(master, 'Transform', 'SetScale')[0] - (0.5 + (4 / 7) * 0.8)) < 1e-9,
      Math.abs(fx(large, 'Transform', 'SetScale')[0] - 1.3) < 1e-9,
      Math.abs(fx(hutch, 'Transform', 'SetScale')[0] - 0.3) < 1e-9,
    ],
    'only the hutch puff has a colour': [
      ops(master, 'AnimState', 'SetMultColour', { entity: 2 }).length === 0,
      fx(hutch, 'AnimState', 'SetMultColour').join() === '0.6,1,1,1',
    ],
    'the puff ends with its clip, its proxy after a second': [removeDelay === 1],
  });
  return {
    prefab: snapshot.prefab,
    archive: 'lavae_move_fx.zip',
    bank: fx(master, 'AnimState', 'SetBank')[0],
    build: fx(master, 'AnimState', 'SetBuild')[0],
    facings: facings(master, 2),
    ...clipCatalog({ plays, bankClips: art, facings: facings(master, 2) }),
    clipSeconds: clipSeconds(art, snapshot.prefab),
    variations,
    tags: tags(client),
    fxTags: ops(master, 'inst', 'AddTag', { entity: 2 }).map(op => op.args[0]),
    sortOrder: fx(master, 'AnimState', 'SetSortOrder')[0],
    scaleSteps: 7,
    ranges: { lavae_move_fx: range(master), hutch_move_fx: range(hutch) },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      PlayFX: { parameters: [instance, 'number', 'number'], returnType: 'void' },
      OnRandDirty: { parameters: [instance], returnType: 'void' },
      SetVariation: { parameters: [instance, 'number', 'number'], returnType: 'void' },
      common_fn: { parameters: [], returnType: instance },
      lavae_fn: { parameters: [], returnType: instance },
      hutch_fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'lavae_move_fx', profile, config, signatures };
