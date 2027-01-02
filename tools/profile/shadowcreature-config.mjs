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

const instance = 'ShadowCreatureInstance';
/** The types the signatures of prefabs/shadowcreature.lua's local functions name. */
export const creatureTypes = [
  [instance, '../shadowcreature'],
  ['ShadowCreatureId', '../shadowcreature'],
  ['ShadowCreaturePlayer', '../shadowcreature'],
  ['CombatInst', '../../../componets/src/combat'],
  ['EventData', '../../../componets/src/entityEvents'],
  ['PrefabEntityDefinition', '../prefabInstance'],
];
export const tuning = [
  'CRAWLINGHORROR_SPEED',
  'CRAWLINGHORROR_HEALTH',
  'CRAWLINGHORROR_DAMAGE',
  'CRAWLINGHORROR_ATTACK_PERIOD',
  'TERRORBEAK_SPEED',
  'TERRORBEAK_HEALTH',
  'TERRORBEAK_DAMAGE',
  'TERRORBEAK_ATTACK_PERIOD',
  'SANITY_MED',
  'SANITY_LARGE',
  'SANITY_SMALL',
  'SANITYAURA_LARGE',
  'SHADOWCREATURE_TARGET_DIST',
];

/**
 * prefabs/shadowcreature.lua MakeShadowCreature for crawlinghorror; terrorbeak-config.mjs records terrorbeak. The client stops at the pristine
 * boundary (transparentonsanity is added off dedicated servers); MasterSim adds locomotor, sanityaura, health, combat,
 * shadowsubmissive, lootdropper, the attacked / newcombattarget / death listeners, SGshadowcreature and the brain.
 */
const profile = {
  file: 'prefabs/shadowcreature.lua',
  scenes: standardScenes('crawlinghorror', {
    // It cannot be struck while it appears.
    settle: 40,
    attackerTags: ['crazy'],
    chains: ['combat'],
    prefabFiles: ['prefabs/queen_torch.lua', 'prefabs/shadowcreature.lua', 'prefabs/nightmarefuel.lua'],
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
  scenarios: [
    { name: 'crawlinghorror-client', prefab: 'crawlinghorror', master: false, seed: 42 },
    { name: 'crawlinghorror-master', prefab: 'crawlinghorror', master: true, seed: 42, tuning, declarations: true },
  ],
  typeImports: creatureTypes,
};

/**
 * Each clip's length in seconds. The logical AnimState has one length per clip, so a clip whose length differs by
 * facing keeps its first facing's, as import-animation-timings.py does; `facingDependent` lists those clips.
 */
export function firstFacingSeconds(clips) {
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

/**
 * One creature's look, stats and sounds, as MakeShadowCreature builds it from its data row, of the recordings named
 * `<prefix>client` and `<prefix>master`.
 */
export function creature(snapshot, prefab, prefix) {
  const client = recordingNamed(snapshot, `${prefix}client`);
  const master = recordingNamed(snapshot, `${prefix}master`);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const multColour = args(client, 'AnimState', 'SetMultColour');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 1 || animation !== `anim/${build}.zip` || loop !== true) {
    throw new Error(`Unsupported ${prefab} art layout`);
  }
  const [walkspeed] = args(master, 'components.locomotor', 'walkspeed', { kind: 'write' });
  const [maxHealth] = args(master, 'components.health', 'SetMaxHealth');
  const [damage] = args(master, 'components.combat', 'SetDefaultDamage');
  const [attackPeriod] = args(master, 'components.combat', 'SetAttackPeriod');
  const [retargetPeriod] = args(master, 'components.combat', 'SetRetargetFunction');
  const [lootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const upper = prefab.toUpperCase();
  const { tuning: values } = master;
  if (
    walkspeed !== values[`${upper}_SPEED`] ||
    maxHealth !== values[`${upper}_HEALTH`] ||
    damage !== values[`${upper}_DAMAGE`] ||
    attackPeriod !== values[`${upper}_ATTACK_PERIOD`] ||
    written(master, 'components.health', 'nofadeout') !== true ||
    written(master, 'inst', 'persists') !== false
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
    multColour,
    ...snapshotClips(snapshot, animation, bank, 4),
    ...firstFacingSeconds(bankClips(animation, bank)),
    tags: tags(client, snapshot.file),
    walkspeed,
    health: maxHealth,
    combat: { damage, attackPeriod, retargetPeriod },
    sanityreward: written(master, 'inst', 'sanityreward'),
    loot: { table: lootTable },
    sounds,
  };
}

function config(snapshot) {
  const master = recordingNamed(snapshot, 'crawlinghorror-master');
  const [radius] = args(recordingNamed(snapshot, 'crawlinghorror-client'), 'Physics', 'SetCapsule');
  const sharedLoot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 })[0];
  const [sg] = args(master, 'inst', 'SetStateGraph');
  const { tuning: values } = master;
  return {
    physics: { radius },
    stategraph: sg,
    loot: { table: sharedLoot.args[0], shared: sharedLoot.args[1] },
    sanity: { small: values.SANITY_SMALL, aura: values.SANITYAURA_LARGE },
    targetDist: values.SHADOWCREATURE_TARGET_DIST,
    creatures: { crawlinghorror: creature(snapshot, 'crawlinghorror', 'crawlinghorror-') },
  };
}

/** The declarations of the file's local functions, for either creature's snapshot. */
export function creatureSignatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: creatureTypes,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      NotifyBrainOfTarget: { parameters: [instance, 'CombatInst | undefined'], returnType: 'void' },
      IsPriorityVaultTargetAtXZ: { parameters: [instance, 'CombatInst', 'number', 'number'], returnType: 'boolean' },
      retargetfn: { parameters: [instance], returnType: '[CombatInst | undefined, boolean | undefined]' },
      keeptargetfn: { parameters: [instance, 'ShadowCreaturePlayer'], returnType: 'boolean' },
      onkilledbyother: { parameters: [instance, 'ShadowCreaturePlayer | undefined'], returnType: 'void' },
      CalcSanityAura: { parameters: [instance, 'ShadowCreaturePlayer'], returnType: 'number' },
      ShareTargetFn: { parameters: ['CombatInst'], returnType: 'boolean' },
      OnAttacked: { parameters: [instance, "EventData<'attacked'>"], returnType: 'void' },
      OnNewCombatTarget: { parameters: [instance, "EventData<'newcombattarget'>"], returnType: 'void' },
      OnDeath: { parameters: [instance, "EventData<'death'> | undefined"], returnType: 'void' },
      ExchangeWithOceanTerror: { parameters: [instance], returnType: 'void' },
      CLIENT_ShadowSubmissive_HostileToPlayerTest: {
        parameters: [instance, 'ShadowCreaturePlayer'],
        returnType: 'boolean',
      },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'crawlinghorror', profile, config, signatures: creatureSignatures };
