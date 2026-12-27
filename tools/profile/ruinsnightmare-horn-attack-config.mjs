import {
  animAssets,
  archiveName,
  args,
  bankClips,
  ops,
  prefabContract,
  snapshotClips,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { firstFacingSeconds } from './shadowcreature-config.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'RuinsNightmareHornAttackInstance';
const ARCHIVE = 'anim/shadow_insanity3_basic.zip';
const BANK = 'shadowcreature3';

/**
 * prefabs/ruinsnightmare_horn_attack.lua, one of the two horns SGruinsnightmare's horn_attack spawns. The horn replays of
 * ruinsnightmare-config.mjs run its SetUp, OnUpdate and TurnIntoCollisionFx.
 */
const profile = {
  file: 'prefabs/ruinsnightmare_horn_attack.lua',
  requires: ['class', 'util'],
  prefabConstants: [
    'AOE_DAMAGE_RADIUS',
    'AOE_DAMAGE_RADIUS_PADDING',
    'DAMAGE_OFFSET_DIST',
    'COLLIDE_POINT_DIST_SQ',
    'INITIAL_SPEED',
    'FINAL_SPEED',
    'FINAL_SPEED_TIME',
    'INITIAL_DIST_FROM_TARGET',
    'OWNER_REAPPEAR_TIME',
  ],
  scenarios: [
    { name: 'client', prefab: 'ruinsnightmare_horn_attack', master: false, seed: 42 },
    {
      name: 'master',
      prefab: 'ruinsnightmare_horn_attack',
      master: true,
      seed: 42,
      sourceComponents: ['updatelooper'],
    },
  ],
  typeImports: [
    [instance, '../ruinsnightmare_horn_attack'],
    ['HornAttackOwner', '../ruinsnightmare_horn_attack'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

function config(snapshot) {
  const { client, master } = byName(snapshot);
  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [pushed, pushedLoop] = args(client, 'AnimState', 'PushAnimation');
  assertChecks(snapshot.prefab, {
    'one archive holds the bank and the build': [
      args(client, 'AnimState', 'SetBank')[0] === BANK,
      animAssets(client).join() === ARCHIVE,
    ],
    'horn_atk_pre, then horn_atk looping by default': [
      clip === 'horn_atk_pre' && loop === undefined,
      pushed === 'horn_atk' && pushedLoop === undefined,
    ],
    'the red symbol starts hidden': [args(client, 'AnimState', 'HideSymbol')[0] === 'red'],
    'not saved': [written(master, 'inst', 'persists') === false],
    'eight-faced': [ops(client, 'Transform', 'SetEightFaced').length === 1],
  });
  // horn_atk_pst has one drawing for every facing, so all three cover the eight.
  return {
    prefab: snapshot.prefab,
    archive: archiveName(ARCHIVE),
    bank: BANK,
    build: args(client, 'AnimState', 'SetBuild')[0],
    ...snapshotClips(snapshot, ARCHIVE, BANK, 8),
    ...firstFacingSeconds(bankClips(ARCHIVE, BANK)),
    multColour: args(client, 'AnimState', 'SetMultColour'),
    physics: { radius: args(client, 'Physics', 'SetCapsule')[0] },
    constants: snapshot.prefabConstants,
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      TurnIntoCollisionFx: inst,
      OnUpdate: inst,
      SetUp: {
        parameters: [instance, 'HornAttackOwner', 'CombatInst', `${instance} | undefined`],
        returnType: 'void',
      },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'ruinsnightmare_horn_attack', profile, config, signatures };
