import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { byName, entered, player, plays, replayOps } from './spider-profile.mjs';

/** What the profiles of prefabs/leif.lua share: leif and leif_sparse, both of common_fn on SGLeif. */
const instance = 'LeifInstance';
/** leif.lua assets: the leif bank's archives, in their order. */
const bankArchives = ['leif_walking', 'leif_actions', 'leif_attacks', 'leif_idles'];

/**
 * The bank's clips. leif_actions and leif_attacks both hold shock_loop and shock_pst; the first archive's are the ones
 * the sprite finds.
 */
export function leifClips() {
  const clips = new Map();
  for (const archive of bankArchives) {
    for (const [name, clip] of bankClips(`anim/${archive}.zip`, 'leif')) {
      if (!clips.has(name)) {
        clips.set(name, clip);
      }
    }
  }
  return clips;
}

/** Each clip with its first facing only: the logical AnimState has one length per clip. */
const firstFacings = () =>
  new Map(
    [...leifClips()]
      .map(([name, { entries }]) => [name, { entries: entries.slice(0, 1) }])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
const facingDependent = () =>
  [...leifClips()]
    .filter(([, { entries }]) => new Set(entries.map(({ frames }) => frames)).size > 1)
    .map(([name]) => name);

const componentMethods = {
  acidinfusible: ['SetFXLevel', 'SetMultipliers'],
  combat: ['SetRange'],
  health: ['GetPercent', 'SetPercent'],
  inspectable: ['RecordViews'],
  inventory: ['IsInsulated'],
  sleeper: ['GoToSleep', 'IsAsleep', 'IsHibernating'],
};

/** The MasterSim recordings and replays of one of the two. */
export function leifScenarios(prefab) {
  const master = (name, seed, options = {}) => ({
    name,
    prefab,
    master: true,
    seed,
    stategraph: true,
    componentMethods,
    uiStrings: true, // componentutil.lua reads UI labels
    ...options,
    queries: {
      health: { GetPercent: 1, IsDead: false },
      sleeper: { IsAsleep: false, IsHibernating: false },
      ...options.queries,
    },
  });

  /** A MasterSim replay of SGLeif and leifbrain on open ground, ten seconds in, math.random() fixed at .5. */
  const replay = (name, seed, { declarations, freezable, burning = false, ...options } = {}) =>
    master(name, seed, {
      ...(declarations ? { declarations } : {}),
      queries: {
        burnable: { IsBurning: burning },
        freezable: freezable ?? { IsFrozen: false, IsThawing: false },
        sleeper: { IsAsleep: false, IsHibernating: false, IsInDeepSleep: false },
        drownable: { GetFallingReason: 'nil' },
        inventory: { IsInsulated: false },
      },
      spawnStubs: ['electrocute_fx'],
      animationFrames: Object.fromEntries([...leifClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
      replay: {
        world: true,
        scheduler: true,
        combat: true,
        random: 0.5,
        startTick: 300,
        requires: ['componentutil', 'physics', 'components/combat_replica'],
        entities: [],
        ...options,
      },
    });
  return { master, replay };
}

export const attacked = (data = {}) => ({
  event: 'attacked',
  data: { attacker: 'player', damage: 10, ...data },
  dataTargets: ['attacker'],
});
export const done = event => ({ animationDone: event });
/** Someone in LeifBrain's reach: two units off, within its attack range of 3. */
export const near = { ...player, position: [2, 0, 0], timeAlive: 100 };

export const leifSource = {
  file: 'prefabs/leif.lua',
  requires: ['class', 'componentutil', 'brain', 'behaviourtree', 'util', 'simutil'],
  replayAnimationSeconds: () => clipSeconds(firstFacings(), 'leif'),
  typeImports: [
    [instance, '../leif'],
    ['LeifSaveData', './saveData'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

export const tuning = [
  'LEIF_HEALTH',
  'LEIF_DAMAGE',
  'LEIF_DAMAGE_PLAYER_PERCENT',
  'LEIF_ATTACK_PERIOD',
  'LEIF_FLAMMABILITY',
  'LEIF_HIT_RECOVERY',
  'LEIF_MIN_DAY',
  'LEIF_PERCENT_CHANCE',
  'LEIF_MAXSPAWNDIST',
  'LEIF_PINECONE_CHILL_CHANCE_CLOSE',
  'LEIF_PINECONE_CHILL_CHANCE_FAR',
  'LEIF_PINECONE_CHILL_CLOSE_RADIUS',
  'LEIF_PINECONE_CHILL_RADIUS',
  'LEIF_REAWAKEN_RADIUS',
  'WOODCUTTER_LEIF_CHANCE_MOD',
  'BEAVER_LEIF_CHANCE_MOD',
  'HAUNT_CHANCE_SUPERRARE',
  'PLANTMOB_BURNTIME_MULT',
  'PLANTMOB_FIRE_DAMAGE_SCALE',
  'SANITYAURA_MED',
  'SANITYAURA_LARGE',
  'HAUNT_COOLDOWN_MEDIUM',
];

/** The recordings a config reads, and what its checks ask of the replays. */
export function reader(snapshot) {
  const recordings = byName(snapshot);
  const replay = name => recordings[`replay-${name}`];
  return {
    ...recordings,
    states: name => entered(replay(name)).join(),
    plays: name => plays(replay(name)),
    calls: (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args),
    ticks: (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.tick),
  };
}

/** Each check names an assumption the port relies on; a failed one fails generation and --check. */
export function assertChecks(prefab, checks) {
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported ${prefab} configuration: ${failed.join('; ')}`);
  }
}

/** The constructor's own value; SetLeifScale sets the scaled ones later in the same recording. */
const first = (recording, target, name, kind = 'call') => ops(recording, target, name, { kind })[0].args[0];

export function leifConfig(snapshot) {
  const { client, master } = byName(snapshot);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [, burnOffset, burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const { tuning: values } = master;
  assertChecks(snapshot.prefab, {
    'the leif bank in four archives, four-faced': [
      bank === 'leif',
      facings(client) === 4,
      JSON.stringify(animAssets(client).map(archiveName)) ===
        JSON.stringify([...bankArchives, 'leif_build', 'leif_lumpy_build'].map(archive => `${archive}.zip`)),
    ],
    'SGLeif from idle and leifbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGLeif',
      args(master, 'inst', 'SetBrain')[0] === 'brains/leifbrain.lua',
    ],
    'LEIF_* stats': [
      first(master, 'components.health', 'SetMaxHealth') === values.LEIF_HEALTH,
      first(master, 'components.combat', 'SetDefaultDamage') === values.LEIF_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.LEIF_ATTACK_PERIOD,
      written(master, 'components.combat', 'playerdamagepercent') === values.LEIF_DAMAGE_PLAYER_PERCENT,
      written(master, 'components.burnable', 'flammability') === values.LEIF_FLAMMABILITY,
    ],
  });
  return {
    prefab: snapshot.prefab,
    animationArchive: `${bankArchives[0]}.zip`,
    extraAnimationArchives: bankArchives.slice(1).map(archive => `${archive}.zip`),
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
    initialClip,
    initialLoop,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: leifClips(), facings: facings(client) }),
    clipSeconds: clipSeconds(firstFacings(), snapshot.prefab),
    facingDependent: facingDependent(),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    combatFx: {
      size: written(master, 'inst', 'override_combat_fx_size'),
      height: written(master, 'inst', 'override_combat_fx_height'),
    },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    walkspeed: first(master, 'components.locomotor', 'walkspeed', 'write'),
    health: first(master, 'components.health', 'SetMaxHealth'),
    fireDamageScale: written(master, 'components.health', 'fire_damage_scale'),
    combat: {
      range: first(master, 'components.combat', 'SetRange'),
      damage: first(master, 'components.combat', 'SetDefaultDamage'),
      playerDamagePercent: written(master, 'components.combat', 'playerdamagepercent'),
      attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    },
    burnable: {
      fxSymbol: burnSymbol,
      fxOffset: burnOffset,
      flammability: written(master, 'components.burnable', 'flammability'),
      burnTime: ops(master, 'components.burnable', 'SetBurnTime').at(-1).args[0],
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol,
      shatterOffset,
    },
    sleeper: { resistance: args(master, 'components.sleeper', 'SetResistance')[0] },
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    acid: {
      fxLevel: args(master, 'components.acidinfusible', 'SetFXLevel')[0],
      multipliers: args(master, 'components.acidinfusible', 'SetMultipliers')[0],
    },
    tuning: values,
  };
}

export function signatures(snapshot) {
  const save = { parameters: [instance, 'LeifSaveData'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: leifSource.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      SetLeifScale: { parameters: [instance, 'number'], returnType: 'void' },
      onpreloadfn: { parameters: [instance, 'LeifSaveData | undefined'], returnType: 'void' },
      onloadfn: { parameters: [instance, 'LeifSaveData | undefined'], returnType: 'void' },
      onsavefn: save,
      CalcSanityAura: { parameters: [instance], returnType: 'number' },
      OnBurnt: { parameters: [instance], returnType: 'void' },
      OnAttacked: { parameters: [instance, '{ readonly attacker?: CombatInst }'], returnType: 'void' },
      common_fn: { parameters: ['string'], returnType: instance },
      normal_fn: { parameters: [], returnType: instance },
      sparse_fn: { parameters: [], returnType: instance },
    },
  });
}
