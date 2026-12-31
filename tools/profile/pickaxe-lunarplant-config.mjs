import { isDeepStrictEqual } from 'node:util';

import { args, firstArgs, ops } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const tuning = [
  'PICKAXE_LUNARPLANT_USES',
  'PICKAXE_LUNARPLANT_EFFICIENCY',
  'PICKAXE_LUNARPLANT_DAMAGE',
  'PICKAXE_LUNARPLANT_PLANAR_DAMAGE',
  'WEAPONS_LUNARPLANT_SETBONUS_DAMAGE_MULT',
  'WEAPONS_LUNARPLANT_SETBONUS_PLANAR_DAMAGE',
  'WEAPONS_LUNARPLANT_VS_SHADOW_BONUS',
  'HAMMER_USES',
  'PICKAXE_USES',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

// The owner's head slot while the pickaxe is held: the set-bonus hat comes off and back on, another hat replaces
// it, it comes back, and a non-head unequip leaves the bonus alone; the real onunequip then drops the bonus.
const hat = { prefab: 'lunarplanthat' };
const ownerEvents = [
  ['unequip', { eslot: 'head' }],
  ['equip', { item: hat, eslot: 'head' }],
  ['equip', { item: { prefab: 'footballhat' }, eslot: 'head' }],
  ['equip', { item: hat, eslot: 'head' }],
  ['unequip', { eslot: 'body' }],
];

const profile = {
  file: 'prefabs/pickaxe_lunarplant.lua',
  scenes: standardScenes('pickaxe_lunarplant', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/pickaxe_lunarplant.lua'],
    animations: { pickaxe_lunarplant: ['pickaxe_lunarplant.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      equip: { hat: hat.prefab, ownerEvents },
      tuning,
      constants: ['FORGEMATERIALS'],
    },
    {
      // finiteuses' onfinished (MakeForgeRepairable's _onbroken, unequipped) breaks it; forgerepairable's
      // onrepaired restores it.
      name: 'master-broken',
      master: true,
      seed: 42,
      queries: { equippable: { IsEquipped: false } },
      steps: [{ run: ['finiteuses', 'SetOnFinished', 'self'] }, { run: ['forgerepairable', 'SetOnRepaired', 'self'] }],
    },
    { name: 'master-floating', master: true, seed: 42, floating: true },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
  ],
};

/** One SetIsBroken: the floater settings and the bank swap it declares. */
function floatState(recording, from) {
  const at = name => ops(recording, 'components.floater', name).slice(from);
  const [[size], [verticalOffset], [scale], [bankSwap, floatIndex, swap]] = [
    'SetSize',
    'SetVerticalOffset',
    'SetScale',
    'SetBankSwapOnFloat',
  ].map(name => at(name)[0].args);
  if (!bankSwap) {
    throw new Error('Expected a floating bank swap');
  }
  return {
    size,
    verticalOffset,
    scale,
    bankSwap: {
      floatIndex,
      build: swap.sym_build,
      symbol: swap.sym_name ?? swap.sym_build,
      ...(swap.bank === undefined ? {} : { bank: swap.bank, anim: swap.anim }),
    },
  };
}

function config(snapshot) {
  const [client, master, broken, floating] = snapshot.recordings;
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt({
    ...snapshot,
    recordings: [client, master],
  });
  if (master.skins.length) {
    throw new Error('pickaxe_lunarplant has no skins in skinprefabs.lua');
  }
  const t = master.tuning;
  const actionAmounts = (component, name) =>
    Object.fromEntries(
      ops(master, 'components.' + component, name).map(({ args: [action, amount] }) => {
        if (!action?.name?.startsWith('ACTIONS.') || !Number.isFinite(amount)) {
          throw new Error(`Unexpected ${component}.${name} arguments`);
        }
        return [action.name.slice('ACTIONS.'.length), amount];
      }),
    );
  const [uses] = args(master, 'components.finiteuses', 'SetMaxUses');
  const [initialUses] = args(master, 'components.finiteuses', 'SetUses');
  const efficiency = actionAmounts('tool', 'SetAction');
  const consumption = actionAmounts('finiteuses', 'SetConsumption');
  if (
    initialUses !== uses ||
    uses !== t.PICKAXE_LUNARPLANT_USES ||
    !isDeepStrictEqual(Object.keys(efficiency), ['HAMMER', 'MINE']) ||
    !isDeepStrictEqual(Object.keys(consumption), ['HAMMER', 'MINE']) ||
    consumption.MINE !== t.HAMMER_USES / t.PICKAXE_USES
  ) {
    throw new Error('Unexpected pickaxe_lunarplant tool and durability declarations');
  }

  // The uses move in whole multiples of 1 / n for the smallest n that makes every consumption whole: the step a save
  // records them in (HAMMER_USES / PICKAXE_USES = 25 / 11 per mine).
  const whole = value => Math.abs(value - Math.round(value)) < 1e-9;
  const steps = Array.from({ length: 1000 }, (_, i) => i + 1).find(n =>
    [...Object.values(consumption), 1].every(amount => whole(amount * n)),
  );
  if (steps === undefined) {
    throw new Error('No whole use step for the pickaxe_lunarplant consumption');
  }

  // SetBuffEnabled: equipping with the hat on multiplies the weapon damage and adds the planar set bonus.
  const damages = firstArgs(ops(master, 'components.weapon', 'SetDamage'));
  const [baseDamage] = damages;
  const bonuses = ops(master, 'components.planardamage', 'AddBonus').map(op => op.args);
  const removals = ops(master, 'components.planardamage', 'RemoveBonus').map(op => op.args);
  const [[, planarBonus, bonusKey]] = bonuses;
  const boosted = baseDamage * t.WEAPONS_LUNARPLANT_SETBONUS_DAMAGE_MULT;
  if (
    baseDamage !== t.PICKAXE_LUNARPLANT_DAMAGE ||
    // fn, the hat on equip, its removal, the hat back, another hat, the hat again, and onunequip.
    !isDeepStrictEqual(damages, [baseDamage, boosted, baseDamage, boosted, baseDamage, boosted, baseDamage]) ||
    bonuses.length !== 3 ||
    removals.length !== 3 ||
    planarBonus !== t.WEAPONS_LUNARPLANT_SETBONUS_PLANAR_DAMAGE ||
    removals.some(([, key]) => key !== bonusKey)
  ) {
    throw new Error('Unexpected pickaxe_lunarplant set bonus');
  }
  const [bonusTag, , typeBonus] = args(master, 'components.damagetypebonus', 'AddBonus');
  const [repairMaterial] = args(master, 'components.forgerepairable', 'SetRepairMaterial');
  if (repairMaterial !== master.constants.FORGEMATERIALS.LUNARPLANT) {
    throw new Error('Expected the lunarplant forge repair material');
  }

  // OnBroken, then OnRepaired.
  const brokenFloat = floatState(broken, 1);
  const [brokenClip] = ops(broken, 'AnimState', 'PlayAnimation')[1].args;
  const [repairedClip] = ops(broken, 'AnimState', 'PlayAnimation')[2].args;
  const removed = firstArgs(ops(broken, 'inst', 'RemoveComponent'));
  const nameoverrides = firstArgs(ops(broken, 'components.inspectable', 'nameoverride', { kind: 'write' }));
  const brokenTag = firstArgs(ops(broken, 'inst', 'AddTag')).at(-1);
  if (
    repairedClip !== clip ||
    !isDeepStrictEqual(removed, ['equippable', 'tool', 'weapon']) ||
    !isDeepStrictEqual(floatState(broken, 2), art.floater) ||
    firstArgs(ops(broken, 'inst', 'RemoveTag')).at(-1) !== brokenTag ||
    nameoverrides.length !== 2 ||
    nameoverrides[1].kind !== 'nil'
  ) {
    throw new Error('Unexpected pickaxe_lunarplant broken and repaired declarations');
  }

  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    idle: clip,
    floating: floatingConfig(floating, art.floater),
    skins: {},
    equip,
    uses,
    useStep: 1 / steps,
    efficiency,
    consumption,
    tough: args(master, 'components.tool', 'EnableToughWork')[0],
    weapon: {
      damage: baseDamage,
      planarDamage: args(master, 'components.planardamage', 'SetBaseDamage')[0],
      bonusTag,
      bonus: typeBonus,
    },
    setBonus: {
      hat: hat.prefab,
      damageMult: t.WEAPONS_LUNARPLANT_SETBONUS_DAMAGE_MULT,
      planarBonus,
      key: bonusKey,
    },
    broken: {
      clip: brokenClip,
      tag: brokenTag,
      nameoverride: nameoverrides[0],
      floater: brokenFloat,
      removedComponents: removed,
    },
    repairMaterial,
    haunt: launchHaunt(master),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  const item = { parameters: ['ItemEntity'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
      SetBuffEnabled: { parameters: ['ItemEntity', 'boolean'], returnType: 'void' },
      SetBuffOwner: { parameters: ['ItemEntity', 'EquipmentArtOwner | undefined'], returnType: 'void' },
      SetupComponents: item,
      DisableComponents: item,
      OnIsBrokenDirty: item,
      SetIsBroken: { parameters: ['ItemEntity', 'boolean'], returnType: 'void' },
      OnBroken: item,
      OnRepaired: item,
    },
  });
}

export default {
  prefab: 'pickaxe_lunarplant',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: {
      skinArchives: config.skins,
      maxUses: config.uses,
      useStep: config.useStep,
      // MakeForgeRepairable's _onbroken replaces finiteuses' removal: a broken pickaxe keeps its zero uses.
      keepsDepleted: true,
      ground: heldItemGround(config),
    },
  }),
};
