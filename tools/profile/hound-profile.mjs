import { clipCatalog } from './clip-scan.mjs';
import {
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
import { byName, replayOps } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/** The component methods hound.lua fncommon and its callbacks call, for every prefab of the file. */
export const componentMethods = {
  amphibiouscreature: ['SetBanks', 'SetEnterWaterFn', 'SetExitWaterFn'],
  combat: ['ResetCooldown'],
  eater: ['SetCanEatHorrible', 'SetStrongStomach'],
  follower: ['GetLeader', 'SetLeader', 'KeepLeaderOnAttacked', 'LoseLeaderOnAttacked'],
  freezable: ['SetDefaultWearOffTime', 'SpawnShatterFX', 'AddColdness'],
  halloweenmoonmutable: ['SetPrefabMutated'],
  hauntable: ['Panic'],
  health: ['Kill'],
  // embarker.lua Cancel.
  locomotor: ['FinishHopping'],
  spawnfader: [],
};

/** fncommon TUNING, shared by the file prefabs. */
export const commonTuning = [
  'HOUND_SPEED',
  'HOUND_HEALTH',
  'HOUND_DAMAGE',
  'HOUND_ATTACK_PERIOD',
  'HOUND_TARGET_DIST',
  'HOUND_FOLLOWER_TARGET_DIST',
  'HOUND_FOLLOWER_TARGET_KEEP',
  'HOUND_FOLLOWER_AGGRO_DIST',
  'HOUND_FOLLOWER_RETURN_DIST',
  'HOUND_SWIM_SPEED',
  'HOUND_FIND_CARCASS_DELAY',
  'HOUNDWHISTLE_EFFECTIVE_TIME',
  'SANITYAURA_MED',
];

/** A character hounds can target. */
export const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
};

/** The hound bank on land and the hound_water bank amphibiouscreature.lua switches to. */
export const landClips = () => bankClips('anim/hound_basic.zip', 'hound');
export const waterClips = () => bankClips('anim/hound_basic_water.zip', 'hound_water');

/** The MasterSim construction scenario of `prefab`, and a replay of SGhound and its brain at tick 90 on open ground. */
export function houndScenarios(prefab, sourceComponents = []) {
  const master = (name, seed, options = {}) => ({
    name,
    prefab,
    master: true,
    seed,
    stategraph: true,
    componentMethods,
    uiStrings: true, // componentutil.lua reads UI labels
    state: { isday: true },
    ...options,
  });
  const replay = (
    name,
    seed,
    { declarations, state, setup, spawn = [], freezable, asleep = false, players = [], queries, ...options } = {},
  ) =>
    master(name, seed, {
      sourceComponents: ['entitytracker', ...sourceComponents],
      // amphibiouscreature.lua only looks for water in a world with an ocean.
      ...(sourceComponents.includes('amphibiouscreature') ? { hasOcean: true } : {}),
      players,
      ...(declarations ? { declarations } : {}),
      ...(setup ? { steps: setup } : {}),
      state: { isday: true, ...state },
      queries: {
        freezable: freezable ?? { IsFrozen: false, IsThawing: false },
        sleeper: { IsAsleep: asleep, IsInDeepSleep: false },
        drownable: { GetFallingReason: 'nil' },
        ...queries,
      },
      // combat.lua SetHurtSound stores it; SGhound startle plays it.
      componentFields: { combat: { hurtsound: 'dontstarve/creatures/hound/hurt' } },
      engineObjects: { AnimState: ['Resume'] },
      spawnStubs: ['electrocute_fx', ...spawn],
      animationFrames: Object.fromEntries([...landClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
      replay: {
        world: true,
        scheduler: true,
        combat: true,
        hitRange: 3,
        random: 0.5,
        startTick: 300,
        requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
        entities: [],
        ...options,
      },
    });
  return { master, replay };
}

export const houndRequires = [
  'class',
  'componentutil',
  'brain',
  'behaviourtree',
  'util',
  'simutil',
  'behaviours/follow',
  'behaviours/faceentity',
];

/** SGhound init enters taunt (AddInitState), whose animover idles: the 39-frame taunt, then idle at tick 40. */
export const settle = [{ advance: 39 }, { animationDone: 'animover' }, { advance: 1 }];
export const attacked = (attacker = 'player') => ({
  event: 'attacked',
  data: { attacker, damage: 10 },
  dataTargets: ['attacker'],
});
export const doattack = { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] };
/** combat.lua GetAttacked stamps it; the replay events reach only the graph and the prefab. */
export const attackedNow = { componentField: ['combat', 'lastwasattackedtime', 'now'] };

/** What a profile reads of its recordings: the named ones, and a replay’s calls, spawns and node visits. */
export function reader(snapshot) {
  const recordings = byName(snapshot);
  const replay = name => recordings[`replay-${name}`];
  return {
    ...recordings,
    replay,
    calls: (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args),
    spawned: name =>
      replay(name)
        .replay.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
        .map(op => op.args[0]),
    visits: (name, node) =>
      replay(name)
        .replay.operations.filter(op => op.kind === 'visit' && op.name === node)
        .map(op => op.args[0]),
  };
}

/** Each check names an assumption the port relies on; a failed one fails generation and --check. */
export function assertChecks(prefab, checks) {
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported ${prefab} configuration: ${failed.join('; ')}`);
  }
}

/** The configuration fncommon and both MakeMedium*Character calls give a prefab of the file. */
export function houndConfig(snapshot) {
  const { client, master, calls } = reader(snapshot);
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const land = landClips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: land, facings: facings(client) });
  const sorted = clips => new Map([...clips].sort(([a], [b]) => a.localeCompare(b)));
  // The moonhound is not amphibious.
  const ocean = ops(master, 'components.amphibiouscreature', 'SetBanks').length ? waterClips() : undefined;
  const last = (target, name) => ops(master, target, name).at(-1).args;
  const lastWritten = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1).args[0];
  const lootName = last('components.lootdropper', 'SetChanceLootTable')[0];
  const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === lootName).args[1];
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  // The icehound has no freezable until it dies.
  const [shatterFX] = ops(master, 'components.freezable', 'AddShatterFX');
  // The firehound has no burnable.
  const [burnFX] = ops(master, 'components.burnable', 'AddBurnFX');
  const [diet, preferredDiet] = args(master, 'components.eater', 'SetDiet');
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  return {
    prefab: snapshot.prefab,
    animationArchives: ['hound_basic.zip', 'hound_basic_water.zip', `${build}.zip`],
    buildArchive: `${build}.zip`,
    bank,
    build,
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(sorted(land), snapshot.prefab),
    // The bank amphibiouscreature.lua swaps to has its own frame counts, and the clips of the hop and of a death at sea.
    ...(ocean && {
      oceanClips: clipCatalog({ plays: snapshot.clipPlays, bankClips: ocean, facings: facings(client) }).clips,
      oceanClipSeconds: clipSeconds(sorted(ocean), snapshot.prefab),
    }),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    runspeed: lastWritten('components.locomotor', 'runspeed'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: last('components.health', 'SetMaxHealth')[0],
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    combat: {
      damage: last('components.combat', 'SetDefaultDamage')[0],
      attackPeriod: last('components.combat', 'SetAttackPeriod')[0],
      retargetPeriod: last('components.combat', 'SetRetargetFunction')[0],
      hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
      shareTarget: { range: share[1], max: share[2] },
    },
    lootTable: loot,
    eater: { diet, preferredDiet, strongStomach: args(master, 'components.eater', 'SetStrongStomach')[0] },
    ...(burnFX && {
      burnable: {
        fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
        burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
        fxSymbol: burnFX.args[2],
        fxOffset: burnFX.args[1],
      },
    }),
    ...(shatterFX && {
      freezable: {
        shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
        resistance: last('components.freezable', 'SetResistance')[0],
        shatterSymbol: shatterFX.args[2],
        shatterOffset: shatterFX.args[1],
      },
    }),
    // sleeper.testperiod = GetRandomWithVariance(6, 2) (hound.lua 580).
    sleeper: {
      resistance: args(master, 'components.sleeper', 'SetResistance')[0],
      testPeriod: { base: 6, variance: 2 },
    },
    tuning: values,
    brainConstants: Object.values(snapshot.declarations.brainConstants)[0],
  };
}

/**
 * The declarations of the file’s local functions, over `instance` and any other entity. `only` names the functions of a
 * file that has fewer than hound.lua, and `contracts` types those it adds.
 */
export function houndSignatures(snapshot, { instance = 'HoundInstance', imports = typeImports, only, contracts } = {}) {
  const entity = 'PrefabInstance';
  const inst = { parameters: [instance], returnType: 'void' };
  const target = { parameters: [instance, 'CombatInst | undefined'], returnType: 'boolean' };
  const retarget = { parameters: [instance], returnType: 'CombatInst | undefined' };
  const leader = { parameters: [instance, '{ readonly leader?: PrefabInstance } | undefined'], returnType: 'void' };
  const localContracts = {
    ShouldWakeUp: { parameters: [instance], returnType: 'boolean' },
    ShouldSleep: { parameters: [instance], returnType: 'boolean' },
    OnNewTarget: inst,
    IsValidTarget: { parameters: ['CombatInst', instance], returnType: 'boolean' },
    retargetfn: retarget,
    KeepTarget: target,
    IsNearMoonBase: { parameters: [instance, 'number'], returnType: 'boolean' },
    moon_retargetfn: retarget,
    moon_keeptargetfn: target,
    OnAttacked: { parameters: [instance, '{ readonly attacker: CombatInst }'], returnType: 'void' },
    OnAttackOther: { parameters: [instance, '{ readonly target: CombatInst }'], returnType: 'void' },
    DoReturn: inst,
    OnEntitySleep: inst,
    OnStopDay: inst,
    OnSpawnedFromHaunt: inst,
    OnEnterWater: inst,
    OnExitWater: inst,
    GetStatus: { parameters: [instance], returnType: 'string | undefined' },
    OnStartFollowing: leader,
    RestoreLeader: inst,
    OnStopFollowing: leader,
    OnChangedLeader: {
      parameters: [instance, `${entity} | undefined`, `${entity} | undefined`],
      returnType: 'void',
    },
    GetReturnPos: { parameters: [entity], returnType: 'Vector3' },
    OnSave: { parameters: [instance, 'HoundSaveData'], returnType: 'void' },
    OnLoad: { parameters: [instance, 'HoundSaveData | undefined'], returnType: 'void' },
    SaveCorpseData: { parameters: [instance, entity], returnType: 'void' },
    LoadCorpseData: { parameters: [instance, entity], returnType: 'void' },
    DoFireExplosion: { parameters: [instance, '{ readonly cause?: string } | undefined'], returnType: 'void' },
    DoIceExplosion: { parameters: [instance, '{ readonly cause?: string } | undefined'], returnType: 'void' },
    OnMoonPetrify: inst,
    OnMoonTransformed: { parameters: [instance, '{ readonly old: PrefabInstance }'], returnType: 'void' },
    ...contracts,
  };
  return emitPrefabSignatures([snapshot], {
    typeImports: imports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: only ? Object.fromEntries(only.map(name => [name, localContracts[name]])) : localContracts,
  });
}
export const typeImports = [
  ['HoundInstance', '../hound'],
  ['HoundSaveData', '../hound'],
  ['Vector3', 'three'],
  ['PrefabInstance', '../prefabInstance'],
  ['CombatInst', '../../../componets/src/combat'],
];
