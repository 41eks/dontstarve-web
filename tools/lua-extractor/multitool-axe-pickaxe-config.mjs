import { isDeepStrictEqual } from 'node:util';
import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { args, floatingConfig, presentation, recorded } from './floating-item-config.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

export const multitoolAxePickaxeProfile = {
  file: 'prefabs/axe_pickaxe.lua',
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

export function multitoolAxePickaxeConfig(snapshot) {
  const [client, master, skinned] = snapshot.recordings;
  const { clip, ...art } = presentation(master);
  if (!isDeepStrictEqual(presentation(client), presentation(master))) {
    throw new Error('Client and MasterSim should declare the same multitool ground art');
  }
  const archives = master.assets.filter(asset => asset.type === 'ANIM').map(asset => asset.path.slice('anim/'.length));
  const [archive, swapArchive] = archives;
  const ownerOps = (recording, target, name) =>
    recording.operations.filter(op => op.entity !== recording.entity && op.target === target && op.name === name);
  const [
    {
      args: [symbol, swapBuild, sourceSymbol],
    },
  ] = ownerOps(master, 'AnimState', 'OverrideSymbol');
  const [
    {
      args: [skinSymbol, , skinSource, , fallbackBuild],
    },
  ] = ownerOps(skinned, 'AnimState', 'OverrideItemSkinSymbol');
  if (
    archives.length !== 2 ||
    archive !== art.build + '.zip' ||
    swapArchive !== swapBuild + '.zip' ||
    symbol !== skinSymbol ||
    sourceSymbol !== skinSource ||
    swapBuild !== fallbackBuild
  ) {
    throw new Error('Unexpected multitool swap asset declaration');
  }
  const [showOnEquip, showOnUnequip] = ownerOps(master, 'AnimState', 'Show').map(op => op.args[0]);
  const [hideOnEquip, hideOnUnequip] = ownerOps(master, 'AnimState', 'Hide').map(op => op.args[0]);
  const [equipEvent, unequipEvent] = ownerOps(skinned, 'inst', 'PushEvent').map(op => op.args[0]);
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
      recorded(master, 'components.' + component, name).map(({ args: [action, amount] }) => {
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

  const clips = clipCatalog({
    plays: snapshot.clipPlays,
    bankClips: readBankClips(new URL(`../../public/dst/data/anim/${archive}`, import.meta.url), art.bank),
    facings: art.facings,
  });
  if (!Object.hasOwn(clips.clips, clip) || Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('The multitool plays an unresolved clip');
  }
  return {
    prefab: snapshot.prefab,
    archive,
    swapArchive,
    ...art,
    idle: clip,
    floating: floatingConfig(skinned, art.floater),
    skins,
    equip: { symbol, sourceSymbol, showOnEquip, showOnUnequip, hideOnEquip, hideOnUnequip, equipEvent, unequipEvent },
    damage: args(master, 'components.weapon', 'SetDamage')[0],
    uses,
    efficiency,
    consumption,
    tough: args(master, 'components.tool', 'EnableToughWork')[0],
    shadowLevel: args(master, 'components.shadowlevel', 'SetDefaultLevel')[0],
    haunt: {
      cooldown: args(master, 'components.hauntable', 'cooldown', 'write')[0],
      chance: master.tuning.HAUNT_CHANCE_ALWAYS,
      speed: master.tuning.LAUNCH_SPEED_SMALL,
      value: master.tuning.HAUNT_TINY,
    },
    ...clips,
  };
}

export function multitoolAxePickaxeSignatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: multitoolAxePickaxeProfile.typeImports,
    localContracts: { fn: { parameters: [], returnType: 'ItemEntity' }, onequip: equip, onunequip: equip },
  });
}
