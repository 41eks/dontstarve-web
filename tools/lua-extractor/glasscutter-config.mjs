import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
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

function recorded(recording, target, method, kind = 'call', entity = recording.entity) {
  return recording.operations.filter(
    op => op.entity === entity && op.target === target && op.name === method && op.kind === kind,
  );
}

function args(recording, target, method, kind) {
  const calls = recorded(recording, target, method, kind);
  if (calls.length !== 1) {
    throw new Error(`Expected one ${target}.${method} in ${recording.scenario.name}, got ${calls.length}`);
  }
  return calls[0].args;
}

function facings(recording, entity = recording.entity) {
  const modes = { SetNoFaced: 1, SetFourFaced: 4, SetEightFaced: 8 };
  const change = recording.operations.findLast(
    op => op.entity === entity && op.target === 'Transform' && Object.hasOwn(modes, op.name),
  );
  return change ? modes[change.name] : 1;
}

function presentation(recording) {
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  const [size] = args(recording, 'components.floater', 'SetSize');
  const [verticalOffset] = args(recording, 'components.floater', 'SetVerticalOffset');
  const [scale] = args(recording, 'components.floater', 'SetScale');
  const [bankSwap, floatIndex, swap] = args(recording, 'components.floater', 'SetBankSwapOnFloat');
  if (!bankSwap || !swap.sym_build) {
    throw new Error('Expected the glasscutter floating bank swap');
  }
  return {
    bank,
    build,
    facings: facings(recording),
    clip,
    loop: loop ?? false,
    tags: recorded(recording, 'inst', 'AddTag').map(op => op.args[0]),
    floater: {
      size,
      verticalOffset,
      scale,
      bankSwap: { floatIndex, build: swap.sym_build, symbol: swap.sym_name ?? swap.sym_build },
    },
  };
}

function floatingConfig(recording, floater) {
  const [bank, clip] = args(recording, 'AnimState', 'SetBankAndPlayAnimation');
  const [frame] = args(recording, 'AnimState', 'SetFrame');
  if (frame !== Math.abs(floater.bankSwap.floatIndex)) {
    throw new Error('Unexpected glasscutter float frame');
  }
  const findClips = (archive, bank, plays, facings) => {
    const catalog = clipCatalog({
      plays,
      bankClips: readBankClips(new URL(`../../public/dst/data/anim/${archive}`, import.meta.url), bank),
      facings,
    });
    if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
      throw new Error(`Missing clips in ${archive} bank ${bank}`);
    }
    return catalog.clips;
  };
  const play = (op, clip) => ({ clip, ...op.source, within: op.name });
  const archive = 'floating_items.zip';
  const bankChange = recorded(recording, 'AnimState', 'SetBankAndPlayAnimation')[0];
  const clips = findClips(archive, bank, [play(bankChange, clip)], facings(recording));
  const [symbol, , source, , fallback] = args(recording, 'AnimState', 'OverrideItemSkinSymbol');
  if (source !== floater.bankSwap.symbol || fallback !== floater.bankSwap.build) {
    throw new Error('Floating and held glasscutter builds differ');
  }

  const effects = recording.operations
    .filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
    .map(op => {
      const [prefab, { entity }] = op.args;
      const calls = (target, name) => recorded(recording, target, name, 'call', entity);
      const [[bank], [build]] = ['SetBank', 'SetBuild'].map(name => calls('AnimState', name)[0].args);
      const archive = `${build}.zip`;
      const plays = calls('AnimState', 'PlayAnimation');
      const [clip, loop] = plays.at(-1).args;
      if (!loop || calls('entity', 'SetParent')[0]?.args[0].entity !== recording.entity) {
        throw new Error(`Expected the looping ${prefab} to be parented to the glasscutter`);
      }
      return {
        prefab,
        archive,
        bank,
        clip,
        loop,
        tags: calls('inst', 'AddTag').map(op => op.args[0]),
        tint: calls('AnimState', 'SetOceanBlendParams')[0].args[0],
        sortLayer: calls('AnimState', 'SetLayer').length ? 0 : 2,
        clips: findClips(
          archive,
          bank,
          plays.map(op => play(op, op.args[0])),
          facings(recording, entity),
        ),
      };
    });
  if (effects.length !== 2) {
    throw new Error('Expected both glasscutter ripples');
  }
  return { archive, bank, clip, symbol, clips, effects };
}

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
