import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const call = (...values) => ({ call: values });
const run = (component, method, ...values) => ({ run: [component, method, 'self', ...values] });
const event = name => ({ event: [name] });
const watch = (key, value) => ({ watch: [key, value] });
const haunt = random => ({ ...run('hauntable', 'SetOnHauntFn'), random });
const hit = run('combat', 'SetOnHit', 'item:attacker:', 10);

const tuning = [
  'HOUNDMOUND_HOUNDS_MIN',
  'HOUNDMOUND_HOUNDS_MAX',
  'HOUNDMOUND_REGEN_TIME',
  'HOUNDMOUND_RELEASE_TIME',
  'HOUNDMOUND_ENABLED',
  'HOUND_SPECIAL_CHANCE',
  'HAUNT_CHANCE_HALF',
  'HAUNT_SMALL',
];

/** A MasterSim scenario on an autumn day before any special hound. */
const master = (name, seed, steps, { state, queries, ...options } = {}) => ({
  name,
  master: true,
  seed,
  state: { season: 'autumn', isday: true, iswinter: false, isspring: false, cycles: 0, ...state },
  queries: {
    health: { IsDead: false },
    childspawner: { CanSpawn: true },
    combat: { CanTarget: true },
    ...queries,
  },
  tuning,
  steps,
  ...options,
});

/** What a den and its hounds need, standing on grass. */
const sources = {
  noEvent: true,
  extraModules: ['tiledefs', 'recipes', 'behaviours/follow', 'components/lootdropper'],
  prefabFiles: [
    'prefabs/houndmound.lua',
    'prefabs/hound.lua',
    'prefabs/meats.lua',
    'prefabs/houndstooth.lua',
    'prefabs/boneshard.lua',
    'prefabs/gem.lua',
  ],
  animations: {
    houndbase: ['hound_base.zip'],
    hound: ['hound_basic.zip'],
    monstermeat: ['meat_monster.zip'],
    houndstooth: ['hounds_tooth.zip'],
    bone_shards: ['bone_shards.zip'],
    gems: ['gems.zip'],
  },
};
const scene = (name, seed, options) =>
  defineScene(name, seed, {
    ...sources,
    positions: true,
    calls: {
      childspawner: ['SpawnChild', 'TakeOwnership', 'GoHome', 'AddChildrenInside', 'StartSpawning', 'SetRareChild'],
      lootdropper: ['DropLoot'],
      worldsettingstimer: ['StartTimer', 'PauseTimer', 'ResumeTimer', 'SetTimeLeft'],
    },
    fields: {
      houndmound: [
        'components.childspawner.childreninside',
        'components.childspawner.numchildrenoutside',
        'components.childspawner.maxchildren',
        'components.childspawner.rarechild',
        'components.childspawner.rarechildchance',
        'components.childspawner.otherchildreninside',
      ],
    },
    ...options,
  });
const mound = { id: 'subject', prefab: 'houndmound', position: [0, 0, 0] };
const player = (x = 40) => ({
  id: 'player',
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 10,
  radius: 0.5,
  position: [x, 0, 0],
});
const spawner = (method, ...values) => ({ component: ['subject', 'childspawner', method, ...values] });

const scenes = [
  // Two spawn and regen periods of 30 and 180 s: the hounds leave one by one, and go no further than their den.
  scene('mound-releases', 42, {
    entities: [mound, player()],
    steps: [{ advance: 60 }, { save: 'subject' }, { advance: 2000 }, { save: 'subject' }],
  }),
  // A blow brings out every hound at once against whom it came from.
  scene('mound-guards', 43, {
    entities: [mound, player(6)],
    steps: [{ advance: 2 }, { hit: ['subject', 'player', 10] }, { advance: 60 }],
  }),
  // The blow that kills it releases no one.
  scene('mound-killed', 44, {
    entities: [mound, player(6)],
    steps: [{ advance: 2 }, { hit: ['subject', 'player', 1000] }, { advance: 120 }],
  }),
  // A hound out of sight at night is home again, and another comes in the place of one that dies.
  scene('hounds-go-home', 45, {
    clock: { phase: 'day' },
    entities: [mound, player()],
    steps: [
      { advance: 2 },
      spawner('SpawnChild'),
      { advance: 10 },
      { nextPhase: true },
      { advance: 5 },
      { sleep: 'hound#1' },
      { advance: 5 },
      { wake: 'subject' },
      { advance: 5 },
    ],
  }),
  // A mutated hound that the den took from a corpse goes in as itself, and comes out as itself.
  scene('mutated-goes-home', 46, {
    clock: { phase: 'night' },
    entities: [mound, player(), { id: 'stray', prefab: 'mutatedhound', position: [6, 0, 0] }],
    steps: [
      { advance: 2 },
      spawner('SetRareChild', 'icehound', 0),
      spawner('SpawnChild'),
      { remove: 'hound#1' },
      spawner('TakeOwnership', 'stray'),
      { sleep: 'stray' },
      { advance: 2 },
      { save: 'subject' },
      spawner('SpawnChild'),
      spawner('SpawnChild'),
      spawner('SpawnChild'),
      { advance: 5 },
      { save: 'subject' },
    ],
  }),
  // Out of every player's sight a hound waits inside until someone comes.
  scene('mound-asleep', 47, {
    entities: [mound, player()],
    steps: [{ sleep: 'subject' }, { advance: 1200 }, { save: 'subject' }, { wake: 'subject' }, { advance: 30 }],
  }),
];

const instance = 'HoundmoundInstance';

/**
 * prefabs/houndmound.lua fn. The client stops at SetPristine; MasterSim adds health, the childspawner with its world
 * settings timers, loot, combat and hauntable. Two seeds expose the random number of hounds. No stategraph, brain or skins.
 */
const profile = {
  file: 'prefabs/houndmound.lua',
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil', 'simutil'],
  scenes: [...standardScenes('houndmound', { chains: ['combat', 'sinking'], ...sources }), ...scenes],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, [
      call('OnEntityWake'),
      call('OnEntitySleep'),
      watch('season', 'winter'),
      watch('season', 'spring'),
      watch('season', 'summer'),
      watch('season', 'autumn'),
    ]),
    master('master-seed-43', 43, [hit]),
    // Past minday 15 a guard may be special: fire in summer and autumn, ice in winter and spring.
    master(
      'guards-special',
      44,
      [
        { ...hit, random: 0.05 },
        { ...hit, random: 0.9 },
      ],
      {
        state: { season: 'summer', cycles: 100 },
      },
    ),
    master('guards-winter', 45, [{ ...hit, random: 0.05 }], {
      state: { season: 'winter', iswinter: true, cycles: 100 },
    }),
    master('guards-spring', 46, [{ ...hit, random: 0.05 }], {
      state: { season: 'spring', isspring: true, cycles: 100 },
    }),
    master('death', 47, [event('death'), hit], { queries: { health: { IsDead: true } } }),
    master('haunt', 48, [haunt(0.95), haunt(0.1)], { findEntities: [{ hidden: true }, {}] }),
    master('haunt-no-target', 49, [haunt(0.1)], { findEntities: [{}], queries: { combat: { CanTarget: false } } }),
    master('haunt-empty', 50, [haunt(0.1)], { queries: { childspawner: { CanSpawn: false } } }),
    // A false tuning value cannot be recorded, so this one names none.
    master('disabled', 51, [], { tuning: undefined, tuningOverrides: { HOUNDMOUND_ENABLED: false } }),
    master('preload', 52, [
      {
        ...call('OnPreLoad', {
          childspawner: { timetonextspawn: 99, timetonextregen: 5, spawning: true, regening: false },
        }),
        observeArgument: 1,
      },
      { ...call('OnPreLoad', { childspawner: {}, worldsettingstimer: { timers: {} } }), observeArgument: 1 },
    ]),
  ],
  typeImports: [
    [instance, '../houndmound'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['WorldSeason', '@dontstarve-web/signals'],
    ['Haunter', '../../../componets/src/hauntable'],
  ],
};

function config(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const client = recording('client');
  const main = recording('master');
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const clipFacings = facings(client);
  const catalog = snapshotClips(snapshot, animation, bank, clipFacings);
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const child = 'components.childspawner';
  const read = (target, name) => args(main, target, name)[0];
  const rareChild = Object.fromEntries(
    ['autumn', 'winter', 'spring', 'summer'].map((season, i) => {
      // OnSeasonChange of the fn in autumn, then the watched winter, spring and summer.
      const [prefab, chance] = ops(main, child, 'SetRareChild')[i].args;
      return [season, { prefab: typeof prefab === 'string' ? prefab : undefined, chance }];
    }),
  );
  const maxChildren = ['master', 'master-seed-43'].map(name => args(recording(name), child, 'SetMaxChildren')[0]);
  const { HOUNDMOUND_HOUNDS_MIN: min, HOUNDMOUND_HOUNDS_MAX: max } = main.tuning;
  const [, , , hauntRadius, must, cant] = args(recording('haunt'), 'global', 'FindEntities', { entity: 0 });
  const [loopSound, loopHandle] = args(main, 'SoundEmitter', 'PlaySound');
  assertChecks('houndmound', [
    ['a still idle', loop === false],
    ['every clip in the bank', !Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length],
    ['a drawn number of hounds', maxChildren.every(count => count >= min && count <= max)],
    [
      'rare children by season',
      rareChild.winter.prefab === 'icehound' &&
        rareChild.summer.prefab === 'firehound' &&
        !rareChild.autumn.chance &&
        !rareChild.spring.chance,
    ],
  ]);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: clipFacings,
    ...catalog,
    physics: { radius, height },
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    tags: tags(client),
    components: firstArgs(ops(main, 'inst', 'AddComponent')),
    snow: { symbol: snowSymbol, build: snowBuild, source: snowSource, layer: args(client, 'AnimState', 'Hide')[0] },
    health: read('components.health', 'SetMaxHealth'),
    childSpawner: {
      child: written(main, child, 'childname'),
      regenPeriod: read(child, 'SetRegenPeriod'),
      spawnPeriod: read(child, 'SetSpawnPeriod'),
    },
    /** OnSeasonChange: the SetRareChild of each season. */
    rareChild,
    timers: Object.fromEntries(
      ops(main, 'components.worldsettingstimer', 'AddTimer').map(({ args: [name, duration, enabled] }) => [
        name,
        { duration, enabled },
      ]),
    ),
    tuning: main.tuning,
    loot: { chanceLootTable: read('components.lootdropper', 'SetChanceLootTable') },
    hauntValue: read('components.hauntable', 'SetHauntValue'),
    hauntTarget: { radius: hauntRadius, must, cant },
    sounds: { mound_LP: { event: loopSound, handle: loopHandle } },
  };
}

function signatures(snapshot) {
  const voidCallback = { parameters: [instance], returnType: 'void' };
  const attacked = { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      GetSpecialHoundChance: { parameters: [], returnType: 'number' },
      SpawnGuardHound: attacked,
      SpawnGuards: voidCallback,
      SpawnAllGuards: attacked,
      OnKilled: voidCallback,
      OnSeasonChange: { parameters: [instance, 'WorldSeason'], returnType: 'void' },
      OnHaunt: { parameters: [instance], returnType: 'boolean' },
      OnEntityWake: voidCallback,
      OnEntitySleep: voidCallback,
      OnPreLoad: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...persistRegistrations(instance, ['OnPreLoad']),
      ...['OnEntityWake', 'OnEntitySleep'].map(name => ({ target: 'inst', name, kind: 'write', ...voidCallback })),
      { target: 'components.combat', name: 'SetOnHit', kind: 'call', ...attacked },
      {
        target: 'components.hauntable',
        name: 'SetOnHauntFn',
        kind: 'call',
        parameters: [instance, 'Haunter'],
        returnType: 'boolean',
      },
    ],
  });
}

export default { prefab: 'houndmound', profile, config, signatures };
