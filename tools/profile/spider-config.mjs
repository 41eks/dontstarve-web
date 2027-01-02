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
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import {
  byName,
  commonTuning,
  componentMethods,
  entered,
  player,
  plays,
  replayOps,
  returned,
  sounds,
  spiderBrainConstants,
  spiderContracts,
  spiderRequires,
  spiderScenarios,
  spiderTypeImports,
} from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { spiderScenes } from './spider-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** What the scenes load. */
const sceneFiles = {
  prefabFiles: [
    'prefabs/spider.lua',
    'prefabs/meats.lua',
    'prefabs/silk.lua',
    'prefabs/spidergland.lua',
    'prefabs/hats.lua',
  ],
  animations: {
    spider: ['ds_spider_basic.zip'],
    monstermeat: ['meat_monster.zip'],
    silk: ['silk.zip'],
    spiderhat: ['hat_spider.zip'],
    spider_gland: ['spider_gland.zip'],
  },
};
const instance = 'SpiderInstance';
/**
 * create_common's TUNING and what spiderbrain.lua reads: the food delay, the chase time and the follow distances
 * (the brain's own constants are brainConstants).
 */
const tuning = [
  ...commonTuning,
  'SPIDER_EAT_DELAY',
  'SPIDER_AGGRESSIVE_MAX_CHASE_TIME',
  'SPIDER_AGGRESSIVE_MIN_FOLLOW',
  'SPIDER_AGGRESSIVE_MED_FOLLOW',
  'SPIDER_AGGRESSIVE_MAX_FOLLOW',
  'SPIDER_DEFENSIVE_MIN_FOLLOW',
  'SPIDER_DEFENSIVE_MED_FOLLOW',
  'SPIDER_DEFENSIVE_MAX_FOLLOW',
  'SPIDER_SPITTER_ATTACK_RANGE',
  'SPIDER_SPITTER_MELEE_RANGE',
];
/** spider.lua assets: the spider bank's archives (ds_spider_basic, its boat hop and parasite death clips). */
const archives = ['ds_spider_basic', 'ds_spider_boat_jump', 'ds_spider_parasite_death'];
const { master, replay } = spiderScenarios('spider', archives);

/**
 * prefabs/spider.lua: create_spider → create_common("spider", "spider_build"). The file's other prefabs (spider_warrior,
 * spider_hider, spider_spitter, spider_dropper, spider_moon, spider_healer, spider_water) share create_common only.
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: [
    ...standardScenes('spider', {
      chains: ['combat', 'freeze', 'hiredCombat', 'hiredByHat', 'ignite', 'setOnFire', 'sinking'],
      // Until it has been washed ashore.
      sinkFor: 400,
      // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
      gift: 'monstermeat',
      leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
      nearAt: [-16, 0, 0],
      // Three bites of 20, 3 s apart.
      fight: 360,
      hat: 'spiderhat',
      ...sceneFiles,
      // Its brain uses behaviours that other brains load.
      extraModules: ['behaviours/faceentity', 'behaviours/follow'],
    }),
    ...spiderScenes('spider', sceneFiles),
  ],
  requires: spiderRequires,
  brainConstants: spiderBrainConstants,
  scenarios: [
    { name: 'client', prefab: 'spider', master: false, seed: 42, componentMethods },
    master('master', 42, {
      tuning,
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: false },
        eater: { CanEat: true },
        sleeper: { IsAsleep: false },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        // OnAttacked: SetTarget and ShareTarget(attacker, 30, the same-leader spider test, 10).
        { event: ['attacked', { attacker: 'tagged:player' }] },
        // ShouldSleep by cave night: iscaveday is false, so BasicWakeCheck does not run; ShouldWake is true.
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        // ShouldAcceptItem: a spiderwhisperer gives food the spider can eat.
        { run: ['trader', 'SetAcceptTest', 'self', 'item:monstermeat:MEAT', 'tagged:spiderwhisperer'] },
        // OnRefuseItem: taunt; the spider is awake.
        { field: ['trader', 'onrefuse', 'self', 'item:twigs:'] },
        // The leash events: the happy face on, then off.
        { event: ['startleashing', {}] },
        { event: ['stopleashing', {}] },
        // OnTrapped drops the inventory; OnEat of food without a spidermutator does nothing.
        { event: ['ontrapped', {}] },
        { event: ['oneat', { food: 'item:monstermeat:MEAT' }] },
        // OnDropped: ShouldWake by cave night goes to idle.
        { event: ['ondropped', {}] },
        // The sleeper's events toggle canbepickedup.
        { event: ['gotosleep', {}] },
        { event: ['onwakeup', {}] },
        // OnPickup: detachchild; no homeseeker.
        { event: ['onpickup', {}] },
        // CalcSanityAura for an observer that is not a spiderwhisperer: the aura.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:player'] },
        // OnIsCaveDay(true) while awake does nothing; OnEntitySleep by cave night does not return.
        { watch: ['iscaveday', true] },
        { call: ['OnEntitySleep'] },
        // combat:SetOnHit(SummonFriends): GetClosestInstWithTag finds no den within SPIDER_SUMMON_WARRIORS_RADIUS.
        { run: ['combat', 'SetOnHit', 'self', 'tagged:player'] },
        // trader.onaccept for food (the doer has no leader): Eat, the forced eat state, no friends made.
        { field: ['trader', 'onaccept', 'self', 'doer', 'item:monstermeat:MEAT'] },
        // HalloweenMoonMutate of a leaderless spider (the new spider stood in by itself): no leader to hand over.
        { run: ['halloweenmoonmutable', 'SetOnMutateFn', 'self', 'self'] },
        // SaveCorpseData before any leader and without a home tracks nothing.
        { call: ['SaveCorpseData', 'tagged:creaturecorpse'] },
        // follower.OnChangedLeader keeps the previous leader for the corpse.
        { field: ['follower', 'OnChangedLeader', 'self', 'doer', 'tagged:player'] },
        // keeptargetfn of a target without combat: false.
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'doer'] },
      ],
    }),
    // A sleeping spider by cave day: OnIsCaveDay returns it home (no homeseeker); ShouldSleep runs BasicWakeCheck.
    master('master-caveday', 43, {
      state: { iscaveday: true, isspring: false },
      asleep: true,
      queries: {
        health: { IsDead: false },
        combat: { HasTarget: false },
        burnable: { IsBurning: false },
        freezable: { IsFrozen: false },
        sleeper: { IsAsleep: true },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        // OnDropped: ShouldWake is false and ShouldSleep true, so the spider sleeps.
        { event: ['ondropped', {}] },
        // OnRefuseItem wakes the sleeper.
        { field: ['trader', 'onrefuse', 'self', 'item:twigs:'] },
        // A spiderwhisperer observer feels no aura.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:spiderwhisperer'] },
      ],
    }),
    // ShouldAcceptItem's refusals: a dead spider; a held spider offered food it cannot eat.
    master('master-dead', 44, {
      queries: { health: { IsDead: true }, follower: { GetLeader: 'nil' } },
      steps: [{ run: ['trader', 'SetAcceptTest', 'self', 'item:monstermeat:MEAT', 'tagged:player'] }],
    }),
    master('master-held', 45, {
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: true },
        eater: { CanEat: false },
        follower: { GetLeader: 'nil' },
      },
      steps: [{ run: ['trader', 'SetAcceptTest', 'self', 'item:twigs:', 'tagged:player'] }],
    }),
    // A hat: ShouldAcceptItem takes a head equippable from anyone, and onaccept equips it and shows the hat layer.
    master('master-hat', 46, {
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: false },
        eater: { CanEat: false },
        inventory: { GetEquippedItem: 'nil' },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        { run: ['trader', 'SetAcceptTest', 'self', 'equip:beefalohat:head', 'tagged:player'] },
        { field: ['trader', 'onaccept', 'self', 'tagged:player', 'equip:beefalohat:head'] },
      ],
    }),
    // Animation completion follows the spider bank's frame counts (walk_pre 6, walk_loop 17, walk_pst 7, taunt 31, atk
    // 43, hit 16, eat 12, eat_loop 12, death 27, sleep_pre 34, sleep_loop 57, sleep_pst 25, shock_pst 9). An animover
    // pushed at tick T reaches the graph at T + 1, as SGManager queues events.
    //
    // No target, no home, unlit: idle (math.random() .5 sets no timeout) plays idle looping; Wander's GoToPoint walks:
    // premoving (WalkForward, walk_pre, the walk sound at frame 3), its animover moving (RunForward, walk_loop pushed, the
    // walk sound at frames 0, 3, 7 and 12) and moving again.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 83 },
        { animationDone: 'animover' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 14 },
      ],
    }),
    // math.random() .2, the graph alone (Wander would walk first): idle's 30% chance sets the 2 * random + 2 = 2.4 s
    // timeout, which taunts (the scream), and the taunt's animover idles.
    replay('replay-taunt', 61, {
      random: 0.2,
      stategraphOnly: true,
      steps: [{ advance: 103 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // A character half a unit away: the retarget task (period 1, first at 1 * math.random() = .5 s) finds it with
    // NormalRetarget inside SPIDER_TARGET_DIST (no investigate location); ChaseAndAttack's TryAttack (combat.lua's default
    // range 3) pushes doattack, and attack plays atk with the attack sounds at frame 10 and DoAttack at 25; its animover
    // idles.
    replay('replay-attack', 63, {
      entities: [{ ...player, position: [0.5, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 44 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // A character 3.5 units away, inside SPIDER_TARGET_DIST but outside the attack range: ChaseAndAttack runs to it
    // (GoToPoint with run), and locomote enters premoving.
    replay('replay-chase', 64, {
      entities: [{ ...player, position: [3.5, 0, 0] }],
      steps: [{ advance: 62 }, { animationDone: 'animover' }, { advance: 40 }],
    }),
    // The chase of replay-chase, held: actor positions stay fixed, so ChaseAndAttack gives up
    // SpringCombatMod(SPIDER_AGGRESSIVE_MAX_CHASE_TIME) = 8 s after it started running and drops the target; the
    // retarget task then finds it again.
    replay('replay-giveup', 79, {
      entities: [{ ...player, position: [3.5, 0, 0] }],
      steps: [{ advance: 62 }, { animationDone: 'animover' }, { advance: 300 }],
    }),
    // attacked: OnAttacked targets the attacker and shares the target with spiders within 30 (none); a plain spider goes
    // to hit_stunlock (the hit_response sound), whose animover idles.
    replay('replay-attacked', 65, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // An electric attack: attacked goes to electrocute (TryElectrocuteOnAttacked) instead of hit_stunlock.
    replay('replay-electric-attack', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 1, stimuli: 'electric' }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // death: the die sound and clip, the colliders go and the loot drops; its animover with AnimDone enters the corpse
    // state of AddCorpseStates. The replay stops on that tick: corpse's frame 1 TryReplaceWithCorpsePrefab
    // (componentutil.lua TryEntityToCorpse) reads TheWorld.components and the lunar mutation luck roll.
    replay('replay-death', 67, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // gotosleep: sleep (sleep_pre, fallAsleep at frame 0), its animover sleeping (sleep_loop, the sleeping sound at
    // frame 35); onwakeup wakes (sleep_pst, wakeUp at frame 0), and its animover idles.
    replay('replay-sleep', 68, {
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 34 },
        { animationDone: 'animover' },
        { advance: 57 },
        { animationDone: 'animover' },
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // freezable: freeze (frozen looping), onthaw (frozen_loop_pst), unfreeze into hit, whose animover idles.
    replay('replay-freeze', 69, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // electrocute: shock_loop; the timeout plays shock_pst, whose animover idles.
    replay('replay-electrocute', 70, {
      stategraphOnly: true,
      steps: [{ event: 'electrocute', data: {} }, { advance: 34 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // trapped (a trap's catch): cower, cower_loop looping, a one second timeout back to idle.
    replay('replay-trapped', 71, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'trapped' }, { advance: 31 }],
    }),
    // eat entered forced (OnGetItemFromPlayer's GoToState("eat", true)): eat and the eating sound; its animover has no
    // buffered action but is forced into eat_loop, whose 1 + random s timeout kills the sound and idles from eat_pst.
    replay('replay-eat', 72, {
      stategraphOnly: true,
      steps: [
        { goToState: 'eat', data: true },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 48 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // By cave day with a den home: the IsDay WhileNode's GoHomeAction pushes GOHOME, whose action handler enters eat; the
    // animover performs it (the den's childspawner takes the spider in) and loops eat_loop. The replay ends there: the
    // den's GoHome removes the child.
    replay('replay-gohome', 73, {
      state: { iscaveday: true },
      actions: ['GOHOME'],
      home: 'den',
      entities: [{ id: 'den', position: [2, 0, 0], tags: ['spiderden'], childspawner: { inside: 0 } }],
      steps: [{ advance: 2 }, { animationDone: 'animover' }, { advance: 1 }],
    }),
    // An investigate location (spiderden.lua SpawnInvestigators): InvestigateAction pushes INVESTIGATE to it, the
    // investigate state taunts, and its animover performs the action (actions.lua clears the location) and idles.
    replay('replay-investigate', 74, {
      actions: ['INVESTIGATE'],
      locations: { investigate: [1, 0, 0] },
      steps: [{ advance: 31 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // A leader ten units away, beyond SPIDER_AGGRESSIVE_MAX_FOLLOW: AggressiveFollow finds no food (EatFoodAction) and
    // Follow goes to the leader (premoving); idle in light does not cower for a led spider.
    replay('replay-follow', 75, {
      leader: 'webber',
      lightLevel: 2,
      entities: [{ id: 'webber', position: [10, 0, 0], tags: ['player', 'spiderwhisperer'] }],
      steps: [{ advance: 6 }, { animationDone: 'animover' }, { advance: 4 }],
    }),
    // The same leader three units away, inside the follow distances: Follow fails and HasLeader's FaceEntity faces it.
    replay('replay-follow-near', 78, {
      leader: 'webber',
      entities: [{ id: 'webber', position: [3, 0, 0], tags: ['player', 'spiderwhisperer'] }],
      steps: [{ advance: 4 }],
    }),
    // Monster meat a unit away (edible MEAT, on the ground for longer than SPIDER_EAT_DELAY): AggressiveFollow's
    // EatFoodAction pushes EAT, whose handler (no spidermutator) enters eat; the animover performs it and loops
    // eat_loop.
    replay('replay-eat-food', 80, {
      actions: ['EAT'],
      entities: [
        { id: 'meat', food: true, prefab: 'monstermeat', tags: ['edible_MEAT'], position: [1, 0, 0], timeAlive: 2 },
      ],
      steps: [{ advance: 12 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // A player two units away trying to trade (trader:IsTryingToTradeWithMe): GetTraderFn's FaceEntity faces it.
    replay('replay-trade', 76, {
      players: [{ position: [2, 0, 0] }],
      trader: true,
      steps: [{ advance: 4 }],
    }),
    // A ghost haunt sets hauntable.panic: PanicTrigger runs Panic, which walks in a random direction.
    replay('replay-haunt-panic', 77, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [{ advance: 30 }],
    }),
    // Light above 1 at the spider (no leader, not bedazzled): idle cowers (cower, cower_loop looping).
    replay('replay-cower', 62, { lightLevel: 2, steps: [{ advance: 3 }] }),
    // mutate with the mutation_target spidermutator:Mutate writes (mutator_water, as the EAT handler's Mutate(inst, true)
    // or the mutate event leaves it): mutate_pre and the eat sound, which frame 15 kills for webber2/common/mutate; the
    // animover spawns spider_mutate_fx and .25 s later the task drops the inventory, spawns spider_water at the spider,
    // sends it to mutate_pst and removes the spider (no leader, giver or combat target).
    replay('replay-mutate', 81, {
      stategraphOnly: true,
      spawn: ['spider_mutate_fx', 'spider_water'],
      creatureStubs: ['spider_water'],
      steps: [
        { instanceField: ['mutation_target', 'spider_water'] },
        { event: 'mutate' },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 10 },
      ],
    }),
  ],
  typeImports: [[instance, '../spider'], ...spiderTypeImports],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const initialPlay = args(client, 'AnimState', 'PlayAnimation');
  const files = animAssets(client).map(archiveName);
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const state = name => graph.states.find(candidate => candidate.name === name);
  const frames = name => state(name).timeline.map(event => event.frame);
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const timeout = (name, stateName) => replayOps(replay(name), 'sg', 'setTimeout', stateName)[0]?.args[0];
  const commits = name =>
    replayOps(replay(name), 'inst', 'actionCommit').map(op => `${op.name} ${op.args[0]?.kind ?? op.args[0]}`);
  const combatCalls = (name, method) => replayOps(replay(name), 'components.combat', 'call', method);
  const visits = (name, node) =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'visit' && op.name === node)
      .map(op => op.args[0]);
  const shared = ops(master, 'components.combat', 'ShareTarget')[0]?.args;
  const clips = new Map([
    ...bankClips(`anim/${archives[0]}.zip`, bank),
    ...archives.slice(1).flatMap(archive => [...bankClips(`anim/${archive}.zip`, bank)]),
  ]);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const sleepTest = name => returned(recordings[name], 'components.sleeper', 'SetSleepTest')[0];
  const wakeTest = name => returned(recordings[name], 'components.sleeper', 'SetWakeTest')[0];
  const acceptTest = name => returned(recordings[name], 'components.trader', 'SetAcceptTest')[0];
  const aura = name => returned(recordings[name], 'components.sanityaura', 'aurafn')[0];
  const goTo = name => ops(recordings[name], 'sg', 'GoToState').map(op => op.args[0]);
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'spider bank in ds_spider_basic and its hop and parasite archives, spider_build, idle once, four-faced': [
      JSON.stringify(files) ===
        JSON.stringify([
          'ds_spider_basic.zip',
          'spider_build.zip',
          'ds_spider_boat_jump.zip',
          'ds_spider_parasite_death.zip',
        ]),
      bank === 'spider' && build === 'spider_build',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
    ],
    'SGspider from init and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      graph.initialState === 'init',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    // The other spiders' clips (warrior_atk, spit, heal, the hider's shield, the moon spider's spike attack) and
    // spidercorpse's (corpses_defs.lua: corpse_hit and the pre-rift mutation clips of its override build) are not in
    // the spider bank; every clip the spider's own states play is.
    "only other prefabs' clips are missing from the bank": [
      JSON.stringify(Object.keys(catalog.clipsNotInBank)) ===
        JSON.stringify([
          'corpse_hit',
          'heal',
          'hide',
          'hide_loop',
          'hit_shield',
          'mutated_spider_reviving',
          'mutated_spider_spawn',
          'spit',
          'unhide',
          'warrior_atk',
        ]),
    ],
    'SPIDER_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.SPIDER_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.SPIDER_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.SPIDER_ATTACK_PERIOD,
      retargetPeriod === 1 && retarget.name === 'NormalRetarget',
      written(master, 'components.locomotor', 'walkspeed') === values.SPIDER_WALK_SPEED,
      written(master, 'components.locomotor', 'runspeed') === values.SPIDER_RUN_SPEED,
      written(master, 'components.sanityaura', 'aura') === -values.SANITYAURA_SMALL,
    ],
    'OnAttacked shares with spiders under the same leader within 30, at most 10': [
      shared?.[1] === 30 && shared?.[3] === 10,
    ],
    // Cave night: ShouldSleep false without BasicWakeCheck, ShouldWake true; cave day, no target or leader: the
    // reverse, and OnIsCaveDay of a sleeping spider runs DoReturn.
    'sleep and wake tests follow iscaveday': [
      sleepTest('master') === false,
      wakeTest('master') === true,
      sleepTest('master-caveday') === true,
      wakeTest('master-caveday') === false,
      ops(master, 'components.sleeper', 'WakeUp').length >= 1,
    ],
    'ShouldAcceptItem: spiderwhisperer food, any head equippable, not dead, not held food it cannot eat': [
      acceptTest('master') === true,
      acceptTest('master-dead') === false,
      acceptTest('master-held') === false,
      acceptTest('master-hat') === true,
    ],
    'trader callbacks': [
      goTo('master').includes('taunt'),
      goTo('master').includes('eat'),
      ops(recordings['master-caveday'], 'components.sleeper', 'WakeUp').length >= 1,
      ops(recordings['master-hat'], 'components.inventory', 'Equip').length === 1,
      ops(recordings['master-hat'], 'AnimState', 'Show')[0]?.args[0] === 'hat',
    ],
    'OnDropped sleeps by cave day': [goTo('master-caveday').includes('sleep')],
    'happy face from the build': [
      ops(master, 'AnimState', 'OverrideSymbol')[0]?.args.join() === 'face,spider_build,happy_face',
    ],
    'sanity aura: none for a spiderwhisperer': [
      aura('master') === -values.SANITYAURA_SMALL,
      aura('master-caveday') === 0,
    ],
    'wander walks': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      plays(replay('wander')).join() === 'Play idle loop,Play walk_pre,Push walk_loop,Push walk_loop',
    ],
    'idle taunts on its 2 * random + 2 timeout': [
      timeout('taunt', 'idle') === 2.4,
      entered(replay('taunt')).join() === 'idle,taunt,idle',
    ],
    'mutate spawns the mutation target after its animover': [
      entered(replay('mutate')).join() === 'idle,mutate',
      plays(replay('mutate')).includes('Play mutate_pre'),
      sounds(replay('mutate')).join() === 'dontstarve/creatures/spider/eat,webber2/common/mutate',
      replay('mutate')
        .replay.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
        .map(op => op.args[0])
        .join() === 'spider_mutate_fx,spider_water',
    ],
    'idle cowers in light': [plays(replay('cower')).slice(0, 2).join() === 'Play cower,Push cower_loop loop'],
    'attack: battle cry taunt, then atk with DoAttack at frame 25': [
      entered(replay('attack')).join() === 'idle,taunt,idle,attack,idle',
      combatCalls('attack', 'DoAttack').length === 1,
      sounds(replay('attack')).join() ===
        'dontstarve/creatures/spider/scream,dontstarve/creatures/spider/Attack,dontstarve/creatures/spider/attack_grunt',
    ],
    'chase walks after the battle cry': [entered(replay('chase')).slice(0, 4).join() === 'idle,taunt,idle,premoving'],
    'give up after SPIDER_AGGRESSIVE_MAX_CHASE_TIME and retarget': [
      combatCalls('giveup', 'DropTarget').length === 1,
      combatCalls('giveup', 'SetTarget').length === 2,
    ],
    'attacked stunlocks': [entered(replay('attacked')).join() === 'idle,hit_stunlock,idle'],
    'electric attack electrocutes': [
      entered(replay('electric-attack')).includes('electrocute'),
      !entered(replay('electric-attack')).includes('hit_stunlock'),
    ],
    'death enters corpse': [entered(replay('death')).join() === 'idle,death,corpse'],
    'sleep and wake': [entered(replay('sleep')).join() === 'idle,sleep,sleeping,sleeping,wake,idle'],
    'freeze, thaw, hit': [entered(replay('freeze')).join() === 'idle,frozen,thaw,hit,idle'],
    electrocute: [entered(replay('electrocute')).join() === 'idle,electrocute,electrocute_pst,idle'],
    'trapped cowers for one second': [
      entered(replay('trapped')).join() === 'idle,trapped,idle',
      timeout('trapped', 'trapped') === 1,
    ],
    'forced eat loops and idles from eat_pst': [
      entered(replay('eat')).join() === 'idle,eat,eat_loop,idle',
      timeout('eat', 'eat_loop') === 1.5,
      plays(replay('eat')).slice(-2).join() === 'Play eat_pst,Push idle loop',
    ],
    'brain eats food': [
      commits('eat-food').join() === 'ACTIONS.EAT meat',
      entered(replay('eat-food')).join() === 'idle,eat,eat_loop',
    ],
    'go home into the den by cave day': [
      commits('gohome').join() === 'ACTIONS.GOHOME den',
      entered(replay('gohome')).join() === 'idle,eat,eat_loop',
    ],
    'investigate taunts and performs': [
      commits('investigate').join() === 'ACTIONS.INVESTIGATE nil',
      entered(replay('investigate')).join() === 'idle,investigate,idle',
    ],
    'follow a far leader, face a near one': [
      visits('follow', 'Follow')[0]?.after === 'RUNNING',
      entered(replay('follow')).slice(0, 3).join() === 'idle,premoving,moving',
      plays(replay('follow'))[0] === 'Play idle loop',
      visits('follow-near', 'Follow')[0]?.after === 'FAILED',
    ],
    'face a trading player': [visits('trade', 'FaceEntity').some(visit => visit.after === 'RUNNING')],
    'haunt panic runs': [entered(replay('haunt-panic')).includes('premoving')],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider configuration: ${failed.join('; ')}`);
  }
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [, burnOffset, burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [diet, preferredDiet] = args(master, 'components.eater', 'SetDiet');
  return {
    prefab: snapshot.prefab,
    // spider.lua assets: the spider bank's archives and the spider_build build.
    animationArchives: archives.map(archive => `${archive}.zip`),
    buildArchive: `${build}.zip`,
    bank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    locomotor: {
      walkspeed: values.SPIDER_WALK_SPEED,
      runspeed: values.SPIDER_RUN_SPEED,
      slowMultiplier: args(master, 'components.locomotor', 'SetSlowMultiplier')[0],
      triggersCreep: args(master, 'components.locomotor', 'SetTriggersCreep')[0],
      pathcaps: written(master, 'components.locomotor', 'pathcaps'),
      allowPlatformHopping: args(master, 'components.locomotor', 'SetAllowPlatformHopping')[0],
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_HEALTH,
    combat: {
      damage: values.SPIDER_DAMAGE,
      attackPeriod: values.SPIDER_ATTACK_PERIOD,
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      // combat.lua:29's default; spider.lua never calls SetRange.
      attackRange: 3,
      retarget: {
        period: retargetPeriod,
        dist: values.SPIDER_TARGET_DIST,
        investigateDist: values.SPIDER_INVESTIGATETARGET_DIST,
        mustTags: ['_combat', 'character'],
        cantTags: ['spiderwhisperer', 'spiderdisguise', 'INLIMBO'],
      },
      shareTarget: { range: shared[1], max: shared[3] },
      summonWarriorsRadius: values.SPIDER_SUMMON_WARRIORS_RADIUS,
    },
    loot: {
      random: ops(master, 'components.lootdropper', 'AddRandomLoot').map(op => op.args),
      hauntedRandom: ops(master, 'components.lootdropper', 'AddRandomHauntedLoot').map(op => op.args),
      count: written(master, 'components.lootdropper', 'numrandomloot'),
    },
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      fxSymbol: burnSymbol,
      fxOffset: burnOffset,
      flammability: values.SPIDER_FLAMMABILITY,
      propagator: propagator(
        snapshot.recordings.filter(recording => recording.scenario.master && !recording.replay),
        'small',
      ),
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol,
      shatterOffset,
    },
    sleeper: {
      watchlight: written(master, 'components.sleeper', 'watchlight'),
      resistance: args(master, 'components.sleeper', 'SetResistance')[0],
    },
    eater: { diet, preferredDiet, canEatHorrible: true, strongStomach: true, canEatRawMeat: true },
    trader: {
      deleteItemOnAccept: written(master, 'components.trader', 'deleteitemonaccept'),
      followerCount: values.SPIDER_FOLLOWER_COUNT,
    },
    inventoryitem: {
      nobounce: written(master, 'components.inventoryitem', 'nobounce'),
      // The constructor's write; the leash and sleep events change it later.
      canbepickedup: ops(master, 'components.inventoryitem', 'canbepickedup', { kind: 'write' })[0].args[0],
      canbepickedupalive: written(master, 'components.inventoryitem', 'canbepickedupalive'),
      sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    },
    sanityAura: -values.SANITYAURA_SMALL,
    acidinfusible: {
      fxLevel: args(master, 'components.acidinfusible', 'SetFXLevel')[0],
      multipliers: args(master, 'components.acidinfusible', 'SetMultipliers')[0],
    },
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    hauntable: {
      cooldown: written(master, 'components.hauntable', 'cooldown'),
      panicTime: values.HAUNT_PANIC_TIME_SMALL,
      hauntValue: values.HAUNT_SMALL,
      chance: values.HAUNT_CHANCE_ALWAYS,
    },
    halloweenMoonMutation: args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated')[0],
    lunarMutationChance: written(master, 'inst', 'lunar_mutation_chance'),
    spawnLunarMutatedTuning: written(master, 'inst', 'spawn_lunar_mutated_tuning'),
    scrapbookDeps: written(client, 'inst', 'scrapbook_deps'),
    // SoundPath: dontstarve/creatures/spider/<event> for the plain spider.
    soundPath: 'dontstarve/creatures/spider/',
    incinerateSound: written(master, 'inst', 'incineratesound'),
    brainConstants: snapshot.declarations.brainConstants['brains/spiderbrain.lua'],
    // The recorded TUNING create_common and spiderbrain.lua read.
    tuning: Object.fromEntries(tuning.map(key => [key, values[key]])),
    // SGspider: idle sets a 2 * random + 2 s timeout when math.random() < .3; eat_loop 1 + random; trapped 1.
    timeouts: { idle: { chance: 0.3, base: 2, random: 2 }, eatLoop: { base: 1, random: 1 }, trapped: 1 },
    // idle cowers when the light is greater than 1 (IsLightGreaterThan(1.0)), unless bedazzled or led.
    cowerLight: 1,
    timelineFrames: {
      premoving: frames('premoving'),
      moving: frames('moving'),
      attack: frames('attack'),
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: { ...spiderContracts(instance), create_spider: { parameters: [], returnType: instance } },
  });
}

export default { prefab: 'spider', profile, config, signatures };
