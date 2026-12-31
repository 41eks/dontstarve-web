import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  written,
} from './config-helpers.mjs';
import { inventoryPhysics } from './bundle-config.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/sketch.lua makes `sketch` with fn and one `<item>_sketch` per row of its SKETCHES table with
// MakeSketchPrefab. SetPrefabName names every one of them `sketch`: a saved one is spawned as the first row's, and its
// OnLoad finds its row again. No stategraph, brain or skin.
/** The `item` column of SKETCHES, in its order: a row's number is the inst's sketchid. */
const PIECES = `pawn rook knight bishop muse formal deerclops bearger moosegoose dragonfly clayhound claywarg butterfly
  anchor moon carrat malbatross crabking toadstool stalker klaus beequeen antlion minotaur beefalo guardianphase3
  eyeofterror twinsofterror kitcoon catcoon manrabbit daywalker deerclops_mutated warg_mutated bearger_mutated yotd
  sharkboi wormboss daywalker2 yots wagboss_robot wagboss_lunar yoth vault_pillar_guard`
  .split(/\s+/)
  .map(piece => `chesspiece_${piece}`);
const tuning = ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'];
const base = { seed: 42, sourceComponents: ['erasablepaper'] };
/** What sculptingtable.lua asks a sketch it is given. */
const described = {
  fixture: `local inst = ...
    inst:PushEvent("described", { recipe = inst:GetRecipeName(), sketch = inst:GetSpecificSketchPrefab() })`,
};
const load = data => ({ call: ['OnLoad', data] });
const loads = (name, ...steps) => ({
  name,
  prefab: 'sketch',
  master: true,
  ...base,
  steps: [...steps, described, { save: true }],
});

const profile = {
  file: 'prefabs/sketch.lua',
  scenes: standardScenes('sketch', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/sketch.lua'],
    animations: { blueprint_sketch: ['blueprint_sketch.zip'] },
  }),
  requires: ['class', 'strings', 'stringutil', 'simutil'],
  scenarios: [
    { name: 'client', master: false, ...base },
    { name: 'master', master: true, ...base, tuning, skins: true, steps: [described, { save: true }] },
    { name: 'specific-client', prefab: 'chesspiece_beequeen_sketch', master: false, ...base },
    ...PIECES.map(item => ({
      name: item,
      prefab: `${item}_sketch`,
      master: true,
      ...base,
      steps: [described, { save: true }],
    })),
    loads('load-item', load({ sketchitem: 'chesspiece_beequeen' })),
    loads('load-item-image', load({ sketchitem: 'chesspiece_malbatross' })),
    loads('load-unknown-item', load({ sketchitem: 'chesspiece_nothing' })),
    loads('load-id', load({ sketchid: 3 })),
    loads('load-empty', load({})),
    // A record without data: the row is found by the name that named.lua loaded.
    ...[
      ['load-name', 'Rook Figure Sketch'],
      ['load-unknown-name', 'Nothing Sketch'],
    ].map(([name, saved]) =>
      loads(name, { fixture: `local inst = ... inst.components.named.name = "${saved}" inst:OnLoad(nil)` }),
    ),
  ],
  typeImports: [
    ['SketchInstance', '../sketch'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function find(snapshot, name) {
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
}

function config(snapshot) {
  const client = find(snapshot, 'client');
  const master = find(snapshot, 'master');
  if (master.skins.length) {
    throw new Error('sketch.lua has no skins in skinprefabs.lua');
  }
  const last = (target, name) => ops(master, target, name).at(-1).args[0];
  const bank = last('AnimState', 'SetBank');
  const build = last('AnimState', 'SetBuild');
  const archive = `${build}.zip`;
  if (!animAssets(master).map(archiveName).includes(archive)) {
    throw new Error(`The sketch does not list ${archive}`);
  }
  const [clip, loop = false] = args(master, 'AnimState', 'PlayAnimation');
  const sketches = PIECES.map((item, index) => {
    const recording = find(snapshot, item);
    const answer = ops(recording, 'inst', 'PushEvent').find(op => op.args[0] === 'described').args[1];
    // fn's own 1, then MakeSketchPrefab's.
    const sketchid = recording.operations.filter(op => op.kind === 'write' && op.name === 'sketchid').at(-1).args[0];
    if (sketchid !== index + 1 || answer.sketch !== `${item}_sketch`) {
      throw new Error(`${item} is not row ${index + 1} of SKETCHES`);
    }
    if (!isDeepStrictEqual(args(recording, 'AnimState', 'SetBuild'), [build])) {
      throw new Error(`${item}_sketch draws other art than sketch`);
    }
    const image = ops(recording, 'components.inventoryitem', 'ChangeImageName').at(-1)?.args[0];
    return { item, recipe: answer.recipe, ...(image === undefined ? {} : { image }) };
  });
  return {
    prefab: args(master, 'inst', 'SetPrefabName')[0],
    facings: facings(client),
    archive,
    bank,
    build,
    idle: clip,
    loop,
    // SKETCHES: a row's index + 1 is the inst's sketchid.
    sketches,
    defaultSketchId: written(master, 'inst', 'sketchid'),
    tag: 'sketch',
    pickupSound: written(master, 'inst', 'pickupsound'),
    physics: inventoryPhysics(client),
    floater: {
      size: args(client, 'components.floater', 'SetSize')[0],
      scale: args(client, 'components.floater', 'SetScale')[0],
    },
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    haunt: launchHaunt(master),
    ...snapshotClips(snapshot, `anim/${archive}`, bank, facings(client)),
  };
}

function signatures(snapshot) {
  const instance = 'SketchInstance';
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: {
      GetSketchID: { parameters: ['string'], returnType: 'number | undefined' },
      GetSketchIDFromName: { parameters: ['string | undefined'], returnType: 'number | undefined' },
      GetRecipeName: { parameters: [instance], returnType: 'string' },
      GetSpecificSketchPrefab: { parameters: [instance], returnType: 'string' },
      fn: { parameters: [], returnType: instance },
      MakeSketchPrefab: { parameters: ['number'], returnType: `() => ${instance}` },
    },
  });
}

export default { prefab: 'sketch', profile, config, signatures };
