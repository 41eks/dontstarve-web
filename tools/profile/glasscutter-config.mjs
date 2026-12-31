import { args, firstArgs, ops } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const profile = {
  file: 'prefabs/glasscutter.lua',
  scenes: standardScenes('glasscutter', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/glasscutter.lua'],
    animations: { glasscutter: ['glasscutter.zip'] },
  }),
  requires: ['componentutil'],
  stubs: {
    'components/raindome': 'return true',
    'components/temperatureoverrider': 'return true',
    worldtiledefs: 'STRINGS = { UI = { OPTIONS = {} } }; return {}',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      equip: {},
      tuning: ['GLASSCUTTER', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
      constants: ['PURE_SHADOW_TARGET_TAGS'],
      attacks: [{ valid: true, tag: 'shadow' }, { valid: true }, { valid: false, tag: 'shadow' }, {}],
    },
    { name: 'master-skinned', master: true, seed: 42, equip: { skin: 'glasscutter_terraprisma' }, floating: true },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['CombatActor', '../../../componets/src/combat'],
    ['CombatInst', '../../../componets/src/combat'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
  ],
};

function config(snapshot) {
  const [, master, skinned] = snapshot.recordings;
  const { clip, art, archive, swapBuild, equip, equipSound, clips } = heldItemArt(snapshot);
  const skinEquipSounds = {};
  const skins = Object.fromEntries(
    master.skins.map(({ name, spawned, operations }) => {
      const skin = operations.find(op => op.target === 'AnimState' && op.name === 'SetSkin');
      const image = operations.find(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName');
      if (spawned.length || skin?.args[1] !== art.build || image?.args[0] !== name) {
        throw new Error(`Unexpected ${name} skin declarations`);
      }
      const sound = operations.find(op => op.target === 'inst' && op.name === 'skin_equip_sound')?.args[0];
      if (typeof sound === 'string') {
        skinEquipSounds[name] = sound;
      }
      return [name, `dynamic/${skin.args[0]}.zip`];
    }),
  );
  const [damage] = args(master, 'components.weapon', 'SetDamage');
  const [bonusTag, , bonus] = args(master, 'components.damagetypebonus', 'AddBonus');
  const [uses] = args(master, 'components.finiteuses', 'SetMaxUses');
  const [initialUses] = args(master, 'components.finiteuses', 'SetUses');
  const [shadowWear, normalWear, invalidWear, absentWear] = firstArgs(
    ops(master, 'components.weapon', 'attackwear', { kind: 'write' }),
  );
  if (
    initialUses !== uses ||
    shadowWear !== master.tuning.GLASSCUTTER.SHADOW_WEAR ||
    normalWear !== invalidWear ||
    normalWear !== absentWear
  ) {
    throw new Error('Unexpected glasscutter durability declarations');
  }
  if (equipSound !== skinEquipSounds[skinned.scenario.equip.skin]) {
    throw new Error('The applied skin and recorded equip sound differ');
  }
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    floating: floatingConfig(skinned, art.floater),
    idle: clip,
    skins,
    skinEquipSounds,
    equip,
    weapon: {
      damage,
      bonusTag,
      bonus,
      uses,
      shadowWear,
      normalWear,
      shadowTags: master.constants.PURE_SHADOW_TARGET_TAGS,
    },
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
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
      onattack: { parameters: ['ItemEntity', 'CombatActor', 'CombatInst | undefined'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'glasscutter',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    glasscutter: {
      skinArchives: config.skins,
      maxUses: config.weapon.uses,
      useStep: config.weapon.shadowWear,
      ground: heldItemGround(config),
    },
  }),
};
