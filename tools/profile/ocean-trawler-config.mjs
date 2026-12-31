import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { assertChecks, reader } from './hound-profile.mjs';
import { entered, plays, replayOps } from './spider-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'OceanTrawlerInstance';
const TRAWLER = 'components/oceantrawler.lua';
const FISH = 'oceanfish_small_1';
const CAUGHT = `${FISH}_inv`;
const tuning = ['OCEAN_TRAWLER_SPAWN_FISH_MODIFIER', 'OCEAN_TRAWLER_LOWERED_PERISH_RATE', 'SEG_TIME'];

const instanceMethods = ['SetDeployExtraSpacing'];
const master = (name, options = {}) => ({
  name,
  prefab: 'ocean_trawler',
  master: true,
  seed: 42,
  stategraph: true,
  tuning,
  instanceMethods,
  // oceantrawler.lua runs as source; it adds timer itself.
  sourceComponents: ['oceantrawler'],
  componentMethods: { preserver: ['SetPerishRateMultiplier'] },
  ...options,
});

/** SGoceantrawler from tick 90, the trawler at the origin with its four slots. `random` 0.5 catches nothing. */
const replay = (name, { entities = [], world, ...options }) =>
  master(name, {
    worldComponents: { schoolspawner: ['GetFishPrefabAtPoint'] },
    worldReturns: { GetFishPrefabAtPoint: FISH },
    spawnStubs: [CAUGHT, 'fishmeat_small', 'collapse_small', 'ash', 'charcoal'],
    spawnStubPhysics: true,
    ...world,
    replay: {
      world: true,
      scheduler: true,
      random: 0.5,
      startTick: 90,
      percentOcean: 1,
      requires: ['componentutil'],
      sources: [TRAWLER],
      slotStorage: 4,
      spawnTags: { [CAUGHT]: ['oceanfish'] },
      entities,
      ...options,
    },
  });

const advance = advance => ({ advance });
const done = { animationDone: 'animover' };
const call = (method, ...args) => ({ componentCall: ['oceantrawler', method, ...args] });
const fish = (id, position = [1, 0, 0], extra = {}) => ({
  id,
  prefab: FISH,
  position,
  tags: ['oceanfish'],
  ...extra,
});
const caught = { store: { prefab: CAUGHT, tags: ['oceanfish'] } };
const bait = { store: { prefab: 'berries', tags: ['edible_VEGGIE', 'edible_GENERIC', 'cookable'], edible: true } };
const status = { callback: 'inspectable.getstatus', capture: true };
const hit = { work: 'SetOnWorkCallback' };
const settle = [advance(1), done, advance(1)];

const profile = {
  file: 'prefabs/ocean_trawler.lua',
  requires: ['class', 'util', 'prefabutil'],
  stubs: {
    // oceanfishdef.lua keys its school table by ocean tile; tiledefs.lua, which names those tiles in WORLD_TILES, needs
    // the engine's tile manager. The names answer constants.lua's GROUND ids. Nothing recorded reads the school table.
    ocean_tiles: `setmetatable(_G, { __newindex = function(env, name, value)
      rawset(env, name, value)
      if name == "WORLD_TILES" then
        setmetatable(value, { __index = function(_, tile) return GROUND[tile] end })
      end
    end })`,
  },
  scenes: standardScenes('ocean_trawler', {
    chains: ['blast', 'fire'],
    prefabFiles: [
      'prefabs/ocean_trawler.lua',
      'prefabs/boards.lua',
      'prefabs/rope.lua',
      'prefabs/silk.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      ocean_trawler: ['ocean_trawler.zip'],
      boards: ['boards.zip'],
      rope: ['rope.zip'],
      silk: ['silk.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', prefab: 'ocean_trawler', master: false, seed: 42, instanceMethods },
    master('master', { declarations: true, skins: true }),
    // OnSave / OnLoad of the prefab and the component, FishPreserverRate, and the bait each fish's diet takes.
    master('master-save', {
      taskHandles: true,
      steps: [
        { save: true },
        { component: ['oceantrawler', 'OnSave'], capture: true },
        { run: ['preserver', 'SetPerishRateMultiplier', 'self', 'tagged:fish'] },
        { component: ['oceantrawler', 'OnLoad', { lowered: true, elapsedsleeptime: 60, fishescaped: true }] },
        { component: ['oceantrawler', 'OnSave'], capture: true },
        { run: ['preserver', 'SetPerishRateMultiplier', 'self', 'tagged:fish'] },
        { run: ['preserver', 'SetPerishRateMultiplier', 'self', 'tagged:meat'] },
      ],
    }),
    // The prefab's callbacks one by one; the replays run them with the real stategraph and container.
    master('master-callbacks', {
      spawnStubs: ['collapse_small', 'fishmeat_small'],
      queries: { container: { IsEmpty: true, GetNumSlots: 4, GetItemInSlot: 'nil' } },
      steps: [
        { field: ['container', 'onopenfn', 'self'] },
        { field: ['container', 'onclosefn', 'self'] },
        { event: ['onbuilt'] },
        { field: ['inspectable', 'getstatus', 'self'] },
        { work: ['SetOnWorkCallback', 2, 1] },
        { call: ['OnLoad', { burnt: true }] },
        { save: true },
        { work: ['SetOnFinishCallback'] },
        { event: ['death'] },
      ],
    }),
    replay('replay-place', {
      steps: [
        status,
        { callback: 'container.onopenfn' },
        { callback: 'container.onclosefn' },
        { event: 'onbuilt' },
        ...settle,
      ],
    }),
    // Lowered, raised and struck in each fill: empty, medium and full pick their own clips.
    ...[0, 2, 4].map(count =>
      replay(`replay-fill-${count}`, {
        steps: [
          ...Array(count).fill(caught),
          status,
          call('Lower'),
          status,
          ...settle,
          hit,
          ...settle,
          call('Raise'),
          ...settle,
          hit,
          ...settle,
        ],
      }),
    ),
    // One fish within 2.5: random 0 catches it at the first check; its _inv twin goes in and the shoal hears of it.
    replay('replay-catch', {
      entities: [
        fish('far', [2.6, 0, 0]),
        fish('dead', [0.5, 0, 0], { health: { dead: true } }),
        fish('shoal', [1, 0, 0], { home: 'oceanfish_shoalspawner' }),
      ],
      steps: [
        call('Lower'),
        ...settle,
        advance(30),
        { random: 0 },
        advance(30),
        done,
        advance(2),
        status,
        call('Raise'),
        status,
      ],
    }),
    // 0.2 is over the 0.125 chance and under the doubled one: only the baited trawler catches, and the bait is used up.
    ...[
      ['unbaited', []],
      ['baited', [bait]],
    ].map(([name, items]) =>
      replay(`replay-${name}`, {
        entities: [fish('fish')],
        steps: [...items, { random: 0.2 }, call('Lower'), advance(60)],
      }),
    ),
    // Full: the fifth fish overflows. 0 catches it, 0.5 is over its escape chance of 0.2, and Raise throws it out.
    replay('replay-overflow', {
      entities: [fish('fish')],
      steps: [
        ...Array(4).fill(caught),
        { random: [0, 0, 0.5] },
        call('Lower'),
        advance(20),
        done,
        advance(2),
        call('Raise'),
        advance(1),
      ],
    }),
    // random 0 lets them all escape; the trawler then catches nothing until it is raised and fixed.
    replay('replay-escape', {
      entities: [fish('fish'), fish('next', [1.5, 0, 0])],
      steps: [
        ...Array(4).fill(caught),
        { random: 0 },
        call('Lower'),
        advance(60),
        done,
        advance(2),
        status,
        call('Raise'),
        ...settle,
        call('Fix'),
        status,
      ],
    }),
    // The overload chain, which OnUpdate's own GoToState("catch") replaces in play.
    replay('replay-overload', {
      steps: [{ goToState: 'overload' }, ...settle, done, advance(1), done, advance(1)],
    }),
    // catch_pst: no caller enters it.
    replay('replay-catch-pst', {
      steps: [
        { goToState: 'catch_pst', data: { empty: true } },
        ...settle,
        { goToState: 'catch_pst', data: {} },
        advance(1),
        ...Array(4).fill(caught),
        { goToState: 'catch_pst', data: {} },
        ...settle,
      ],
    }),
    // Asleep for a day (16 segments of 900 ticks): random 0.03 catches at every segment while the net holds.
    replay('replay-sleep', {
      entities: [{ id: 'other', position: [10, 0, 0], tags: ['oceantrawler'] }],
      queryIncludesSelf: true,
      steps: [
        call('Lower'),
        ...settle,
        call('OnEntitySleep'),
        advance(3600),
        { random: 0.03 },
        call('OnEntityWake'),
        ...settle,
        status,
        call('Raise'),
      ],
    }),
    // The same sleep after a load that had slept two segments already, and a raised trawler, which has no task to resume.
    replay('replay-sleep-loaded', {
      queryIncludesSelf: true,
      steps: [
        call('OnLoad', { lowered: true, elapsedsleeptime: 60, overflowfish: [CAUGHT], fishescaped: false }),
        call('OnEntitySleep'),
        advance(900),
        { random: 0.03 },
        call('OnEntityWake'),
        ...settle,
      ],
    }),
    replay('replay-sleep-raised', {
      steps: [call('OnEntitySleep'), advance(900), { random: 0 }, call('OnEntityWake'), advance(30)],
    }),
    replay('replay-load-escaped', {
      steps: [
        call('OnLoad', { lowered: false, elapsedsleeptime: 0, overflowfish: [], fishescaped: true }),
        status,
        caught,
        advance(1),
      ],
    }),
    replay('replay-hammered', { steps: [caught, { work: 'SetOnFinishCallback' }] }),
    replay('replay-death', { steps: [caught, { event: 'death' }] }),
    replay('replay-burnt', {
      steps: [
        { store: { prefab: CAUGHT, tags: ['oceanfish'], loot: ['fishmeat_small'] } },
        { run: ['burnable', 'SetOnBurntFn', 'self'] },
        { instanceCall: 'OnSave', args: [{}] },
        advance(1),
      ],
    }),
    replay('replay-skinned', {
      skinBuild: 'ocean_trawler_pirate',
      steps: [caught, call('Lower'), ...settle, call('Raise')],
    }),
  ],
  typeImports: [
    [instance, '../ocean_trawler'],
    ['EntityPersistData', '../saveRecord'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

function config(snapshot) {
  const { client, master: server, 'master-save': saved, replay: recorded } = reader(snapshot);
  const look = recording => ({
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    initialClip: args(recording, 'AnimState', 'PlayAnimation')[0],
    overrideBuild: args(recording, 'AnimState', 'AddOverrideBuild')[0],
    symbolOverrides: ops(recording, 'AnimState', 'OverrideSymbol').map(({ args: [symbol, build, source] }) => ({
      symbol,
      build,
      source,
    })),
    minimapIcon: args(recording, 'MiniMapEntity', 'SetIcon')[0],
    tags: tags(recording, snapshot.file),
    physicsRadiusOverride: args(recording, 'inst', 'SetPhysicsRadiusOverride')[0],
    deployExtraSpacing: args(recording, 'inst', 'SetDeployExtraSpacing')[0],
  });
  const { build, bank, ...declared } = look(server);
  const archives = animAssets(client).map(archiveName);
  const { action, workLeft } = hammerWorkable(server, snapshot.prefab);
  const net = name => {
    const swap = replayOps(recorded(name), 'AnimState', 'call', 'OverrideSymbol').at(-1);
    return swap.args[2];
  };
  const [netSymbol] = replayOps(recorded('fill-0'), 'AnimState', 'call', 'OverrideSymbol')[0].args;
  const [skinnedNet] = replayOps(recorded('skinned'), 'AnimState', 'call', 'OverrideItemSkinSymbol');
  const states = name => entered(recorded(name)).join();
  const spawned = name =>
    recorded(name)
      .replay.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
      .map(op => op.args[0]);
  const clipOf = name => plays(recorded(name));
  const [stategraph] = args(server, 'inst', 'SetStateGraph');
  const [graph] = snapshot.declarations.stategraphs[0].graphs;
  const [perish] = ops(saved, 'components.preserver', 'SetPerishRateMultiplier', { kind: 'return' }).flatMap(op =>
    typeof op.args[0] === 'number' ? op.args : [],
  );
  assertChecks('ocean_trawler', {
    'the client and MasterSim declare the same look': [isDeepStrictEqual(look(client), look(server))],
    'one bank and build archive, unfaced': [archives[0] === `${build}.zip`, bank === build, facings(client) === 1],
    'SGoceantrawler from idle': [stategraph === 'SGoceantrawler', graph.initialState === 'idle'],
    'a lowered trawler keeps fish at the tuned rate': [perish === server.tuning.OCEAN_TRAWLER_LOWERED_PERISH_RATE],
    'each fill plays its own clips': [
      clipOf('fill-0').join() ===
        'Play idle loop,Play lower,Play idle_2 loop,Play hit_lower,Play idle_2 loop,Play raise,Play idle loop,Play hit,Play idle loop',
      clipOf('fill-2').includes('Play hit_lower_medium') && clipOf('fill-2').includes('Play raise_medium'),
      clipOf('fill-4').includes('Play lower_full') && clipOf('fill-4').includes('Play idle_full loop'),
    ],
    'bait doubles the chance': [spawned('unbaited').length === 0, spawned('baited').length === 1],
    'the shoal hears of its hooked fish': [
      recorded('catch').replay.operations.filter(op => op.name === 'PushEvent' && op.target === 'TheWorld').length ===
        1,
    ],
    'the extra fish is thrown out on Raise': [
      spawned('overflow').join() === CAUGHT,
      states('overflow') === 'idle,lower,catch,idle,raise',
    ],
    'catch replaces overload in the tick that all escape': [
      states('escape') === 'idle,lower,overload,catch,idle,raise,idle',
      spawned('escape').length === 4,
    ],
    'asleep it fishes once per segment': [
      spawned('sleep').length === 4,
      spawned('sleep-loaded').length === 3,
      states('sleep-raised') === 'idle',
    ],
    'a hammered or dead trawler collapses': [
      ['hammered', 'death'].every(name => spawned(name).join() === 'collapse_small'),
    ],
    'the skin swaps the net from its own build': [skinnedNet.args[0] === netSymbol],
  });
  return {
    prefab: snapshot.prefab,
    archives,
    bank,
    build,
    facings: 1,
    ...declared,
    skins: server.skins.map(({ name }) => name),
    skinSymbols: ops(server.skins[0], 'AnimState', 'OverrideSymbol', { entity: server.skins[0].entity }).map(
      ({ args: [symbol, source, from] }) => ({ symbol, build: source, source: from }),
    ),
    ...snapshotClips(snapshot, `anim/${archives[0]}`, bank, 1),
    clipSeconds: clipSeconds(bankClips(`anim/${archives[0]}`, bank), snapshot.prefab),
    stategraph,
    net: {
      symbol: netSymbol,
      untied: net('load-escaped'),
      empty: net('fill-0'),
      full: net('fill-4'),
      medium: net('fill-2'),
    },
    minimapIconLowered: replayOps(recorded('fill-0'), 'MiniMapEntity', 'call', 'SetIcon')[0].args[0],
    waterObstacle: args(server, 'Physics', 'SetCapsule', { line: undefined }),
    components: firstArgs(ops(server, 'inst', 'AddComponent')),
    container: { widget: args(server, 'components.container', 'WidgetSetup')[0], numSlots: 4 },
    workable: { action, workLeft },
    propagator: 'large',
    hauntable: { cooldown: written(server, 'components.hauntable', 'cooldown') },
    loweredPerishRate: perish,
    fishSpawnModifier: server.tuning.OCEAN_TRAWLER_SPAWN_FISH_MODIFIER,
    segTime: server.tuning.SEG_TIME,
  };
}

function signatures(snapshot) {
  const self = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance, ['OnSave', 'OnLoad'])],
    localContracts: {
      onopen: self,
      onclose: self,
      onbuilt: self,
      ondeath: self,
      onburnt: self,
      GetStatus: { parameters: [instance], returnType: 'string' },
      FishPreserverRate: { parameters: [instance, 'ItemEntity | undefined'], returnType: 'number | undefined' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'ocean_trawler', profile, config, signatures };
