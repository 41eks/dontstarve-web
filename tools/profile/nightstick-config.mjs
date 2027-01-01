import { isDeepStrictEqual } from 'node:util';

import { args, firstArgs, ops, written } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { nightstickScenes } from './nightstick-scenes.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const LIGHT = 'nightstickfire';

const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  componentMethods: {
    equippable: ['SetOnPocket', 'SetOnEquipToModel'],
    weapon: ['SetElectric'],
    fueled: ['SetSectionCallback', 'InitializeFuelLevel', 'SetDepletedFn', 'SetFirstPeriod'],
    batteryuser: ['SetChargeMultFn', 'SetOnBatteryUsedFn', 'SetAllowPartialCharge'],
  },
  spawnStubs: [LIGHT],
  ...options,
});

/**
 * prefabs/nightstick.lua: a held weapon that lights its wearer while its fuel lasts, and draws it from a battery. Its
 * hits, its charging and its running out are in the scenes, where the original components call the callbacks.
 */
const profile = {
  file: 'prefabs/nightstick.lua',
  scenes: nightstickScenes,
  requires: ['class', 'mathutil', 'strings', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', {
      skins: true,
      equip: {},
      tuning: [
        'NIGHTSTICK_DAMAGE',
        'NIGHTSTICK_FUEL',
        'TURNON_FUELED_CONSUMPTION',
        'TURNON_FULL_FUELED_CONSUMPTION',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_TINY',
      ],
    }),
    master('master-skinned', { equip: { skin: 'nightstick_swamp' }, floating: true }),
    master('master-floating', { floating: true }),
    // Put on a mannequin by a wearer whose light it has.
    master('master-mannequin', {
      equip: { deferUnequip: true },
      steps: [{ registeredCallback: 'SetOnEquipToModel', args: ['doer'] }],
    }),
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['NightstickEntity', '../nightstick'],
    ['NightstickFireInstance', '../nightstickfire'],
    ['CombatActor', '../../../componets/src/combat'],
    ['CombatInst', '../../../componets/src/combat'],
    ['ChargeFromResult', '../../../componets/src/batteryuser'],
    ['ChargeTarget', '../../../componets/src/batteryuser'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const {
    master: base,
    'master-skinned': skinned,
    'master-floating': floated,
    'master-mannequin': mannequin,
  } = recordings;
  const { tuning } = base;
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt(snapshot);
  const floating = floatingConfig(skinned, art.floater);
  const [damage] = args(base, 'components.weapon', 'SetDamage');
  const lights = recording =>
    recording.operations.filter(op => op.name === 'SpawnPrefab' && op.args[0] === LIGHT).length;
  const sounds = (recording, name) =>
    recording.operations.filter(op => op.target === 'SoundEmitter' && op.name === name).map(op => op.args);
  const [[sound, loopName]] = sounds(base, 'PlaySound');
  const extinguished = recording => ops(recording, 'components.burnable', 'Extinguish').length;
  const fueled = name => args(base, 'components.fueled', name);
  const [fuel] = fueled('InitializeFuelLevel');
  const [firstPeriod, firstPeriodFull] = fueled('SetFirstPeriod');
  assertChecks('nightstick', {
    'tuned weapon and fuel': [
      damage === tuning.NIGHTSTICK_DAMAGE,
      fuel === tuning.NIGHTSTICK_FUEL,
      firstPeriod === tuning.TURNON_FUELED_CONSUMPTION,
      firstPeriodFull === tuning.TURNON_FULL_FUELED_CONSUMPTION,
      fueled('SetDepletedFn')[0].name === 'inst.Remove',
    ],
    'its hits are electric, at the usual multipliers': [
      ops(base, 'components.weapon', 'SetElectric').length === 1,
      args(base, 'components.weapon', 'SetElectric').length === 0,
    ],
    'a battery with too little charges it in part': [
      args(base, 'components.batteryuser', 'SetAllowPartialCharge')[0] === true,
    ],
    'it lights once a time it is equipped, with its loop': [
      lights(base) === 1,
      isDeepStrictEqual(sounds(skinned, 'PlaySound'), [[sound, loopName]]),
      sounds(base, 'KillSound').every(([name]) => name === loopName),
    ],
    'a mannequin puts it out': [extinguished(mannequin) > extinguished(floated)],
    'nothing else lights it and it has no flames of its own': [
      written(base, 'components.burnable', 'canlight') === false,
    ],
    'its skins replace the ground build and the icon': base.skins.map(
      ({ name, spawned, operations }) =>
        spawned.length === 0 &&
        operations.map(op => `${op.name} ${op.args}`).join('; ') ===
          `SetSkin ${name},${art.build}; ChangeImageName ${name}`,
    ),
    'the unskinned float draws the same art': [isDeepStrictEqual(floating, floatingConfig(floated, art.floater))],
  });
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    floating,
    idle: clip,
    skins: Object.fromEntries(base.skins.map(({ name }) => [name, `dynamic/${name}.zip`])),
    equip,
    sound: { event: sound, name: loopName },
    light: LIGHT,
    damage,
    fueled: {
      maxFuel: fuel,
      firstPeriod,
      firstPeriodFull,
    },
    haunt: launchHaunt(base),
    components: firstArgs(ops(base, 'inst', 'AddComponent')),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  const own = (...parameters) => ({ parameters: ['NightstickEntity', ...parameters], returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'NightstickEntity' },
      onpocket: own(),
      onremovefire: { parameters: ['NightstickFireInstance'], returnType: 'void' },
      onequip: equip,
      onunequip: equip,
      onequiptomodel: own('EquipmentArtOwner', 'boolean | undefined'),
      OnRemoveEntity: own(),
      onfuelchange: { parameters: ['number', 'number', 'NightstickEntity'], returnType: 'void' },
      onattack: own('CombatActor', 'CombatInst'),
      CalcBatteryChargeMult: { parameters: ['NightstickEntity', 'ChargeTarget'], returnType: 'number' },
      OnBatteryUsed: {
        parameters: ['NightstickEntity', 'ChargeTarget', 'number | undefined'],
        returnType: 'ChargeFromResult',
      },
    },
  });
}

export default {
  prefab: 'nightstick',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: { skinArchives: config.skins, maxFuel: config.fueled.maxFuel, ground: heldItemGround(config) },
  }),
};
