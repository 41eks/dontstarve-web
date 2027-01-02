import { bankClips } from './config-helpers.mjs';
import { assertChecks, attacked, reader } from './hound-profile.mjs';
import { creature, creatureSignatures, creatureTypes, firstFacingSeconds, tuning } from './shadowcreature-config.mjs';
import { standardScenes } from './standard-scenes.mjs';

const clips = () => bankClips('anim/shadow_insanity2_basic.zip', 'shadowcreature2');

const master = (name, seed, options = {}) => ({
  name,
  prefab: 'terrorbeak',
  master: true,
  seed,
  tuning,
  stategraph: true,
  hasOcean: true,
  ...options,
});
const replay = (name, seed, { declarations, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    sourceComponents: ['shadowsubmissive'],
    instanceMethods: ['Hide'],
    componentMethods: { health: ['GetPercent'] },
    uiStrings: true, // componentutil.lua reads UI labels.
    queries: { health: { GetPercent: 0.5 } },
    worldComponents: {},
    componentFields: { combat: { lastwasattackedbytargettime: 0 } }, // combat.lua's default.
    spawnStubs: ['shadow_teleport', 'oceanhorror'],
    creatureStubs: ['oceanhorror'],
    spawnComponents: { oceanhorror: ['health', 'combat'] },
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      encounter: true,
      minds: true,
      oldTarget: true,
      trackTeleport: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'mathutil', 'simutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });

/** A player at `position`; `crazy` is sanity:IsCrazy(). */
const player = (position, crazy = true, { id = 'player', tags = [], ...options } = {}) => ({
  id,
  position,
  tags: ['_combat', '_health', 'character', 'player', ...tags],
  health: { dead: false },
  sanity: { crazy },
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
const dominant = ['shadowdominance', 'inherentshadowdominance'];
const graph = { stategraphOnly: true };

/**
 * prefabs/shadowcreature.lua MakeShadowCreature for terrorbeak, whose world has an ocean (`hasOcean`): it alone gets
 * followtosea and ExchangeWithOceanTerror. crawlinghorror has the same constructor, stategraph and brain; its own
 * construction is shadowcreature-config.mjs's.
 *
 * Animation completion follows the bank's side frame counts (appear 15, disappear 13, taunt 40, atk_pre 6 + atk 16,
 * walk_pre 6). An animover pushed at tick T reaches the graph at T + 1, as SGManager queues events. The engine does not
 * move the creature here, so the steps move its target.
 */
const profile = {
  file: 'prefabs/shadowcreature.lua',
  scenes: standardScenes('terrorbeak', {
    // It cannot be struck while it appears.
    settle: 40,
    attackerTags: ['crazy'],
    chains: ['combat'],
    prefabFiles: ['prefabs/queen_torch.lua', 'prefabs/shadowcreature.lua', 'prefabs/nightmarefuel.lua'],
    animations: { shadowcreature2: ['shadow_insanity2_basic.zip'], nightmarefuel: ['nightmarefuel.zip'] },
    extraModules: [
      'behaviours/doaction',
      'behaviours/runaway',
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/chaseandattack',
      'behaviours/follow',
    ],
  }),
  // shadowcreaturebrain.lua uses DoAction without requiring it: other brains have loaded it.
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/doaction'],
  replayAnimationSeconds: () => firstFacingSeconds(clips()).clipSeconds,
  scenarios: [
    { name: 'client', prefab: 'terrorbeak', master: false, seed: 42 },
    master('master', 42),
    master('master-no-ocean', 42, { hasOcean: false }),
    // Nobody: idle restarts itself on its timeout, and Wander without a home walks and waits.
    replay('replay-idle', 60, { declarations: true, steps: [...appear, { advance: 68 }, done(), { advance: 30 }] }),
    // The player it was spawned for, sane and far: Follow walks it over, then it wanders near them.
    replay('replay-follow', 61, {
      entities: [player([40, 0, 0], false, { spawnedFor: true })],
      steps: [
        ...appear,
        { advance: 8 },
        done(),
        { advance: 14 },
        { moveTarget: ['player', 10, 0, 0] },
        { advance: 140 },
        { targetEvent: ['player', 'onremove'] },
        { advance: 80 },
      ],
    }),
    // A crazy player: retarget at 1.5 s, chase, strike at frame 16, back to idle.
    replay('replay-attack', 62, {
      entities: [player([8, 0, 0])],
      steps: [
        ...appear,
        { advance: 73 },
        done(),
        { advance: 7 },
        done(),
        { advance: 4 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 26 },
        done('animqueueover'),
        { advance: 30 },
      ],
    }),
    // One time in three the strike ends in a taunt, which forces the next retarget: the nearer player replaces the target.
    replay('replay-attack-taunt', 63, {
      ...graph,
      random: 0.2,
      entities: [player([6, 0, 0]), player([2, 0, 0], false, { id: 'player2' })],
      steps: [
        ...appear,
        { target: 'player' },
        doattack(),
        { advance: 23 },
        { sanity: ['player2', true] },
        done('animqueueover'),
        { advance: 40 },
        done(),
        { advance: 60 },
      ],
    }),
    // Damage reflected during DoAttack sends it to hit a frame later.
    replay('replay-reflected', 64, {
      ...graph,
      reflects: true,
      entities: [player([2, 0, 0])],
      steps: [...appear, { target: 'player' }, doattack(), { advance: 20 }],
    }),
    // Hit: it vanishes, teleports up to 10 away and appears. attacked during attack and hit changes nothing.
    replay('replay-hit', 65, {
      ...graph,
      random: 0.8,
      entities: [
        player([2, 0, 0]),
        { id: 'horror', position: [5, 0, 0], tags: ['shadowcreature', '_combat'], health: { dead: false } },
        { id: 'corpse', position: [3, 0, 0], tags: ['shadowcreature', '_combat'], health: { dead: true } },
        { id: 'pig', position: [4, 0, 0], tags: ['pig', '_combat'], health: { dead: false } },
      ],
      steps: [
        ...appear,
        attacked(),
        { advance: 5 },
        attacked(),
        { advance: 8 },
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
    // No land at any of the four points: it appears where it was.
    replay('replay-hit-stranded', 66, {
      ...graph,
      random: 0.9,
      land: 5,
      entities: [player([2, 0, 0])],
      steps: [...appear, attacked(), { advance: 13 }, done(), { advance: 2 }],
    }),
    // Death: loot, no colliders, and its removal once its sounds have ended.
    replay('replay-death', 67, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [...appear, died('player'), { advance: 14 }, done(), { advance: 150 }],
    }),
    // Its sounds ended first, so the clip's end removes it. A crazy creature's kill leaves one nightmare fuel.
    replay('replay-death-crazy', 68, {
      ...graph,
      entities: [{ id: 'bernie', position: [2, 0, 0], tags: ['crazy'], health: { dead: false } }],
      steps: [...appear, died('bernie'), { advance: 160 }, done(), { advance: 2 }],
    }),
    // The vault's key room gives no loot unless a player kills it.
    replay('replay-death-vault', 69, {
      ...graph,
      vaultRoom: 'key1',
      steps: [...appear, died(), { advance: 2 }],
    }),
    // shadowcreaturespawner's despawn request: at once without a target.
    replay('replay-despawn', 70, {
      ...graph,
      steps: [
        ...appear,
        { advance: 3 },
        { instanceField: ['wantstodespawn', true] },
        { advance: 53 },
        done(),
        { advance: 150 },
      ],
    }),
    // Walking despawns it as idling does.
    replay('replay-despawn-walk', 86, {
      entities: [player([40, 0, 0], false, { spawnedFor: true })],
      steps: [
        ...appear,
        { advance: 4 },
        { instanceField: ['wantstodespawn', true] },
        { advance: 4 },
        done(),
        { advance: 10 },
      ],
    }),
    // With a target that is no player it despawns in sight, and with a player who has been sane long enough.
    replay('replay-despawn-bernie', 71, {
      ...graph,
      entities: [{ id: 'bernie', position: [2, 0, 0], tags: ['_combat'], health: { dead: false } }],
      steps: [
        ...appear,
        { target: 'bernie' },
        { advance: 50 },
        { instanceField: ['wantstodespawn', true] },
        { advance: 50 },
      ],
    }),
    replay('replay-despawn-sane', 72, {
      ...graph,
      entities: [player([2, 0, 0], false)],
      steps: [...appear, { target: 'player' }, { instanceField: ['wantstodespawn', true] }, { advance: 260 }],
    }),
    replay('replay-dispelled', 73, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        { event: 'dispelsanityshadowcreature' },
        { advance: 4 },
        { event: 'dispelsanityshadowcreature' },
        attacked(),
        { advance: 4 },
      ],
    }),
    // A target sane for 2.5 s that has not fought it for 6 is dropped, with a taunt; crazy in between starts over.
    replay('replay-deaggro', 74, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        { advance: 60 },
        { sanity: ['player', false] },
        { advance: 50 },
        { sanity: ['player', true] },
        { advance: 50 },
        { sanity: ['player', false] },
        { advance: 138 },
        done(),
        { advance: 10 },
      ],
    }),
    // The player's own swing at it keeps the target five more seconds; walking drops it as idling does.
    replay('replay-deaggro-walk', 75, {
      ...graph,
      entities: [player([2, 0, 0], false, { lastAttackTime: 14 })],
      steps: [
        ...appear,
        { target: 'player' },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 7 },
        done(),
        { advance: 290 },
      ],
    }),
    // A player with shadow dominance is targeted and harassed: battle cry, follow, loiter; hit by them, it strikes back.
    replay('replay-harass', 76, {
      entities: [
        player([8, 0, 0], true, { tags: dominant }),
        player([-10, 0, 0], false, { id: 'player2', spawnedFor: true }),
      ],
      steps: [
        ...appear,
        { advance: 40 },
        done(),
        { advance: 10 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 47 },
        done(),
        { advance: 7 },
        done(),
        { advance: 60 },
        attacked(),
        { advance: 14 },
        done(),
        { advance: 16 },
        done(),
        { advance: 30 },
      ],
    }),
    // Dominance wins within half the range (10), and replaces a target that has none; beyond, the nearest player wins.
    replay('replay-retarget', 77, {
      ...graph,
      entities: [
        player([4, 0, 0]),
        player([18, 0, 0], true, { id: 'player2', tags: dominant }),
        player([1, 0, 0], true, { id: 'ghost', tags: ['playerghost'] }),
        player([30, 0, 0], true, { id: 'far' }),
      ],
      steps: [...appear, { advance: 45 }, { moveTarget: ['player2', 9, 0, 0] }, { advance: 90 }],
    }),
    // In the vault it takes a guard tower no other shadow creature targets, and keeps it.
    replay('replay-vault', 78, {
      ...graph,
      entities: [
        player([4, 0, 0], true, { area: 'Vault:1' }),
        { id: 'tower1', position: [3, 0, 0], tags: ['_combat', 'vault_pillar_guard', 'vault_key_trial_guardian'] },
        { id: 'tower2', position: [6, 0, 0], tags: ['_combat', 'vault_pillar_guard', 'vault_key_trial_guardian'] },
        { id: 'horror', position: [5, 0, 5], tags: ['shadowcreature', '_combat'], targets: 'tower1' },
      ],
      steps: [...appear, { advance: 200 }],
    }),
    replay('replay-vault-empty', 79, {
      ...graph,
      entities: [player([4, 0, 0], true, { area: 'Vault:1', tags: dominant })],
      steps: [...appear, { advance: 45 }],
    }),
    // hermitcrabtea_moon_tree_blossom_buff's panic comes before the target.
    replay('replay-panic', 80, {
      entities: [player([2, 0, 0])],
      steps: [...appear, { instanceField: ['_shadow_creature_panic_task', true] }, { advance: 60 }],
    }),
    // A target at sea: it teleports to the shore and an oceanhorror takes over its health and target.
    replay('replay-sea', 81, {
      land: 6,
      entities: [player([12, 0, 0])],
      steps: [...appear, { advance: 87 }, done('animqueueover'), { advance: 2 }],
    }),
    // No shore within 30: it only goes. ExchangeWithOceanTerror does nothing without a target or for one on land.
    replay('replay-sea-inland', 82, {
      ...graph,
      land: 300,
      entities: [player([305, 0, 0])],
      steps: [
        { instanceCall: 'ExchangeWithOceanTerror' },
        ...appear,
        { target: 'player' },
        { event: 'teleport_to_sea' },
        { advance: 10 },
        { event: 'teleport_to_sea' },
        { advance: 44 },
        done('animqueueover'),
        { advance: 2 },
      ],
    }),
    // teleport_to_sea waits for hit and attack to end.
    replay('replay-sea-busy', 83, {
      ...graph,
      entities: [player([2, 0, 0])],
      steps: [
        ...appear,
        { target: 'player' },
        doattack(),
        { advance: 2 },
        { event: 'teleport_to_sea' },
        { advance: 2 },
        { goToState: 'hit' },
        { event: 'teleport_to_sea' },
        { advance: 2 },
        { goToState: 'idle' },
        { instanceCall: 'ExchangeWithOceanTerror' },
        { event: 'teleport_to_sea' },
        { advance: 2 },
      ],
    }),
    // The action state performs its action and waits for an animover.
    replay('replay-gohome', 84, {
      ...graph,
      actions: ['GOHOME'],
      actionResults: true,
      entities: [{ id: 'home', position: [1, 0, 0] }],
      steps: [...appear, { bufferedAction: { name: 'GOHOME', target: 'home' } }, { advance: 2 }],
    }),
    // The aura, the reward for its killer, and the client's hostility test.
    replay('replay-callbacks', 85, {
      ...graph,
      entities: [
        player([2, 0, 0]),
        player([3, 0, 0], false, { id: 'sane' }),
        player([4, 0, 0], true, { id: 'dominant', tags: dominant }),
        { id: 'pig', position: [4, 0, 0], tags: ['pig'] },
      ],
      steps: [
        { callback: 'sanityaura.aurafn', args: ['player'], capture: true },
        { instanceCall: 'HostileToPlayerTest', args: ['sane'], capture: true },
        { target: 'sane' },
        ...['player', 'sane'].map(id => ({ callback: 'sanityaura.aurafn', args: [id], capture: true })),
        ...['player', 'sane', 'dominant'].map(id => ({
          instanceCall: 'HostileToPlayerTest',
          args: [id],
          capture: true,
        })),
        ...['player', 'pig'].map(id => ({ callback: 'combat.onkilledbyother', args: [id] })),
        { advance: 1 },
      ],
    }),
  ],
  typeImports: creatureTypes,
};

function config(snapshot) {
  return creature(snapshot, 'terrorbeak', '');
}

export default { prefab: 'terrorbeak', profile, config, signatures: creatureSignatures };
