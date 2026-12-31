import {
  animAssets,
  archiveName,
  bankClips,
  clipSeconds,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { deerCircleScenes } from './deer-circle-scenes.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'DeerFxInstance';
const file = 'prefabs/deer_fx.lua';
const CIRCLES = ['deer_ice_circle', 'deer_fire_circle'];
const CHARGES = ['deer_ice_charge', 'deer_fire_charge'];
const EFFECTS = [...CIRCLES, 'deer_ice_fx', 'deer_ice_burst', 'deer_ice_flakes', 'deer_fire_burst', 'deer_fire_flakes'];

const seconds = prefab => clipSeconds(bankClips(`anim/${prefab}.zip`, prefab), prefab);
/** Killed by its spawner, which waits for its pst; a burst ends by itself after its only clip. */
const master = prefab => {
  const { pst, loop, idle } = seconds(prefab);
  const burst = prefab.endsWith('_burst');
  return {
    name: prefab,
    prefab,
    master: true,
    seed: 42,
    componentMethods: { propagator: ['StartSpreading', 'StopSpreading'] },
    animationLength: burst ? (loop ?? idle) : pst,
    ...(!burst && { steps: [{ call: ['KillFX'] }] }),
  };
};

/** SGdeer.lua ends a charge with its blast once the spell is cast, and with its pst when that is called off. */
const blast = prefab => ({
  ...master(prefab),
  name: `${prefab}-blast`,
  animationLength: seconds(prefab).blast,
  runTasks: [0],
  steps: [{ call: ['KillFX', 'blast'] }],
});

/**
 * deer_fx.lua registers nine effects on one MakeFX: the circles of Klaus's gemmed deer, what those spawn, and the charges
 * the deer hold while they cast. What the circles do to others is in the scenes.
 */
const profile = {
  file,
  requires: ['class', 'util', 'simutil'],
  scenes: deerCircleScenes,
  scenarios: [
    { name: 'client', prefab: 'deer_ice_circle', master: false, seed: 42 },
    ...[...EFFECTS, ...CHARGES].map(master),
    ...CHARGES.map(blast),
  ],
  typeImports: [
    [instance, '../deer_fx'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const effect = prefab => {
    const recording = recordings[prefab];
    const [archive] = animAssets(recording).map(archiveName);
    const read = (target, name) => ops(recording, target, name)[0]?.args;
    const [clip] = read('AnimState', 'PlayAnimation');
    const light = read('Light', 'SetColour');
    assertChecks(prefab, {
      'its bank and build are its name': [
        read('AnimState', 'SetBank')[0] === prefab,
        read('AnimState', 'SetBuild')[0] === prefab,
        archive === `${prefab}.zip`,
      ],
    });
    return {
      archive,
      clip,
      looping: ops(recording, 'AnimState', 'PushAnimation').length > 0,
      seconds: seconds(prefab),
      tags: tags(recording),
      lightOverride: read('AnimState', 'SetLightOverride')[0],
      bloom: ops(recording, 'AnimState', 'SetBloomEffectHandle').length > 0,
      ground: ops(recording, 'AnimState', 'SetOrientation').length > 0,
      sound: read('SoundEmitter', 'PlaySound')?.[0] ?? null,
      light: light
        ? {
            colour: light,
            ...Object.fromEntries(
              ['frames', 'intensity', 'radius', 'falloff', 'inspeed', 'outspeed'].map(name => [
                name,
                written(recording, 'inst', `_fade${name}`),
              ]),
            ),
          }
        : null,
    };
  };
  const effects = prefabs => Object.fromEntries(prefabs.map(prefab => [prefab, effect(prefab)]));
  return { prefab: snapshot.prefab, effects: effects(EFFECTS), charges: effects(CHARGES) };
}

function signatures(snapshot) {
  const contract = (parameters, returnType = 'void') => ({ parameters: [instance, ...parameters], returnType });
  const onEntity = contract([]);
  const update = contract(['number', 'number']);
  const kill = contract(['string | undefined']);
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      OnUpdateFade: onEntity,
      FadeOut: onEntity,
      OnFXKilled: onEntity,
      TriggerFX: onEntity,
      KillFX: kill,
      GetRandomAngle: contract([], 'number'),
      DoBurst: contract(['number', 'number', 'number', 'number']),
      OnUpdateIceCircle: update,
      OnInitIceCircle: onEntity,
      OnAnimOverIceCircle: onEntity,
      deer_ice_circle_common_postinit: onEntity,
      deer_ice_circle_master_postinit: onEntity,
      deer_ice_circle_onkillfx: kill,
      deer_ice_fx_onkillfx: kill,
      OnUpdateFireCircle: update,
      OnInitFireCircle: onEntity,
      deer_fire_circle_common_postinit: onEntity,
      deer_fire_circle_master_postinit: onEntity,
      OnKillFireCircle: onEntity,
      deer_fire_circle_onkillfx: kill,
      deer_charge_common_postinit: onEntity,
      deer_charge_master_postinit: contract(['boolean | undefined']),
      deer_charge_onkillfx: kill,
    },
  });
}

export default { prefab: 'deer_ice_circle', profile, config, signatures };
