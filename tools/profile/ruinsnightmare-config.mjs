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
import { assertChecks, attacked } from './hound-profile.mjs';
import { firstFacingSeconds } from './shadowcreature-config.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'NightmareCreatureInstance';
const ARCHIVE = 'anim/shadow_insanity3_basic.zip';
const BANK = 'shadowcreature3';
const clips = () => bankClips(ARCHIVE, BANK);
const tuning = [
  'RUINSNIGHTMARE_SPEED',
  'RUINSNIGHTMARE_SPEED_RIFTS',
  'RUINSNIGHTMARE_HEALTH',
  'RUINSNIGHTMARE_DAMAGE',
  'RUINSNIGHTMARE_PLANAR_DAMAGE',
  'RUINSNIGHTMARE_ATTACK_RANGE',
  'RUINSNIGHTMARE_ATTACK_PERIOD',
  'RUINSNIGHTMARE_HORNATTACK_CHANCE',
  'SANITYAURA_LARGE',
];

/** riftspawner.lua:IsShadowPortalActive() is what RuinsNightmare_CheckRift asks; without `rift` no portal is open. */
const master = (name, seed, { rift = false, ...options } = {}) => ({
  name,
  prefab: 'ruinsnightmare',
  master: true,
  seed,
  tuning,
  stategraph: true,
  worldComponents: { riftspawner: ['IsShadowPortalActive'] },
  worldReturns: { IsShadowPortalActive: rift },
  componentMethods: { planarentity: ['AbsorbDamage'] },
  engineObjects: { AnimState: ['ShowSymbol'] },
  ...options,
});
const replay = (name, seed, { declarations, rift, ...options }) =>
  master(name, seed, {
    rift,
    ...(declarations ? { declarations } : {}),
    sourceComponents: ['shadowsubmissive', 'updatelooper'],
    instanceMethods: ['Hide', 'Show'],
    uiStrings: true, // componentutil.lua reads UI labels.
    componentFields: { combat: { lastwasattackedbytargettime: 0 } }, // combat.lua's default.
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      encounter: true,
      minds: true,
      oldTarget: true,
      trackTeleport: true,
      looper: true,
      motorMoves: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'mathutil', 'simutil', 'components/combat_replica'],
      sources: ['prefabs/ruinsnightmare_horn_attack.lua', 'components/updatelooper.lua'],
      entities: [],
      ...options,
    },
  });

const player = (position, { id = 'player', tags: extra = [], ...options } = {}) => ({
  id,
  position,
  tags: ['_combat', '_health', 'character', 'player', ...extra],
  health: { dead: false },
  sanity: { crazy: false },
  physicsRadius: 0.5,
  ...options,
});
const done = (event = 'animover') => ({ animationDone: event });
/** appear's 15 frames, then idle at tick 16. */
const appear = [{ advance: 15 }, done(), { advance: 1 }];
/** The replay rewrites the target names of a step, so each step needs its own object. */
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const died = afflicter => ({
  event: 'death',
  data: afflicter ? { afflicter } : {},
  ...(afflicter ? { dataTargets: ['afflicter'] } : {}),
});
const riftOpens = { worldEvent: 'ms_riftaddedtopool', worldReturns: { IsShadowPortalActive: true } };
const riftCloses = { worldEvent: 'ms_riftremovedfrompool', worldReturns: { IsShadowPortalActive: false } };
const graph = { stategraphOnly: true };
const dominant = ['shadowdominance', 'inherentshadowdominance'];

/**
 * prefabs/nightmarecreature.lua MakeShadowCreature for ruinsnightmare: the constructor crawlingnightmare and nightmarebeak
 * share (nightmarecreature-config.mjs), its own SGruinsnightmare, the open shadow rift's planar form, and the
 * ruinsnightmare_horn_attack its horn_attack state spawns, whose construction is ruinsnightmare-horn-attack-config.mjs's.
 *
 * Animation completion follows the bank's frame counts (appear 15, disappear 14, taunt 46, idle_loop 43, atk_pre 6 or
 * atk_walk_pre 10 + atk 16, walk_pre 20, walk_loop 44, walk_pst 17, horn_atk_pst 20). An animover pushed at tick T reaches
 * the graph at T + 1, as SGManager queues events. The engine does not move the creature here, so the steps move its target;
 * `motorMoves` moves the horns by their motor velocity.
 */
const profile = {
  file: 'prefabs/nightmarecreature.lua',
  scenes: standardScenes('ruinsnightmare', {
    // It cannot be struck while it appears.
    settle: 40,
    attackerTags: ['crazy'],
    chains: ['combat'],
    prefabFiles: [
      'prefabs/ruinsnightmare_horn_attack.lua',
      'prefabs/queen_torch.lua',
      'prefabs/nightmarecreature.lua',
      'prefabs/nightmarefuel.lua',
    ],
    animations: {
      shadowcreature3: ['shadow_insanity3_basic.zip'],
      nightmarefuel: ['nightmarefuel.zip'],
    },
    extraModules: [
      'behaviours/doaction',
      'behaviours/runaway',
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/chaseandattack',
      'behaviours/follow',
    ],
  }),
  prefabFiles: ['prefabs/ruinsnightmare_horn_attack.lua'],
  // nightmarecreaturebrain.lua's BrainCommon uses DoAction without requiring it: other brains have loaded it.
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/doaction'],
  replayAnimationSeconds: () => firstFacingSeconds(clips()).clipSeconds,
  scenarios: [
    { name: 'client', prefab: 'ruinsnightmare', master: false, seed: 42 },
    master('master', 42),
    // No riftspawner component at all, as in the caves shard before it is added.
    { ...master('master-no-riftspawner', 42), worldComponents: {} },
    master('master-rift', 42, { rift: true }),
    // The rift closes, then opens again.
    master('master-rift-closes', 42, {
      rift: true,
      steps: [
        { event: ['ms_riftremovedfrompool'], world: true, worldReturns: { IsShadowPortalActive: false } },
        { event: ['ms_riftaddedtopool'], world: true, worldReturns: { IsShadowPortalActive: true } },
      ],
    }),
    // Nobody: idle restarts itself on its timeout, and Wander without a home walks and waits.
    replay('replay-idle', 60, { declarations: true, steps: [...appear, { advance: 75 }, done(), { advance: 60 }] }),
    // A player: retarget at 1.5 s, battle cry, chase, the attack out of a walk (4 frames later), back to idle.
    replay('replay-chase', 61, {
      entities: [player([9, 0, 0])],
      steps: [
        ...appear,
        { advance: 80 },
        done(),
        { advance: 21 },
        done(),
        { advance: 6 },
        { moveTarget: ['player', 3, 0, 0] },
        { advance: 28 },
        done('animqueueover'),
        { advance: 20 },
      ],
    }),
    // Standing still: atk_pre, the sound at frame 14, the strike at 16.
    replay('replay-attack', 62, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [...appear, { target: 'player' }, doattack(), { advance: 23 }, done('animqueueover'), { advance: 3 }],
    }),
    // One time in three the strike ends in a taunt.
    replay('replay-attack-taunt', 63, {
      ...graph,
      random: 0.2,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        doattack(),
        { advance: 23 },
        done('animqueueover'),
        { advance: 46 },
        done(),
        { advance: 3 },
      ],
    }),
    // The planar form dashes: motor velocity overrides at frames 9 to 22, 4 later out of a walk.
    replay('replay-attack-dash', 64, {
      ...graph,
      rift: true,
      entities: [player([2, 0, 0])],
      steps: [...appear, { target: 'player' }, doattack(), { advance: 23 }, done('animqueueover'), { advance: 3 }],
    }),
    replay('replay-attack-dash-walk', 65, {
      ...graph,
      rift: true,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 21 },
        done(),
        { advance: 4 },
        doattack(),
        { advance: 27 },
        done('animqueueover'),
        { advance: 3 },
      ],
    }),
    // Damage reflected during DoAttack sends it to hit a frame later, also out of a walk.
    replay('replay-reflected', 66, {
      ...graph,
      reflects: true,
      entities: [player([2, 0, 0])],
      steps: [...appear, { target: 'player' }, doattack(), { advance: 20 }],
    }),
    replay('replay-reflected-walk', 67, {
      ...graph,
      reflects: true,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 24 },
        doattack(),
        { advance: 24 },
      ],
    }),
    // Above RUINSNIGHTMARE_HORNATTACK_CHANCE: hit, which vanishes, teleports and appears. Attacks during hit and attack
    // change nothing.
    replay('replay-hit', 68, {
      ...graph,
      random: 0.8,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        attacked(),
        { advance: 5 },
        attacked(),
        { advance: 9 },
        done(),
        { advance: 16 },
        done(),
        { advance: 2 },
        doattack(),
        { advance: 5 },
        attacked(),
        { advance: 5 },
      ],
    }),
    // No land at any of the twelve points: it appears where it was.
    replay('replay-hit-stranded', 69, {
      ...graph,
      random: 0.8,
      entities: [player([2, 0, 0])],
      steps: [...appear, { ocean: true }, attacked(), { advance: 14 }, done(), { advance: 2 }],
    }),
    // At or below the chance: it vanishes and two horns close in on the player from opposite sides. They hit once each,
    // meet, and it reappears a second later.
    replay('replay-horn', 70, {
      ...graph,
      entities: [player([2, 0, 0]), player([2, 0, 6], { id: 'player2' })],
      steps: [
        ...appear,
        attacked(),
        { advance: 14 },
        done(),
        { advance: 5 },
        attacked(),
        doattack(),
        { advance: 60 },
        { childEvent: [1, 'animover'] },
        { advance: 20 },
      ],
    }),
    // Planar: faster horns that knock back; what the player rides is not hit again. The player leaves the meeting point.
    replay('replay-horn-rift', 71, {
      ...graph,
      rift: true,
      entities: [player([2, 0, 0], { mount: 'beefalo' })],
      steps: [...appear, attacked(), { advance: 14 }, done(), { advance: 50 }, { childEvent: [1, 'entitysleep'] }],
    }),
    // The attacker is gone when it has vanished: no horns, and nothing makes it reappear.
    replay('replay-horn-no-target', 72, {
      ...graph,
      entities: [{ id: 'pig', position: [2, 0, 0], tags: ['_combat'], health: { dead: false } }],
      steps: [
        ...appear,
        attacked('pig'),
        { advance: 5 },
        { removeTarget: 'pig' },
        { advance: 9 },
        done(),
        { advance: 60 },
        // reappear is only for the invisible one.
        { event: 'reappear' },
        { advance: 2 },
        { event: 'reappear' },
        { advance: 2 },
      ],
    }),
    // It dies while its horns are out: they go on, and death takes over the hidden creature.
    replay('replay-horn-death', 73, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [...appear, attacked(), { advance: 14 }, done(), { advance: 5 }, died('player'), { advance: 60 }],
    }),
    // Death: loot, no colliders, and its removal once its sounds have ended.
    replay('replay-death', 74, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [...appear, died('player'), { advance: 15 }, done(), { advance: 150 }],
    }),
    // Its sounds ended first, so the clip's end removes it. A crazy creature's kill leaves one nightmare fuel.
    replay('replay-death-crazy', 75, {
      ...graph,
      entities: [{ id: 'bernie', position: [2, 0, 0], tags: ['crazy'], health: { dead: false } }],
      steps: [...appear, died('bernie'), { advance: 160 }, done(), { advance: 2 }],
    }),
    // The dawn kills it within the phase, without loot; the phase's end schedules nothing.
    replay('replay-dawn', 76, {
      ...graph,
      random: 0.1,
      steps: [
        ...appear,
        { worldState: ['isnightmaredawn', false] },
        { worldState: ['isnightmaredawn', true] },
        { advance: 460 },
      ],
    }),
    // What asks it to despawn is honoured while idle and while walking; with a target only `forcedespawn` is.
    replay('replay-despawn', 77, {
      ...graph,
      steps: [...appear, { instanceField: ['wantstodespawn', true] }, { advance: 59 }, done(), { advance: 150 }],
    }),
    replay('replay-despawn-walk', 78, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { instanceField: ['wantstodespawn', true] },
        { target: 'player' },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 21 },
        done(),
        { advance: 20 },
        { target: false },
        { advance: 40 },
      ],
    }),
    // The walk's sound: the loop from walk_start on, its tail on walk_stop, nothing out of an attack.
    replay('replay-walk', 79, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { locomotor: ['WalkInDirection', 0] },
        { advance: 21 },
        done(),
        { advance: 50 },
        { locomotor: ['Stop'] },
        { advance: 18 },
        done('animqueueover'),
        { advance: 3 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 21 },
        done(),
        { advance: 4 },
        doattack(),
        { advance: 3 },
      ],
    }),
    // A player with shadow dominance is harassed: battle cry, follow, loiter; hit by them, it strikes back.
    replay('replay-harass', 80, {
      random: 0.8,
      entities: [player([8, 0, 0], { tags: dominant })],
      steps: [
        ...appear,
        { advance: 60 },
        done(),
        { advance: 21 },
        done(),
        { advance: 10 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 60 },
        done(),
        { advance: 60 },
        attacked(),
        { advance: 15 },
        done(),
        { advance: 16 },
        done(),
        { advance: 30 },
      ],
    }),
    // Dominance wins within half the range (10), and replaces a target that has none; beyond, the nearest player wins.
    replay('replay-retarget', 81, {
      ...graph,
      entities: [
        player([4, 0, 0]),
        player([18, 0, 0], { id: 'player2', tags: dominant }),
        player([1, 0, 0], { id: 'ghost', tags: ['playerghost'] }),
        player([30, 0, 0], { id: 'far' }),
      ],
      steps: [...appear, { advance: 45 }, { moveTarget: ['player2', 9, 0, 0] }, { advance: 90 }],
    }),
    // A rift opens and closes in its lifetime; a second event with the same answer changes nothing.
    replay('replay-rift', 82, {
      ...graph,
      steps: [...appear, riftOpens, riftOpens, { advance: 3 }, riftCloses, riftCloses, { advance: 3 }],
    }),
    // hermitcrabtea_moon_tree_blossom_buff's panic comes before the target.
    replay('replay-panic', 83, {
      entities: [player([2, 0, 0])],
      steps: [...appear, { instanceField: ['_shadow_creature_panic_task', true] }, { advance: 60 }],
    }),
    // The action state performs its action and waits for an animover.
    replay('replay-gohome', 84, {
      ...graph,
      actions: ['GOHOME'],
      actionResults: true,
      entities: [{ id: 'home', position: [1, 0, 0] }],
      steps: [
        ...appear,
        { bufferedAction: { name: 'GOHOME', target: 'home' } },
        { advance: 2 },
        done(),
        { advance: 2 },
      ],
    }),
    replay('replay-callbacks', 85, {
      ...graph,
      entities: [player([2, 0, 0]), player([4, 0, 0], { id: 'dominant', tags: dominant })],
      steps: [
        ...['player', 'dominant'].map(id => ({ instanceCall: 'HostileToPlayerTest', args: [id], capture: true })),
        { event: 'attacked', data: { damage: 10 } },
        { advance: 1 },
      ],
    }),
  ],
  typeImports: [
    [instance, '../nightmarecreature'],
    ['CombatInst', '../../../componets/src/combat'],
    ['EventData', '../../../componets/src/entityEvents'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master: closed, 'master-rift': open } = recordings;
  const { tuning: values } = closed;
  const at = (recording, target, name, options) => args(recording, target, name, options);
  const shared = Object.fromEntries(
    ops(closed, 'global', 'SetSharedLootTable', { entity: 0 }).map(({ args: [table, loot] }) => [table, loot]),
  );
  const lootTables = recording => ops(recording, 'components.lootdropper', 'SetChanceLootTable').map(op => op.args[0]);
  const speeds = recording =>
    ops(recording, 'components.locomotor', 'walkspeed', { kind: 'write' }).map(op => op.args[0]);
  const last = (recording, name) => ops(recording, 'AnimState', name).at(-1)?.args;
  const [initialClip, loop] = at(client, 'AnimState', 'PlayAnimation');
  const look = { multColour: last(closed, 'SetMultColour'), lightOverride: 0, red: false };
  const riftLook = {
    multColour: last(open, 'SetMultColour'),
    lightOverride: last(open, 'SetLightOverride')[0],
    red: true,
  };
  assertChecks('ruinsnightmare', {
    'one archive holds the bank and the build': [
      at(client, 'AnimState', 'SetBank')[0] === BANK,
      animAssets(client).join() === ARCHIVE,
      at(client, 'AnimState', 'SetBuild')[0] === archiveName(ARCHIVE).replace('.zip', ''),
    ],
    'stats of the data row': [
      speeds(closed).join() === `${values.RUINSNIGHTMARE_SPEED}`,
      at(closed, 'components.health', 'SetMaxHealth')[0] === values.RUINSNIGHTMARE_HEALTH,
      at(closed, 'components.combat', 'SetDefaultDamage')[0] === values.RUINSNIGHTMARE_DAMAGE,
      at(closed, 'components.combat', 'SetAttackPeriod')[0] === values.RUINSNIGHTMARE_ATTACK_PERIOD,
      at(closed, 'components.combat', 'SetRange')[0] === values.RUINSNIGHTMARE_ATTACK_RANGE,
      ops(closed, 'inst', 'persists', { kind: 'write' }).length === 0,
    ],
    'its own loot replaces the shared table': [lootTables(closed).join() === 'nightmare_creature,ruinsnightmare'],
    'the red symbol is hidden without a rift': [
      last(closed, 'HideSymbol')?.[0] === 'red',
      ops(closed, 'AnimState', 'ShowSymbol').length === 0,
      last(open, 'ShowSymbol')?.[0] === 'red',
    ],
    'the open rift': [
      speeds(open).at(-1) === values.RUINSNIGHTMARE_SPEED_RIFTS,
      lootTables(open).at(-1) === 'ruinsnightmare_rifts',
      at(open, 'components.planardamage', 'SetBaseDamage')[0] === values.RUINSNIGHTMARE_PLANAR_DAMAGE,
    ],
    'no riftspawner is a closed rift': [
      lootTables(recordings['master-no-riftspawner']).join() === lootTables(closed).join(),
    ],
  });
  const catalog = snapshotClips(snapshot, ARCHIVE, BANK, 4);
  // SGruinsnightmare's walk states are eight-faced.
  for (const clip of ['walk_pre', 'walk_loop', 'walk_pst']) {
    snapshotClips({ clipPlays: snapshot.clipPlays.filter(play => play.clip === clip) }, ARCHIVE, BANK, 8);
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(ARCHIVE),
    bank: BANK,
    build: at(client, 'AnimState', 'SetBuild')[0],
    initialClip,
    initialLoop: loop === true,
    multColour: look.multColour,
    ...catalog,
    ...firstFacingSeconds(clips()),
    tags: tags(client, snapshot.file),
    physics: { radius: at(client, 'Physics', 'SetCapsule')[0] },
    stategraph: at(closed, 'inst', 'SetStateGraph')[0],
    walkspeed: values.RUINSNIGHTMARE_SPEED,
    health: values.RUINSNIGHTMARE_HEALTH,
    combat: {
      damage: values.RUINSNIGHTMARE_DAMAGE,
      attackPeriod: values.RUINSNIGHTMARE_ATTACK_PERIOD,
      retargetPeriod: at(closed, 'components.combat', 'SetRetargetFunction')[0],
      attackRange: values.RUINSNIGHTMARE_ATTACK_RANGE,
      hornAttackChance: values.RUINSNIGHTMARE_HORNATTACK_CHANCE,
    },
    loot: { table: 'ruinsnightmare', shared: shared.ruinsnightmare },
    scrapbookHide: written(closed, 'inst', 'scrapbook_hide'),
    sounds: written(closed, 'inst', 'sounds'),
    rift: {
      walkspeed: values.RUINSNIGHTMARE_SPEED_RIFTS,
      planarDamage: values.RUINSNIGHTMARE_PLANAR_DAMAGE,
      loot: { table: 'ruinsnightmare_rifts', shared: shared.ruinsnightmare_rifts },
      multColour: riftLook.multColour,
      lightOverride: riftLook.lightOverride,
    },
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      retargetfn: { parameters: [instance], returnType: '[CombatInst | undefined, boolean | undefined]' },
      CanShareTargetWith: { parameters: ['CombatInst'], returnType: 'boolean' },
      OnAttacked: { parameters: [instance, "EventData<'attacked'>"], returnType: 'void' },
      OnDeath: { parameters: [instance, "EventData<'death'> | undefined"], returnType: 'void' },
      ScheduleCleanup: inst,
      OnNightmareDawn: { parameters: [instance, 'boolean'], returnType: 'void' },
      CLIENT_ShadowSubmissive_HostileToPlayerTest: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      RuinsNightmare_OnNewState: { parameters: [instance, "EventData<'newstate'> | undefined"], returnType: 'void' },
      RuinsNightmare_CheckRift: inst,
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'ruinsnightmare', profile, config, signatures };
