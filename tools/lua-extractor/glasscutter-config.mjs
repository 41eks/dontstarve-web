import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { args, floatingConfig, presentation, recorded } from './floating-item-config.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

export const glasscutterProfile = {
  file: 'prefabs/glasscutter.lua',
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

export function glasscutterConfig(snapshot) {
  const [client, master, skinned] = snapshot.recordings;
  const { clip, ...art } = presentation(master);
  if (JSON.stringify(presentation(client)) !== JSON.stringify(presentation(master))) {
    throw new Error('The client and MasterSim glasscutter presentations differ');
  }
  const archives = client.assets.filter(asset => asset.type === 'ANIM').map(asset => asset.path.slice(5));
  const [archive, swapArchive] = archives;
  const ownerOps = (recording, target, method) =>
    recording.operations.filter(op => op.entity !== recording.entity && op.target === target && op.name === method);
  const [[symbol, swapBuild, sourceSymbol]] = ownerOps(master, 'AnimState', 'OverrideSymbol').map(op => op.args);
  const [[skinSymbol, , skinSource, , fallbackBuild]] = ownerOps(skinned, 'AnimState', 'OverrideItemSkinSymbol').map(
    op => op.args,
  );
  if (
    symbol !== skinSymbol ||
    sourceSymbol !== skinSource ||
    swapBuild !== fallbackBuild ||
    archives.length !== 2 ||
    archive !== art.build + '.zip' ||
    swapArchive !== swapBuild + '.zip'
  ) {
    throw new Error('Unexpected glasscutter held art declaration');
  }
  const [showOnEquip, showOnUnequip] = ownerOps(master, 'AnimState', 'Show').map(op => op.args[0]);
  const [hideOnEquip, hideOnUnequip] = ownerOps(master, 'AnimState', 'Hide').map(op => op.args[0]);
  const [equipEvent, unequipEvent] = ownerOps(skinned, 'inst', 'PushEvent').map(op => op.args[0]);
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
  const [shadowWear, normalWear, invalidWear, absentWear] = recorded(
    master,
    'components.weapon',
    'attackwear',
    'write',
  ).map(op => op.args[0]);
  if (
    initialUses !== uses ||
    shadowWear !== master.tuning.GLASSCUTTER.SHADOW_WEAR ||
    normalWear !== invalidWear ||
    normalWear !== absentWear
  ) {
    throw new Error('Unexpected glasscutter durability declarations');
  }
  const [equipSound] = ownerOps(skinned, 'SoundEmitter', 'PlaySound').map(op => op.args[0]);
  if (equipSound !== skinEquipSounds[skinned.scenario.equip.skin]) {
    throw new Error('The applied skin and recorded equip sound differ');
  }
  const clips = clipCatalog({
    plays: snapshot.clipPlays,
    bankClips: readBankClips(new URL(`../../public/dst/data/anim/${archive}`, import.meta.url), art.bank),
    facings: art.facings,
  });
  if (!Object.hasOwn(clips.clips, clip) || Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('The glasscutter plays an unresolved clip');
  }
  return {
    prefab: snapshot.prefab,
    archive,
    swapArchive,
    ...art,
    floating: floatingConfig(skinned, art.floater),
    idle: clip,
    skins,
    skinEquipSounds,
    equip: { symbol, sourceSymbol, showOnEquip, showOnUnequip, hideOnEquip, hideOnUnequip, equipEvent, unequipEvent },
    weapon: {
      damage,
      bonusTag,
      bonus,
      uses,
      shadowWear,
      normalWear,
      shadowTags: master.constants.PURE_SHADOW_TARGET_TAGS,
    },
    haunt: {
      cooldown: args(master, 'components.hauntable', 'cooldown', 'write')[0],
      chance: master.tuning.HAUNT_CHANCE_ALWAYS,
      speed: master.tuning.LAUNCH_SPEED_SMALL,
      value: master.tuning.HAUNT_TINY,
    },
    ...clips,
  };
}

export function glasscutterSignatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: glasscutterProfile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
      onattack: { parameters: ['ItemEntity', 'CombatActor', 'CombatInst | undefined'], returnType: 'void' },
    },
  });
}
