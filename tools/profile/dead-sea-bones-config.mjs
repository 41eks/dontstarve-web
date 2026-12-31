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
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** dead_sea_bones.lua's only field on inst: nil until set_bones_type picks a preset. */
const instance = '(PrefabInstance & { animnum?: number })';
/** set_bones_type's math.random(3). */
const ANIM_NUMS = [1, 2, 3];
/** Seeds whose construction draws animnum 1, 2 and 3. */
const TYPE_SEEDS = [46, 41, 40];

const master = (name, seed, steps, options = {}) => ({ name, master: true, seed, steps, ...options });
const work = workleft => ({ work: ['SetOnWorkCallback', workleft, 1] });
const load = data => ({ call: data ? ['OnLoad', data] : ['OnLoad'] });
const save = { save: true };

const profile = {
  file: 'prefabs/dead_sea_bones.lua',
  scenes: standardScenes('dead_sea_bones', {
    chains: ['blast'],
    prefabFiles: ['prefabs/dead_sea_bones.lua', 'prefabs/boneshard.lua'],
    animations: { fishbones: ['fishbones.zip'], bone_shards: ['bone_shards.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // Built during play: set_bones_type(inst, nil) draws, on_hammer plays that preset's clips, on_save writes it.
    ...TYPE_SEEDS.map((seed, index) => master(`master-type${index + 1}`, seed, [work(2), save])),
    // Workable:WorkedBy's order for DEAD_SEA_BONES_HAMMERS strikes: the last calls onwork(0), then onfinish.
    master('master-break', TYPE_SEEDS[1], [work(2), work(1), work(0), { work: ['SetOnFinishCallback'] }], {
      tuning: ['DEAD_SEA_BONES_HAMMERS', 'HAUNT_COOLDOWN_SMALL'],
      spawnStubs: ['collapse_small'],
    }),
    // A save: fn leaves animnum nil while POPULATING, then OnLoad takes the saved preset.
    ...ANIM_NUMS.map(animnum => master(`master-load${animnum}`, 42, [load({ animnum }), save], { populating: true })),
    // EntityScript:SetPersistData calls OnLoad(nil) for a record without data, and {} has no animnum: both draw.
    ...TYPE_SEEDS.map((seed, index) =>
      master(`master-load-nil${index + 1}`, seed, [load(), save], { populating: true }),
    ),
    master('master-load-empty', TYPE_SEEDS[2], [load({}), save], { populating: true }),
    // Outside POPULATING OnLoad follows the draw: the same preset or none keeps it, another replaces it.
    master('master-reload', TYPE_SEEDS[1], [load({ animnum: 2 }), load(), load({ animnum: 3 }), save]),
    // on_hammer's `inst.animnum or 1` before any preset is set.
    master('master-unset', 42, [work(2), save], { populating: true }),
    master('master-haunt', 42, [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }]),
  ],
  clipDomains: () => ({
    'tostring(inst.animnum or 1)': ANIM_NUMS.map(String),
    'tostring(inst.animnum)': ANIM_NUMS.map(String),
  }),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected dead_sea_bones ${what}: ${JSON.stringify(actual)}`);
  }
};
const animnums = recording => firstArgs(ops(recording, 'inst', 'animnum', { kind: 'write' }));
/** Every Play and Push in order, with the arguments the Lua passed. */
const plays = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(op => [op.name.slice(0, 4), ...op.args]);
const saved = recording => firstArgs(ops(recording, 'inst', 'OnSave', { kind: 'return' }));

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
    if (!recording) {
      throw new Error(`No dead_sea_bones scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const broken = find('master-break');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...otherArchives] = animAssets(client);
  same([build, otherArchives, facings(client)], [bank, [], 1], 'art');
  same(ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).length, 1, 'loot table count');

  // fn's own play, then a play per preset set_bones_type writes; none of them loops.
  const [initialClip] = args(client, 'AnimState', 'PlayAnimation');
  const start = ['Play', initialClip];
  const idle = animnum => `idle_${animnum}`;
  const mine = animnum => `mine_${animnum}`;
  const pose = animnum => ['Play', idle(animnum)];
  const hit = animnum => [
    ['Play', mine(animnum)],
    ['Push', idle(animnum)],
  ];
  const check = (name, presets, expected, data) => {
    const recording = find(name);
    same(animnums(recording), presets, `${name} animnum`);
    same(plays(recording), [start, ...expected], `${name} clips`);
    if (data !== undefined) {
      same(saved(recording), [data], `${name} save`);
    }
  };
  check('client', [], []);
  for (const animnum of ANIM_NUMS) {
    check(`master-type${animnum}`, [animnum], [pose(animnum), ...hit(animnum)], { animnum });
    check(`master-load${animnum}`, [animnum], [pose(animnum)], { animnum });
    check(`master-load-nil${animnum}`, [animnum], [pose(animnum)], { animnum });
  }
  check('master-load-empty', [3], [pose(3)], { animnum: 3 });
  check('master-reload', [2, 3], [pose(2), pose(3)], { animnum: 3 });
  check('master-unset', [], hit(1));
  check('master-break', [2], [pose(2), ...hit(2), ...hit(2)]);

  // on_hammering_finished: the loot, the fx where the bones stand, and Remove, in this order.
  const [breakFx, { entity: fx }] = args(broken, 'global', 'SpawnPrefab', { entity: 0 });
  const [breakMaterial] = args(broken, 'inst', 'SetMaterial', { entity: fx });
  const finish = [
    ops(broken, 'components.lootdropper', 'DropLoot'),
    ops(broken, 'global', 'SpawnPrefab', { entity: 0 }),
    ops(broken, 'Transform', 'SetPosition', { entity: fx }),
    ops(broken, 'inst', 'SetMaterial', { entity: fx }),
    ops(broken, 'inst', 'Remove'),
  ].map(found => {
    same(found.length, 1, 'finish step count');
    return broken.operations.indexOf(found[0]);
  });
  same(
    finish,
    [...finish].sort((a, b) => a - b),
    'finish order',
  );

  const { action, workLeft } = hammerWorkable(broken, 'dead_sea_bones');
  same(broken.tuning.DEAD_SEA_BONES_HAMMERS, workLeft, 'work left');
  const hauntCooldown = written(broken, 'components.hauntable', 'cooldown');
  same(broken.tuning.HAUNT_COOLDOWN_SMALL, hauntCooldown, 'haunt cooldown');
  const haunt = find('master-haunt');
  same(firstArgs(ops(haunt, 'components.hauntable', 'SetOnHauntFn', { kind: 'return' })), [false], 'haunt result');

  const [lootTableName, lootTable] = args(client, 'global', 'SetSharedLootTable', { entity: 0 });
  same(args(broken, 'components.lootdropper', 'SetChanceLootTable'), [lootTableName], 'loot table');

  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, facings(client));
  same([clipsNotInBank, dynamicClips], [{}, []], 'clips outside the bank');
  same(Object.keys(clips).sort(), [...ANIM_NUMS.map(idle), ...ANIM_NUMS.map(mine)].sort(), 'bank clips');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    animNums: ANIM_NUMS,
    idleClips: Object.fromEntries(ANIM_NUMS.map(animnum => [animnum, idle(animnum)])),
    mineClips: Object.fromEntries(ANIM_NUMS.map(animnum => [animnum, mine(animnum)])),
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physics: { radius, height },
    workAction: action,
    workLeft,
    lootTable: { name: lootTableName, entries: lootTable },
    breakFx: { prefab: breakFx, material: breakMaterial },
    hauntCooldown,
    scrapbook: { anim: written(client, 'inst', 'scrapbook_anim') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...workableRegistrations(instance),
      // on_load reads `data ~= nil and data.animnum`: SetPersistData passes nil for a record without data.
      ...persistRegistrations(instance).map(registration =>
        registration.name === 'OnLoad'
          ? { ...registration, parameters: [instance, 'EntityPersistData | undefined'] }
          : registration,
      ),
    ],
    localContracts: {
      set_bones_type: { parameters: [instance, 'number | undefined'], returnType: 'void' },
    },
  });
}

export default { prefab: 'dead_sea_bones', profile, config, signatures };
