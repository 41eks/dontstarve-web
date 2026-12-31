import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'SewingMannequinInstance';

/**
 * prefabs/sewing_mannequin.lua fn. The client stops at SetPristine; MasterSim adds the components. Two MasterSim seeds
 * expose MakeMediumPropagator's random values, and the first records the skins. fonts.lua defines the talker's
 * TALKINGFONT; prefabutil.lua's MakePlacer runs while the file builds its list.
 */
const profile = {
  file: 'prefabs/sewing_mannequin.lua',
  requires: ['util', 'prefabutil', 'fonts'],
  scenes: standardScenes('sewing_mannequin', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: ['prefabs/sewing_mannequin.lua', 'prefabs/silk.lua', 'prefabs/cutgrass.lua', 'prefabs/ash.lua'],
    animations: {
      sewing_mannequin: ['sewing_mannequin.zip'],
      silk: ['silk.zip'],
      cutgrass: ['cutgrass.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, skins: true },
    { name: 'master-seed-43', master: true, seed: 43 },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['TradeAcceptance', '../../../componets/src/trader'],
    ['ActivateResult', '../../../componets/src/activatable'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    [instance, '../sewing_mannequin'],
    ['SewingMannequinDoer', '../sewing_mannequin'],
  ],
};

/** The pristine declarations, which the client and MasterSim make alike before SetPristine. */
function look(recording) {
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const play = args(recording, 'AnimState', 'PlayAnimation');
  if (play.length !== 1 || facings(recording) !== 4) {
    throw new Error('Expected a non-looping PlayAnimation and Transform:SetFourFaced');
  }
  const [width, height] = args(recording, 'DynamicShadow', 'SetSize');
  const colour = written(recording, 'components.talker', 'colour');
  const offset = written(recording, 'components.talker', 'offset');
  return {
    bank,
    build,
    idleAnimation: play[0],
    facings: 4,
    hiddenLayers: firstArgs(ops(recording, 'AnimState', 'Hide')),
    tags: tags(recording),
    deployRadius: args(recording, 'inst', 'SetDeploySmartRadius')[0],
    dynamicShadow: { width, height },
    minimapIcon: args(recording, 'MiniMapEntity', 'SetIcon')[0],
    talker: {
      fontsize: written(recording, 'components.talker', 'fontsize'),
      font: written(recording, 'components.talker', 'font'),
      colour: [colour.x, colour.y, colour.z],
      offset: [offset.x, offset.y, offset.z],
    },
    scrapbookSpecialInfo: written(recording, 'inst', 'scrapbook_specialinfo'),
  };
}

/**
 * skinprefabs.lua's sewing_mannequin skins, from each recorded init_fn (prefabskin.lua sewing_mannequin_init_fn):
 * basic_init_fn's AnimState:SetSkin(skin build, "sewing_mannequin") and nothing else. A skin's build is mirrored as
 * anim/dynamic/<build>.zip.
 */
function recordedSkins(recording, baseBuild) {
  if (!recording.skins?.length) {
    throw new Error(`Expected the recorded sewing_mannequin skins in ${recording.scenario.name}`);
  }
  const skins = recording.skins.map(({ name, entity, spawned, operations }) => {
    const [setSkin, ...rest] = operations;
    if (
      spawned.length ||
      rest.length ||
      setSkin?.entity !== entity ||
      setSkin.target !== 'AnimState' ||
      setSkin.name !== 'SetSkin' ||
      setSkin.args.length !== 2 ||
      setSkin.args[1] !== baseBuild
    ) {
      throw new Error(`Expected ${name}'s init_fn to only SetSkin the mannequin over ${baseBuild}`);
    }
    return [name, `dynamic/${setSkin.args[0]}.zip`];
  });
  return Object.fromEntries(skins);
}

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const clientLook = look(client);
  const masterLook = look(master);
  if (JSON.stringify(clientLook) !== JSON.stringify(masterLook)) {
    throw new Error('Expected the client and MasterSim mannequin to declare the same look before SetPristine');
  }
  const archives = animAssets(client);
  const animation = `anim/${masterLook.bank}.zip`;
  if (archives.length !== 1 || archives[0] !== animation || masterLook.build !== masterLook.bank) {
    throw new Error('Unsupported sewing_mannequin animation archive layout');
  }
  const workable = hammerWorkable(master, 'sewing_mannequin');
  const burntFns = ops(master, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  if (JSON.stringify(burntFns) !== JSON.stringify(['DefaultBurntStructureFn', 'mannequin_onburnt'])) {
    throw new Error('Expected MakeMediumBurnable(inst, nil, nil, true) followed by SetOnBurntFn(mannequin_onburnt)');
  }
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  const components = firstArgs(ops(master, 'inst', 'AddComponent'));
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(
    snapshot,
    animation,
    masterLook.bank,
    masterLook.facings,
  );
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    ...masterLook,
    skins: recordedSkins(master, masterLook.build),
    clips,
    clipsNotInBank,
    dynamicClips,
    components,
    scrapbookHide: written(master, 'inst', 'scrapbook_hide'),
    scrapbookFacing: written(master, 'inst', 'scrapbook_facing'),
    inventory: { maxslots: written(master, 'components.inventory', 'maxslots') },
    trader: {
      deleteitemonaccept: written(master, 'components.trader', 'deleteitemonaccept'),
      acceptnontradable: written(master, 'components.trader', 'acceptnontradable'),
    },
    workable,
    activatable: { quickaction: written(master, 'components.activatable', 'quickaction') },
    savedrotation: { dodelayedpostpassapply: written(master, 'components.savedrotation', 'dodelayedpostpassapply') },
    burnfx: {
      prefab: burnFx,
      level: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([master, otherSeed], 'medium'),
    hauntable: {
      cooldown: written(master, 'components.hauntable', 'cooldown'),
      hauntValue: args(master, 'components.hauntable', 'SetHauntValue')[0],
    },
    events: firstArgs(ops(master, 'inst', 'ListenForEvent')),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    // Helpers that callbacks call, not registered: the equipment test and the 5-frame inactive task.
    localContracts: {
      has_any_equipment: { parameters: [`${instance} | SewingMannequinDoer`], returnType: 'boolean' },
      CanSwap: { parameters: [instance, 'SewingMannequinDoer'], returnType: 'boolean' },
      become_inactive: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      {
        target: 'inst',
        name: 'GetActivateVerb',
        kind: 'write',
        parameters: [],
        returnType: 'string',
      },
      {
        target: 'components.trader',
        name: 'SetAbleToAcceptTest',
        kind: 'call',
        parameters: [instance, 'ItemEntity', 'SewingMannequinDoer | undefined'],
        returnType: 'TradeAcceptance',
      },
      {
        target: 'components.trader',
        name: 'onaccept',
        kind: 'write',
        parameters: [instance, 'SewingMannequinDoer | undefined', 'ItemEntity'],
        returnType: 'void',
      },
      ...workableRegistrations(instance),
      {
        target: 'components.activatable',
        name: 'OnActivate',
        kind: 'write',
        parameters: [instance, 'SewingMannequinDoer'],
        returnType: 'ActivateResult',
      },
      {
        target: 'components.burnable',
        name: 'SetOnBurntFn',
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      },
      ...persistRegistrations(instance),
    ],
  });
}

export default {
  prefab: 'sewing_mannequin',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    sewing_mannequin: { archive: config.archive, idleAnimation: config.idleAnimation, skinArchives: config.skins },
  }),
};
