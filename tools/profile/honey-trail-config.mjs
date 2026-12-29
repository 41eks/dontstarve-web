import { clipCatalog } from './clip-scan.mjs';
import { args, bankClips, clipSeconds, ops, prefabContract, tags } from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'HoneyTrailInstance';
const variations = [1, 2, 3, 4, 5, 6, 7];
const slowed = { components: { locomotor: { returns: { PushTempGroundSpeedMultiplier: true } } } };
/** beequeen.lua TrySpawnHoney sets a variation; the trail plays in, stays for its duration and plays out. */
const laid = rand => ({
  name: `master-trail${rand}`,
  master: true,
  seed: 42,
  tuning: ['BEEQUEEN_HONEYTRAIL_SPEED_PENALTY'],
  constants: ['WORLD_TILES'],
  taskHandles: true,
  findEntities: [slowed],
  steps: [
    { call: ['SetVariation', rand, 1.25, 2] },
    { currentAnimation: `trail${rand}_pre` },
    { event: ['animover'] },
    { taskAt: 2 },
    { currentAnimation: `trail${rand}_pst` },
    { event: ['animover'] },
  ],
});

const profile = {
  file: 'prefabs/honey_trail.lua',
  requires: ['class'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42 },
    ...variations.map(laid),
  ],
  typeImports: [[instance, '../honey_trail']],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const record = name => recordings[name];
  const client = record('client');
  const trail = record('master-trail3');
  const table = bankClips('anim/honey_trail.zip', 'honey_trail');
  const slow = trail.operations.find(op => op.name === 'PushTempGroundSpeedMultiplier');
  assertChecks('honey_trail', {
    'each variation plays in, loops still and plays out': variations.map(
      rand =>
        ops(record(`master-trail${rand}`), 'AnimState', 'PlayAnimation')
          .map(op => op.args[0])
          .join() === `trail${rand}_pre,trail${rand},trail${rand}_pst`,
    ),
    'it removes itself': [ops(trail, 'inst', 'Remove').length === 1],
    'it slows what walks': [slow.args[0] === trail.tuning.BEEQUEEN_HONEYTRAIL_SPEED_PENALTY],
  });
  return {
    prefab: snapshot.prefab,
    archives: ['honey_trail.zip'],
    bank: args(client, 'AnimState', 'SetBank')[0],
    build: args(client, 'AnimState', 'SetBuild')[0],
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: 1 }),
    clipSeconds: clipSeconds(table, 'honey_trail'),
    tags: tags(client),
    layer: args(client, 'AnimState', 'SetLayer')[0],
    sortOrder: args(client, 'AnimState', 'SetSortOrder')[0],
    sound: args(trail, 'SoundEmitter', 'PlaySound')[0],
    speedPenalty: slow.args[0],
  };
}

const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      OnUpdateServer: {
        parameters: [instance, 'number', 'number', 'number', 'number', 'readonly string[]'],
        returnType: 'void',
      },
      OnUpdateClient: {
        parameters: [instance, 'number', 'number', 'number', 'number', 'readonly string[]'],
        returnType: 'void',
      },
      OnStartFade: { parameters: [instance], returnType: 'void' },
      OnAnimOver: { parameters: [instance], returnType: 'void' },
      OnInit: { parameters: [instance, 'readonly string[]', 'number'], returnType: 'void' },
      SetVariation: { parameters: [instance, 'number', 'number', 'number'], returnType: 'void' },
    },
  });

export default { prefab: 'honey_trail', profile, config, signatures };
