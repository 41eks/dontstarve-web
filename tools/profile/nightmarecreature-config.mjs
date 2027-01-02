import {
  animAssets,
  archiveName,
  args,
  bankClips,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'NightmareCreatureInstance';
// ruinsnightmare has a profile of its own (ruinsnightmare-config.mjs).
const CREATURES = ['crawlingnightmare', 'nightmarebeak'];
/** The TUNING prefix of each creature's data row. */
const STATS = { crawlingnightmare: 'CRAWLINGHORROR', nightmarebeak: 'TERRORBEAK' };
const tuning = [
  'CRAWLINGHORROR_SPEED',
  'CRAWLINGHORROR_HEALTH',
  'CRAWLINGHORROR_DAMAGE',
  'CRAWLINGHORROR_ATTACK_PERIOD',
  'TERRORBEAK_SPEED',
  'TERRORBEAK_HEALTH',
  'TERRORBEAK_DAMAGE',
  'TERRORBEAK_ATTACK_PERIOD',
  'SANITYAURA_LARGE',
  'SHADOWCREATURE_TARGET_DIST',
  'SEG_TIME',
  'NIGHTMARE_SEGS',
];

/**
 * prefabs/nightmarecreature.lua MakeShadowCreature for crawlingnightmare and nightmarebeak. The client stops at the
 * pristine boundary; MasterSim adds locomotor, sanityaura, health, combat, shadowsubmissive, lootdropper, the attacked /
 * death listeners, the isnightmaredawn watcher, knownlocations, SGshadowcreature and the brain.
 */
const profile = {
  file: 'prefabs/nightmarecreature.lua',
  scenes: standardScenes('crawlingnightmare', {
    // It cannot be struck while it appears.
    settle: 40,
    attackerTags: ['crazy'],
    chains: ['combat'],
    prefabFiles: ['prefabs/queen_torch.lua', 'prefabs/nightmarecreature.lua', 'prefabs/nightmarefuel.lua'],
    animations: { shadowcreature1: ['shadow_insanity1_basic.zip'], nightmarefuel: ['nightmarefuel.zip'] },
    extraModules: [
      'behaviours/doaction',
      'behaviours/runaway',
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/chaseandattack',
      'behaviours/follow',
    ],
  }),
  requires: ['class', 'util'],
  scenarios: CREATURES.flatMap(prefab => [
    { name: `${prefab}-client`, prefab, master: false, seed: 42 },
    { name: `${prefab}-master`, prefab, master: true, seed: 42, tuning, declarations: prefab === 'crawlingnightmare' },
  ]),
  typeImports: [[instance, '../nightmarecreature']],
};

/**
 * Each clip's length in seconds. The logical AnimState has one length per clip, so a clip whose length differs by
 * facing keeps its first facing's, as import-animation-timings.py does; `facingDependent` lists those clips.
 */
function firstFacingSeconds(clips) {
  const seconds = {};
  const facingDependent = [];
  for (const [name, { entries }] of clips) {
    const lengths = entries.map(({ frames, frameRate }) => frames / frameRate);
    if (!(lengths[0] > 0) || !Number.isFinite(lengths[0])) {
      throw new Error(`Expected a positive duration for ${name}`);
    }
    seconds[name] = lengths[0];
    if (new Set(lengths).size !== 1) {
      facingDependent.push(name);
    }
  }
  return { clipSeconds: seconds, facingDependent };
}

const recordingNamed = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

/** One creature's look, stats and sounds, as MakeShadowCreature builds it from its data row. */
function creature(snapshot, prefab) {
  const client = recordingNamed(snapshot, `${prefab}-client`);
  const master = recordingNamed(snapshot, `${prefab}-master`);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  // PlayAnimation("idle_loop") without the loop flag: the clip plays once, until SGshadowcreature takes over.
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const multColour = args(client, 'AnimState', 'SetMultColour');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 1 || animation !== `anim/${build}.zip`) {
    throw new Error(`Unsupported ${prefab} art layout`);
  }
  const [walkspeed] = args(master, 'components.locomotor', 'walkspeed', { kind: 'write' });
  const [maxHealth] = args(master, 'components.health', 'SetMaxHealth');
  const [damage] = args(master, 'components.combat', 'SetDefaultDamage');
  const [attackPeriod] = args(master, 'components.combat', 'SetAttackPeriod');
  const [retargetPeriod] = args(master, 'components.combat', 'SetRetargetFunction');
  const [lootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const upper = STATS[prefab];
  const { tuning: values } = master;
  if (
    walkspeed !== values[`${upper}_SPEED`] ||
    maxHealth !== values[`${upper}_HEALTH`] ||
    damage !== values[`${upper}_DAMAGE`] ||
    attackPeriod !== values[`${upper}_ATTACK_PERIOD`] ||
    ops(master, 'inst', 'persists', { kind: 'write' }).length !== 0
  ) {
    throw new Error(`Unexpected ${prefab} configuration`);
  }
  const sounds = written(master, 'inst', 'sounds');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    initialLoop: loop === true,
    multColour,
    ...snapshotClips(snapshot, animation, bank, 4),
    ...firstFacingSeconds(bankClips(animation, bank)),
    tags: tags(client, snapshot.file),
    walkspeed,
    health: maxHealth,
    combat: { damage, attackPeriod, retargetPeriod },
    loot: { table: lootTable },
    sounds,
  };
}

function config(snapshot) {
  const master = recordingNamed(snapshot, 'crawlingnightmare-master');
  const [radius] = args(recordingNamed(snapshot, 'crawlingnightmare-client'), 'Physics', 'SetCapsule');
  const sharedLoot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 })[0];
  const [sg] = args(master, 'inst', 'SetStateGraph');
  const { tuning: values } = master;
  return {
    physics: { radius },
    stategraph: sg,
    loot: { table: sharedLoot.args[0], shared: sharedLoot.args[1] },
    sanity: { aura: written(master, 'components.sanityaura', 'aura') },
    /** ScheduleCleanup's longest delay: the whole dawn phase. */
    dawnSeconds: values.NIGHTMARE_SEGS.DAWN * values.SEG_TIME,
    targetDist: values.SHADOWCREATURE_TARGET_DIST,
    creatures: Object.fromEntries(CREATURES.map(prefab => [prefab, creature(snapshot, prefab)])),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      retargetfn: { parameters: [instance], returnType: 'unknown' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'crawlingnightmare', profile, config, signatures };
