import { isDeepStrictEqual } from 'node:util';

import { animAssets, archiveName, args, facings, ops, snapshotClips, tags, written } from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const tuning = [
  'EYEBRELLA_PERISHTIME',
  'WATERPROOFNESS_ABSOLUTE',
  'INSULATION_LARGE',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

// hats.lua adds snowmandecor to every hat; it draws nothing this profile records.
const componentMethods = {
  snowmandecor: [],
  equippable: ['SetOnEquipToModel'],
  waterproofer: ['SetEffectiveness'],
  insulator: ['SetInsulation', 'SetSummer'],
};

/** fueled.lua itself runs, so its own consumption reaches eyebrella_perish. */
const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  taskHandles: true,
  sourceComponents: ['fueled'],
  componentMethods,
  tuning,
  ...options,
});
const fuel = (method, ...values) => ({ component: ['fueled', method, ...values] });
const save = { component: ['fueled', 'OnSave'], capture: true };

const profile = {
  file: 'prefabs/hats.lua',
  scenes: standardScenes('eyebrellahat', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/hats.lua'],
    animations: { eyebrellahat: ['hat_eyebrella.zip'] },
  }),
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'class', 'util', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42, componentMethods },
    // A wearer that is no player has no DynamicShadow here.
    master('master', { skins: true, equip: { hat: 'eyebrellahat' } }),
    master('master-player', { equip: { hat: 'eyebrellahat', player: true } }),
    master('master-skinned', { equip: { hat: 'eyebrellahat', player: true, skin: 'eyebrellahat_crystal' } }),
    // Full, it saves nothing; its last second of fuel is saved, two seconds are loaded, and two periodic updates of the
    // worn hat empty it.
    master('master-perish', {
      equip: { hat: 'eyebrellahat', player: true, deferUnequip: true, holdsItem: true },
      queries: { equippable: { IsEquipped: true } },
      steps: [
        save,
        fuel('DoDelta', -4319),
        save,
        fuel('OnLoad', { fuel: 2 }),
        save,
        { periodic: true },
        { periodic: true },
      ],
    }),
    master('master-perish-no-shadow', {
      equip: { hat: 'eyebrellahat', deferUnequip: true, holdsItem: true },
      queries: { equippable: { IsEquipped: true } },
      steps: [fuel('MakeEmpty')],
    }),
    master('master-perish-no-owner', {
      queries: { equippable: { IsEquipped: true } },
      steps: [fuel('MakeEmpty')],
    }),
    master('master-perish-unequipped', {
      queries: { equippable: { IsEquipped: false } },
      steps: [fuel('MakeEmpty')],
    }),
    master('master-equip-to-model', {
      steps: [fuel('StartConsuming'), { registeredCallback: 'SetOnEquipToModel', args: ['self'] }],
    }),
    master('master-floating', { floating: true }),
  ],
};

const find = (snapshot, name) => {
  const recording = snapshot.recordings.find(recording => recording.scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
};

const expect = (what, actual, expected) => {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`Unexpected eyebrellahat ${what}: ${JSON.stringify(actual)}`);
  }
};

/** The wearer: the entity whose art the equip callbacks change. */
const WEARER = 2;

/** What the callbacks do to the wearer, and the hat's consumption task and removal, in order, as [name, ...args]. */
const wearing = recording =>
  recording.operations
    .filter(
      ({ entity, kind, target, name }) =>
        kind === 'call' &&
        (entity === WEARER
          ? ['AnimState', 'DynamicShadow', 'SoundEmitter', 'inst'].includes(target)
          : (target === 'task' && name === 'Cancel') ||
            (target === 'inst' && ['DoPeriodicTask', 'Remove'].includes(name))),
    )
    .map(({ name, args = [] }) => (name === 'DoPeriodicTask' ? [name, args[0]] : [name, ...args]));

// opentop_onequip (Lua 115-127) and _onunequip (Lua 76-103): the HEAD layers return only on a player.
const opentop = [
  ['Show', 'HAT'],
  ['Hide', 'HAIR_HAT'],
  ['Show', 'HAIR_NOHAT'],
  ['Show', 'HAIR'],
  ['Show', 'HEAD'],
  ['Hide', 'HEAD_HAT'],
  ['Hide', 'HEAD_HAT_NOHELM'],
  ['Hide', 'HEAD_HAT_HELM'],
];
const cleared = [
  ['ClearOverrideSymbol', 'headbase_hat'],
  ['ClearOverrideSymbol', 'swap_hat'],
  ['Hide', 'HAT'],
  ['Hide', 'HAIR_HAT'],
  ['Show', 'HAIR_NOHAT'],
  ['Show', 'HAIR'],
];
const clearedHead = [
  ['Show', 'HEAD'],
  ['Hide', 'HEAD_HAT'],
  ['Hide', 'HEAD_HAT_NOHELM'],
  ['Hide', 'HEAD_HAT_HELM'],
];

// The lines of hats.lua this hat runs: MakeHat's shared callbacks and simple(), then the eyebrella section. The rest of
// the file is other hats.
const FILE = 'prefabs/hats.lua';
const EYEBRELLA_FIRST_LINE = 1290;
const EYEBRELLA_LAST_LINE = 1363;
const SHARED_LAST_LINE = 234;
const reachable = line => line <= SHARED_LAST_LINE || (line >= EYEBRELLA_FIRST_LINE && line <= EYEBRELLA_LAST_LINE);

function config(snapshot) {
  const client = find(snapshot, 'client');
  const recordedMaster = find(snapshot, 'master');
  const t = recordedMaster.tuning;

  // simple(): SetBank(name.."hat") / SetBuild("hat_"..name) / PlayAnimation("anim").
  const [asset, ...otherAssets] = animAssets(client);
  const [bank] = args(recordedMaster, 'AnimState', 'SetBank');
  const [build] = args(recordedMaster, 'AnimState', 'SetBuild');
  const [clip, loop = false] = args(recordedMaster, 'AnimState', 'PlayAnimation');
  expect(
    'ground art',
    [asset, otherAssets, bank, build, clip, loop],
    ['anim/hat_eyebrella.zip', [], 'eyebrellahat', 'hat_eyebrella', 'anim', false],
  );
  const clips = snapshotClips(
    { clipPlays: snapshot.clipPlays.filter(play => play.file === FILE && reachable(play.line)) },
    asset,
    bank,
    facings(client),
  );
  if (!Object.hasOwn(clips.clips, clip) || Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('The eyebrellahat plays an unresolved clip');
  }

  const allTags = tags(recordedMaster, FILE);
  expect('tags', allTags, ['hat', 'open_top_hat', 'umbrella', 'waterproofer']);
  expect('client tags', tags(client, FILE), allTags);

  // MakeInventoryFloatable's small size is replaced by fns.eyebrella; no bank swap.
  const size = ops(client, 'components.floater', 'SetSize').at(-1).args[0];
  const [scale] = args(client, 'components.floater', 'SetScale');
  expect('float bank swap', args(client, 'components.floater', 'SetBankSwapOnFloat')[0], false);
  expect('float offset', ops(client, 'components.floater', 'SetVerticalOffset'), []);

  // skinprefabs.lua: every skin only re-skins the hat build, so all of them stay open-top.
  const skins = recordedMaster.skins.map(skin => {
    expect(
      `${skin.name} skin`,
      [skin.spawned, skin.operations.map(({ target, name, args }) => [target, name, ...args])],
      [
        [],
        [
          ['AnimState', 'SetSkin', skin.name, build],
          ['components.inventoryitem', 'ChangeImageName', skin.name],
        ],
      ],
    );
    return skin.name;
  });
  if (!skins.length) {
    throw new Error('Expected eyebrellahat skins');
  }

  // eyebrella_onequip / eyebrella_onunequip on a player, a wearer without a shadow, and with a skin.
  const player = wearing(find(snapshot, 'master-player'));
  const shadows = player.filter(([name]) => name === 'SetSize').map(([, ...shadow]) => shadow);
  const [equippedShadow, unequippedShadow] = shadows;
  const [consumePeriod] = args(recordedMaster, 'inst', 'DoPeriodicTask');
  const consume = ['DoPeriodicTask', consumePeriod];
  const swap = ['OverrideSymbol', 'swap_hat', build, 'swap_hat'];
  const worn = [swap, consume, ...opentop, ['SetSize', ...equippedShadow]];
  const unworn = [...cleared, ...clearedHead];
  expect('player equip', player, [...worn, ...unworn, ['Cancel'], ['SetSize', ...unequippedShadow]]);
  expect('equip', wearing(recordedMaster), [swap, consume, ...opentop, ...cleared, ['Cancel']]);
  const skinned = find(snapshot, 'master-skinned');
  const { skin } = skinned.scenario.equip;
  expect('skinned equip', wearing(skinned), [
    ['PushEvent', 'equipskinneditem', skin],
    ['OverrideItemSkinSymbol', 'swap_hat', skin, 'swap_hat', skinned.entity, build],
    ...worn.slice(1),
    ['PushEvent', 'unequipskinneditem', skin],
    ...unworn,
    ['Cancel'],
    ['SetSize', ...unequippedShadow],
  ]);

  // fueled.lua's saves: nothing while full, then the fuel left.
  const perish = find(snapshot, 'master-perish');
  const saves = ops(perish, 'components.fueled', 'OnSave', { kind: 'return' }).map(op => op.args[0]);
  expect('saves', saves, [{ kind: 'nil' }, { fuel: 1 }, { fuel: 2 }]);

  // eyebrella_perish: the wearer's shadow shrinks, the hat removes itself, then the wearer hears umbrellaranout. The
  // recorder's own unequip follows the removal; the sequences below stop before it.
  const event = 'umbrellaranout';
  const ranOut = ['PushEvent', event, { equipslot: 'head', prefab: snapshot.prefab }];
  const perishing = [...worn, ['SetSize', ...unequippedShadow], ['Remove'], ranOut];
  expect('perish', wearing(perish).slice(0, perishing.length), perishing);
  const noShadow = [swap, consume, ...opentop, ['Remove'], ranOut];
  expect(
    'perish without a shadow',
    wearing(find(snapshot, 'master-perish-no-shadow')).slice(0, noShadow.length),
    noShadow,
  );
  for (const name of ['master-perish-no-owner', 'master-perish-unequipped']) {
    expect(name, wearing(find(snapshot, name)), [['Remove']]);
  }
  // simple_onequiptomodel only stops the consumption.
  expect('equip to model', wearing(find(snapshot, 'master-equip-to-model')), [consume, ['Cancel']]);

  // fueled.lua runs from its source, so its level and type are read from what they did: a full USAGE fuel.
  const [insulation] = args(recordedMaster, 'components.insulator', 'SetInsulation');
  const [effectiveness] = args(recordedMaster, 'components.waterproofer', 'SetEffectiveness');
  args(recordedMaster, 'components.insulator', 'SetSummer');
  expect('insulation', [insulation, effectiveness], [t.INSULATION_LARGE, t.WATERPROOFNESS_ABSOLUTE]);
  const [{ percent }] = ops(perish, 'inst', 'PushEvent')
    .filter(op => op.args[0] === 'percentusedchange')
    .map(op => op.args[1]);
  expect('fuel level', percent, 1 / t.EYEBRELLA_PERISHTIME);
  const firstTags = ops(perish, 'inst', 'AddTag').map(op => op.args[0]);
  expect(
    'fuel type',
    [firstTags.includes('needssewing'), firstTags.some(tag => tag.endsWith('_fueled'))],
    [true, false],
  );

  return {
    archive: archiveName(asset),
    bank,
    build,
    clip,
    loop,
    tags: allTags,
    floater: { size, scale },
    effects: floatingEffects(find(snapshot, 'master-floating')),
    skins,
    equipslot: written(recordedMaster, 'components.equippable', 'equipslot'),
    insulated: written(recordedMaster, 'components.equippable', 'insulated'),
    fueled: { fuelType: 'USAGE', maxFuel: t.EYEBRELLA_PERISHTIME, period: consumePeriod },
    waterproofer: { effectiveness },
    insulator: { insulation, summer: true },
    shadow: { equipped: equippedShadow, unequipped: unequippedShadow },
    perishEvent: event,
    haunt: launchHaunt(recordedMaster),
    ...clips,
  };
}

function signatures(snapshot) {
  const localFunctions = snapshot.localFunctions.filter(
    fn => fn.startLine >= EYEBRELLA_FIRST_LINE && fn.startLine <= EYEBRELLA_LAST_LINE,
  );
  if (localFunctions.length === 0) {
    throw new Error('No eyebrella local functions in the snapshot');
  }
  const equip = { parameters: ['ItemEntity', 'EyebrellaHatOwner'], returnType: 'void' };
  const item = { parameters: ['ItemEntity'], returnType: 'void' };
  return (
    emitPrefabSignatures([{ ...snapshot, localFunctions }], {
      registrations: [],
      staticContracts: new Map(),
      typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
      localContracts: {
        eyebrella_onequip: equip,
        eyebrella_onunequip: equip,
        eyebrella_perish: item,
        eyebrella_custom_init: item,
      },
    }) +
    `\n/** The wearer, as the eyebrella callbacks reach it: its shadow grows under the hat when it has one. */\n` +
    `export type EyebrellaHatOwner = {\n  readonly DynamicShadow?: { SetSize(width: number, height: number): unknown };\n};\n`
  );
}

export default {
  prefab: 'eyebrellahat',
  profile,
  config,
  signatures,
};
