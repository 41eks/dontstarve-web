// Held equipment items (glasscutter, multitool_axe_pickaxe): the ground art, the floating art, the equip swap and the
// hauntable launch, which these item prefabs declare alike. Each config keeps its own components and skins.
import { isDeepStrictEqual } from 'node:util';

import { clipCatalog } from './clip-scan.mjs';
import { animAssets, archiveName, args, bankClips, facings, firstArgs, ops, written } from './config-helpers.mjs';

/** The floater settings MakeInventoryFloatable recorded; an item that sinks (ruins_bat.lua) has none. */
function floaterSettings(recording) {
  if (!ops(recording, 'components.floater', 'SetSize').length) {
    return undefined;
  }
  const [size] = args(recording, 'components.floater', 'SetSize');
  // MakeInventoryFloatable sets no offset when it is passed nil (hambat.lua).
  const [verticalOffset] = firstArgs(ops(recording, 'components.floater', 'SetVerticalOffset'));
  const [scale] = args(recording, 'components.floater', 'SetScale');
  const [bankSwap, floatIndex, swap] = args(recording, 'components.floater', 'SetBankSwapOnFloat');
  if (!bankSwap || !swap.sym_build) {
    throw new Error('Expected the item floating bank swap');
  }
  return {
    size,
    ...(verticalOffset !== undefined && { verticalOffset }),
    scale,
    bankSwap: { floatIndex, build: swap.sym_build, symbol: swap.sym_name ?? swap.sym_build },
  };
}

/** The item's ground presentation: art, idle clip, tags and floater settings. */
function presentation(recording) {
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  const floater = floaterSettings(recording);
  return {
    bank,
    build,
    facings: facings(recording),
    clip,
    loop: loop ?? false,
    // A component that runs its original Lua adds the tags of its own state, such as perishable.lua's fresh.
    tags: firstArgs(ops(recording, 'inst', 'AddTag').filter(op => !op.source.file.startsWith('components/'))),
    ...(floater && { floater }),
  };
}

/** The operations the item's equip callbacks made on the owner: any entity but the item. */
const ownerOps = (recording, target, name) =>
  recording.operations.filter(op => op.entity !== recording.entity && op.target === target && op.name === name);

/**
 * What an item config reads alike from its client, MasterSim and skinned-equip recordings: the ground presentation,
 * which the client and MasterSim must declare alike, the archive and swap archive, the equip swap with its show / hide
 * layers and events, the equip sound the skinned equip played, and the clip catalog, in which the idle clip resolves.
 */
export function heldItemArt(snapshot) {
  const [client, master, skinned] = snapshot.recordings;
  const { prefab } = snapshot;
  const { clip, ...art } = presentation(master);
  if (!isDeepStrictEqual(presentation(client), presentation(master))) {
    throw new Error(`The client and MasterSim ${prefab} presentations differ`);
  }
  // An item whose ground build also holds its swap symbol (pickaxe_lunarplant.lua) lists one archive.
  const archives = animAssets(client).map(archiveName);
  const [archive, swapArchive = archive] = archives;
  const [[symbol, swapBuild, sourceSymbol]] = ownerOps(master, 'AnimState', 'OverrideSymbol').map(op => op.args);
  // An item without skins has no skinned equip to compare.
  const [[skinSymbol, , skinSource, , fallbackBuild]] = skinned
    ? ownerOps(skinned, 'AnimState', 'OverrideItemSkinSymbol').map(op => op.args)
    : [[symbol, undefined, sourceSymbol, undefined, swapBuild]];
  if (
    symbol !== skinSymbol ||
    sourceSymbol !== skinSource ||
    swapBuild !== fallbackBuild ||
    archives.length > 2 ||
    // ruins_bat.lua draws its ground bank with the swap build.
    !archives.includes(art.build + '.zip') ||
    swapArchive !== swapBuild + '.zip'
  ) {
    throw new Error(`Unexpected ${prefab} held art declaration`);
  }
  const [showOnEquip, showOnUnequip] = firstArgs(ownerOps(master, 'AnimState', 'Show'));
  const [hideOnEquip, hideOnUnequip] = firstArgs(ownerOps(master, 'AnimState', 'Hide'));
  const [equipEvent, unequipEvent] = skinned ? firstArgs(ownerOps(skinned, 'inst', 'PushEvent')) : [];
  const clips = clipCatalog({
    plays: snapshot.clipPlays,
    bankClips: bankClips(`anim/${archive}`, art.bank),
    facings: art.facings,
  });
  if (!Object.hasOwn(clips.clips, clip) || Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error(`The ${prefab} plays an unresolved clip`);
  }
  return {
    clip,
    art,
    archive,
    swapBuild,
    equip: { symbol, sourceSymbol, showOnEquip, showOnUnequip, hideOnEquip, hideOnUnequip, equipEvent, unequipEvent },
    equipSound: skinned && firstArgs(ownerOps(skinned, 'SoundEmitter', 'PlaySound'))[0],
    clips,
  };
}

/** MakeHauntableLaunch: the recorded cooldown, and the tuned launch chance, speed and value. */
export const launchHaunt = master => ({
  cooldown: written(master, 'components.hauntable', 'cooldown'),
  chance: master.tuning.HAUNT_CHANCE_ALWAYS,
  speed: master.tuning.LAUNCH_SPEED_SMALL,
  value: master.tuning.HAUNT_TINY,
});

function findClips(archive, bank, plays, facings) {
  const catalog = clipCatalog({ plays, bankClips: bankClips(`anim/${archive}`, bank), facings });
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error(`Missing clips in ${archive} bank ${bank}`);
  }
  return catalog.clips;
}

/** The floating art: the floating_items bank swap, its frame and symbol, and both ripple effects. */
export function floatingConfig(recording, floater) {
  const [bank, clip] = args(recording, 'AnimState', 'SetBankAndPlayAnimation');
  const [frame] = args(recording, 'AnimState', 'SetFrame');
  if (frame !== Math.abs(floater.bankSwap.floatIndex)) {
    throw new Error('Unexpected item float frame');
  }
  const play = (op, clip) => ({ clip, ...op.source, within: op.name });
  const archive = 'floating_items.zip';
  const bankChange = ops(recording, 'AnimState', 'SetBankAndPlayAnimation')[0];
  const clips = findClips(archive, bank, [play(bankChange, clip)], facings(recording));
  // An unskinned float overrides the symbol from the swap build: OverrideSymbol(symbol, build, source).
  const [symbol, , source, , fallback] = ops(recording, 'AnimState', 'OverrideItemSkinSymbol').length
    ? args(recording, 'AnimState', 'OverrideItemSkinSymbol')
    : (([slot, build, from]) => [slot, undefined, from, undefined, build])(
        args(recording, 'AnimState', 'OverrideSymbol'),
      );
  if (source !== floater.bankSwap.symbol || fallback !== floater.bankSwap.build) {
    throw new Error('Floating and held swap builds differ');
  }

  return { archive, bank, clip, symbol, clips, effects: floatingEffects(recording) };
}

/** The two ripples attached to the item by Floater:OnLandedClient, with or without a bank swap. */
export function floatingEffects(recording) {
  const effects = recording.operations
    // Not what its equip callbacks spawn, as the light of nightstick.lua.
    .filter(op => op.target === 'global' && op.name === 'SpawnPrefab' && op.args[0].startsWith('float_fx_'))
    .map(op => {
      const [prefab, { entity }] = op.args;
      const calls = (target, name) => ops(recording, target, name, { entity });
      const [[bank], [build]] = ['SetBank', 'SetBuild'].map(name => calls('AnimState', name)[0].args);
      const archive = `${build}.zip`;
      const plays = calls('AnimState', 'PlayAnimation');
      const [clip, loop] = plays.at(-1).args;
      if (!loop || calls('entity', 'SetParent')[0]?.args[0].entity !== recording.entity) {
        throw new Error(`Expected the looping ${prefab} to be parented to the item`);
      }
      return {
        prefab,
        archive,
        bank,
        clip,
        loop,
        tags: firstArgs(calls('inst', 'AddTag')),
        tint: calls('AnimState', 'SetOceanBlendParams')[0].args[0],
        sortLayer: calls('AnimState', 'SetLayer').length ? 0 : 2,
        clips: findClips(
          archive,
          bank,
          plays.map(op => ({ clip: op.args[0], ...op.source, within: op.name })),
          facings(recording, entity),
        ),
      };
    });
  if (effects.length !== 2) {
    throw new Error('Expected both floating item ripples');
  }
  return effects;
}

/**
 * The ground art of a held item's config, as its definitions.json equipment row carries it beside the skins: the ground
 * items read every such row, so a newly recorded item needs no per-item registration there.
 */
export function heldItemGround(config) {
  return {
    animationArchive: config.archive,
    buildArchives: [...new Set([`${config.build}.zip`, `${config.swapBuild}.zip`])],
    bank: config.bank,
    animation: config.clips[config.idle].name,
    loop: config.loop,
    tags: config.tags,
    ...(config.floater ? { floater: config.floater } : { sinks: true }),
  };
}
