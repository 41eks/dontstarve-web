import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

const instance = 'SewingMannequinInstance';

/**
 * prefabs/sewing_mannequin.lua fn. The client stops at SetPristine; MasterSim adds the components. Two MasterSim seeds
 * expose MakeMediumPropagator's random values, and the first records the skins. fonts.lua defines the talker's
 * TALKINGFONT; prefabutil.lua's MakePlacer runs while the file builds its list.
 */
export const sewingMannequinProfile = {
  file: 'prefabs/sewing_mannequin.lua',
  requires: ['util', 'prefabutil', 'fonts'],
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

function ops(recording, entity, target, name, kind = 'call') {
  return recording.operations.filter(
    operation =>
      operation.entity === entity && operation.kind === kind && operation.target === target && operation.name === name,
  );
}

function args(recording, entity, target, name, kind = 'call') {
  const calls = ops(recording, entity, target, name, kind);
  if (calls.length !== 1) {
    throw new Error(
      `Expected one ${target}.${name} on entity ${entity} in ${recording.scenario.name}, found ${calls.length}`,
    );
  }
  return calls[0].args;
}

const write = (recording, target, name) => args(recording, recording.entity, target, name, 'write')[0];

/** The pristine declarations, which the client and MasterSim make alike before SetPristine. */
function look(recording) {
  const entity = recording.entity;
  const [bank] = args(recording, entity, 'AnimState', 'SetBank');
  const [build] = args(recording, entity, 'AnimState', 'SetBuild');
  const play = args(recording, entity, 'AnimState', 'PlayAnimation');
  if (play.length !== 1 || args(recording, entity, 'Transform', 'SetFourFaced').length !== 0) {
    throw new Error('Expected a non-looping PlayAnimation and Transform:SetFourFaced');
  }
  const [width, height] = args(recording, entity, 'DynamicShadow', 'SetSize');
  const colour = write(recording, 'components.talker', 'colour');
  const offset = write(recording, 'components.talker', 'offset');
  return {
    bank,
    build,
    idleAnimation: play[0],
    facings: 4,
    hiddenLayers: ops(recording, entity, 'AnimState', 'Hide').map(op => op.args[0]),
    tags: ops(recording, entity, 'inst', 'AddTag').map(op => op.args[0]),
    deployRadius: args(recording, entity, 'inst', 'SetDeploySmartRadius')[0],
    dynamicShadow: { width, height },
    minimapIcon: args(recording, entity, 'MiniMapEntity', 'SetIcon')[0],
    talker: {
      fontsize: write(recording, 'components.talker', 'fontsize'),
      font: write(recording, 'components.talker', 'font'),
      colour: [colour.x, colour.y, colour.z],
      offset: [offset.x, offset.y, offset.z],
    },
    scrapbookSpecialInfo: write(recording, 'inst', 'scrapbook_specialinfo'),
  };
}

/**
 * MakeMediumPropagator: flashpoint 15 + random()*10, range 5 + random()*2, heat 5 + random()*3.5. Both seeds must land in
 * those ranges and draw differently, so the TS 'medium' preset (which draws its own) is the matching declaration.
 */
function mediumPropagator(recordings) {
  const ranges = { flashpoint: [15, 10], propagaterange: [5, 2], heatoutput: [5, 3.5] };
  const draws = recordings.map(recording => {
    const value = name => write(recording, 'components.propagator', name);
    const fixed = ['acceptsheat', 'decayrate', 'damagerange', 'damages'].map(value);
    const draw = Object.fromEntries(Object.keys(ranges).map(name => [name, value(name)]));
    const inRange = Object.entries(ranges).every(
      ([name, [low, span]]) => draw[name] >= low && draw[name] <= low + span,
    );
    if (JSON.stringify(fixed) !== JSON.stringify([true, 0.5, 3, true]) || !inRange) {
      throw new Error(`Expected MakeMediumPropagator in ${recording.scenario.name}`);
    }
    return draw;
  });
  if (JSON.stringify(draws[0]) === JSON.stringify(draws[1])) {
    throw new Error('Expected the two MasterSim seeds to draw different propagator values');
  }
  return 'medium';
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

export function sewingMannequinConfig(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const clientLook = look(client);
  const masterLook = look(master);
  if (JSON.stringify(clientLook) !== JSON.stringify(masterLook)) {
    throw new Error('Expected the client and MasterSim mannequin to declare the same look before SetPristine');
  }
  const archives = client.assets.filter(asset => asset.type === 'ANIM').map(asset => asset.path);
  const animation = `anim/${masterLook.bank}.zip`;
  if (archives.length !== 1 || archives[0] !== animation || masterLook.build !== masterLook.bank) {
    throw new Error('Unsupported sewing_mannequin animation archive layout');
  }
  const entity = master.entity;
  const [workAction] = args(master, entity, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, entity, 'components.workable', 'SetWorkLeft');
  if (workAction?.name !== 'ACTIONS.HAMMER' || !Number.isSafeInteger(workLeft) || workLeft <= 0) {
    throw new Error('Expected sewing_mannequin HAMMER work configuration');
  }
  const burntFns = ops(master, entity, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  if (JSON.stringify(burntFns) !== JSON.stringify(['DefaultBurntStructureFn', 'mannequin_onburnt'])) {
    throw new Error('Expected MakeMediumBurnable(inst, nil, nil, true) followed by SetOnBurntFn(mannequin_onburnt)');
  }
  const [burnFx] = args(master, entity, 'components.burnable', 'AddBurnFX');
  const components = ops(master, entity, 'inst', 'AddComponent').map(op => op.args[0]);
  const { clips, clipsNotInBank, dynamicClips } = clipCatalog({
    plays: snapshot.clipPlays,
    bankClips: readBankClips(new URL(`../../public/dst/data/${animation}`, import.meta.url), masterLook.bank),
    facings: masterLook.facings,
  });
  return {
    prefab: snapshot.prefab,
    archive: animation.slice('anim/'.length),
    ...masterLook,
    skins: recordedSkins(master, masterLook.build),
    clips,
    clipsNotInBank,
    dynamicClips,
    components,
    scrapbookHide: write(master, 'inst', 'scrapbook_hide'),
    scrapbookFacing: write(master, 'inst', 'scrapbook_facing'),
    inventory: { maxslots: write(master, 'components.inventory', 'maxslots') },
    trader: {
      deleteitemonaccept: write(master, 'components.trader', 'deleteitemonaccept'),
      acceptnontradable: write(master, 'components.trader', 'acceptnontradable'),
    },
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    activatable: { quickaction: write(master, 'components.activatable', 'quickaction') },
    savedrotation: { dodelayedpostpassapply: write(master, 'components.savedrotation', 'dodelayedpostpassapply') },
    burnfx: {
      prefab: burnFx,
      level: args(master, entity, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, entity, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: mediumPropagator([master, otherSeed]),
    hauntable: {
      cooldown: write(master, 'components.hauntable', 'cooldown'),
      hauntValue: args(master, entity, 'components.hauntable', 'SetHauntValue')[0],
    },
    events: ops(master, entity, 'inst', 'ListenForEvent').map(op => op.args[0]),
  };
}

export function sewingMannequinSignatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: sewingMannequinProfile.typeImports,
    staticContracts: new Map([['Prefab', { parameters: [], returnType: instance }]]),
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
      {
        target: 'components.workable',
        name: 'SetOnWorkCallback',
        kind: 'call',
        parameters: [
          instance,
          `Parameters<WorkableOnWorkFn<${instance}>>[1]`,
          `Parameters<WorkableOnWorkFn<${instance}>>[2]`,
          `Parameters<WorkableOnWorkFn<${instance}>>[3]`,
        ],
        returnType: 'void',
      },
      {
        target: 'components.workable',
        name: 'SetOnFinishCallback',
        kind: 'call',
        parameters: [instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`],
        returnType: 'void',
      },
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
      ...['onbuilt', 'equip', 'acting', 'ontalk'].map(state => ({
        target: 'inst',
        name: 'ListenForEvent',
        kind: 'call',
        state,
        parameters: [instance, 'unknown'],
        returnType: 'void',
      })),
      ...['OnSave', 'OnLoad'].map(name => ({
        target: 'inst',
        name,
        kind: 'write',
        parameters: [instance, 'EntityPersistData'],
        returnType: 'void',
      })),
    ],
  });
}
