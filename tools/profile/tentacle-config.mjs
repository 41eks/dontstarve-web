import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'TentacleInstance';
const tuning = [
  'TENTACLE_ATTACK_DIST',
  'TENTACLE_STOPATTACK_DIST',
  'TENTACLE_ATTACK_AGGRO_TIMEOUT',
  'TENTACLE_HEALTH',
  'TENTACLE_DAMAGE',
  'TENTACLE_ATTACK_PERIOD',
  'SANITYAURA_MED',
  'ACID_INFUSION_MULT',
];
/** The tentacle bank's frame counts, by clip, which GetCurrentAnimationNumFrames answers in the corpse state. */
const animationFrames = Object.fromEntries(
  [...bankClips('anim/tentacle.zip', 'tentacle')].map(([name, { entries }]) => [name, entries[0].frames]),
);
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, tuning, ...options });
/**
 * A MasterSim replay at tick 90 with math.random() fixed at .5: GetRandomWithVariance(10, 5) timeouts are 10 s,
 * GetRandomWithVariance(2, .5) is 2 s. commonstates.lua's electrocute fx is a bare entity stub.
 */
const replay = (name, seed, options, queries) =>
  master(name, seed, {
    ...(queries ? { queries } : {}),
    animationFrames,
    state: { isday: true },
    spawnStubs: ['electrocute_fx'],
    replay: { world: true, random: 0.5, startTick: 90, requires: ['componentutil'], entities: [], ...options },
  });

/**
 * prefabs/tentacle.lua fn. The client returns at the pristine boundary; MasterSim adds health, combat, freezable,
 * sanityaura, inspectable, lootdropper, acidinfusible and SGtentacle. The retarget period draws from math.random, so
 * two seeds expose it.
 */
const profile = {
  file: 'prefabs/tentacle.lua',
  scenes: standardScenes('tentacle', {
    chains: ['combat', 'freeze'],
    // Under the ground it is `invisible`, which the circle passes over: it has come out at the player by then.
    settle: 120,
    playerAt: [12, 0, 1.5],
    prefabFiles: [
      'prefabs/tentacle.lua',
      'prefabs/meats.lua',
      'prefabs/tentaclespike.lua',
      'prefabs/tentaclespots.lua',
    ],
    animations: {
      tentacle: ['tentacle.zip'],
      monstermeat: ['meat_monster.zip'],
      spike: ['tentacle_spike.zip'],
      tentaclespots: ['tentaclespots.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  requires: ['class', 'util'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, { declarations: true }),
    master('master-seed-43', 43),
    // idle times out into rumble, whose timeout pushes ground_pst and returns to idle.
    replay('replay-idle', 50, { steps: [{ advance: 305 }, { advance: 305 }] }),
    // A combat target makes the newcombattarget event enter taunt; after .75 s TryAttack starts attack_pre, which
    // plays its 20-frame emerge voice timeline before animover enters attack. The attack timeline fires both DoAttack
    // hits; animqueueover attacks again while the target stays, then clears to attack_post (animover) and idle.
    replay('replay-attack', 51, {
      entities: [{ id: 'player', position: [1, 0, 0], tags: ['_combat', '_health', 'character'] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { advance: 26 },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 20 },
        { animationDone: 'animqueueover' },
        { advance: 20 },
        { target: false },
        { animationDone: 'animqueueover' },
        { advance: 1 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // The target leaves before taunt can attack: its onupdate plays breach_pst and returns to idle.
    replay('replay-taunt-cancel', 53, {
      entities: [{ id: 'player', position: [1, 0, 0], tags: ['_combat', '_health', 'character'] }],
      steps: [{ advance: 1 }, { target: 'player' }, { advance: 2 }, { target: false }, { advance: 1 }],
    }),
    // attacked enters hit, whose animover enters attack; the death event enters death, and animover lets the corpse
    // state erode the body after its destroy time.
    replay('replay-hit-death', 52, {
      steps: [
        { advance: 1 },
        { event: 'attacked', data: {} },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 1 },
        { event: 'death' },
        { advance: 21 },
        { animationDone: 'animover' },
        { advance: 30 },
      ],
    }),
    // freeze enters CommonStates' frozen, whose onenter overrides swap_frozen with the frozen build.
    replay(
      'replay-frozen',
      54,
      { steps: [{ advance: 1 }, { event: 'freeze' }, { advance: 1 }] },
      { freezable: { IsThawing: false, IsFrozen: true } },
    ),
  ],
  typeImports: [[instance, '../tentacle']],
};

function config(snapshot) {
  const [client, masterRecording, otherSeed] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (
    archives.length !== 1 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported tentacle art layout');
  }
  const [radius, height] = args(client, 'Physics', 'SetCylinder');
  const [maxHealth] = args(masterRecording, 'components.health', 'SetMaxHealth');
  const [attackRange] = args(masterRecording, 'components.combat', 'SetRange');
  const [damage] = args(masterRecording, 'components.combat', 'SetDefaultDamage');
  const [attackPeriod] = args(masterRecording, 'components.combat', 'SetAttackPeriod');
  const retargetPeriods = [masterRecording, otherSeed].map(
    recording => args(recording, 'components.combat', 'SetRetargetFunction')[0],
  );
  const { tuning: values } = masterRecording;
  if (
    maxHealth !== values.TENTACLE_HEALTH ||
    attackRange !== values.TENTACLE_ATTACK_DIST ||
    damage !== values.TENTACLE_DAMAGE ||
    attackPeriod !== values.TENTACLE_ATTACK_PERIOD ||
    retargetPeriods.some(period => period < 2 - 0.5 || period > 2 + 0.5) ||
    retargetPeriods[0] === retargetPeriods[1]
  ) {
    throw new Error('Unexpected tentacle combat configuration');
  }
  const [aura] = args(masterRecording, 'components.sanityaura', 'aura', { kind: 'write' });
  const [fxLevel] = args(masterRecording, 'components.acidinfusible', 'SetFXLevel');
  const [multipliers] = args(masterRecording, 'components.acidinfusible', 'SetMultipliers');
  const [shatterFxLevel] = args(masterRecording, 'components.freezable', 'SetShatterFXLevel');
  const [freezeResistance] = args(masterRecording, 'components.freezable', 'SetResistance');
  const [lootTable] = args(masterRecording, 'components.lootdropper', 'SetChanceLootTable');
  const sharedLoot = ops(masterRecording, 'global', 'SetSharedLootTable', { entity: 0 })[0];
  const [sg] = args(masterRecording, 'inst', 'SetStateGraph');
  // The builds the art draws from: SetBuild's own first, then each build a recorded OverrideSymbol swaps in (the frozen
  // state's swap_frozen).
  const frozen = snapshot.recordings.find(recording => recording.scenario.name === 'replay-frozen');
  const overrides = frozen.replay.operations.filter(
    op => op.target === 'AnimState' && op.kind === 'call' && op.name === 'OverrideSymbol',
  );
  if (overrides.length !== 1 || overrides[0].args[0] !== 'swap_frozen') {
    throw new Error('Unexpected tentacle symbol overrides');
  }
  const buildArchives = [...new Set([build, ...overrides.map(op => op.args[1])])].map(name => `${name}.zip`);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    buildArchives,
    initialClip,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    clipSeconds: clipSeconds(bankClips(animation, bank), 'tentacle'),
    tags: tags(client, snapshot.file),
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    physics: { radius, height },
    stategraph: sg,
    health: maxHealth,
    combat: { range: attackRange, damage, attackPeriod, retarget: { base: 2, variance: 0.5 } },
    attack: {
      aggroTimeout: values.TENTACLE_ATTACK_AGGRO_TIMEOUT,
      stopDistance: values.TENTACLE_STOPATTACK_DIST,
    },
    sanityaura: aura,
    freezable: { shatterFxLevel, resistance: freezeResistance },
    acidinfusible: { fxLevel, multipliers },
    loot: { table: lootTable, shared: sharedLoot?.args[1] },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      retargetfn: { parameters: [instance], returnType: 'unknown' },
      shouldKeepTarget: { parameters: [instance, 'unknown'], returnType: 'boolean' },
      OnAttacked: { parameters: [instance, 'unknown'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'tentacle', profile, config, signatures };
