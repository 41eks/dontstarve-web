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
/** spider.lua spitterassets: ds_spider_basic, the spider_spitter bank's ds_spider2_caves and its boat hop, parasite death. */
const archives = ['ds_spider_basic', 'ds_spider2_caves', 'ds_spider2_caves_boat_jump', 'ds_spider_parasite_death'];
const bank = 'spider_spitter';
/** create_spitter's acidinfusible callbacks and MakeWeapon's weapon setters. */
const methods = {
  ...componentMethods,
  acidinfusible: [...componentMethods.acidinfusible, 'SetOnInfuseFn', 'SetOnUninfuseFn', 'IsInfused'],
  // MakeWeapon: the hidden weapon entity's range and projectile, which the acid callbacks swap.
  weapon: ['SetRange', 'SetProjectile'],
};
const { master, replay } = spiderScenarios('spider_spitter', archives, bank, methods);

const tuning = [
  ...commonTuning,
  'SPIDER_SPITTER_HEALTH',
  'SPIDER_SPITTER_DAMAGE_MELEE',
  'SPIDER_SPITTER_DAMAGE_RANGED',
  'SPIDER_SPITTER_ATTACK_PERIOD',
  'SPIDER_SPITTER_ATTACK_RANGE',
  'SPIDER_SPITTER_HIT_RANGE',
  'SPIDER_SPITTER_MELEE_RANGE',
  'SPIDER_SPITTER_WALK_SPEED',
  'SPIDER_SPITTER_RUN_SPEED',
  'SPIDER_WARRIOR_TARGET_DIST',
  'SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE',
  'SANITYAURA_MED',
];

/**
 * prefabs/spider.lua: create_spitter → create_common("spider_spitter", "DS_spider2_caves", "spider_spitter"), then the
 * spitter's stats, WarriorRetarget, the medium aura, MakeWeapon (a hidden weapon entity that throws spider_web_spit),
 * the acid infusion callbacks that swap its projectile, its moon mutation and the mutator_spitter recipe.
 * create_common and the shared callbacks are the spider profile's (spider-config.mjs); these scenarios record the
 * spitter's own values, its SGspider branches (spitter_attack, hit) and spiderbrain's acid-infused spitter nodes.
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: standardScenes('spider_spitter', {
    chains: ['combat', 'freeze', 'hiredCombat', 'setOnFire', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
    gift: 'monstermeat',
    leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
    nearAt: [-16, 0, 0],
    // Three bites of 20, up to 7 s apart.
    fight: 720,
    prefabFiles: [
      'prefabs/spider.lua',
      'prefabs/meats.lua',
      'prefabs/silk.lua',
      'prefabs/spidergland.lua',
      'prefabs/spider_web_spit.lua',
    ],
    animations: {
      spider_spitter: ['ds_spider_basic.zip', 'ds_spider2_caves.zip'],
      monstermeat: ['meat_monster.zip'],
      silk: ['silk.zip'],
      spider_gland: ['spider_gland.zip'],
      spider_spit: ['spider_spit.zip'],
    },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/faceentity', 'behaviours/follow'],
  }),
  requires: spiderRequires,
  brainConstants: spiderBrainConstants,
  scenarios: [
    { name: 'client', prefab: 'spider_spitter', master: false, seed: 42, componentMethods: methods },
    master('master', 42, {
      tuning,
      queries: {
        health: { IsDead: false },
        inventoryitem: { IsHeld: false },
        sleeper: { IsAsleep: false },
        follower: { GetLeader: 'nil' },
      },
      steps: [
        // OnAttacked: SetTarget and ShareTarget.
        { event: ['attacked', { attacker: 'tagged:player' }] },
        // CalcSanityAura: -SANITYAURA_MED for a player, none for a spiderwhisperer.
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:player'] },
        { field: ['sanityaura', 'aurafn', 'self', 'tagged:spiderwhisperer'] },
        // Spitter_OnAcidInfuse and Spitter_OnAcidUninfuse: the weapon's projectile.
        { run: ['acidinfusible', 'SetOnInfuseFn', 'self'] },
        { run: ['acidinfusible', 'SetOnUninfuseFn', 'self'] },
        // HalloweenMoonMutate of a leaderless spitter: no leader to hand over.
        { run: ['halloweenmoonmutable', 'SetOnMutateFn', 'self', 'self'] },
      ],
    }),
    // Wander, as replay-wander of the spider: the walk sounds take SoundPath's cavespider creature.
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
    // A character four units away, beyond SPIDER_SPITTER_MELEE_RANGE 2 and inside the attack range 5: WarriorRetarget
    // finds it, the battle cry taunts, and doattack enters spitter_attack, which equips the weapon, faces the target,
    // plays spit_web at frame 7 and at 21 DoAttack throws a spider_web_spit and plays spit_voice; animover taunts.
    replay('replay-spit', 61, {
      entities: [{ ...player, position: [4, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 70 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // A character one and a half units away, inside the melee range: doattack enters attack.
    replay('replay-melee', 62, {
      entities: [{ ...player, position: [1.5, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 75 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // attacked while idle: a spitter plays hit, not hit_stunlock.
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
    // attacked while spitting: the attack state tag keeps it spitting; onexit unequips the weapon later.
    replay('replay-attacked-spitting', 64, {
      stategraphOnly: true,
      entities: [{ ...player, position: [4, 0, 0] }],
      steps: [
        { goToState: 'spitter_attack', dataTarget: 'player' },
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // The target moves while spitting, then is removed: onupdate tracks its position, then keeps facing the last one
    // and drops the target, so frame 21 throws nothing.
    replay('replay-spit-target-lost', 69, {
      stategraphOnly: true,
      entities: [{ ...player, position: [4, 0, 0] }],
      steps: [
        { goToState: 'spitter_attack', dataTarget: 'player' },
        { advance: 5 },
        { moveTarget: ['player', 3, 0, 2] },
        { advance: 5 },
        { removeTarget: 'player' },
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // death with the cavespider die sound.
    replay('replay-death', 65, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_spitter: the DS_spider2_caves happy face.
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
    // Acid infused, with the character four units away inside SPITTER_SEE_DIST 4.5: WarriorRetarget finds it, and
    // spiderbrain's RunAway (AcidInfusedSpitter_ShouldRunAway) keeps the spitter running from it instead of spitting.
    replay('replay-acid-runaway', 67, {
      queries: { acidinfusible: { IsInfused: true } },
      entities: [{ ...player, position: [4, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 40 },
      ],
    }),
    // Acid infused, targeting a character six units away, beyond SPITTER_SAFE_DIST 5: in the cooldown combat.lua starts
    // with (laststartattacktime 0), FaceEntity (AcidInfusedSpitter_GetFaceTargetFn, KeepFaceTargetFn) faces it; when the
    // cooldown ends KeepFaceTargetFn fails and ChaseAndAttack battle-cries (taunt). The character then steps in to 1.5
    // units, inside SPIDER_SPITTER_MELEE_RANGE: off cooldown RunAway (AcidInfusedSpitter_ShouldRunAway) lets it be, and
    // ChaseAndAttack bites in attack, whose StartAttack begins the cooldown (spitter_attack never does); in that cooldown
    // RunAway runs from it.
    replay('replay-acid-face', 68, {
      queries: { acidinfusible: { IsInfused: true } },
      entities: [{ ...player, position: [6, 0, 0] }],
      steps: [
        { target: 'player' },
        { advance: 95 },
        { animationDone: 'animover' },
        { advance: 5 },
        { moveTarget: ['player', 1.5, 0, 0] },
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 60 },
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
  const [animBank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const initialPlay = args(client, 'AnimState', 'PlayAnimation');
  const files = animAssets(client).map(archiveName);
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const state = name => graph.states.find(candidate => candidate.name === name);
  const frames = name => state(name).timeline.map(event => event.frame);
  const last = (target, name) => ops(master, target, name).at(-1)?.args;
  const lastWrite = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1)?.args[0];
  const [retargetPeriod, retarget] = last('components.combat', 'SetRetargetFunction');
  const [attackRange, hitRange] = last('components.combat', 'SetRange');
  const combatCalls = (name, method) => replayOps(replay(name), 'components.combat', 'call', method);
  const visits = (recording, node) =>
    recording.replay.operations.filter(op => op.kind === 'visit' && op.name === node).map(op => op.args[0]);
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const clips = spiderClips(archives, bank);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const path = 'dontstarve/creatures/cavespider/';
  const weaponEntity = ops(master, 'inst', 'weapon', { kind: 'write' })[0].args[0].entity;
  const weaponCalls = name => ops(master, 'components.weapon', name, { entity: weaponEntity }).map(op => op.args);
  const projectiles = weaponCalls('SetProjectile').map(([projectile]) => projectile);
  const weaponWrite = field => ops(master, 'inst', field, { kind: 'write', entity: weaponEntity })[0]?.args[0];
  const [weaponDamage] = weaponCalls('SetDamage')[0];
  const weaponRange = weaponCalls('SetRange')[0];
  const checks = {
    'spider_spitter bank in ds_spider2_caves, DS_spider2_caves, four-faced': [
      JSON.stringify(files) ===
        JSON.stringify([
          'ds_spider_basic.zip',
          'ds_spider2_caves.zip',
          'ds_spider2_caves_boat_jump.zip',
          'ds_spider_parasite_death.zip',
        ]),
      animBank === bank && build === 'DS_spider2_caves',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
      tags(client).includes('spider_spitter'),
    ],
    'SGspider and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    'SPIDER_SPITTER_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_SPITTER_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_SPITTER_DAMAGE_MELEE,
      last('components.combat', 'SetAttackPeriod')[0] >= values.SPIDER_SPITTER_ATTACK_PERIOD,
      last('components.combat', 'SetAttackPeriod')[0] <= values.SPIDER_SPITTER_ATTACK_PERIOD + 2,
      attackRange === values.SPIDER_SPITTER_ATTACK_RANGE && hitRange === values.SPIDER_SPITTER_HIT_RANGE,
      retargetPeriod === 2 && retarget.name === 'WarriorRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_SPITTER_WALK_SPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_SPITTER_RUN_SPEED,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_MED,
      lastWrite('inst', 'lunar_mutation_chance') === values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
      lastWrite('inst', 'recipe') === 'mutator_spitter',
    ],
    'MakeWeapon, then the acid callbacks swap its projectile': [
      weaponDamage === values.SPIDER_SPITTER_DAMAGE_RANGED,
      JSON.stringify(weaponRange) === JSON.stringify([attackRange, attackRange + 4]),
      weaponWrite('persists') === false && Math.abs(weaponWrite('projectiledelay') - 2.5 / 30) < 1e-12,
      ops(master, 'inst', 'AddTag', { entity: weaponEntity }).some(op => op.args[0] === 'nosteal'),
      JSON.stringify(projectiles) ===
        JSON.stringify(['spider_web_spit', 'spider_web_spit_acidinfused', 'spider_web_spit']),
      JSON.stringify(ops(master, 'components.inventory', 'Equip').map(op => op.args[0].entity)) ===
        JSON.stringify([weaponEntity]),
      JSON.stringify(ops(master, 'components.inventory', 'Unequip').map(op => op.args)) === '[["hands"]]',
    ],
    'aura: -SANITYAURA_MED, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_MED, aura[1] === 0],
    'wander walks with the cavespider sounds': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound.startsWith(path)),
    ],
    'spit beyond the melee range: spitter_attack equips, spits at frame 21, unequips, then taunts': [
      entered(replay('spit')).includes('spitter_attack'),
      entered(replay('spit'))[entered(replay('spit')).indexOf('spitter_attack') + 1] === 'taunt',
      combatCalls('spit', 'DoAttack').length === 1,
      replayOps(replay('spit'), 'components.inventory', 'call', 'Equip').length === 1,
      JSON.stringify(replayOps(replay('spit'), 'components.inventory', 'call', 'Unequip').map(op => op.args)) ===
        '[["hands"]]',
      JSON.stringify(frames('spitter_attack')) === '[7,21]',
      sounds(replay('spit')).includes(`${path}spit_web`) && sounds(replay('spit')).includes(`${path}spit_voice`),
      // spitter_attack never calls StartAttack, so a spit starts no cooldown.
      combatCalls('spit', 'StartAttack').length === 0,
    ],
    'a target lost mid-spit: the last position stays faced and frame 21 throws nothing': [
      combatCalls('spit-target-lost', 'DoAttack').length === 0,
      replayOps(replay('spit-target-lost'), 'inst', 'call', 'ForceFacePoint').at(-1).args[0].z === 2,
      entered(replay('spit-target-lost')).join() === 'idle,spitter_attack,taunt',
    ],
    'acid infused: RunAway from a near target, FaceEntity in the cooldown beyond the safe distance': [
      visits(replay('acid-runaway'), 'RunAway').some(visit => visit.after === 'RUNNING' && visit.target === 'player'),
      !entered(replay('acid-runaway')).includes('spitter_attack'),
      entered(replay('acid-face')).includes('attack') && combatCalls('acid-face', 'StartAttack').length === 1,
      visits(replay('acid-face'), 'FaceEntity').some(visit => visit.after === 'RUNNING' && visit.target === 'player'),
      visits(replay('acid-face'), 'FaceEntity').some(visit => visit.before === 'RUNNING' && visit.after === 'FAILED'),
    ],
    'melee inside the melee range: attack': [
      entered(replay('melee')).includes('attack'),
      !entered(replay('melee')).includes('spitter_attack'),
    ],
    'attacked: hit, not hit_stunlock; not while spitting': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('attacked-spitting')).join() === 'idle,spitter_attack',
    ],
    'death with the cavespider sound': [
      entered(replay('death')).join() === 'idle,death,corpse',
      sounds(replay('death'))[0] === `${path}die`,
    ],
    'leashing unlocks mutator_spitter and shows the DS_spider2_caves happy face': [
      replay('leash').replay.operations.some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_spitter')),
      replay('leash').replay.operations.some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'face,DS_spider2_caves,happy_face',
      ),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider_spitter configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    // The build DS_spider2_caves is in ds_spider2_caves.zip.
    buildArchive: 'ds_spider2_caves.zip',
    bank: animBank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    locomotor: { walkspeed: values.SPIDER_SPITTER_WALK_SPEED, runspeed: values.SPIDER_SPITTER_RUN_SPEED },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_SPITTER_HEALTH,
    combat: {
      damage: values.SPIDER_SPITTER_DAMAGE_MELEE,
      // SetAttackPeriod(SPIDER_SPITTER_ATTACK_PERIOD + math.random() * 2) per spawn.
      attackPeriod: { base: values.SPIDER_SPITTER_ATTACK_PERIOD, random: 2 },
      attackRange,
      hitRange,
      meleeRange: values.SPIDER_SPITTER_MELEE_RANGE,
      retarget: { period: retargetPeriod, dist: values.SPIDER_WARRIOR_TARGET_DIST },
    },
    // MakeWeapon: the weapon's damage, range (attackrange, attackrange + 4), projectile and projectiledelay (2.5 frames);
    // Spitter_OnAcidInfuse swaps in the acid-infused projectile and Spitter_OnAcidUninfuse swaps it back.
    weapon: {
      damage: weaponDamage,
      range: weaponRange,
      projectile: projectiles[0],
      acidProjectile: projectiles[1],
      projectileDelay: weaponWrite('projectiledelay'),
    },
    sanityAura: -values.SANITYAURA_MED,
    halloweenMoonMutation: args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated')[0],
    lunarMutationChance: lastWrite('inst', 'lunar_mutation_chance'),
    recipe: lastWrite('inst', 'recipe'),
    // SoundPath: dontstarve/creatures/cavespider/<event> for the spider_spitter tag.
    soundPath: path,
    timelineFrames: { spitterAttack: frames('spitter_attack'), attack: frames('attack') },
    // spiderbrain: SPITTER_SEE_DIST = SPIDER_SPITTER_ATTACK_RANGE - .5 and SPITTER_SAFE_DIST = SPIDER_SPITTER_ATTACK_RANGE.
    acidRunAway: { seeDist: values.SPIDER_SPITTER_ATTACK_RANGE - 0.5, safeDist: values.SPIDER_SPITTER_ATTACK_RANGE },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...spiderContracts(instance),
      create_spitter: { parameters: [], returnType: instance },
      MakeWeapon: { parameters: [instance], returnType: 'void' },
      Spitter_OnAcidInfuse: { parameters: [instance], returnType: 'void' },
      Spitter_OnAcidUninfuse: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default { prefab: 'spider_spitter', profile, config, signatures };
