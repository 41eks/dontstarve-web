import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { floatingEffects } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * prefabs/mandrake_inactive.lua returns `mandrake` (rawfn) and `cookedmandrake` (cookedfn), both from commonfn. Only
 * `mandrake` is recorded: cookedfn, oneaten_cooked and commonfn's non-cookable branch do not apply to it.
 */
const instance = 'ItemEntity';
const master = (name, seed, options = {}) => ({ name, master: true, seed, ...options });
const profile = {
  file: 'prefabs/mandrake_inactive.lua',
  scenes: standardScenes('mandrake', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/mandrake_inactive.lua', 'prefabs/ash.lua'],
    animations: { mandrake: ['mandrake.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // oneaten_raw and oncooked play the death sound on the eater (the cooker here) and schedule its doareasleep half a
    // second later; onputininventory plays the object clip.
    master('master', 42, {
      tuning: [
        'STACK_SIZE_SMALLITEM',
        'HEALING_HUGE',
        'CALORIES_HUGE',
        'MANDRAKE_SLEEP_RANGE',
        'MANDRAKE_SLEEP_RANGE_COOKED',
        'MANDRAKE_SLEEP_TIME',
      ],
      constants: ['FOODTYPE'],
      steps: [
        { run: ['edible', 'SetOnEatenFn', 'self', 'doer'] },
        { run: ['cookable', 'SetOnCookedFn', 'self', 'doer'] },
        { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self'] },
      ],
    }),
    // A second seed draws different MakeSmallPropagator values, checked against the preset ranges.
    master('master-seed', 43),
    master('master-floating', 42, { floating: true }),
    // A player eats it; half a second later doareasleep runs over what FindEntities returns: the eater itself, a
    // second player (skipped without PVP), frozen, pinned and fossilized creatures (skipped), a rider whose mount gets
    // ridersleep, a sleeper, a creature with only grogginess, and one with neither (knockedout).
    master('master-areasleep', 44, {
      tuning: ['MANDRAKE_SLEEP_RANGE', 'MANDRAKE_SLEEP_RANGE_COOKED', 'MANDRAKE_SLEEP_TIME'],
      doer: { tags: ['player'], position: [2, 0, 3] },
      pvp: false,
      findEntities: [
        { doer: true },
        { tags: ['player'] },
        { tags: ['sleeper'], frozen: true, sleeper: true },
        { tags: ['sleeper'], frozen: false, stuck: true, sleeper: true },
        { tags: ['sleeper'], fossilized: true, sleeper: true },
        { tags: ['sleeper'], mount: true, sleeper: true },
        { tags: ['sleeper'], frozen: false, stuck: false, fossilized: false, sleeper: true },
        { tags: ['sleeper'], grogginess: true },
        { tags: ['sleeper'] },
      ],
      // Then the same player cooks one: oncooked sleeps the area over the cooked range.
      steps: [
        { run: ['edible', 'SetOnEatenFn', 'self', 'doer'] },
        { doerTask: true },
        { run: ['cookable', 'SetOnCookedFn', 'self', 'doer'] },
        { doerTask: true },
      ],
    }),
  ],
  typeImports: [
    [instance, '@dontstarve-web/inventory'],
    ['MandrakeSleeper', '../mandrake'],
  ],
};

function config(snapshot) {
  const [client, master, seed, floating] = snapshot.recordings;
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [clip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const [size] = args(client, 'components.floater', 'SetSize');
  const [verticalOffset] = args(client, 'components.floater', 'SetVerticalOffset');
  const [scale] = args(client, 'components.floater', 'SetScale');
  const { tuning, constants } = master;
  const stackSize = written(master, 'components.stackable', 'maxsize');
  const foodtype = written(master, 'components.edible', 'foodtype');
  // The doer's death sound and doareasleep task: once from oneaten_raw, once from oncooked.
  const doer = master.operations.filter(op => op.entity !== master.entity && op.entity !== 0);
  const sounds = doer.filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound').map(op => op.args[0]);
  const tasks = doer.filter(op => op.target === 'inst' && op.name === 'DoTaskInTime').map(op => op.args[0]);
  const putIn = ops(master, 'AnimState', 'PlayAnimation').at(-1)?.args;
  if (
    archiveName(animation) !== 'mandrake.zip' ||
    stackSize !== tuning.STACK_SIZE_SMALLITEM ||
    foodtype !== constants.FOODTYPE.VEGGIE ||
    written(master, 'components.cookable', 'product') !== 'cookedmandrake' ||
    written(master, 'components.edible', 'healthvalue') !== tuning.HEALING_HUGE ||
    written(master, 'components.edible', 'hungervalue') !== tuning.CALORIES_HUGE ||
    sounds.length !== 2 ||
    new Set(sounds).size !== 1 ||
    !isDeepStrictEqual(tasks, [0.5, 0.5]) ||
    !isDeepStrictEqual(putIn, ['object']) ||
    ops(client, 'components.floater', 'SetBankSwapOnFloat').length
  ) {
    throw new Error('Unsupported mandrake configuration');
  }
  const clipTable = snapshotClips(snapshot, animation, bank, facings(client));
  if (!clipTable.clips[clip]) {
    throw new Error('The mandrake idle clip is not in its bank');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    idle: clip,
    loop,
    tags: tags(client),
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    floater: { size, verticalOffset, scale },
    effects: floatingEffects(floating),
    stackSize,
    edible: {
      foodtype,
      healthvalue: written(master, 'components.edible', 'healthvalue'),
      hungervalue: written(master, 'components.edible', 'hungervalue'),
    },
    cookProduct: written(master, 'components.cookable', 'product'),
    putInInventoryClip: putIn[0],
    sleep: {
      sound: sounds[0],
      delay: tasks[0],
      range: tuning.MANDRAKE_SLEEP_RANGE,
      rangeCooked: tuning.MANDRAKE_SLEEP_RANGE_COOKED,
      time: tuning.MANDRAKE_SLEEP_TIME,
    },
    propagator: propagator([master, seed], 'small'),
    ...clipTable,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      commonfn: { parameters: ['string', 'boolean | undefined'], returnType: instance },
      rawfn: { parameters: [], returnType: instance },
      cookedfn: { parameters: [], returnType: instance },
      onputininventory: { parameters: [instance], returnType: 'void' },
      doareasleep: { parameters: ['MandrakeSleeper', 'number', 'number'], returnType: 'void' },
      oneaten_raw: { parameters: [instance, 'MandrakeSleeper'], returnType: 'void' },
      oncooked: { parameters: [instance, 'MandrakeSleeper', 'MandrakeSleeper | undefined'], returnType: 'void' },
      oneaten_cooked: { parameters: [instance, 'MandrakeSleeper'], returnType: 'void' },
    },
  });
}

export default { prefab: 'mandrake', profile, config, signatures };
