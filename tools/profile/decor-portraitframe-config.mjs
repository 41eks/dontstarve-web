import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { inventoryPhysics, itemSkins } from './bundle-config.mjs';
import { floatingEffects } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/furniture_decor_items.lua line 95: MakeDecorItem("decor_portraitframe", "decor_portraitframe", nil,
// PORTRAITFRAME_DATA), whose data holds only `float`. The build defaults to the bank, and the common_postinit,
// put_on_furniture, onburnt, onsave, onload and master_postinit hooks are all nil. No stategraph or brain.
const profile = {
  file: 'prefabs/furniture_decor_items.lua',
  scenes: standardScenes('decor_portraitframe', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/furniture_decor_items.lua', 'prefabs/ash.lua'],
    animations: { decor_portraitframe: ['decor_portraitframe.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      // The engine names the skin before its init_fn runs: basic_init_fn (prefabskin.lua:113) reads it for the image.
      skinNames: true,
      tuning: ['HAUNT_COOLDOWN_SMALL', 'HAUNT_TINY'],
    },
    // MakeSmallPropagator's second random draw.
    { name: 'master-seed', master: true, seed: 43 },
    // The real floater on water: no bank swap, both ripples.
    { name: 'master-floating', master: true, seed: 42, floating: true },
  ],
  typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
};

/** The ground presentation the client and MasterSim must declare alike. */
function presentation(recording) {
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  if (
    ops(recording, 'components.floater', 'SetBankSwapOnFloat').length ||
    ops(recording, 'components.floater', 'SetSwapData').length
  ) {
    throw new Error('Expected decor_portraitframe to float without a bank swap');
  }
  return {
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    facings: facings(recording),
    idle: clip,
    loop: loop ?? false,
    tags: tags(recording, profile.file),
    floater: {
      size: args(recording, 'components.floater', 'SetSize')[0],
      verticalOffset: args(recording, 'components.floater', 'SetVerticalOffset')[0],
      scale: args(recording, 'components.floater', 'SetScale')[0],
    },
    physics: inventoryPhysics(recording),
  };
}

function config(snapshot) {
  const [client, master, seed, floating] = snapshot.recordings;
  const art = presentation(client);
  if (!isDeepStrictEqual(art, presentation(master))) {
    throw new Error('The client and MasterSim decor_portraitframe presentations differ');
  }
  const archives = animAssets(client);
  if (archives.length !== 1 || archiveName(archives[0]) !== `${art.build}.zip` || art.bank !== art.build) {
    throw new Error('Unexpected decor_portraitframe art');
  }
  const clips = snapshotClips(snapshot, archives[0], art.bank, art.facings);
  if (!Object.hasOwn(clips.clips, art.idle) || Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('The decor_portraitframe plays an unresolved clip');
  }
  if (ops(floating, 'AnimState', 'SetBankAndPlayAnimation').length) {
    throw new Error('decor_portraitframe keeps its bank when floating');
  }
  const { skins } = itemSkins(master, (name, skin, operations) => {
    const images = firstArgs(
      operations.filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName'),
    );
    if (!isDeepStrictEqual(skin.args, [name, art.build]) || !isDeepStrictEqual(images, [name])) {
      throw new Error(`Unexpected ${name} skin declarations`);
    }
  });
  // The nil hooks: nothing runs when it is put on furniture, and the prefab saves no data of its own.
  const hooks = [
    written(master, 'components.furnituredecor', 'onputonfurniture'),
    written(master, 'inst', 'OnSave'),
    written(master, 'inst', 'OnLoad'),
  ];
  if (hooks.some(hook => hook?.kind !== 'nil')) {
    throw new Error('Expected no furniture, save or load callback on decor_portraitframe');
  }
  const [fire, offset] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archives[0]),
    ...art,
    floater: {
      ...art.floater,
      floatParams: args(floating, 'AnimState', 'SetFloatParams'),
      effects: floatingEffects(floating),
    },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    skins,
    burnable: {
      prefab: fire,
      offset,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: { preset: propagator([master, seed], 'small') },
    // MakeHauntable, not MakeHauntableLaunch: a haunt does not throw the item.
    haunt: {
      cooldown: written(master, 'components.hauntable', 'cooldown'),
      value: args(master, 'components.hauntable', 'SetHauntValue')[0],
    },
    ...clips,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: prefabContract('ItemEntity'),
    typeImports: profile.typeImports,
    localContracts: {
      // MakeDecorItem's nested fn, which Prefab registers (line 80).
      fn: { parameters: [], returnType: 'ItemEntity' },
    },
  });
}

export default { prefab: 'decor_portraitframe', profile, config, signatures };
