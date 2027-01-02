import {
  animAssets,
  archiveName,
  args,
  firstArgs,
  hammerWorkable,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const TS_REPAIRER = ['string | undefined', 'string | undefined'];
const file = 'prefabs/chessjunk.lua';
const instance = 'ChessJunkInstance';

const scionIds = ['bishop_nightmare', 'knight_nightmare', 'rook_nightmare'];

const HAMMERER = 'entity:player:';
const DOER = 'entity:player,repairer:';
const work = { work: ['SetOnWorkCallback', 2, 1] };
const finish = random => ({ work: ['SetOnFinishCallback'], worker: HAMMERER, random });
/** What Repairable:Repair does: the work it adds, then onrepaired. The fields give the doer what OnRepaired reads. */
const repaired = (workleft, doer, fields = '') => ({
  fixture: `local inst, argument = ...
local doer = ${doer ? `argument("${doer}")` : 'nil'}
${fields}
inst.components.workable.workleft = ${workleft}
inst.components.repairable.onrepaired(inst, doer)`,
});
/** Lua 201: the styles whose loot has the pouch. */
const STYLE_WITH_POUCH = ['chessjunk1', 'chessjunk2'];
const save = { save: true };
const LOOT = 'entity::unwrappable';
const dropped = prefab => [
  { fixture: `local _, argument = ... argument("${LOOT}").prefab = "${prefab}"` },
  { event: ['loot_prefab_spawned', { loot: LOOT }] },
];

function scenarios(prefab) {
  const master = (name, options = {}) => ({ name, prefab, master: true, seed: 42, ...options });
  /** The scion's own methods and components answer as asked: the scenes run the original ones. */
  const scion = (name, { follower = {}, combat = {}, ...options }) =>
    master(name, {
      spawnStubs: ['maxwell_smoke', 'collapse_small', ...scionIds],
      spawnStubMethods: ['TryBefriendChess'],
      spawnComponents: Object.fromEntries(scionIds.map(id => [id, ['combat', 'follower', 'followermemory']])),
      componentMethods: { followermemory: ['RememberLeaderDetails'] },
      queries: { follower: { GetLeader: 'nil', ...follower }, combat: { CanTarget: true, ...combat } },
      tuning: ['CHESSJUNK_SPAWNSCION_CHANCE'],
      ...options,
    });
  const friendly = [repaired(6, DOER, 'doer.userid = "KU_test" doer.prefab = "wilson"'), save, { taskAt: 0.7 }];
  return [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master'),
    master('master-seed-43', { seed: 43 }),
    // A blow, then the last one: its roll fails, then succeeds, and succeeds at the chance itself for a hammerer who
    // cannot be fought. The roll and the draw of the scion are the same number here; the scenes draw the other scions.
    scion('master-hammer', { steps: [work, finish(0.99)] }),
    scion('master-hammer-scion', { steps: [finish(0)] }),
    scion('master-hammer-untargetable', { combat: { CanTarget: false }, steps: [finish(0.1)] }),
    // Two gears short of the full 6, the last one, OnSave, and the scion 0.7 s later: the players around are asked first.
    scion('master-repair', {
      players: [{ id: 'friend', tags: ['player'], position: [3, 0, 0] }],
      steps: [repaired(4, DOER), save, ...friendly],
    }),
    scion('master-load', {
      steps: [
        { call: ['OnLoad'] },
        // SetWorkLeft, which the stand-in records, leaves the field that OnRepaired then reads.
        { set: ['workable', 'workleft', 6] },
        { call: ['OnLoad', { repaired: true, repairerid: 'KU_test', repairerchar: 'wendy' }] },
        save,
      ],
    }),
    // Year of the Clockwork Knight: the pouch of the loot is wrapped around a nugget; styles 1 and 2 alone drop one.
    master('master-yoth', {
      specialEvent: 'year_of_the_knight',
      spawnStubs: ['lucky_goldnugget'],
      componentMethods: { unwrappable: ['WrapItems'] },
      steps: STYLE_WITH_POUCH.includes(prefab) ? [...dropped('redpouch_yoth'), ...dropped('gears')] : [],
    }),
  ];
}

function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${file} ${what}`);
  }
}
const same = (actual, expected, what) =>
  expect(JSON.stringify(actual) === JSON.stringify(expected), `${what}: ${JSON.stringify(actual)}`);
const plays = (recording, name = 'PlayAnimation') => ops(recording, 'AnimState', name).map(op => op.args);
const sounds = recording => firstArgs(ops(recording, 'SoundEmitter', 'PlaySound'));
const spawned = recording => firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0 }));
const saved = recording => firstArgs(ops(recording, 'inst', 'OnSave', { kind: 'return' }));

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
  const { client, master } = recordings;
  const { prefab } = snapshot;
  const style = written(client, 'inst', 'style');
  same(prefab, `chessjunk${style}`, 'style');
  const [bank] = args(client, 'AnimState', 'SetBank');
  same([args(client, 'AnimState', 'SetBuild'), animAssets(client)], [[bank], [`anim/${bank}.zip`]], 'art');
  const [idle, hit] = [`idle${style}`, `hit${style}`];
  same(plays(client), [[idle]], 'initial clip');
  const catalog = snapshotClips(snapshot, animAssets(client)[0], bank, 1);
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips');

  // A blow: hit then idle; the last one: the loot, gone, then the metal collapse.
  const hammer = recordings['master-hammer'];
  same([plays(hammer).slice(1), plays(hammer, 'PushAnimation')], [[[hit]], [[idle, false]]], 'blow');
  // Or the lightning, the smoke and the scion, which goes for a hammerer it can target.
  const struck = recordings['master-hammer-scion'];
  const [strike] = args(struck, 'TheWorld', 'PushEvent', { entity: 0 });
  const [smoke, scion] = spawned(struck);
  const targets = recording => ops(recording, 'components.combat', 'SetTarget', { entity: null }).length;
  same([targets(struck), targets(recordings['master-hammer-untargetable'])], [1, 0], 'target');
  same(spawned(recordings['master-hammer-untargetable']), [smoke, scion], 'scion at the chance itself');

  // Short of the full work: hit then idle; at it: hit in a loop, and 0.7 s later the loot and the scion.
  const repair = recordings['master-repair'];
  same([plays(repair).slice(1), plays(repair, 'PushAnimation')], [[[hit], [hit, true]], [[idle, false]]], 'repair');
  const [delay] = args(repair, 'inst', 'DoTaskInTime');
  const [extraLoot, extraChance] = args(repair, 'components.lootdropper', 'AddChanceLoot');
  same(
    ops(repair, 'inst', 'TryBefriendChess', { entity: null }).length,
    2,
    'befriending of the doer, then of a player',
  );
  one(repair, 'components.followermemory', 'RememberLeaderDetails', { entity: null });
  const details = char => ({ repaired: true, repairerchar: char, repairerid: 'KU_test' });
  same(saved(repair).slice(1), [details('wilson')], 'saved repair');
  same(
    [plays(recordings['master-load']).slice(1), saved(recordings['master-load'])],
    [[[hit, true]], [details('wendy')]],
    'load',
  );

  const yoth = ops(recordings['master-yoth'], 'components.lootdropper', 'AddChanceLoot')[0]?.args;
  expect((yoth !== undefined) === STYLE_WITH_POUCH.includes(prefab), 'pouch');
  const [[table, loot]] = ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => op.args);
  same(args(master, 'components.lootdropper', 'SetChanceLootTable'), [table], 'loot table');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  same(physicsHeight, 2, 'physics height');
  return {
    prefab,
    style,
    archive: archiveName(animAssets(client)[0]),
    bank,
    initialClip: idle,
    idle,
    hit,
    ...catalog,
    tags: tags(client),
    physicsRadius,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    lootTable: { name: table, loot },
    workable: {
      ...hammerWorkable(master, prefab),
      maxWork: args(master, 'components.workable', 'SetMaxWork')[0],
    },
    repairMaterial: written(master, 'components.repairable', 'repairmaterial'),
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    sounds: { hit: sounds(hammer)[0], repair: sounds(repair)[0], resurrect: sounds(repair)[1] },
    collapse: {
      prefab: one(hammer, 'global', 'SpawnPrefab', { entity: 0 }).args[0],
      material: one(hammer, 'inst', 'SetMaterial', { entity: null }).args[0],
    },
    repaired: { delay, loot: { prefab: extraLoot, chance: extraChance } },
    scion: { chance: struck.tuning.CHESSJUNK_SPAWNSCION_CHANCE, strike, smoke },
    ...(yoth ? { yoth: { pouch: yoth[0], chance: yoth[1], contents: spawned(recordings['master-yoth'])[0] } } : {}),
  };
}

const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: [
      ['EntityPersistData', '../saveRecord'],
      ['EventData', '../../../componets/src/entityEvents'],
      ['PrefabInstance', '../prefabInstance'],
      ['WorkableOnFinishFn', '../../../componets/src/workable'],
      ['WorkableOnWorkFn', '../../../componets/src/workable'],
      [instance, '../chessjunk'],
    ],
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance)],
    localContracts: {
      SpawnScionAtXZ: {
        parameters: [
          'number',
          'number',
          'boolean',
          `${instance}['style']`,
          'PrefabInstance | undefined',
          ...TS_REPAIRER,
        ],
        returnType: 'void',
      },
      OnPlayerRepaired: { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'void' },
      OnRepaired: { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'void' },
      YOTH_OnLootPrefabSpawned: { parameters: [instance, "EventData<'loot_prefab_spawned'>"], returnType: 'void' },
      BasePile: { parameters: [`${instance}['style']`], returnType: instance },
      Junk: { parameters: [`${instance}['style']`], returnType: `() => ${instance}` },
    },
  });

/** `chessjunk<style>`; `rest` adds the scenes. The random `chessjunk` and its respawners are other prefabs of the file. */
export const chessjunkProfile = (style, rest) => {
  const prefab = `chessjunk${style}`;
  return {
    prefab,
    profile: {
      file,
      // TryLuckRoll and LuckFormulas are componentutil.lua's, which reads STRINGS; simutil.lua finds the players around.
      requires: ['strings', 'componentutil', 'simutil'],
      scenarios: scenarios(prefab),
      clipDomains: () => ({ 'inst.style': [String(style)], 'tostring(inst.style)': [String(style)] }),
      ...rest,
    },
    config,
    signatures,
  };
};
