import { isDeepStrictEqual } from 'node:util';

import { args, ops } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const profile = {
  file: 'prefabs/axe_pickaxe.lua',
  scenes: standardScenes('multitool_axe_pickaxe', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/axe_pickaxe.lua'],
    animations: { multitool_axe_pickaxe: ['multitool_axe_pickaxe.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      equip: {},
      tuning: ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
    },
    {
      name: 'master-skinned-floating',
      master: true,
      seed: 42,
      equip: { skin: 'multitool_axe_pickaxe_pickaxeaxe' },
      floating: true,
    },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
  ],
};

function config(snapshot) {
  const [, master, skinned] = snapshot.recordings;
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt(snapshot);
  const skins = Object.fromEntries(
    master.skins.map(({ name, spawned, operations }) => {
      const [skin, image] = operations;
      if (
        spawned.length ||
        operations.length !== 2 ||
        skin?.name !== 'SetSkin' ||
        skin.args[1] !== art.build ||
        image?.name !== 'ChangeImageName' ||
        image.args[0] !== name
      ) {
        throw new Error(`Unexpected ${name} skin declarations`);
      }
      return [name, `dynamic/${skin.args[0]}.zip`];
    }),
  );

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
  const [onFinished] = args(master, 'components.finiteuses', 'SetOnFinished');
  if (initialUses !== uses || onFinished?.name !== 'inst.Remove') {
    throw new Error('Expected the multitool to start full and remove itself on depletion');
  }
  const efficiency = actionAmounts('tool', 'SetAction');
  const consumption = actionAmounts('finiteuses', 'SetConsumption');
  if (
    !isDeepStrictEqual(Object.keys(efficiency), ['CHOP', 'MINE']) ||
    !isDeepStrictEqual(Object.keys(efficiency), Object.keys(consumption))
  ) {
    throw new Error('Expected chopping and mining effectiveness and consumption');
  }
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    idle: clip,
    floating: floatingConfig(skinned, art.floater),
    skins,
    equip,
    damage: args(master, 'components.weapon', 'SetDamage')[0],
    uses,
    efficiency,
    consumption,
    tough: args(master, 'components.tool', 'EnableToughWork')[0],
    shadowLevel: args(master, 'components.shadowlevel', 'SetDefaultLevel')[0],
    haunt: launchHaunt(master),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: { fn: { parameters: [], returnType: 'ItemEntity' }, onequip: equip, onunequip: equip },
  });
}

export default {
  prefab: 'multitool_axe_pickaxe',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: { skinArchives: config.skins, maxUses: config.uses, useStep: 1, ground: heldItemGround(config) },
  }),
};
