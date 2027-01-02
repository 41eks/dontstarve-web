import { isDeepStrictEqual } from 'node:util';

import { animAssets, archiveName, args, facings, ops, snapshotClips, tags, written } from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// forge_repair_kits.lua registers three kits from MakeKit; only lunarplant_kit is recorded. The voidcloth_kit and
// wagpunkbits_kit branches (their scrapbook info and materials) do not apply.
const file = 'prefabs/forge_repair_kits.lua';

const profile = {
  file,
  scenes: standardScenes('lunarplant_kit', {
    chains: ['sinking'],
    prefabFiles: [file],
    animations: { lunarplant_kit: ['lunarplant_kit.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      // forgerepair's onrepaired: OnRepaired(inst, target, doer) tells the doer it repaired.
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      tuning: ['STACK_SIZE_LARGEITEM', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
      constants: ['FORGEMATERIALS'],
      steps: [{ run: ['forgerepair', 'SetOnRepaired', 'self', 'occupant', 'doer'] }],
      occupant: { prefab: 'pickaxe_lunarplant' },
    },
    { name: 'master-floating', master: true, seed: 42, floating: true },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['ForgeRepairDoer', '../../../componets/src/forgerepair'],
    ['ForgeRepairTarget', '../../../componets/src/forgerepair'],
  ],
};

function config(snapshot) {
  const [client, master, floating] = snapshot.recordings;
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [clip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const [size] = args(client, 'components.floater', 'SetSize');
  const [verticalOffset] = args(client, 'components.floater', 'SetVerticalOffset');
  const [scale] = args(client, 'components.floater', 'SetScale');
  if (ops(client, 'components.floater', 'SetBankSwapOnFloat').length) {
    throw new Error('Expected the kit to float without a bank swap');
  }
  const [material] = args(master, 'components.forgerepair', 'SetRepairMaterial');
  if (material !== master.constants.FORGEMATERIALS.LUNARPLANT || master.skins.length) {
    throw new Error('Expected the lunarplant material and no skins');
  }
  // The doer's PushEvent, on the entity the `doer` argument made.
  const repaired = master.operations.filter(
    op => op.entity !== master.entity && op.target === 'inst' && op.name === 'PushEvent',
  );
  if (repaired.length !== 1 || repaired[0].args.length !== 1) {
    throw new Error('Expected OnRepaired to push one event to the doer');
  }
  const stackSize = written(master, 'components.stackable', 'maxsize');
  if (stackSize !== master.tuning.STACK_SIZE_LARGEITEM) {
    throw new Error('Expected STACK_SIZE_LARGEITEM');
  }
  const clipTable = snapshotClips(snapshot, animation, bank, facings(client));
  if (!clipTable.clips[clip] || !isDeepStrictEqual(Object.keys(clipTable.clipsNotInBank), [])) {
    throw new Error('The kit plays a clip its bank lacks');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    idle: clip,
    loop,
    tags: tags(client),
    scrapbookSpecialInfo: written(client, 'inst', 'scrapbook_specialinfo'),
    floater: { size, verticalOffset, scale },
    effects: floatingEffects(floating),
    stackSize,
    repairMaterial: material,
    repairedEvent: repaired[0].args[0],
    haunt: launchHaunt(master),
    ...clipTable,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      OnRepaired: { parameters: ['ItemEntity', 'ForgeRepairTarget', 'ForgeRepairDoer'], returnType: 'void' },
    },
  });
}

export default { prefab: 'lunarplant_kit', profile, config, signatures };
