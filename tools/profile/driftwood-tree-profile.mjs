import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags as prefabTags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/**
 * What the profiles of prefabs/driftwood_trees.lua share: driftwood_tall, driftwood_small1 and driftwood_small2, all of
 * fn(type_name, is_large). No stategraph, brain, child entity or skin.
 */
const instance = '(PrefabInstance & { is_large?: boolean })';
const player = 'tagged:player';
const ghost = 'tagged:playerghost';
/** TheCamera:GetRightVec() is +x in the recorder, so a chopper at +x stands to the right of the tree. */
const right = 'target:1,0,0';
const left = 'target:-1,0,0';
const inLine = 'target:0,0,0';

const tuning = [
  'DRIFTWOOD_TREE_CHOPS',
  'DRIFTWOOD_SMALL_CHOPS',
  'HAUNT_COOLDOWN_SMALL',
  'HAUNT_COOLDOWN_MEDIUM',
  'LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_SMALL',
  'LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE',
  'LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_SMALL',
  'LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_LARGE',
  'LUNARHAIL_BUILDUP_DECAY_TICK_TIME',
  'LUNARHAIL_BUILDUP_DECAY_RATE',
];

const chop = (workleft, worker = player) => ({ work: ['SetOnWorkCallback', workleft, 1], worker });
const finish = worker => ({ work: ['SetOnFinishCallback'], worker });
const ignite = { component: ['burnable', 'Ignite'] };
const burn = { run: ['burnable', 'SetOnBurntFn', 'self'] };
const haunt = { run: ['hauntable', 'SetOnHauntFn', 'self', ghost] };
const status = { field: ['inspectable', 'getstatus', 'self'] };
const animover = { event: ['animover'] };
const save = { save: true };
const load = data => ({ call: data ? ['OnLoad', data] : ['OnLoad'] });
/** DefaultBurntFn's TheWorld.Map:IsOceanAtPoint, which the recorder's map does not have. */
const ocean = value => ({ fixture: `TheWorld.Map.IsOceanAtPoint = function() return ${value} end` });

const master = (name, seed, steps, options = {}) => ({
  name,
  master: true,
  seed,
  taskHandles: true,
  spawnStubs: ['ash'],
  ...(steps && { steps }),
  ...options,
});

const shared = [
  { name: 'client', master: false, seed: 42 },
  // The pristine half reads no world state; MakeSnowCovered runs on the master only.
  master('master', 42, undefined, { tuning }),
  master('master-seed-43', 43),
  master('master-seed-44', 44),
  // Workable:WorkedBy's order: every strike calls onwork, the last one then onfinish (master-fell*).
  master('master-chop', 45, [status, chop(2), chop(2, ghost), save]),
  master('master-snow', 46, undefined, { state: { issnowcovered: true } }),
  master('master-hail', 47, undefined, { lunarHailWorkable: true }),
  master('master-hail-snow', 48, undefined, { state: { issnowcovered: true }, lunarHailWorkable: true }),
  master('master-hail-clear', 49, undefined, { runTasks: [0] }),
  master('master-haunt', 50, [haunt, burn, haunt]),
  master('master-burning', 51, [ignite, status, save]),
  master('master-burnt', 52, [burn, status, save, finish(player), status, save, animover]),
  master('master-burnt-ghost', 53, [burn, finish(ghost)]),
  // The second OnLoad finds the burnt tag and does nothing.
  master('master-load-burnt', 54, [load({ burnt: true }), status, load({ burnt: true }), save]),
  master('master-load-none', 55, [load(), load({}), status, save]),
  master('master-load-burnt-stump', 56, [ocean(false), load({ burnt: true, stump: true })]),
  master('master-load-burnt-stump-ocean', 57, [ocean(true), load({ burnt: true, stump: true })]),
];

const large = [
  master('master-fell-right', 60, [chop(0), finish(right), status, save, finish(player)]),
  master('master-fell-left', 61, [chop(0), finish(left)]),
  // `Dot(...) > 0` counts a chopper in line with the tree along the camera as on its left.
  master('master-fell-in-line', 62, [chop(0), finish(inLine)]),
  master('master-load-stump', 63, [load({ stump: true }), status, save, haunt, finish(player)]),
  master('master-stump-burnt', 64, [load({ stump: true }), ocean(false), ignite, status, save, burn]),
];

const small = [master('master-fell', 60, [chop(0), finish(player), status, save, animover])];

const typeImports = [
  ['EntityPersistData', '../saveRecord'],
  ['PrefabInstance', '../prefabInstance'],
  ['WorkableOnFinishFn', '../../../componets/src/workable'],
  ['WorkableOnWorkFn', '../../../componets/src/workable'],
];

const mapObject = (object, fn) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, fn(value)]));

/** Every Play and Push on the tree, in order, with the arguments the Lua passed. */
const plays = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(op => [op.name.slice(0, 4), ...op.args]);
const sounds = recording => ops(recording, 'SoundEmitter', 'PlaySound').map(op => op.args);
const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const statuses = recording =>
  returned(recording, 'components.inspectable', 'getstatus').map(value => (value?.kind === 'nil' ? null : value));
const saves = recording => returned(recording, 'inst', 'OnSave');
/** Object key order and empty Lua tables (`{}` or `[]`) do not matter to the comparisons below. */
const plain = value =>
  Array.isArray(value)
    ? value.length
      ? value.map(plain)
      : {}
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, plain(value[key])]),
        )
      : value;

function config(snapshot, isLarge) {
  const { prefab } = snapshot;
  const same = (actual, expected, what) => {
    if (JSON.stringify(plain(actual)) !== JSON.stringify(plain(expected))) {
      throw new Error(`Unexpected ${prefab} ${what}: ${JSON.stringify(actual)}`);
    }
  };
  const find = name => {
    const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
    if (!recording) {
      throw new Error(`No ${prefab} scenario ${name}`);
    }
    return recording;
  };
  const masters = snapshot.recordings.filter(({ scenario }) => scenario.master);
  const client = find('client');
  const built = find('master');
  const burnt = find('master-burnt');
  const fells = isLarge ? ['master-fell-right', 'master-fell-left', 'master-fell-in-line'] : ['master-fell'];
  const fell = find(fells[0]);

  // Art: one archive holds the bank and the build; no Play or Push passes a loop argument but the pushed stump's false.
  const [animation, ...otherArchives] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  same([animation, build, otherArchives, facings(client)], [`anim/${bank}.zip`, bank, [], 1], 'art');
  const catalog = snapshotClips(snapshot, animation, bank, facings(client));
  // The branches of the other size name clips this bank lacks; the ones this size plays must all be there.
  same(
    Object.keys(catalog.clipsNotInBank).sort(),
    isLarge ? ['fall'] : ['fallleft', 'fallright', 'stump'],
    'clips outside the bank',
  );
  same(catalog.dynamicClips, [], 'computed clips');

  const checkPlays = (name, expected) => same(plays(find(name)), [['Play', 'idle'], ...expected], `${name} clips`);
  const checkSaves = (name, expected) => same(saves(find(name)), expected, `${name} saves`);
  const checkStatuses = (name, expected) => same(statuses(find(name)), expected, `${name} statuses`);
  same(plays(client), [['Play', 'idle']], 'client clips');
  checkPlays('master-chop', [
    ['Play', 'chop'],
    ['Play', 'chop'],
  ]);
  checkSaves('master-chop', [{}]);
  checkStatuses('master-chop', [null]);
  checkPlays('master-burning', []);
  checkSaves('master-burning', [{ burnt: true }]);
  checkStatuses('master-burning', ['BURNING']);
  checkPlays('master-burnt', [
    ['Play', 'burnt'],
    ['Play', 'chop_burnt'],
  ]);
  // A small tree turns into a stump as it crumbles; the tall one does not.
  checkSaves('master-burnt', [{ burnt: true }, isLarge ? { burnt: true } : { burnt: true, stump: true }]);
  checkStatuses('master-burnt', ['BURNT', 'BURNT']);
  checkPlays('master-load-burnt', [['Play', 'burnt']]);
  checkSaves('master-load-burnt', [{ burnt: true }]);
  checkPlays('master-load-none', []);
  checkSaves('master-load-none', [{}]);
  const spawned = recording => firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0 }));
  for (const [name, ash] of [
    ['master-load-burnt-stump', ['ash']],
    ['master-load-burnt-stump-ocean', []],
  ]) {
    checkPlays(name, [['Play', 'stump', false]]);
    same(spawned(find(name)), ash, `${name} spawns`);
    same(ops(find(name), 'inst', 'Remove').length, 1, `${name} removal`);
  }
  same(ops(burnt, 'inst', 'Remove').length, 1, 'removal after chop_burnt');

  const drops = fells.map(name => args(find(name), 'components.lootdropper', 'DropLoot')[0]);
  if (isLarge) {
    checkPlays('master-fell-right', [
      ['Play', 'fallleft'],
      ['Push', 'stump', false],
    ]);
    for (const name of ['master-fell-left', 'master-fell-in-line']) {
      checkPlays(name, [
        ['Play', 'fallright'],
        ['Push', 'stump', false],
      ]);
    }
    same(
      drops.map(({ x, y, z }) => [x, y, z]),
      [
        [-1, 0, 0],
        [1, 0, 0],
        [1, 0, 0],
      ],
      'loot points',
    );
    checkSaves('master-fell-right', [{ stump: true }]);
    checkStatuses('master-fell-right', ['CHOPPED']);
    checkPlays('master-load-stump', [['Play', 'stump', false]]);
    checkSaves('master-load-stump', [{ stump: true }]);
    checkSaves('master-stump-burnt', [{ burnt: true, stump: true }]);
    checkStatuses('master-stump-burnt', ['CHOPPED']);
    same(spawned(find('master-stump-burnt')), ['ash'], 'burnt stump spawns');
  } else {
    checkPlays('master-fell', [['Play', 'fall']]);
    // Saved while `fall` plays, a small tree loads whole again: nothing marks it as felled.
    checkSaves('master-fell', [{}]);
    checkStatuses('master-fell', [null]);
    same(ops(fell, 'inst', 'Remove').length, 1, 'removal after fall');
  }

  // Components.
  const burnable = (recording, index) => {
    const [fire, offset, follow] = ops(recording, 'components.burnable', 'AddBurnFX')[index].args;
    same([fire, offset.x, offset.y, offset.z, follow?.kind], ['fire', 0, 0, 0, 'nil'], 'fire');
    return {
      prefab: fire,
      time: ops(recording, 'components.burnable', 'SetBurnTime')[index].args[0],
      level: ops(recording, 'components.burnable', 'SetFXLevel')[index].args[0],
    };
  };
  const work = (recording, index) => ({
    action: ops(recording, 'components.workable', 'SetWorkAction')[index].args[0].name.slice('ACTIONS.'.length),
    workLeft: ops(recording, 'components.workable', 'SetWorkLeft')[index].args[0],
  });
  const cooldown = (recording, index) =>
    ops(recording, 'components.hauntable', 'cooldown', { kind: 'write' }).at(index).args[0];
  const treeWork = work(built, 0);
  same(
    treeWork,
    { action: 'CHOP', workLeft: built.tuning[isLarge ? 'DRIFTWOOD_TREE_CHOPS' : 'DRIFTWOOD_SMALL_CHOPS'] },
    'work',
  );
  same(
    firstArgs(ops(find('master-haunt'), 'components.hauntable', 'SetOnHauntFn', { kind: 'return' })),
    [false, false],
    'haunt results',
  );
  same(
    [cooldown(built, -1), cooldown(burnt, -1)],
    [built.tuning.HAUNT_COOLDOWN_MEDIUM, built.tuning.HAUNT_COOLDOWN_SMALL],
    'haunt cooldowns',
  );

  // `0.7 + math.random() * 0.3` on each channel alike, opaque.
  const colour = { base: 0.7, span: 0.3 };
  const draws = masters.map(recording => {
    const [r, g, b, a] = args(recording, 'AnimState', 'SetMultColour');
    if (r !== g || r !== b || a !== 1 || r < colour.base || r > colour.base + colour.span) {
      throw new Error(`Unexpected ${prefab} colour in ${recording.scenario.name}`);
    }
    return r;
  });
  if (new Set(draws).size !== draws.length) {
    throw new Error(`Expected a colour draw per ${prefab} seed`);
  }

  // MakeSnowCovered and lunar hail.
  const symbol = name => ops(find(name), 'AnimState', 'OverrideSymbol').at(-1).args;
  const layer = name =>
    find(name).operations.findLast(op => op.target === 'AnimState' && ['Show', 'Hide'].includes(op.name)).name;
  const [snowSymbol, snowBuild, snowSource] = symbol('client');
  same(
    ['client', 'master', 'master-snow', 'master-hail', 'master-hail-snow', 'master-hail-clear'].map(layer),
    ['Hide', 'Hide', 'Show', 'Show', 'Show', 'Hide'],
    'snow layer',
  );
  same(symbol('master-hail-clear'), [snowSymbol, snowBuild, snowSource], 'clear snow symbol');
  const snowTag = 'SnowCovered';
  const tags = prefabTags(client);
  same(tags.includes(snowTag), true, 'snow tag');

  const tables = mapObject(
    Object.fromEntries(
      ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(({ args: [name, rows] }) => [name, rows]),
    ),
    rows => rows.map(([item, chance]) => ({ prefab: item, chance })),
  );
  const [lootTable] = args(built, 'components.lootdropper', 'SetChanceLootTable');
  if (!tables[lootTable]) {
    throw new Error(`No ${prefab} loot table ${lootTable}`);
  }
  const burntLoot = args(burnt, 'components.lootdropper', 'SetLoot')[0];

  const [chopSound] = sounds(find('master-chop'))[0];
  same(sounds(find('master-chop')), [[chopSound]], 'chop sounds'); // The ghost's strike is silent.
  const [, [fellSound], [crumbleSound, , crumbleVolume]] = sounds(fell);
  const [[burntCrumble], [burntAxe]] = sounds(burnt);
  same(sounds(find('master-burnt-ghost')), [[burntCrumble]], 'ghost burnt sounds');
  same(burntCrumble, crumbleSound, 'crumble sound');

  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const icon = args(client, 'MiniMapEntity', 'SetIcon')[0];
  same(
    firstArgs(ops(client, 'inst', 'SetPrefabNameOverride')),
    [written(built, 'components.inspectable', 'nameoverride')],
    'name',
  );
  same(ops(client, 'inst', 'scrapbook_proxy', { kind: 'write' }).length, isLarge ? 0 : 1, 'scrapbook proxy');
  const stump = isLarge && find('master-load-stump');
  return {
    prefab,
    isLarge,
    archive: archiveName(animation),
    bank,
    build,
    initialClip: 'idle',
    facings: 1,
    ...catalog,
    clipSeconds: clipSeconds(bankClips(animation, bank), prefab),
    tags: tags.filter(tag => tag !== snowTag),
    nameOverride: written(built, 'components.inspectable', 'nameoverride'),
    ...(!isLarge && { scrapbookProxy: written(client, 'inst', 'scrapbook_proxy') }),
    minimap: { icon, priority: args(client, 'MiniMapEntity', 'SetPriority')[0] },
    physics: { radius, height },
    colour,
    snow: {
      tag: snowTag,
      symbol: snowSymbol,
      build: snowBuild,
      source: snowSource,
      layer: args(client, 'AnimState', 'Hide')[0],
      buildup: symbol('master-hail')[2],
      snowyBuildup: symbol('master-hail-snow')[2],
    },
    lunarHail: {
      work: args(built, 'components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: args(built, 'components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
      decayPeriod: built.tuning.LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
      decayRate: built.tuning.LUNARHAIL_BUILDUP_DECAY_RATE,
    },
    tree: {
      work: treeWork,
      burnable: burnable(built, 0),
      propagator: propagator(masters, 'medium'),
      hauntCooldown: cooldown(built, -1),
      loot: { table: lootTable, entries: tables[lootTable] },
      ...(isLarge && { lootDistance: Math.abs(drops[0].x) }),
    },
    burnt: {
      work: ops(burnt, 'components.workable', 'SetWorkLeft').at(isLarge ? -1 : 1).args[0],
      hauntCooldown: cooldown(burnt, -1),
      loot: burntLoot,
    },
    ...(isLarge && {
      stump: {
        work: work(stump, 1),
        burnable: burnable(stump, 1),
        // make_stump replaces MakeMediumPropagator with MakeSmallPropagator: the second write.
        propagator: propagator([stump, find('master-stump-burnt'), ...fells.map(find)], 'small', 1),
        hauntCooldown: cooldown(stump, -1),
        loot: args(stump, 'components.lootdropper', 'SpawnLootPrefab')[0],
      },
    }),
    sounds: {
      chop: chopSound,
      fell: fellSound,
      crumble: crumbleSound,
      fellCrumbleVolume: crumbleVolume,
      burntAxe,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...workableRegistrations(instance),
      { target: 'components.burnable', name: 'SetOnBurntFn', kind: 'call', parameters: [instance], returnType: 'void' },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
      // onload returns early on nil: SetPersistData passes it for a record without data.
      ...persistRegistrations(instance).map(registration =>
        registration.name === 'OnLoad'
          ? { ...registration, parameters: [instance, 'EntityPersistData | undefined'] }
          : registration,
      ),
    ],
    localContracts: {
      make_stump: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      fn: { parameters: ['string', 'boolean | undefined'], returnType: instance },
      // Only make_stump for the tall tree registers it.
      dig_up_driftwood_stump: {
        parameters: [instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`],
        returnType: 'void',
      },
    },
  });
}

/** The profile module of one of the three prefabs. */
export const driftwoodTree = (prefab, isLarge) => ({
  prefab,
  profile: {
    file: 'prefabs/driftwood_trees.lua',
    scenes: standardScenes(prefab, {
      chains: ['blast', 'fire'],
      extraModules: ['components/lootdropper'],
      prefabFiles: [
        'prefabs/driftwood_trees.lua',
        'prefabs/driftwood.lua',
        'prefabs/twigs.lua',
        'prefabs/charcoal.lua',
        'prefabs/ash.lua',
      ],
      animations: {
        [prefab]: [`${prefab}.zip`],
        driftwood_log: ['driftwood_log.zip'],
        twigs: ['twigs.zip'],
        charcoal: ['charcoal.zip'],
        ashes: ['ash.zip'],
      },
    }),
    scenarios: [...shared, ...(isLarge ? large : small)],
    typeImports,
  },
  config: snapshot => config(snapshot, isLarge),
  signatures,
});
