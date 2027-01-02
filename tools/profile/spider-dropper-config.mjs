import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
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
  replayOps,
  returned,
  sounds,
  spiderBrainConstants,
  spiderClips,
  spiderContracts,
  spiderRequires,
  spiderScenarios,
  spiderTypeImports,
} from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'SpiderInstance';
/** spider.lua dropperassets: the spider bank's archives (ds_spider_basic, the warrior_atk leap, parasite death). */
const archives = ['ds_spider_basic', 'ds_spider_warrior', 'ds_spider_parasite_death'];
const { master, replay } = spiderScenarios('spider_dropper', archives);

const tuning = [
  ...commonTuning,
  'SPIDER_WARRIOR_HEALTH',
  'SPIDER_WARRIOR_DAMAGE',
  'SPIDER_WARRIOR_ATTACK_PERIOD',
  'SPIDER_WARRIOR_ATTACK_RANGE',
  'SPIDER_WARRIOR_HIT_RANGE',
  'SPIDER_WARRIOR_MELEE_RANGE',
  'SPIDER_WARRIOR_TARGET_DIST',
  'SPIDER_WARRIOR_WALK_SPEED',
  'SPIDER_WARRIOR_RUN_SPEED',
  'SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE',
  // ShouldWake: a warrior wakes for a FindTarget within SPIDER_WARRIOR_WAKE_RADIUS.
  'SPIDER_WARRIOR_WAKE_RADIUS',
  'SANITYAURA_MED',
];

/**
 * prefabs/spider.lua: create_dropper → create_common("spider", "spider_white", "spider_warrior"), then the warrior's
 * stats, WarriorRetarget, the medium aura, its moon mutation and the mutator_dropper recipe. Its tag is spider_warrior,
 * so SGspider, SoundPath and ShouldWake treat it as a warrior; dropperweb.lua, oceanvine_cocoon.lua and
 * chest_openfunctions.lua send it to dropper_enter. create_common and the shared callbacks are the spider profile's
 * (spider-config.mjs); these scenarios record the dropper's own values, the warrior branches and dropper_enter.
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: standardScenes('spider_dropper', {
    chains: ['combat', 'freeze', 'hiredCombat', 'setOnFire', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
    gift: 'monstermeat',
    leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
    nearAt: [-16, 0, 0],
    // Three bites of 20, up to 7 s apart.
    fight: 720,
    prefabFiles: ['prefabs/spider.lua', 'prefabs/meats.lua', 'prefabs/silk.lua', 'prefabs/spidergland.lua'],
    animations: {
      spider: ['ds_spider_basic.zip', 'ds_spider_warrior.zip'],
      monstermeat: ['meat_monster.zip'],
      silk: ['silk.zip'],
      spider_gland: ['spider_gland.zip'],
    },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/faceentity', 'behaviours/follow'],
  }),
  requires: spiderRequires,
  brainConstants: spiderBrainConstants,
  scenarios: [
    { name: 'client', prefab: 'spider_dropper', master: false, seed: 42, componentMethods },
    master('master', 42, {
      tuning,
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: false },
        sleeper: { IsAsleep: false },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        // OnAttacked: SetTarget and ShareTarget(attacker, 30, the same-leader spider test, 10).
        { event: ['attacked', { attacker: 'tagged:player' }] },
        // CalcSanityAura: the dropper's -SANITYAURA_MED for a player, none for a spiderwhisperer.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:player'] },
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:spiderwhisperer'] },
        // combat:SetOnHit(SummonFriends): a spider_warrior's radius is SpringCombatMod(SPIDER_SUMMON_WARRIORS_RADIUS).
        { run: ['combat', 'SetOnHit', 'self', 'tagged:player'] },
        // HalloweenMoonMutate of a leaderless dropper: no leader to hand over.
        { run: ['halloweenmoonmutable', 'SetOnMutateFn', 'self', 'self'] },
      ],
    }),
    // Animation completion follows the bank's frame counts (warrior_atk 29, atk 43, taunt 31, hit 16, walk_pre 6,
    // walk_loop 17, death 27). An animover pushed at tick T reaches the graph at T + 1.
    //
    // Wander, as replay-wander of the spider: the walk sounds take SoundPath's spiderwarrior creature.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 83 },
        { animationDone: 'animover' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // A character five units away, inside SPIDER_WARRIOR_TARGET_DIST and the attack range 6 but beyond
    // SPIDER_WARRIOR_MELEE_RANGE: WarriorRetarget (period 2) finds it, the battle cry taunts, and doattack leaps
    // (warrior_attack: the grunt and jump at frame 0, the motor at 8, Attack at 9, DoAttack at 19), whose animover
    // taunts.
    replay('replay-leap', 61, {
      entities: [{ ...player, position: [5, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // The same character two units away, inside the melee range: doattack enters attack (atk).
    replay('replay-melee', 62, {
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 44 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // attacked while idle: a warrior plays hit (it can still attack), not hit_stunlock; its animover idles.
    replay('replay-attacked', 63, {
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
    // attacked during an attack: the attack state tag keeps the warrior in it.
    replay('replay-attacked-attacking', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'attack' },
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // death with the warrior's die sound; the replay stops on the corpse tick, as the spider's does.
    replay('replay-death', 65, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_dropper: OnStartLeashing shows the happy
    // face of spider_white and unlocks the recipe.
    replay('replay-leash', 66, {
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
    // dropperweb.lua / oceanvine_cocoon.lua: sg:GoToState("dropper_enter") drops the spider in. It stops, plays enter
    // (79 frames, one facing) with the spider descend sound and taunts on animqueueover, whose animover idles.
    replay('replay-enter', 67, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'dropper_enter' },
        { advance: 79 },
        { animationDone: 'animqueueover' },
        { advance: 31 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // attacked while dropping in: dropper_enter is busy, but the spider_warrior attacked handler checks only the
    // attack and moving tags, so it plays hit.
    replay('replay-enter-attacked', 68, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'dropper_enter' },
        { advance: 10 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
  ],
  // The port's SpiderInstance and the shared signatures' types.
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
  // create_common's value, then the warrior's.
  const last = (target, name) => ops(master, target, name).at(-1)?.args;
  const lastWrite = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1)?.args[0];
  const [retargetPeriod, retarget] = last('components.combat', 'SetRetargetFunction');
  const [attackRange, hitRange] = last('components.combat', 'SetRange');
  const combatCalls = (name, method) => replayOps(replay(name), 'components.combat', 'call', method);
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const clips = spiderClips(archives);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const path = 'dontstarve/creatures/spiderwarrior/';
  const checks = {
    'spider bank in ds_spider_basic, the warrior leap and parasite archives, spider_white, four-faced': [
      JSON.stringify(files) ===
        JSON.stringify([
          'ds_spider_basic.zip',
          'ds_spider_warrior.zip',
          'spider_white.zip',
          'ds_spider_parasite_death.zip',
        ]),
      bank === 'spider' && build === 'spider_white',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
      tags(client).includes('spider_warrior'),
    ],
    'SGspider and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    // warrior_atk is in ds_spider_warrior; the other spiders' and spidercorpse's clips are not in these archives.
    // warrior_assets has no boat hop archive: AddHopStates' boat_jump clips are in the plain spider's
    // ds_spider_boat_jump, which the game has loaded for the spider prefab.
    "only the hop clips and other prefabs' clips are missing from the bank": [
      JSON.stringify(Object.keys(catalog.clipsNotInBank)) ===
        JSON.stringify([
          'boat_jump',
          'boat_jump_pre',
          'boat_jump_pst',
          'corpse_hit',
          'heal',
          'hide',
          'hide_loop',
          'hit_shield',
          'mutated_spider_reviving',
          'mutated_spider_spawn',
          'spit',
          'unhide',
        ]),
    ],
    'SPIDER_WARRIOR_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_WARRIOR_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_WARRIOR_DAMAGE,
      // SPIDER_WARRIOR_ATTACK_PERIOD + math.random() * 2.
      last('components.combat', 'SetAttackPeriod')[0] >= values.SPIDER_WARRIOR_ATTACK_PERIOD,
      last('components.combat', 'SetAttackPeriod')[0] <= values.SPIDER_WARRIOR_ATTACK_PERIOD + 2,
      attackRange === values.SPIDER_WARRIOR_ATTACK_RANGE && hitRange === values.SPIDER_WARRIOR_HIT_RANGE,
      retargetPeriod === 2 && retarget.name === 'WarriorRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_WARRIOR_WALK_SPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_WARRIOR_RUN_SPEED,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_MED,
      lastWrite('inst', 'lunar_mutation_chance') === values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
      lastWrite('inst', 'recipe') === 'mutator_dropper',
    ],
    'aura: -SANITYAURA_MED, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_MED, aura[1] === 0],
    'wander walks with the spiderwarrior sounds': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound.startsWith(path)),
    ],
    'leap beyond the melee range: warrior_attack, then taunt': [
      entered(replay('leap')).includes('warrior_attack'),
      entered(replay('leap'))[entered(replay('leap')).indexOf('warrior_attack') + 1] === 'taunt',
      combatCalls('leap', 'DoAttack').length === 1,
    ],
    'melee inside the melee range: attack': [
      entered(replay('melee')).includes('attack'),
      !entered(replay('melee')).includes('warrior_attack'),
    ],
    'attacked: hit, not hit_stunlock; not during an attack': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('attacked-attacking')).join() === 'idle,attack',
    ],
    'death with the warrior sound': [
      entered(replay('death')).join() === 'idle,death,corpse',
      sounds(replay('death'))[0] === `${path}die`,
    ],
    'leashing unlocks mutator_dropper and shows the spider_white happy face': [
      replay('leash').replay.operations.some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_dropper')),
      replay('leash').replay.operations.some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'face,spider_white,happy_face',
      ),
    ],
    'dropper_enter: enter with the descend sound, taunt on animqueueover, then idle': [
      entered(replay('enter')).join() === 'idle,dropper_enter,taunt,idle',
      sounds(replay('enter'))[0] === 'dontstarve/creatures/spider/descend',
    ],
    'attacked while dropping in: hit': [entered(replay('enter-attacked')).join() === 'idle,dropper_enter,hit'],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider_dropper configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    buildArchive: `${build}.zip`,
    bank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    locomotor: { walkspeed: values.SPIDER_WARRIOR_WALK_SPEED, runspeed: values.SPIDER_WARRIOR_RUN_SPEED },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_WARRIOR_HEALTH,
    combat: {
      damage: values.SPIDER_WARRIOR_DAMAGE,
      // SetAttackPeriod(SPIDER_WARRIOR_ATTACK_PERIOD + math.random() * 2) per spawn.
      attackPeriod: { base: values.SPIDER_WARRIOR_ATTACK_PERIOD, random: 2 },
      attackRange,
      hitRange,
      meleeRange: values.SPIDER_WARRIOR_MELEE_RANGE,
      retarget: { period: retargetPeriod, dist: values.SPIDER_WARRIOR_TARGET_DIST },
      // ShouldWake's FindTarget radius for the spider_warrior tag.
      wakeRadius: values.SPIDER_WARRIOR_WAKE_RADIUS,
    },
    sanityAura: -values.SANITYAURA_MED,
    halloweenMoonMutation: args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated')[0],
    lunarMutationChance: lastWrite('inst', 'lunar_mutation_chance'),
    recipe: lastWrite('inst', 'recipe'),
    // SoundPath: dontstarve/creatures/spiderwarrior/<event> for the spider_warrior tag.
    soundPath: path,
    timelineFrames: { warriorAttack: frames('warrior_attack'), attack: frames('attack') },
    // dropper_enter's PlaySound, which does not go through SoundPath.
    enterSound: 'dontstarve/creatures/spider/descend',
    // warrior_attack's SetMotorVelOverride(20, 0, 0) at frame 8 until frame 20 or exit.
    leapSpeed: 20,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: { ...spiderContracts(instance), create_dropper: { parameters: [], returnType: instance } },
  });
}

export default { prefab: 'spider_dropper', profile, config, signatures };
