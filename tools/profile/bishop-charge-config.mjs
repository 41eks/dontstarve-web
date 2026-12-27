import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'BishopCharge2FxInstance';
const entity = 'PrefabInstance';
const bankName = 'wx78_taser_blast_fx';
const clips = () => bankClips(`anim/${bankName}.zip`, bankName);
const tuning = ['BISHOP_DAMAGE', 'BISHOP_INSULATED_DAMAGE_MULT'];
const animationFrames = () => new Map([...clips()].map(([name, { entries }]) => [name, entries[0].frames]));

/**
 * bishop_charge.lua's bishop_charge2_fx, which SGbishop's attack_shoot spawns. The replays of the bishop profile run
 * its OnUpdate, DisableHits and SetupCaster. bishop_charge and bishop_charge_hit are deprecated and unused.
 */
const profile = {
  file: 'prefabs/bishop_charge.lua',
  requires: ['class', 'behaviourtree', 'util', 'simutil'],
  scenarios: [
    { name: 'client', prefab: 'bishop_charge2_fx', master: false, seed: 42, sourceComponents: ['updatelooper'] },
    {
      name: 'master',
      prefab: 'bishop_charge2_fx',
      master: true,
      seed: 42,
      sourceComponents: ['updatelooper'],
      tuning,
      animationLength: animationFrames().get('crackle_hit') / 30,
    },
  ],
  typeImports: [
    [instance, '../bishop_charge'],
    [entity, '../prefabInstance'],
  ],
};

function config(snapshot) {
  const { client, master } = byName(snapshot);
  const { tuning: values } = master;
  const frames = animationFrames();
  const at = (recording, target, name, id = 1) => args(recording, target, name, { entity: id });
  const delays = ops(master, 'inst', 'DoTaskInTime', { entity: 1 }).map(op => op.args[0]);
  const [clip] = at(client, 'AnimState', 'PlayAnimation');
  const [baseClip] = at(master, 'AnimState', 'PlayAnimation', 2);
  const checks = {
    'one archive holds the bank and the build': [
      at(client, 'AnimState', 'SetBank')[0] === bankName && at(client, 'AnimState', 'SetBuild')[0] === bankName,
      animAssets(client).map(archiveName).includes(`${bankName}.zip`),
    ],
    'the hit and its projection': [clip === 'crackle_hit' && baseClip === 'crackle_projection'],
    'hits for 18 frames, gone two frames after the clip': [
      Math.abs(delays[0] * 30 - 18) < 1e-6,
      Math.abs(delays[1] * 30 - frames.get(clip) - 2) < 1e-6,
    ],
    'BISHOP_DAMAGE of its own': [
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.BISHOP_DAMAGE,
      written(master, 'components.combat', 'ignorehitrange') === true,
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported bishop_charge2_fx configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    archive: `${bankName}.zip`,
    bank: bankName,
    build: bankName,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips(), facings: 1 }),
    clipSeconds: clipSeconds(clips(), snapshot.prefab),
    tags: tags(client),
    scale: at(client, 'AnimState', 'SetScale')[0],
    lightOverride: at(client, 'AnimState', 'SetLightOverride')[0],
    light: {
      radius: at(client, 'Light', 'SetRadius')[0],
      intensity: at(client, 'Light', 'SetIntensity')[0],
      falloff: at(client, 'Light', 'SetFalloff')[0],
      colour: at(client, 'Light', 'SetColour'),
    },
    prefabNameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
    base: {
      clip: baseClip,
      scale: at(master, 'AnimState', 'SetScale', 2)[0],
      sortOrder: at(master, 'AnimState', 'SetSortOrder', 2)[0],
    },
    damage: values.BISHOP_DAMAGE,
    insulatedDamageMult: values.BISHOP_INSULATED_DAMAGE_MULT,
    hitDuration: delays[0],
    removeAfter: delays[1],
  };
}

function signatures(snapshot) {
  const other = { parameters: [entity], returnType: 'void' };
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      // The deprecated projectile and its hit.
      OnHit: { parameters: [entity, entity, entity], returnType: 'void' },
      OnAnimOver: other,
      OnThrown: other,
      PlayHitSound: other,
      fn: { parameters: [], returnType: entity },
      hit_fn: { parameters: [], returnType: entity },
      ShowBase: { parameters: [instance], returnType: entity },
      Base_PostUpdate_Client: other,
      ShowBase_Client: inst,
      OnUpdate: { parameters: [instance, 'number'], returnType: 'void' },
      DisableHits: inst,
      KeepTargetFn: { parameters: [instance], returnType: 'boolean' },
      SetupCaster: { parameters: [instance, entity], returnType: 'void' },
    },
  });
}

export default { prefab: 'bishop_charge2_fx', profile, config, signatures };
