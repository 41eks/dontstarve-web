import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PondfishInstance';
/** What the fish turns into when it has perished (perishable.lua Perish). */
const SPOILED = 'fishmeat_small';
/** What the constructor names of the shared commonfn pass for a pondfish. */
const CATCH_BUILD = 'fish01';
/** A weight SetWeight rounds down to two decimals, and the percent it is of the fish's range. */
const SAVED_WEIGHT = 48.12;

const tuning = [
  'CALORIES_SMALL',
  'HEALING_TINY',
  'PERISH_SUPERFAST',
  'GOLD_VALUES',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];
/** Components the recorder has no stand-in for, with the methods the fish calls. */
const componentMethods = { bait: [], murderable: [], weighable: ['Initialize', 'SetWeight'] };
const master = (name, seed, steps = [], options = {}) => ({
  name,
  prefab: 'pondfish',
  master: true,
  seed,
  tuning,
  taskHandles: true,
  componentMethods,
  // inventoryitem.lua's default, which flop asks for.
  componentFields: { inventoryitem: { canbepickedup: true } },
  steps,
  ...options,
});
/** The newest one-shot task: the flop the last callback started. */
const flop = { task: true };
const drop = { run: ['inventoryitem', 'SetOnDroppedFn', 'self'] };
const pickup = { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self', 'tagged:player'] };
const adjective = { call: ['displayadjectivefn'], capture: true };
/** The two strings.lua names displayadjectivefn reads, as their own names. */
const hud = {
  fixture: `STRINGS = { UI = { HUD = { STALE_WATER = 'STALE_WATER', SPOILED_WATER = 'SPOILED_WATER' } } }`,
};
const tag = (added, removed) => ({
  fixture: `local inst = ... ${removed ? `inst:RemoveTag('${removed}')` : ''} inst:AddTag('${added}')`,
});

/**
 * prefabs/pondfish.lua pondfishfn: the freshwater fish, an inventory item without a stategraph, brain or child, so the
 * MasterSim scenarios' steps are its replays. pondeel shares commonfn and every callback; only its data differ.
 */
const profile = {
  file: 'prefabs/pondfish.lua',
  scenes: standardScenes('pondfish', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/pondfish.lua'],
    animations: { fish: ['fish.zip'] },
  }),
  requires: ['class', 'util', 'mathutil'],
  stubs: {
    // physics.lua's Launch throws the haunted item; only that it was thrown, and how fast, is of interest here.
    'pondfish/engine': 'Launch = function(_, launcher, speed) launcher:PushEvent("launched", { speed = speed }) end',
  },
  scenarios: [
    { name: 'client', prefab: 'pondfish', master: false, seed: 42 },
    // The first flop, then one after another: each queues one or two idles and the next flop.
    master('master', 42, [flop, flop, flop, flop]),
    // Other seeds draw other weights, delays and numbers of idles.
    master('second-seed', 43, [flop, flop]),
    master('third-seed', 44, [flop, flop]),
    // Dropped twice, the second time with a flop to cancel; picked up, with a flop and without one.
    master('drop-pickup', 45, [pickup, pickup, drop, drop, flop, pickup]),
    // Where it cannot be picked up the flopping stops.
    master('no-pickup', 46, [{ set: ['inventoryitem', 'canbepickedup', false] }, flop, drop, flop]),
    // lootdropper.lua's on_loot_dropped: a mob's catch, one without a dropper, one without data.
    master('loot', 47, [
      { event: ['on_loot_dropped', { dropper: 'item:merm:' }] },
      { event: ['on_loot_dropped', {}] },
      { event: ['on_loot_dropped'] },
    ]),
    master('adjective', 48, [hud, adjective, tag('stale'), adjective, tag('spoiled', 'stale'), adjective]),
    // standardcomponents.lua OnHauntLaunch, in the air and then landed.
    master('haunt', 49, [
      { run: ['hauntable', 'SetOnHauntFn', 'self', 'entity:playerghost'] },
      { set: ['inventoryitem', 'is_landed', true] },
      { run: ['hauntable', 'SetOnHauntFn', 'self', 'entity:playerghost'] },
    ]),
    master('perish', 50, [{ component: ['perishable', 'Perish'] }], {
      sourceComponents: ['perishable'],
      spawnStubs: [SPOILED],
    }),
    // weighable.lua itself: what it saves, and what a load restores.
    master(
      'save-load',
      51,
      [
        { component: ['weighable', 'OnSave'], capture: true },
        { event: ['on_loot_dropped', { dropper: 'item:merm:' }] },
        { component: ['weighable', 'OnSave'], capture: true },
        { component: ['weighable', 'OnLoad', { weight: SAVED_WEIGHT, owner_userid: 'KU_1', owner_name: 'Wurt' }] },
        { component: ['weighable', 'OnSave'], capture: true },
        { component: ['weighable', 'GetWeightPercent'], capture: true },
      ],
      { sourceComponents: ['weighable'] },
    ),
  ],
  typeImports: [[instance, '../pondfish']],
};

/** The clips the callbacks play and queue, in order. */
const plays = recording =>
  recording.operations
    .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name))
    .map(op => `${op.name} ${op.args[0]} ${op.args[1] === true}`);

/** Each DoTaskInTime with the function that started it, the delay and the idles queued since the one before. */
function flops(recording) {
  let queued = 0;
  return recording.operations.flatMap(op => {
    if (op.target === 'AnimState' && op.name === 'PushAnimation') {
      queued += 1;
    }
    if (op.target !== 'inst' || op.name !== 'DoTaskInTime' || op.args[1].name !== 'flop') {
      return [];
    }
    const by = { 43: 'flop', 51: 'ondropped', 161: 'commonfn' }[op.source.line];
    const task = { by, delay: op.args[0], queued };
    queued = 0;
    return [task];
  });
}

/** pondfish.lua 28-51 and 161: each delay is delay + math.random() * span, plus perIdle seconds for each queued idle. */
const FLOP = {
  first: { delay: 1, span: 2 },
  dropped: { delay: 0, span: 3 },
  next: { maxIdles: 2, perIdle: 2, span: 2 },
};
const within = (value, low, span) => value >= low && value <= low + span;
const inRange = ({ by, delay, queued }) =>
  ({
    commonfn: () => queued === 0 && within(delay, FLOP.first.delay, FLOP.first.span),
    ondropped: () => queued === 0 && within(delay, FLOP.dropped.delay, FLOP.dropped.span),
    flop: () =>
      queued >= 1 && queued <= FLOP.next.maxIdles && within(delay, queued * FLOP.next.perIdle, FLOP.next.span),
  })[by]();

const returned = (recording, target, name) =>
  ops(recording, target, name, { kind: 'return' }).map(op => (op.args[0]?.kind === 'nil' ? undefined : op.args[0]));

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master: base, loot, haunt, perish, 'save-load': saved, 'no-pickup': stopped } = recordings;
  const masters = snapshot.recordings.filter(({ scenario }) => scenario.master);
  const [archive, catchArchive, ...others] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [min, max] = args(base, 'components.weighable', 'Initialize');
  const weights = masters
    .filter(recording => recording !== saved)
    .map(recording => args(recording, 'components.weighable', 'SetWeight')[0]);
  const tasks = masters.flatMap(flops);
  const cancels = recording => ops(recording, 'task', 'Cancel').map(op => op.source.line);
  const [firstSave, lootSave, loadedSave] = returned(saved, 'components.weighable', 'OnSave');
  const edible = Object.fromEntries(
    ['healthvalue', 'hungervalue', 'sanityvalue', 'foodtype', 'ismeat'].map(name => [
      name,
      written(base, 'components.edible', name),
    ]),
  );
  const replacement = written(base, 'components.perishable', 'onperishreplacement');
  const spawned = ops(perish, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0]);
  const launches = ops(haunt, 'inst', 'PushEvent', { entity: null }).filter(op => op.args[0] === 'launched');
  assertChecks('pondfish', {
    'its own art, and the build a catch shows on the line': [
      archive === `anim/${build}.zip`,
      catchArchive === `anim/${CATCH_BUILD}.zip`,
      isDeepStrictEqual(others, ['anim/eel.zip', 'anim/eel01.zip']),
      written(base, 'inst', 'build') === CATCH_BUILD,
      facings(client) === 1,
    ],
    'every weight is drawn from the range, and differs by seed': [
      ...weights.map(weight => within(weight, min, max - min)),
      new Set(weights).size === weights.length,
    ],
    'every flop waits as its source says, with one and with two idles seen': [
      ...tasks.map(inRange),
      isDeepStrictEqual([...new Set(tasks.map(({ by }) => by))].sort(), ['commonfn', 'flop', 'ondropped']),
      isDeepStrictEqual([...new Set(tasks.filter(({ by }) => by === 'flop').map(task => task.queued))].sort(), [1, 2]),
    ],
    'nothing but the idle is played, and only a drop restarts it': masters.map(recording =>
      plays(recording).every((play, i) =>
        i === 0 ? play === 'PlayAnimation idle false' : /^(Play|Push)Animation idle false$/.test(play),
      ),
    ),
    'a drop and a pickup cancel the flop, and it stops where it cannot be picked up': [
      isDeepStrictEqual(cancels(recordings['drop-pickup']), [62, 48, 62]),
      isDeepStrictEqual(cancels(stopped), [31, 31]),
      isDeepStrictEqual(
        flops(stopped).map(({ by }) => by),
        ['commonfn', 'ondropped'],
      ),
    ],
    'only loot with a dropper names its owner': [
      isDeepStrictEqual(
        ops(loot, 'components.weighable', 'prefab_override_owner', { kind: 'write' }).map(op => op.args[0]),
        ['merm'],
      ),
    ],
    'the adjective follows the freshness tag': [
      isDeepStrictEqual(returned(recordings.adjective, 'inst', 'displayadjectivefn'), [
        undefined,
        'STALE_WATER',
        'SPOILED_WATER',
      ]),
    ],
    'it perishes into its replacement': [
      isDeepStrictEqual(spawned, [replacement]),
      replacement === SPOILED,
      ops(perish, 'inst', 'Remove').length === 1,
    ],
    'a haunt launches it, and lifts it off the ground': [
      launches.length === 2 && launches.every(op => op.args[1].speed === haunt.tuning.LAUNCH_SPEED_SMALL),
      isDeepStrictEqual(args(haunt, 'components.inventoryitem', 'SetLanded'), [false, true]),
    ],
    'the weighable saves the weight and its owner': [
      isDeepStrictEqual(Object.keys(firstSave), ['weight']) && within(firstSave.weight, min, max - min),
      isDeepStrictEqual(lootSave, { ...firstSave, prefab_override_owner: 'merm' }),
      isDeepStrictEqual(loadedSave, { weight: SAVED_WEIGHT, owner_userid: 'KU_1', owner_name: 'Wurt' }),
      Math.abs(returned(saved, 'components.weighable', 'GetWeightPercent')[0] - (SAVED_WEIGHT - min) / (max - min)) <
        1e-9,
    ],
    'the prefab saves nothing itself': [ops(base, 'inst', 'OnSave', { kind: null }).length === 0],
  });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    bank,
    build,
    /** inst.build: the build SGwilson's catchfish shows on the line. */
    catchBuild: CATCH_BUILD,
    catchArchive: archiveName(catchArchive),
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, archive, bank, 1),
    tags: tags(client, snapshot.file),
    dynamicShadow: args(client, 'DynamicShadow', 'SetSize'),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      radius: args(client, 'Physics', 'SetSphere')[0],
    },
    components: firstArgs(ops(base, 'inst', 'AddComponent')),
    perishable: {
      time: args(base, 'components.perishable', 'SetPerishTime')[0],
      replacement,
      ignorewentness: written(base, 'components.perishable', 'ignorewentness'),
    },
    cookable: { product: written(base, 'components.cookable', 'product') },
    sinks: args(base, 'components.inventoryitem', 'SetSinks')[0],
    loot: args(base, 'components.lootdropper', 'SetLoot')[0],
    edible,
    haunt: { speed: haunt.tuning.LAUNCH_SPEED_SMALL, value: haunt.tuning.HAUNT_TINY },
    goldvalue: written(base, 'components.tradable', 'goldvalue'),
    weighable: { type: written(base, 'components.weighable', 'type'), minMax: [min, max] },
    /** Seconds: delay + random * span; the next flop is queued idles * perIdle + random * span away. */
    flop: FLOP,
  };
}

/** pondfish_data / pondeel_data (pondfish.lua 164-197): what the two fish of the file differ in. */
const FISH_DATA =
  '{ readonly weight_min: number; readonly weight_max: number; readonly perish_product: string; ' +
  'readonly loot: readonly string[]; readonly cookable_product: string; readonly healthvalue: number; ' +
  'readonly hungervalue: number; readonly perish_time: number; readonly goldvalue: number; ' +
  'readonly dynamic_shadow: readonly [number, number] }';

const callback = (...rest) => ({ parameters: [instance, ...rest], returnType: 'void' });

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      {
        target: 'inst',
        name: 'displayadjectivefn',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
    ],
    localContracts: {
      CalcNewSize: { parameters: [], returnType: 'number' },
      flop: callback(),
      ondropped: callback(),
      ondroppedasloot: callback("EventData<'on_loot_dropped'>"),
      onpickup: callback(),
      commonfn: {
        parameters: ['string', 'string', 'string', FISH_DATA],
        returnType: instance,
      },
      pondfishfn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'pondfish', profile, config, signatures };
