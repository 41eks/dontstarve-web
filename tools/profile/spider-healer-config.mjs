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
  plays,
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
/** spider.lua healer_assets: the spider bank in ds_spider_cannon (with heal; no ds_spider_basic) and parasite death. */
const archives = ['ds_spider_cannon', 'ds_spider_parasite_death'];
const { master, replay } = spiderScenarios('spider_healer', archives);
/** The fx DoHeal spawns (spider_heal_fx, spider_heal_ground_fx, spider_heal_target_fx; other prefab files). */
const spawn = ['spider_heal'];

const tuning = [
  ...commonTuning,
  'SPIDER_HEALER_HEALTH',
  'SPIDER_HEALER_DAMAGE',
  'SPIDER_HEALING_AMOUNT',
  'SPIDER_HEALING_RADIUS',
  'SPIDER_HEALING_COOLDOWN',
  'HEALING_MEDSMALL',
  'SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE',
];

/** A spider DoHeal can heal: GetOtherSpiders' tags, a health that is not dead. */
const spider = (id, x, options = {}) => ({
  id,
  position: [x, 0, 0],
  tags: ['spider'],
  health: { dead: false, doDelta: true },
  ...options,
});
/** A spiderwhisperer leader whose leader component has `followers` and whose combat targets `combatTarget`. */
const webber = (x, { followers = [], combatTarget } = {}) => ({
  id: 'webber',
  position: [x, 0, 0],
  tags: ['player', 'spiderwhisperer'],
  health: { dead: false, doDelta: true },
  leader: { followers },
  combat: { target: combatTarget },
});
/** A replay whose FindEntities finds the healer too (GetOtherSpiders' "spider" tag: DoHeal heals itself). */
const healReplay = (name, seed, options) => ({
  ...replay(name, seed, { spawn, queryIncludesSelf: true, ...options }),
  // DoHeal's spider.components.health:DoDelta on the healer itself.
  componentMethods: { ...componentMethods, health: ['DoDelta'] },
});

/**
 * prefabs/spider.lua: create_healer → create_common("spider", "spider_wolf_build", "spider_healer"), then the healer's
 * stats, NormalRetarget, the small aura, its moon mutation, inst.DoHeal and the mutator_healer recipe. create_common
 * and the shared callbacks are the spider profile's (spider-config.mjs); these scenarios record the healer's own values
 * and the SGspider branches its spider_healer tag selects.
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: standardScenes('spider_healer', {
    chains: ['combat', 'freeze', 'hiredCombat', 'setOnFire', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
    gift: 'monstermeat',
    leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
    nearAt: [-16, 0, 0],
    // Six bites of 10, 3 s apart.
    fight: 720,
    prefabFiles: [
      'prefabs/spider.lua',
      'prefabs/meats.lua',
      'prefabs/silk.lua',
      'prefabs/spidergland.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      spider: ['ds_spider_basic.zip', 'ds_spider_cannon.zip'],
      monstermeat: ['meat_monster.zip'],
      silk: ['silk.zip'],
      spider_gland: ['spider_gland.zip'],
      heal_fx: ['spider_heal_fx.zip'],
    },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/faceentity', 'behaviours/follow'],
  }),
  requires: spiderRequires,
  brainConstants: spiderBrainConstants,
  scenarios: [
    { name: 'client', prefab: 'spider_healer', master: false, seed: 42, componentMethods },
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
        // CalcSanityAura: the healer's -SANITYAURA_SMALL for a player, none for a spiderwhisperer.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:player'] },
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:spiderwhisperer'] },
        // combat:SetOnHit(SummonFriends): GetClosestInstWithTag finds no den.
        { run: ['combat', 'SetOnHit', 'self', 'tagged:player'] },
        // HalloweenMoonMutate of a leaderless healer: no leader to hand over.
        { run: ['halloweenmoonmutable', 'SetOnMutateFn', 'self', 'self'] },
      ],
    }),
    // Animation completion follows ds_spider_cannon's frame counts (heal 40, atk 43, taunt 31, hit 16, walk_pre 6,
    // walk_loop 17, death 27). An animover pushed at tick T reaches the graph at T + 1.
    //
    // Wander, as replay-wander of the spider: the walk sounds take SoundPath's spider_cannonfodder path.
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
    // A character half a unit away: NormalRetarget finds it, the battle cry taunts, and the first doattack (healtime
    // nil) heals: the heal sound at frame 6 and DoHeal at 30, which plays heal_fartcloud, spawns the ground and cloud fx
    // at 1.35 and heals every spider GetOtherSpiders finds within SPIDER_HEALING_RADIUS (the healer itself and a spider
    // SPIDER_HEALING_AMOUNT, the spiderwhisperer HEALING_MEDSMALL; not the dead spider, not the one beyond 8), each with a
    // target fx. heal sets no attack cooldown, so the next doattack comes at once, inside SPIDER_HEALING_COOLDOWN:
    // attack.
    healReplay('replay-heal', 61, {
      entities: [
        { ...player, position: [0.5, 0, 0] },
        spider('friend', 2),
        spider('dead', 3, { health: { dead: true, doDelta: true } }),
        { id: 'whisperer', position: [4, 0, 0], tags: ['spiderwhisperer'], health: { dead: false, doDelta: true } },
        spider('far', 9),
      ],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 44 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // Led by webber, targeting the rival spider: DoHeal skips the healer's own target and the spider webber's combat
    // targets (TargetIs); leader.lua's IsTargetedByFollowers reads follower.combat, which entities do not have, so it
    // finds none. The healer, webber's follower and webber (HEALING_MEDSMALL) are healed.
    healReplay('replay-heal-leader', 62, {
      stategraphOnly: true,
      leader: 'webber',
      entities: [
        webber(3, { followers: ['ally'], combatTarget: 'rival2' }),
        spider('rival', 1),
        spider('ally', 2),
        spider('rival2', 4),
      ],
      steps: [
        { target: 'rival' },
        { event: 'doattack', data: { target: 'rival' }, dataTargets: ['target'] },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The healer's own target is one of its leader's followers: DoHeal's targetting_us holds for every spider, so it
    // heals none (not even itself) and still stamps healtime.
    healReplay('replay-heal-follower-target', 63, {
      stategraphOnly: true,
      leader: 'webber',
      entities: [webber(3, { followers: ['ally'] }), spider('ally', 2)],
      steps: [
        { target: 'ally' },
        { event: 'doattack', data: { target: 'ally' }, dataTargets: ['target'] },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // doattack with a target that went invalid (SG events are buffered): attack, not heal.
    replay('replay-attack-invalid', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [0.5, 0, 0] }],
      steps: [
        { removeTarget: 'player' },
        { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 2 },
      ],
    }),
    // attacked while idle: the healer is not a warrior, spitter or moon spider, so hit_stunlock.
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
    // attacked while healing: heal is tagged attack and busy but not shield, so hit_stunlock interrupts it before
    // DoHeal.
    replay('replay-attacked-healing', 66, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        { goToState: 'heal' },
        { advance: 10 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 30 },
      ],
    }),
    // death with the healer's die sound; the replay stops on the corpse tick, as the spider's does.
    replay('replay-death', 67, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_healer: OnStartLeashing shows the happy
    // face of spider_wolf_build and unlocks the recipe.
    replay('replay-leash', 68, {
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
  // The shared signatures' types; the instance is the PrefabInstance among them.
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
  const last = (target, name) => ops(master, target, name).at(-1)?.args;
  const lastWrite = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1)?.args[0];
  const [retargetPeriod, retarget] = last('components.combat', 'SetRetargetFunction');
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const clips = spiderClips(archives);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const path = 'webber1/creatures/spider_cannonfodder/';
  // DoHeal's health:DoDelta calls as [spider, amount]: the healer's own (components.health) and the targets'.
  const heals = name =>
    replay(name)
      .replay.operations.filter(op => op.kind === 'call' && op.name === 'DoDelta')
      .map(op => [op.target === 'components.health' ? 'self' : op.target.split('.')[1], op.args[0]]);
  const fx = name =>
    replay(name)
      .replay.operations.filter(op => op.name === 'SpawnPrefab' && op.kind === 'call' && op.target === 'global')
      .map(op => op.args[0]);
  const checks = {
    'spider bank in ds_spider_cannon and the parasite archive, spider_wolf_build, four-faced': [
      JSON.stringify(files) ===
        JSON.stringify(['ds_spider_cannon.zip', 'spider_wolf_build.zip', 'ds_spider_parasite_death.zip']),
      bank === 'spider' && build === 'spider_wolf_build',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
      tags(client).includes('spider_healer'),
    ],
    'SGspider and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    'SPIDER_HEALER_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_HEALER_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_HEALER_DAMAGE,
      last('components.combat', 'SetAttackPeriod')[0] === values.SPIDER_ATTACK_PERIOD,
      retargetPeriod === 1 && retarget.name === 'NormalRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_WALK_SPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_RUN_SPEED,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_SMALL,
      lastWrite('inst', 'lunar_mutation_chance') === values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
      lastWrite('inst', 'recipe') === 'mutator_healer',
    ],
    'aura: -SANITYAURA_SMALL, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_SMALL, aura[1] === 0],
    // heal is in ds_spider_cannon; the other spiders' clips, spidercorpse's pre-rift mutation clips and the boat hop
    // clips (healer_assets has no hop archive) are not.
    "only the hop clips and other prefabs' clips are missing from the bank": [
      JSON.stringify(Object.keys(catalog.clipsNotInBank)) ===
        JSON.stringify([
          'boat_jump',
          'boat_jump_pre',
          'boat_jump_pst',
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
    'wander walks with the spider_cannonfodder sounds': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound.startsWith(path)),
    ],
    'the first doattack heals at frame 30, the next inside the cooldown attacks': [
      entered(replay('heal')).join() === 'idle,taunt,idle,heal,idle,attack,idle',
      plays(replay('heal')).includes('Play heal'),
      JSON.stringify(sounds(replay('heal')).filter(sound => sound.includes('heal'))) ===
        JSON.stringify([`${path}heal`, `${path}heal_fartcloud`]),
      JSON.stringify(heals('heal')) ===
        JSON.stringify([
          ['self', values.SPIDER_HEALING_AMOUNT],
          ['friend', values.SPIDER_HEALING_AMOUNT],
          ['whisperer', values.HEALING_MEDSMALL],
        ]),
      JSON.stringify(fx('heal')) ===
        JSON.stringify([
          'spider_heal_ground_fx',
          'spider_heal_fx',
          'spider_heal_target_fx',
          'spider_heal_target_fx',
          'spider_heal_target_fx',
        ]),
      replayOps(replay('heal'), 'inst', 'write', 'healtime').length === 1,
    ],
    "led: not the healer's target or its leader's; the leader and its follower": [
      entered(replay('heal-leader')).join() === 'idle,heal,idle',
      JSON.stringify(heals('heal-leader')) ===
        JSON.stringify([
          ['self', values.SPIDER_HEALING_AMOUNT],
          ['ally', values.SPIDER_HEALING_AMOUNT],
          ['webber', values.HEALING_MEDSMALL],
        ]),
    ],
    "targeting the leader's follower: no spider is healed": [
      heals('heal-follower-target').length === 0,
      replayOps(replay('heal-follower-target'), 'inst', 'write', 'healtime').length === 1,
    ],
    'an invalid target: attack, not heal': [entered(replay('attack-invalid')).join() === 'idle,attack'],
    'attacked: hit_stunlock, also out of heal before DoHeal': [
      entered(replay('attacked')).join() === 'idle,hit_stunlock,idle',
      entered(replay('attacked-healing')).join() === 'idle,heal,hit_stunlock',
      heals('attacked-healing').length === 0,
    ],
    'death with the healer sound': [
      entered(replay('death')).join() === 'idle,death,corpse',
      sounds(replay('death'))[0] === `${path}die`,
    ],
    'leashing unlocks mutator_healer and shows the spider_wolf_build happy face': [
      replay('leash').replay.operations.some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_healer')),
      replay('leash').replay.operations.some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'face,spider_wolf_build,happy_face',
      ),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider_healer configuration: ${failed.join('; ')}`);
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
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    // create_healer keeps create_spider's speeds.
    locomotor: { walkspeed: values.SPIDER_WALK_SPEED, runspeed: values.SPIDER_RUN_SPEED },
    health: values.SPIDER_HEALER_HEALTH,
    combat: {
      damage: values.SPIDER_HEALER_DAMAGE,
      attackPeriod: values.SPIDER_ATTACK_PERIOD,
      retarget: { period: retargetPeriod, dist: values.SPIDER_TARGET_DIST },
    },
    sanityAura: -values.SANITYAURA_SMALL,
    halloweenMoonMutation: args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated')[0],
    lunarMutationChance: lastWrite('inst', 'lunar_mutation_chance'),
    recipe: lastWrite('inst', 'recipe'),
    soundPath: path,
    // DoHeal: GetOtherSpiders within SPIDER_HEALING_RADIUS with these tags heal SPIDER_HEALING_AMOUNT, a
    // spiderwhisperer HEALING_MEDSMALL; SpawnHealFx scales the ground and cloud FX by 1.35, a target's by 1. SGspider's
    // doattack heals again once SPIDER_HEALING_COOLDOWN has passed since inst.healtime.
    heal: {
      amount: values.SPIDER_HEALING_AMOUNT,
      whispererAmount: values.HEALING_MEDSMALL,
      radius: values.SPIDER_HEALING_RADIUS,
      cooldown: values.SPIDER_HEALING_COOLDOWN,
      tags: ['spider', 'spiderwhisperer', 'spiderqueen'],
      fxScale: 1.35,
    },
    timelineFrames: { heal: frames('heal'), attack: frames('attack') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...spiderContracts(instance),
      // spider.lua SpawnHealFx(inst, fx_prefab, scale): scale defaults to 1.
      // The healer itself or a healed target, which may be a spiderwhisperer.
      SpawnHealFx: { parameters: ['PrefabInstance', 'string', 'number | undefined'], returnType: 'void' },
      // inst.DoHeal: SGspider heal's frame 30 calls inst:DoHeal().
      DoHeal: { parameters: [instance], returnType: 'void' },
      create_healer: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'spider_healer', profile, config, signatures };
