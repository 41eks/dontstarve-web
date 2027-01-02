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
  spiderClips,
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
  prefabFiles: ['prefabs/spider.lua', 'prefabs/meats.lua', 'prefabs/silk.lua', 'prefabs/spidergland.lua'],
  animations: {
    spider_water: ['spider_water.zip'],
    spider_water_water: ['spider_water_water.zip'],
    monstermeat: ['meat_monster.zip'],
    silk: ['silk.zip'],
    spider_gland: ['spider_gland.zip'],
  },
};
const instance = 'SpiderInstance';
/** spider.lua water_assets: the spider_water bank and build on land, spider_water_water in the ocean. */
const archives = ['spider_water', 'spider_water_water'];
const bank = 'spider_water';
const oceanBank = 'spider_water_water';
/** The dash's wake: a client entity of spider.lua's own pool, on the boat_water_fx bank. */
const wakeArchive = 'boat_water_fx2';
const methods = {
  ...componentMethods,
  amphibiouscreature: ['SetBanks', 'SetEnterWaterFn', 'SetExitWaterFn'],
  // SGspider_water do_mutate.
  inventory: [...componentMethods.inventory, 'DropEverything'],
  // embarker.lua Cancel (from source) and the hop_antic / hop_pst stops.
  locomotor: [...componentMethods.locomotor, 'FinishHopping', 'StopMoving'],
};
const { master, replay } = spiderScenarios('spider_water', ['spider_water'], bank, methods);
/**
 * amphibiouscreature.lua and embarker.lua run from source in the replays: the ocean switch and the hop states. The
 * amphibiouscreature constructor calls componentutil.lua IsEntityDead, which reads UI labels.
 */
const amphibious = {
  sourceComponents: ['amphibiouscreature', 'embarker'],
  // amphibiouscreature.lua only updates in a world with an ocean.
  hasOcean: true,
  uiStrings: true,
  entityIds: true,
};

const tuning = [
  ...commonTuning,
  'SPIDER_WATER_HEALTH',
  'SPIDER_WATER_DAMAGE',
  'SPIDER_WATER_ATTACK_PERIOD',
  'SPIDER_WATER_HIT_RANGE',
  'SPIDER_WATER_WALKSPEED',
  'SPIDER_WATER_RUNSPEED',
  'SPIDER_WATER_OCEANFLOATSPEED',
  'SPIDER_WATER_OCEANDASHSPEED',
  'SPIDER_WATER_EATCD',
  'SPIDER_WATER_FISH_TARGET_DIST',
  'SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE',
  'SPIDER_EAT_DELAY',
  'SANITYAURA_MED',
];

/**
 * prefabs/spider.lua: create_water → create_common("spider_water", "spider_water", "spider_water", nil,
 * SPIDER_WATER_EXTRADATA): SGspider_water, brains/spider_waterbrain, ocean path caps and WaterSpider_SetHappyFace;
 * then amphibiouscreature (the spider_water_water bank and build in the ocean), a timer, the water spider's stats,
 * WaterRetarget every two seconds, the medium aura and the mutator_water recipe. create_common and its shared
 * callbacks are the spider profile's (spider-config.mjs).
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: [
    ...standardScenes('spider_water', {
      chains: ['combat', 'freeze', 'hiredCombat', 'setOnFire', 'sinking'],
      // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
      gift: 'monstermeat',
      leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
      nearAt: [-16, 0, 0],
      // Three bites of 20, up to 7 s apart.
      fight: 720,
      ...sceneFiles,
      // Its brain uses behaviours that other brains load.
      extraModules: ['behaviours/faceentity', 'behaviours/follow'],
    }),
    ...spiderScenes('spider_water', sceneFiles),
  ],
  requires: [...spiderRequires, 'componentutil'],
  brainConstants: {
    'brains/spider_waterbrain.lua': [
      'TRADE_DIST',
      'SEE_FOOD_DIST',
      'SEE_FISH_DISTANCE',
      'MAX_CHASE_TIME',
      'DEF_MIN_FOLLOW_DIST',
      'DEF_TARGET_FOLLOW_DIST',
      'DEF_MAX_FOLLOW_DIST',
      'AGG_MIN_FOLLOW_DIST',
      'AGG_TARGET_FOLLOW_DIST',
      'AGG_MAX_FOLLOW_DIST',
      'MAX_WANDER_DIST',
    ],
  },
  scenarios: [
    { name: 'client', prefab: 'spider_water', master: false, seed: 42, componentMethods: methods, uiStrings: true },
    master('master', 42, {
      uiStrings: true,
      tuning,
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: false },
        sleeper: { IsAsleep: false },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        // OnEnterWater: hop distance 4, the spider_water_water build; OnExitWater restores both.
        { run: ['amphibiouscreature', 'SetEnterWaterFn', 'self'] },
        { run: ['amphibiouscreature', 'SetExitWaterFn', 'self'] },
        // WaterSetHappyFace through SetHappyFace: the happy eyes and fangs, then cleared.
        { call: ['SetHappyFace', true] },
        { call: ['SetHappyFace', false] },
        // CalcSanityAura: -SANITYAURA_MED for a player, none for a spiderwhisperer.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:player'] },
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:spiderwhisperer'] },
      ],
    }),
    // On land, no target and no home: idle, then Wander walks (premoving, moving) with the spider_water walk sounds.
    replay('replay-wander', 60, {
      ...amphibious,
      declarations: true,
      steps: [
        { advance: 83 },
        { animationDone: 'animover' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 14 },
      ],
    }),
    // In the ocean: amphibiouscreature:OnUpdate finds no passable ground and enters the ocean (the spider_water_water
    // bank, swimming, OnEnterWater's build and hop distance). Wander's locomote enters premoving (Physics:Stop, no walk
    // sound in water); moving floats (SPIDER_WATER_OCEANFLOATSPEED, RunForward, walk_water), plays walk_water at frame 7
    // and dashes at 16 (SPIDER_WATER_OCEANDASHSPEED, a boat_water_fx wake from PushWaterFx behind it), the motor easing back toward the
    // float speed (onupdate, easing.inQuad over 30 frames); walk_loop's animover re-enters moving, and moving.onexit in
    // the water restores SPIDER_WATER_RUNSPEED.
    replay('replay-swim', 61, {
      ...amphibious,
      motorVel: true,
      spawnAnimState: true,
      steps: [
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { advance: 83 },
        { animationDone: 'animover' },
        { advance: 46 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A character one unit away: the retarget task (period 2, first at 2 * math.random() = 1 s) finds it with
    // WaterRetarget inside SPIDER_TARGET_DIST; ChaseAndAttack's TryAttack (hit range 2) pushes doattack, and attack plays
    // atk with the Attack and attack_grunt sounds at frame 10 and DoAttack at 16; its animover idles.
    replay('replay-attack', 62, {
      ...amphibious,
      entities: [{ ...player, position: [1, 0, 0] }],
      steps: [
        { advance: 70 },
        { animationDone: 'animover' },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // attacked while idle: hit (the water spider can still attack), whose animover idles.
    replay('replay-attacked', 63, {
      ...amphibious,
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 15 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // An electric attack: attacked goes to electrocute (TryElectrocuteOnAttacked) instead of hit.
    replay('replay-electric-attack', 75, {
      ...amphibious,
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0], electricattacks: true }],
      steps: [
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 1, stimuli: 'electric' }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // math.random() .2, the graph alone: idle's 30% chance sets the 2 * random + 2 = 2.4 s timeout, which taunts (the
    // scream), and the taunt's animover idles.
    replay('replay-taunt', 64, {
      ...amphibious,
      random: 0.2,
      stategraphOnly: true,
      steps: [{ advance: 100 }, { animationDone: 'animover' }, { advance: 3 }],
    }),
    // Monster meat a unit away: EatFishAction finds no fish, EatFoodAction pushes EAT (no eat_cooldown timer), whose
    // handler enters eat (the eating sound at frame 6); the animover performs it, starts eat_cooldown
    // (SPIDER_WATER_EATCD) and loops eat_loop, whose 1 + random s timeout idles from eat_pst and kills the sound.
    replay('replay-eat-food', 65, {
      ...amphibious,
      actions: ['EAT'],
      entities: [
        { id: 'meat', food: true, prefab: 'monstermeat', tags: ['edible_MEAT'], position: [1, 0, 0], timeAlive: 2 },
      ],
      steps: [
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 50 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // eat entered forced in the ocean: frame 6 also spawns ocean_splash_small1 at the spider. SGspider_water keeps
    // statemem.forced but never reads it (unlike SGspider), so with no buffered action the animover idles.
    replay('replay-eat-in-water', 66, {
      ...amphibious,
      stategraphOnly: true,
      spawn: ['ocean_splash_small1'],
      steps: [
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { goToState: 'eat', data: true },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // In the ocean with an ocean fish four units away (no rod on it): EatFishAction finds it (SEE_FISH_DISTANCE,
    // IsOceanAtPoint), keeps it as _fishtarget and pushes EAT with fish_target_valid_on_action; eat splashes
    // (ocean_splash_small1) and plays the eating sound at frame 6. The animover finds oceanfishable with no rod: the fish
    // is removed instead of eaten, the action cleared, eat_cooldown started and eat_loop entered.
    replay('replay-eat-fish', 74, {
      ...amphibious,
      actions: ['EAT'],
      spawn: ['ocean_splash_small1'],
      entities: [{ id: 'fish', tags: ['oceanfish'], position: [4, 0, 0], oceanfishable: true }],
      steps: [
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // An investigate location: InvestigateAction pushes INVESTIGATE, whose handler enters investigate (taunt, the
    // scream); the animover performs it and idles.
    replay('replay-investigate', 67, {
      ...amphibious,
      actions: ['INVESTIGATE'],
      locations: { investigate: [1, 0, 0] },
      steps: [{ advance: 28 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // trapped: cower, cower_loop looping, a one second timeout back to idle.
    replay('replay-trapped', 68, {
      ...amphibious,
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'trapped' }, { advance: 31 }],
    }),
    // death: the die sound, death then death_idle pushed looping, the colliders go and the loot drops. The death clip's
    // animover leaves death_idle queued, so AnimDone is false and OnCorpseDeathAnimOver does not enter corpse.
    replay('replay-death', 69, {
      ...amphibious,
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 19 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // gotosleep and onwakeup: AddSleepExStates with the spider_water fallAsleep (frame 0), sleeping (35) and wakeUp (0).
    replay('replay-sleep', 70, {
      ...amphibious,
      stategraphOnly: true,
      steps: [
        { event: 'gotosleep' },
        { advance: 22 },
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
    // mutate with the mutation_target spidermutator:Mutate writes (mutator_warrior): mutate_pre and the mutate sound;
    // the animover spawns spider_mutate_fx and do_mutate .25 s later drops the inventory, spawns spider_warrior at the
    // spider, sends it to mutate_pst and removes the water spider.
    replay('replay-mutate', 71, {
      ...amphibious,
      stategraphOnly: true,
      spawn: ['spider_mutate_fx', 'spider_warrior'],
      creatureStubs: ['spider_warrior'],
      steps: [
        { instanceField: ['mutation_target', 'spider_warrior'] },
        { event: 'mutate' },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 10 },
      ],
    }),
    // mutate_pst, where do_mutate sends the new spider (a water spider a mutator_water made): mutate_pst plays, and its
    // animqueueover idles.
    replay('replay-mutate-pst', 76, {
      ...amphibious,
      stategraphOnly: true,
      steps: [{ goToState: 'mutate_pst' }, { advance: 26 }, { animationDone: 'animqueueover' }, { advance: 2 }],
    }),
    // dropper_enter (as from a dropperweb): enter and the descend sound; its animqueueover idles.
    replay('replay-dropper-enter', 77, {
      ...amphibious,
      stategraphOnly: true,
      steps: [{ goToState: 'dropper_enter' }, { advance: 79 }, { animationDone: 'animqueueover' }, { advance: 2 }],
    }),
    // AddAmphibiousCreatureHopStates from the ocean (OnHop's hop_pre with no destination): hop_pre plays jump, runs
    // forward and spawns splash_green at frame 0 while swimming. With no destination and no forward intent, its first
    // update cancels the embark (embarker:Cancel, locomotor:FinishHopping) and lands on the ground: hop_pst leaves the
    // ocean (the spider_water bank and build), plays jump_pst, stops moving at frame 6 and idles on its animover.
    replay('replay-hop', 72, {
      ...amphibious,
      stategraphOnly: true,
      spawn: ['splash_green'],
      steps: [
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { advance: 2 },
        { goToState: 'hop_pre' },
        { ocean: false },
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_water: WaterSpider_SetHappyFace.
    replay('replay-leash', 73, {
      ...amphibious,
      stategraphOnly: true,
      leader: 'webber',
      entities: [
        {
          id: 'webber',
          position: [3, 0, 0],
          tags: ['player', 'spiderwhisperer'],
          builder: { knows: false, canLearn: true },
        },
      ],
      steps: [{ advance: 1 }, { event: 'startleashing', data: {} }, { advance: 1 }],
    }),
  ],
  typeImports: [[instance, '../spider'], ...spiderTypeImports],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const [animBank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const files = animAssets(client).map(archiveName);
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const state = name => graph.states.find(candidate => candidate.name === name);
  const frames = name => state(name).timeline.map(event => event.frame);
  const last = (target, name) => ops(master, target, name).at(-1)?.args;
  const lastWrite = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1)?.args[0];
  const [retargetPeriod, retarget] = last('components.combat', 'SetRetargetFunction');
  const [landBank, waterBank] = last('components.amphibiouscreature', 'SetBanks');
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const land = spiderClips(['spider_water'], bank);
  const ocean = bankClips(`anim/${oceanBank}.zip`, oceanBank);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: land, facings: facings(client) });
  const path = 'waterlogged1/creatures/spider_water/';
  const all = name => replay(name).replay.operations;
  const own = (name, target, method, kind = 'call') => replayOps(replay(name), target, kind, method);
  const spawned = name =>
    all(name)
      .filter(op => op.name === 'SpawnPrefab')
      .map(op => op.args[0]);
  const written = (name, target, field) =>
    all(name)
      .filter(op => op.entity === 1 && op.kind === 'write' && op.target === target && op.name === field)
      .map(op => op.args[0]);
  const overrides = recording => ops(recording, 'AnimState', 'OverrideSymbol').map(op => op.args.join());
  // The clips SGspider_water plays on land that the ocean bank lacks: the corpse hit, the knockback and the lunar mutation.
  const landOnly = Object.keys(catalog.clips).filter(clip => !ocean.has(clip));
  const checks = {
    'spider_water bank and build, four-faced, two archives and the wake': [
      JSON.stringify(files) === JSON.stringify([...archives, wakeArchive].map(archive => `${archive}.zip`)),
      animBank === bank && build === bank,
      facings(client) === 4,
      tags(client).includes('spider_water'),
    ],
    'SPIDER_WATER_EXTRADATA: SGspider_water, spider_waterbrain, ocean path caps': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider_water',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spider_waterbrain.lua',
      JSON.stringify(lastWrite('components.locomotor', 'pathcaps')) === '{"allowocean":true,"ignorecreep":true}',
    ],
    'SPIDER_WATER_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_WATER_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_WATER_DAMAGE,
      last('components.combat', 'SetAttackPeriod')[0] >= values.SPIDER_WATER_ATTACK_PERIOD &&
        last('components.combat', 'SetAttackPeriod')[0] <= values.SPIDER_WATER_ATTACK_PERIOD + 2,
      last('components.combat', 'SetRange')[0] === values.SPIDER_WATER_HIT_RANGE,
      retargetPeriod === 2 && retarget.name === 'WaterRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_WATER_WALKSPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_WATER_RUNSPEED,
      lastWrite('components.embarker', 'embark_speed') === values.SPIDER_WATER_RUNSPEED,
      last('components.inventoryitem', 'SetSinks')[0] === false,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_MED,
      lastWrite('inst', 'recipe') === 'mutator_water',
      lastWrite('inst', 'lunar_mutation_chance') === values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
      firstArgs(ops(master, 'inst', 'AddComponent')).includes('timer'),
    ],
    'amphibiouscreature: spider_water on land, spider_water_water in the ocean; the water callbacks': [
      landBank === bank && waterBank === oceanBank,
      lastWrite('components.locomotor', 'hop_distance') === 4,
      firstArgs(ops(master, 'AnimState', 'SetBuild')).join() === 'spider_water,spider_water_water,spider_water',
    ],
    'WaterSpider_SetHappyFace: the happy eyes and fangs, then cleared': [
      overrides(master).join(';') === 'waterforest_eyes,spider_water,happy_face;fangs,spider_water,happy_fangs',
      firstArgs(ops(master, 'AnimState', 'ClearOverrideSymbol')).join() === 'fangs,waterforest_eyes',
    ],
    'aura: -SANITYAURA_MED, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_MED, aura[1] === 0],
    'wander on land: premoving, moving, with walk_spider': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound === `${path}walk_spider`),
    ],
    'swim: the ocean bank and build, float, walk_water, the frame 16 dash and its wake, the eased slow-down': [
      own('swim', 'AnimState', 'SetBank')
        .map(op => op.args[0])
        .join() === oceanBank,
      own('swim', 'inst', 'AddTag').some(op => op.args[0] === 'swimming'),
      entered(replay('swim')).join() === 'idle,premoving,moving,moving',
      written('swim', 'components.locomotor', 'runspeed')[0] === values.SPIDER_WATER_OCEANFLOATSPEED,
      written('swim', 'components.locomotor', 'runspeed')[1] === values.SPIDER_WATER_OCEANDASHSPEED,
      sounds(replay('swim')).filter(sound => sound === `${path}walk_water`).length === 3,
      !sounds(replay('swim')).includes(`${path}walk_spider`),
      spawned('swim').length === 0,
      all('swim').some(op => op.target === 'AnimState' && op.name === 'SetBank' && op.args[0] === 'boat_water_fx'),
      own('swim', 'Physics', 'SetMotorVel').length > 0 &&
        own('swim', 'Physics', 'SetMotorVel').every(op => op.args[0] < values.SPIDER_WATER_OCEANDASHSPEED),
      JSON.stringify([...frames('moving')].sort((a, b) => a - b)) === '[0,3,7,7,12,16]',
      written('swim', 'components.locomotor', 'runspeed').includes(values.SPIDER_WATER_RUNSPEED),
    ],
    'attack: WaterRetarget, the battle cry, atk with its sounds at 10 and DoAttack at 16': [
      entered(replay('attack')).join() === 'idle,taunt,idle,attack,idle',
      own('attack', 'components.combat', 'DoAttack').length === 1,
      sounds(replay('attack')).includes(`${path}Attack`) && sounds(replay('attack')).includes(`${path}attack_grunt`),
      JSON.stringify(frames('attack')) === '[10,16]',
    ],
    'attacked: hit, then idle; electrocute for an electric attack': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('electric-attack')).join() === 'idle,electrocute',
    ],
    'mutate_pst and dropper_enter idle on animqueueover': [
      entered(replay('mutate-pst')).join() === 'idle,mutate_pst,idle',
      entered(replay('dropper-enter')).join() === 'idle,dropper_enter,idle',
      sounds(replay('dropper-enter')).join() === 'dontstarve/creatures/spider/descend',
    ],
    'taunt from idle\x27s timeout': [entered(replay('taunt')).join() === 'idle,taunt,idle'],
    'eat food: eat, eat_cooldown, eat_loop, idle from eat_pst': [
      entered(replay('eat-food')).join() === 'idle,eat,eat_loop,idle',
      own('eat-food', 'components.timer', 'StartTimer')
        .map(op => op.args.join())
        .join() === `eat_cooldown,${values.SPIDER_WATER_EATCD}`,
      own('eat-food', 'SoundEmitter', 'KillSound').length === 1,
    ],
    'eat a fish: the fish is removed, not eaten; eat_cooldown and eat_loop': [
      entered(replay('eat-fish')).join() === 'idle,eat,eat_loop',
      all('eat-fish').some(op => op.kind === 'remove' && op.name === 'fish'),
      all('eat-fish').some(op => op.name === 'GetRod'),
      spawned('eat-fish').join() === 'ocean_splash_small1',
      own('eat-fish', 'components.timer', 'StartTimer').length === 1,
    ],
    'eat in water, forced: the splash, and idle (forced is never read)': [
      entered(replay('eat-in-water')).join() === 'idle,eat,idle',
      spawned('eat-in-water').join() === 'ocean_splash_small1',
    ],
    'investigate: taunt and the scream, then idle': [entered(replay('investigate')).join() === 'idle,investigate,idle'],
    'trapped: cower, then idle after a second': [entered(replay('trapped')).join() === 'idle,trapped,idle'],
    'death: death_idle stays queued, so no corpse': [
      entered(replay('death')).join() === 'idle,death',
      sounds(replay('death'))[0] === `${path}die`,
    ],
    'sleep with the spider_water sounds': [
      entered(replay('sleep')).join() === 'idle,sleep,sleeping,sleeping,wake,idle',
      sounds(replay('sleep')).join() === ['fallAsleep', 'sleeping', 'wakeUp'].map(event => path + event).join(),
    ],
    'mutate: spider_mutate_fx, then the mutation target in mutate_pst and the water spider removed': [
      entered(replay('mutate')).join() === 'idle,mutate',
      spawned('mutate').join() === 'spider_mutate_fx,spider_warrior',
      all('mutate').some(op => op.target === 'sg' && op.name === 'GoToState' && op.args[0] === 'mutate_pst'),
      own('mutate', 'inst', 'Remove').length === 1,
      own('mutate', 'components.inventory', 'DropEverything').length === 1,
    ],
    'hop from the ocean: hop_pre lands at once without a destination; hop_pst on land': [
      entered(replay('hop')).join() === 'idle,hop_pre,hop_pst,idle',
      spawned('hop').join() === 'splash_green',
      own('hop', 'AnimState', 'SetBank')
        .map(op => op.args[0])
        .join() === `${oceanBank},${bank}`,
    ],
    'leashing unlocks mutator_water and shows the water happy face': [
      all('leash').some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_water')),
      all('leash').some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'waterforest_eyes,spider_water,happy_face',
      ),
    ],
    // commonstates.lua try_knockback_onevent sends a swimming creature to no knockback state.
    'the ocean bank has every played land clip but the corpse hit, the knockback and the lunar mutation': [
      landOnly.sort().join() === 'corpse_hit,knockback,mutated_spider_reviving',
    ],
  };
  const failed = Object.keys(checks)
    .filter(check => checks[check].includes(false))
    .map(check => `${check} [${checks[check].flatMap((ok, index) => (ok ? [] : [index])).join()}]`);
  if (failed.length) {
    throw new Error(`Unsupported spider_water configuration: ${failed.join('; ')}`);
  }
  const sorted = clips => new Map([...clips].sort(([a], [b]) => a.localeCompare(b)));
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    bank: animBank,
    build,
    oceanBank,
    oceanBuild: oceanBank,
    // AnimState:SetBuild names a build; the build archives hold them under the same names.
    buildArchive: `${build}.zip`,
    oceanBuildArchive: `${oceanBank}.zip`,
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(sorted(land), snapshot.prefab),
    // amphibiouscreature's in-ocean bank: the same clip names with their own frame counts (walk_pre 10, walk_loop 46).
    oceanClipSeconds: clipSeconds(sorted(ocean), snapshot.prefab),
    tags: tags(client),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    pathcaps: lastWrite('components.locomotor', 'pathcaps'),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_WATER_HEALTH,
    combat: {
      damage: values.SPIDER_WATER_DAMAGE,
      attackPeriod: { base: values.SPIDER_WATER_ATTACK_PERIOD, randomSpan: 2 },
      hitRange: values.SPIDER_WATER_HIT_RANGE,
      retarget: {
        period: retargetPeriod,
        dist: values.SPIDER_TARGET_DIST,
        investigateDist: values.SPIDER_INVESTIGATETARGET_DIST,
        fishDist: values.SPIDER_WATER_FISH_TARGET_DIST,
      },
    },
    locomotor: {
      walkspeed: values.SPIDER_WATER_WALKSPEED,
      runspeed: values.SPIDER_WATER_RUNSPEED,
      oceanFloatSpeed: values.SPIDER_WATER_OCEANFLOATSPEED,
      oceanDashSpeed: values.SPIDER_WATER_OCEANDASHSPEED,
      // OnEnterWater's hop distance in the ocean.
      oceanHopDistance: lastWrite('components.locomotor', 'hop_distance'),
    },
    eatCooldown: values.SPIDER_WATER_EATCD,
    eatDelay: values.SPIDER_EAT_DELAY,
    lunarMutationChance: values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
    sanityAura: -values.SANITYAURA_MED,
    recipe: lastWrite('inst', 'recipe'),
    happyFace: overrides(master).map(override => override.split(',')),
    // SGspider_water SoundPath: waterlogged1/creatures/spider_water/<event>.
    soundPath: path,
    timelineFrames: {
      moving: frames('moving'),
      premoving: frames('premoving'),
      attack: frames('attack'),
      eat: frames('eat'),
      // AddAmphibiousCreatureHopStates: hop_pre's splash and its swimming_clear_collision_frame; hop_pst's frames 4, 6.
      hopPre: frames('hop_pre'),
      hopPst: frames('hop_pst'),
    },
    brainConstants: snapshot.declarations.brainConstants['brains/spider_waterbrain.lua'],
    // The recorded TUNING spider_waterbrain.lua reads.
    tuning: { SPIDER_EAT_DELAY: values.SPIDER_EAT_DELAY },
    // SGspider_water: idle sets a 2 * random + 2 s timeout when math.random() < .3; eat_loop 1 + random; trapped 1;
    // mutate's do_mutate .25 s after its animover; the dash eases back to the float speed over 30 frames.
    // AddAmphibiousCreatureHopStates: hop_pre times out after 18 frames.
    timeouts: {
      idle: { chance: 0.3, base: 2, random: 2 },
      eatLoop: { base: 1, random: 1 },
      trapped: 1,
      mutate: 0.25,
      dashFrames: 30,
      hopPreFrames: 18,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...spiderContracts(instance),
      create_water: { parameters: [], returnType: instance },
      // SPIDER_WATER_EXTRADATA.SetHappyFaceFn: inst.SetHappyFace(inst, is_happy) from OnStartLeashing / OnStopLeashing.
      WaterSpider_SetHappyFace: { parameters: [instance, 'boolean'], returnType: 'void' },
      // amphibiouscreature.lua enterwaterfn(inst) / exitwaterfn(inst).
      OnEnterWater: { parameters: [instance], returnType: 'void' },
      OnExitWater: { parameters: [instance], returnType: 'void' },
      // combat.lua TryRetarget: targetfn(inst) returns the new target or nil.
      WaterRetarget: { parameters: [instance], returnType: 'PrefabInstance | undefined' },
    },
  });
}

export default { prefab: 'spider_water', profile, config, signatures };
