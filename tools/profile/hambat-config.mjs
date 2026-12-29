import { isDeepStrictEqual } from 'node:util';

import { args, firstArgs, ops, persistRegistrations, prefabContract, written } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/** What the bat turns into when it has perished (perishable.lua Perish). */
const SPOILED = 'spoiled_food';
/** The freshness at each recorded hit: full, the last fresh, stale, the first spoiled and none left. */
const FRESHNESS = [1, 0.5, 0.4, 0.2, 0];
/** The freshness a bat has when it is unequipped, and when it is saved. */
const UNEQUIPPED = 0.2;
const SAVED = 0.4;
/** PERISH_MED: ten days. The config checks it against the tuning. */
const PERISH_TIME = 4800;
/** The inventory slot the wearer's inventory answers for the bat. */
const SLOT = 3;

const setPercent = percent => ({ component: ['perishable', 'SetPercent', percent] });
const haunt = { run: ['hauntable', 'SetOnHauntFn', 'self', 'entity:playerghost'] };
const perish = { component: ['perishable', 'Perish'] };
/** weapon.lua OnAttack calls onattack(inst, attacker, target). */
const hit = { registeredCallback: 'SetOnAttack', args: ['doer', 'target:4,0,-3'] };

/** A MasterSim scenario in which perishable.lua itself runs, so that GetPercent answers UpdateDamage. */
const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  sourceComponents: ['perishable'],
  taskHandles: true,
  componentMethods: { forcecompostable: [], inventoryitem: ['SetLanded'] },
  ...options,
});

/**
 * prefabs/hambat.lua: a held weapon without a stategraph, brain or child entity. Its damage follows its freshness, but
 * only when UpdateDamage runs: on equip, unequip, a hit and OnLoad.
 */
const profile = {
  file: 'prefabs/hambat.lua',
  // perishable.lua declares its property setters with class.lua's Class.
  requires: ['class', 'mathutil'],
  stubs: {
    // constants.lua keys VIRTUALROOMSETHASHTONAME by the engine's string hash; any distinct key does. physics.lua's
    // Launch throws the haunted item; only that it was thrown, and how fast, is of interest here.
    'hambat/engine': `hash = function(name) return name end
      Launch = function(_, launcher, speed) launcher:PushEvent("launched", { speed = speed }) end`,
    // floater.lua takes its ripples from util/pool.lua's EntityPool, whose Get makes one while the pool is empty.
    'util/pool': 'EntityPool = function(create) return { Get = function() return create() end } end return true',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', {
      skins: true,
      equip: {},
      tuning: [
        'HAMBAT_DAMAGE',
        'HAMBAT_MIN_DAMAGE_MODIFIER',
        'PERISH_MED',
        'PERISH_FRESH',
        'PERISH_STALE',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_TINY',
      ],
      // standardcomponents.lua OnHauntLaunch, in the air and then landed.
      steps: [haunt, { set: ['inventoryitem', 'is_landed', true] }, haunt],
    }),
    master('master-skinned', { equip: { skin: 'hambat_spiralcut' }, floating: true }),
    // The unskinned item on water: OverrideSymbol instead of OverrideItemSkinSymbol.
    master('master-floating', { floating: true }),
    // Each freshness, then the hit that reads it.
    master('attacks', { steps: FRESHNESS.flatMap(percent => [setPercent(percent), hit]) }),
    // The bat spoils in the hand: only the unequip reads what is left.
    master('equip-spoiling', { equip: { deferUnequip: true }, steps: [setPercent(UNEQUIPPED)] }),
    // entityscript.lua SetPersistData: each component's OnLoad, then the prefab's.
    master('save-load', {
      steps: [
        setPercent(SAVED),
        { component: ['perishable', 'OnSave'], capture: true },
        setPercent(1),
        { component: ['perishable', 'OnLoad', { time: SAVED * PERISH_TIME }] },
        { call: ['OnLoad', {}] },
      ],
    }),
    master('perish', { spawnStubs: [SPOILED], steps: [perish] }),
    // Perish gives the replacement to whoever holds the bat.
    master('perish-held', {
      spawnStubs: [SPOILED],
      steps: [
        {
          fixture: `local inst, argument = ...
            local owner = argument('entity:player')
            owner.components.inventory = {
              GetItemSlot = function() return ${SLOT} end,
              GiveItem = function(_, item, slot) owner:PushEvent('given', { item = item, slot = slot }) end,
            }
            inst.components.inventoryitem.owner = owner`,
        },
        perish,
      ],
    }),
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

const damages = recording => firstArgs(ops(recording, 'components.weapon', 'SetDamage'));
/** What Perish spawned, and the operations on any entity after it. */
const replaced = recording => {
  const start = recording.operations.findIndex(({ target, name }) => target === 'global' && name === 'SpawnPrefab');
  const [spawn, ...after] = recording.operations.slice(start);
  return {
    prefab: spawn.args[0],
    entity: spawn.args[1].entity,
    after: after.map(({ target, name }) => `${target}.${name}`),
  };
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { master: base, 'master-skinned': skinned, 'master-floating': floated, attacks } = recordings;
  const { tuning } = base;
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt(snapshot);
  const floating = floatingConfig(skinned, art.floater);
  const max = tuning.HAMBAT_DAMAGE;
  const min = max * tuning.HAMBAT_MIN_DAMAGE_MODIFIER;
  /** UpdateDamage: HAMBAT_DAMAGE * percent, remapped from 0..max to min..max. */
  const damageAt = percent => min + (max - min) * percent;
  /** The first damage is the constructor's; each later one is one UpdateDamage, so nothing else sets it. */
  const updates = (recording, percents) => {
    const values = damages(recording);
    const expected = [max, ...percents.map(damageAt)];
    return values.length === expected.length && values.every((value, i) => Math.abs(value - expected[i]) < 1e-9);
  };
  const saved = args(recordings['save-load'], 'components.perishable', 'OnSave', { kind: 'return' })[0];
  const ground = replaced(recordings.perish);
  const held = replaced(recordings['perish-held']);
  const [, given] = ops(recordings['perish-held'], 'inst', 'PushEvent', { entity: null }).at(-1).args;
  const launches = ops(base, 'inst', 'PushEvent', { entity: null }).filter(op => op.args[0] === 'launched');
  assertChecks('hambat', {
    'the damage follows the freshness on equip, unequip, a hit and a load, and at no other time': [
      updates(base, [1, 1]),
      updates(attacks, FRESHNESS),
      updates(recordings['equip-spoiling'], [1, UNEQUIPPED]),
      updates(recordings['save-load'], [SAVED]),
      updates(floated, []),
    ],
    'it perishes in PERISH_MED and saves only the time left': [
      tuning.PERISH_MED === PERISH_TIME,
      isDeepStrictEqual(saved, { time: SAVED * PERISH_TIME }),
      ops(base, 'inst', 'OnSave', { kind: null }).length === 0,
    ],
    'it perishes into its replacement, on the ground or in the slot it had': [
      ground.prefab === SPOILED,
      isDeepStrictEqual(ground.after, ['Transform.SetPosition', 'inst.Remove']),
      held.prefab === SPOILED,
      isDeepStrictEqual(held.after, ['Transform.SetPosition', 'inst.Remove', 'inst.PushEvent']),
      given.item.entity === held.entity && given.slot === SLOT,
    ],
    'a haunt always launches it, and lifts it off the ground': [
      launches.length === 2 && launches.every(op => op.args[1].speed === tuning.LAUNCH_SPEED_SMALL),
      ops(base, 'components.hauntable', 'hauntvalue', { kind: 'write' }).every(op => op.args[0] === tuning.HAUNT_TINY),
      ops(base, 'components.hauntable', 'cooldown', { kind: 'write' }).length === 0,
      isDeepStrictEqual(args(base, 'components.inventoryitem', 'SetLanded'), [false, true]),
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
    /** UpdateDamage: minDamage + (damage - minDamage) * perishable:GetPercent(). */
    weapon: { damage: max, minDamage: min },
    perishable: {
      time: tuning.PERISH_MED,
      fresh: tuning.PERISH_FRESH,
      stale: tuning.PERISH_STALE,
      replacement: ground.prefab,
    },
    forcecompostable: { green: written(base, 'components.forcecompostable', 'green') },
    haunt: { speed: tuning.LAUNCH_SPEED_SMALL, value: tuning.HAUNT_TINY },
    components: firstArgs(ops(base, 'inst', 'AddComponent')),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: persistRegistrations('ItemEntity', ['OnLoad']),
    staticContracts: prefabContract('ItemEntity'),
    typeImports: profile.typeImports,
    localContracts: {
      // weapon.lua also hands its onattack the attacker and the target, which UpdateDamage does not take.
      UpdateDamage: { parameters: ['ItemEntity'], returnType: 'void' },
      fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
    },
  });
}

export default {
  prefab: 'hambat',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({ [config.prefab]: { skinArchives: config.skins, ground: heldItemGround(config) } }),
};
