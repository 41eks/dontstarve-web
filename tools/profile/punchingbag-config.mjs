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
import { punchingbagScenes } from './punchingbag-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PunchingBagInstance';

/** A bag that is not burning: do_digits plays the scale sound and OnSave writes nothing. */
const queries = { burnable: { IsBurning: false } };
/** debuffable: added and never called by the constructor; health:SetMinHealth(1) keeps the bag alive. */
const componentMethods = { debuffable: [], health: ['SetMinHealth'] };

/**
 * prefabs/punchingbag.lua: basefn for `punchingbag` (defaultfn). punchingbag_lunar and punchingbag_shadow share basefn
 * with another build and tag and add planarentity; they are other prefabs and only basefn is checked here. The client
 * stops at SetPristine. The MasterSim scenarios run the hit, digit, equip, trade, hammer, burn and save callbacks.
 */
const profile = {
  file: 'prefabs/punchingbag.lua',
  requires: ['util', 'prefabutil'],
  scenes: punchingbagScenes,
  scenarios: [
    { name: 'client', prefab: 'punchingbag', master: false, seed: 42 },
    // prefabutil.lua MakePlacer("punchingbag_placer", "punchingbag", "punchingbag", "placer").
    { name: 'placer', prefab: 'punchingbag_placer', master: false, seed: 42 },
    {
      name: 'master',
      prefab: 'punchingbag',
      master: true,
      seed: 42,
      queries,
      componentMethods,
      spawnStubs: ['collapse_big'],
      steps: [
        // on_health_delta: a hit of 37 shows 0037; healing shows nothing; a hit above MAX_NUM shows 9999.
        { event: ['healthdelta', { amount: -37 }] },
        { event: ['healthdelta', { amount: 5 }] },
        { event: ['healthdelta', { amount: -12345.6 }] },
        // on_blocked: 0000.
        { event: ['blocked', {}] },
        // onhit: from idle plays hit, then idle; again while hit is at frame 0 only the sound.
        { event: ['attacked', {}] },
        { event: ['attacked', {}] },
        // onbuilt: place, then idle.
        { event: ['onbuilt', {}] },
        // onequipped outside a load: the swap sound; while the inventory loads, nothing.
        { event: ['equip', {}] },
        { set: ['inventory', 'isloading', true] },
        { event: ['equip', {}] },
        { set: ['inventory', 'isloading', false] },
        // should_accept_item: head and body equipment, not hand equipment or a plain item.
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'equip:footballhat:head', 'tagged:player'] },
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'equip:armorwood:body', 'tagged:player'] },
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'equip:spear:hands', 'tagged:player'] },
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'item:rocks:', 'tagged:player'] },
        // on_get_item: equips the hat; a second hat drops the first, then equips.
        { field: ['trader', 'onaccept', 'self', 'tagged:player', 'equip:footballhat:head'] },
        { field: ['trader', 'onaccept', 'self', 'tagged:player', 'equip:beefalohat:head'] },
        // on_hammered: hit presentation and DropEverything(true); on_finished_hammering: loot, collapse_big, Remove.
        { work: ['SetOnWorkCallback'] },
        { work: ['SetOnFinishCallback'] },
        { save: true },
        // on_burnt: removes trader, inventory items, combat and health and the listeners, then
        // DefaultBurntStructureFn.
        { run: ['burnable', 'SetOnBurntFn', 'self'] },
        { save: true },
        // Burnt, the workable kept by DefaultBurntStructureFn: a hammer hit skips the hit presentation.
        { work: ['SetOnWorkCallback'] },
      ],
    },
    // Another propagator draw; attacked while hit is past frame 4 plays hit again. Burning: the digits change without
    // the scale sound and OnSave writes burnt.
    {
      name: 'master-seed-43',
      prefab: 'punchingbag',
      master: true,
      seed: 43,
      queries: { burnable: { IsBurning: true } },
      componentMethods,
      currentFrame: 5,
      steps: [
        { event: ['attacked', {}] },
        { event: ['attacked', {}] },
        { event: ['healthdelta', { amount: -8 }] },
        { save: true },
      ],
    },
    // A saved burnt bag: on_load runs burnable.onburnt.
    {
      name: 'master-load-burnt',
      prefab: 'punchingbag',
      master: true,
      seed: 44,
      queries,
      componentMethods,
      steps: [{ call: ['OnLoad', { burnt: true }] }],
    },
    // The Forge: the bag registers for damage tracking.
    {
      name: 'master-lavaarena',
      prefab: 'punchingbag',
      master: true,
      seed: 45,
      queries,
      componentMethods,
      gameMode: 'lavaarena',
    },
  ],
  typeImports: [
    [instance, '../punchingbag'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['TradeAcceptance', '../../../componets/src/trader'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

/** The recordings by scenario name. */
const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));

/** The four digit symbols each do_digits call overrides, columns 1–4 (thousands to units). */
const digitCalls = recording => {
  const overrides = ops(recording, 'AnimState', 'OverrideSymbol');
  const shown = [];
  for (let index = 0; index < overrides.length; index += 4) {
    const columns = Object.fromEntries(
      overrides
        .slice(index, index + 4)
        .map(({ args: [column, , symbol] }) => [column, symbol.match(/^number(\d)_black$/)?.[1]]),
    );
    shown.push(['column1', 'column2', 'column3', 'column4'].map(column => columns[column]).join(''));
  }
  return shown;
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, placer, master } = recordings;
  const burning = recordings['master-seed-43'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const initialPlay = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  const overrides = ops(client, 'AnimState', 'OverrideSymbol');
  const [, digitBuild] = overrides[0].args;
  const [placerBank] = args(placer, 'AnimState', 'SetBank');
  const [placerBuild] = args(placer, 'AnimState', 'SetBuild');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const burntFns = ops(master, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  const accepted = ops(master, 'components.trader', 'SetAbleToAcceptTest', { kind: 'return' }).map(op => op.args[0]);
  const sounds = name => firstArgs(ops(master, 'SoundEmitter', 'PlaySound')).filter(path => path.endsWith(name));
  const saves = recording => ops(recording, 'inst', 'OnSave', { kind: 'return' }).map(op => op.args[0]);
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, facings(client));
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'one archive with the punchingbag bank and build, idle not looping, one facing': [
      archiveName(animation) === 'punchingbag.zip',
      animAssets(client).length === 1,
      bank === 'punchingbag' && build === 'punchingbag',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 1,
    ],
    'the placer on the same art': [placerBank === bank, placerBuild === build, placerClip === 'placer', placerLoop],
    'construction shows 0000 without the scale sound': [
      digitCalls(client).join() === '0000',
      overrides.every(op => op.args[1] === digitBuild),
      ops(client, 'SoundEmitter', 'PlaySound').length === 0,
    ],
    // healthdelta -37, +5, -12345.6, then blocked; burning, -8 without the sound.
    digits: [
      digitCalls(master).join() === '0000,0037,9999,0000',
      sounds('veggie_scale/place').length === 3,
      digitCalls(burning).join() === '0000,0008',
      ops(burning, 'SoundEmitter', 'PlaySound').filter(op => op.args[0].endsWith('veggie_scale/place')).length === 0,
    ],
    // From idle, at hit frame 0 (no replay) and, in master-seed-43, at frame 5 (replay).
    'hit presentation': [
      firstArgs(ops(master, 'AnimState', 'PlayAnimation')).join() === 'idle,hit,place,hit,burnt',
      firstArgs(ops(burning, 'AnimState', 'PlayAnimation')).join() === 'idle,hit,hit',
      sounds('mannequin/hit').length === 3,
    ],
    'equip sound outside a load only': [sounds('mannequin/swap').length === 1],
    'head and body equipment only': [accepted.join() === 'true,true,false,false'],
    'a second hat drops the first': [
      ops(master, 'components.inventory', 'Equip').length === 2,
      ops(master, 'components.inventory', 'DropItem').length === 1,
    ],
    'MakeMediumBurnable(inst, nil, nil, true) then on_burnt': [
      JSON.stringify(burntFns) === '["DefaultBurntStructureFn","on_burnt"]',
      JSON.stringify(firstArgs(ops(master, 'inst', 'RemoveComponent'))) === '["trader","combat","health","burnable"]',
    ],
    'OnSave writes burnt when burnt or burning': [
      JSON.stringify(saves(master)) === '[{},{"burnt":true}]',
      JSON.stringify(saves(burning)) === '[{"burnt":true}]',
      ops(recordings['master-load-burnt'], 'inst', 'AddTag').some(op => op.args[0] === 'burnt'),
    ],
    'collapse_big in wood': [
      firstArgs(ops(master, 'global', 'SpawnPrefab', { entity: 0 })).join() === 'collapse_big',
      ops(master, 'inst', 'SetMaterial', { entity: null })
        .map(op => op.args[0])
        .join() === 'wood',
    ],
    'lavaarena damage tracking': [
      ops(recordings['master-lavaarena'], 'TheWorld', 'PushEvent', { entity: 0 })[0]?.args[0] ===
        'ms_register_for_damage_tracking',
      ops(master, 'TheWorld', 'PushEvent', { entity: 0 }).length === 0,
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported punchingbag configuration: ${failed.join('; ')}`);
  }
  const [mass] = args(client, 'Physics', 'SetMass');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const [width, depth] = args(client, 'DynamicShadow', 'SetSize');
  const [maxHealth] = args(master, 'components.health', 'SetMaxHealth');
  const [regenAmount, regenPeriod] = args(master, 'components.health', 'StartRegen');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    idleAnimation: initialPlay[0],
    facings: facings(client),
    clips,
    clipsNotInBank,
    dynamicClips,
    placer: { prefab: 'punchingbag_placer', bank: placerBank, build: placerBuild, clip: placerClip, loop: placerLoop },
    tags: tags(client),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physics: {
      mass,
      radius,
      height,
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    dynamicShadow: { width, height: depth },
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    // do_digits: NUM_DIGITS columns, column1 the thousands and column4 the units, each overridden with
    // number<digit>_black from the bag's own build, capped at MAX_NUM.
    digits: {
      count: 4,
      max: 9999,
      symbols: ['column1', 'column2', 'column3', 'column4'],
      build: digitBuild,
      sourceSymbol: 'number%d_black',
    },
    sounds: {
      digits: 'farming/common/farm/veggie_scale/place',
      hit: 'stageplay_set/mannequin/hit',
      place: 'stageplay_set/mannequin/place',
      swap: 'stageplay_set/mannequin/swap',
    },
    scrapbookHidehealth: written(master, 'inst', 'scrapbook_hidehealth'),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    combat: { hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol') },
    health: {
      max: maxHealth,
      min: args(master, 'components.health', 'SetMinHealth')[0],
      regen: { amount: regenAmount, period: regenPeriod },
    },
    inventory: { maxslots: written(master, 'components.inventory', 'maxslots') },
    trader: {
      deleteitemonaccept: written(master, 'components.trader', 'deleteitemonaccept'),
      acceptnontradable: written(master, 'components.trader', 'acceptnontradable'),
      acceptSlots: ['head', 'body'],
    },
    // master-lavaarena builds the same bag and runs no callback (DefaultBurntStructureFn sets work left 1 in master).
    workable: hammerWorkable(recordings['master-lavaarena'], 'punchingbag'),
    collapseFx: { prefab: 'collapse_big', material: 'wood' },
    burnfx: {
      prefab: burnFx,
      level: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([master, burning], 'medium'),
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
    localContracts: {
      do_digits: { parameters: [instance, 'number | undefined', 'boolean | undefined'], returnType: 'void' },
      // inst:PushEvent("healthdelta", { oldpercent, newpercent, overtime, cause, afflicter, amount }) in health.lua.
      on_health_delta: { parameters: [instance, '{ amount: number }'], returnType: 'void' },
      on_blocked: { parameters: [instance, 'unknown'], returnType: 'void' },
      do_hit_presentation: { parameters: [instance], returnType: 'void' },
      onhit: { parameters: [instance, 'unknown'], returnType: 'void' },
      onbuilt: { parameters: [instance], returnType: 'void' },
      onequipped: { parameters: [instance, 'unknown'], returnType: 'void' },
      basefn: { parameters: ['string | undefined', 'string[] | undefined'], returnType: instance },
      defaultfn: { parameters: [], returnType: instance },
      lunarfn: { parameters: [], returnType: instance },
      shadowfn: { parameters: [], returnType: instance },
    },
    registrations: [
      {
        target: 'components.trader',
        name: 'SetAbleToAcceptTest',
        kind: 'call',
        parameters: [instance, 'ItemEntity', 'PrefabInstance | undefined'],
        returnType: 'TradeAcceptance',
      },
      {
        target: 'components.trader',
        name: 'onaccept',
        kind: 'write',
        parameters: [instance, 'PrefabInstance | undefined', 'ItemEntity'],
        returnType: 'void',
      },
      ...workableRegistrations(instance),
      { target: 'components.burnable', name: 'SetOnBurntFn', kind: 'call', parameters: [instance], returnType: 'void' },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'punchingbag', profile, config, signatures };
