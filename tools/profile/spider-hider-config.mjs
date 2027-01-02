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
/** spider.lua hiderassets: ds_spider_basic, the spider_hider bank's ds_spider_caves and its boat hop, parasite death. */
const archives = ['ds_spider_basic', 'ds_spider_caves', 'ds_spider_caves_boat_jump', 'ds_spider_parasite_death'];
const bank = 'spider_hider';
/** SGspider shield's health:SetAbsorptionAmount. */
const methods = { ...componentMethods, health: ['SetAbsorptionAmount'] };
const { master, replay } = spiderScenarios('spider_hider', archives, bank, methods);

const tuning = [
  ...commonTuning,
  'SPIDER_HIDER_HEALTH',
  'SPIDER_HIDER_DAMAGE',
  'SPIDER_HIDER_ATTACK_PERIOD',
  'SPIDER_HIDER_WALK_SPEED',
  'SPIDER_HIDER_RUN_SPEED',
  'SPIDER_HIDER_SHELL_ABSORB',
  'SPIDER_WARRIOR_TARGET_DIST',
  'SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE',
  'SANITYAURA_MED',
];

const attacked = damage => ({ event: 'attacked', data: { attacker: 'player', damage }, dataTargets: ['attacker'] });
/** A character out of WarriorRetarget's reach, who only deals the damage. */
const attacker = { ...player, position: [20, 0, 0] };

/**
 * prefabs/spider.lua: create_hider → create_common("spider_hider", "DS_spider_caves", "spider_hider"), then the hider's
 * stats, WarriorRetarget, the medium aura, its moon mutation and the mutator_hider recipe. create_common and the shared
 * callbacks are the spider profile's (spider-config.mjs); these scenarios record the hider's own values, spiderbrain's
 * IsHider node with behaviours/useshield.lua, and SGspider's shield and shield_end.
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: standardScenes('spider_hider', {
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
      spider_hider: ['ds_spider_basic.zip', 'ds_spider_caves.zip'],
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
    { name: 'client', prefab: 'spider_hider', master: false, seed: 42, componentMethods: methods },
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
        // HalloweenMoonMutate of a leaderless hider: no leader to hand over.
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
    // A character one and a half units away: WarriorRetarget, the battle cry, then attack.
    replay('replay-melee', 61, {
      entities: [{ ...player, position: [1.5, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 75 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // attacked while idle: a hider plays hit_stunlock.
    replay('replay-attacked', 62, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [{ advance: 1 }, attacked(10), { advance: 16 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    // 60 damage at once, over DAMAGE_UNTIL_SHIELD 50: UseShield enters shield; attacked there it plays hit_shield and
    // keeps the shield, and SHIELD_TIME after the last attack it emerges through shield_end.
    replay('replay-shield', 63, {
      entities: [attacker],
      steps: [
        { advance: 1 },
        attacked(60),
        { advance: 60 },
        attacked(20),
        { advance: 120 },
        { animationDone: 'animqueueover' },
        { advance: 5 },
      ],
    }),
    // 30 and 30: the first keeps it out, the second adds up past DAMAGE_UNTIL_SHIELD.
    replay('replay-shield-accumulate', 64, {
      entities: [attacker],
      steps: [
        { advance: 1 },
        attacked(30),
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 5 },
        attacked(30),
        { advance: 40 },
      ],
    }),
    // epicscare for 4 seconds: spiderbrain's PanicWhenScared comes before the hider's node, so it runs, though
    // UseShield listens too (HIDE_WHEN_SCARED).
    replay('replay-scared', 65, {
      steps: [{ advance: 1 }, { event: 'epicscare', data: { duration: 4 } }, { advance: 160 }],
    }),
    // Taking fire damage while hidden: PanicTrigger comes before UseShield, but the busy shield does not let it run;
    // once the fire is out, UseShield runs again and emerges.
    replay('replay-shield-fire', 66, {
      entities: [attacker],
      steps: [
        { advance: 1 },
        attacked(60),
        { advance: 40 },
        { componentField: ['health', 'takingfiredamage', true] },
        { event: 'startfiredamage', data: {} },
        { advance: 100 },
        { componentField: ['health', 'takingfiredamage', false] },
        { advance: 25 },
        { animationDone: 'animqueueover' },
        { advance: 5 },
      ],
    }),
    // Electrocuted in the shield: startelectrocute forces the brain, whose node fails in the electrocute state.
    replay('replay-shield-electrocute', 67, {
      entities: [attacker],
      steps: [{ advance: 1 }, attacked(60), { advance: 40 }, { event: 'electrocute', data: {} }, { advance: 10 }],
    }),
    // death with the cavespider die sound.
    replay('replay-death', 68, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 27 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_hider: the DS_spider_caves happy face.
    replay('replay-leash', 69, {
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
  const frames = name => graph.states.find(state => state.name === name).timeline.map(event => event.frame);
  const last = (target, name) => ops(master, target, name).at(-1)?.args;
  const lastWrite = (target, name) => ops(master, target, name, { kind: 'write' }).at(-1)?.args[0];
  const [retargetPeriod, retarget] = last('components.combat', 'SetRetargetFunction');
  const absorptions = name =>
    replayOps(replay(name), 'components.health', 'call', 'SetAbsorptionAmount').map(op => op.args[0]);
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const clips = spiderClips(archives, bank);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const path = 'dontstarve/creatures/cavespider/';
  const absorb = values.SPIDER_HIDER_SHELL_ABSORB;
  const checks = {
    'spider_hider bank in ds_spider_caves, DS_spider_caves, four-faced': [
      files.join() === archives.map(archive => `${archive}.zip`).join(),
      animBank === bank && build === 'DS_spider_caves',
      initialPlay.join() === 'idle',
      facings(client) === 4,
      tags(client).includes('spider_hider'),
    ],
    'SGspider and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    'SPIDER_HIDER_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_HIDER_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_HIDER_DAMAGE,
      last('components.combat', 'SetAttackPeriod')[0] === values.SPIDER_HIDER_ATTACK_PERIOD,
      retargetPeriod === 1 && retarget.name === 'WarriorRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_HIDER_WALK_SPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_HIDER_RUN_SPEED,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_MED,
      lastWrite('inst', 'lunar_mutation_chance') === values.SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE,
      lastWrite('inst', 'recipe') === 'mutator_hider',
    ],
    'aura: -SANITYAURA_MED, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_MED, aura[1] === 0],
    'wander walks with the cavespider sounds': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound.startsWith(path)),
    ],
    'attack near a character': [entered(replay('melee')).includes('attack')],
    'attacked: hit_stunlock': [entered(replay('attacked')).join() === 'idle,hit_stunlock,idle'],
    'shield past the damage limit, hit_shield in it, shield_end after it': [
      entered(replay('shield')).includes('shield') && entered(replay('shield')).includes('shield_end'),
      plays(replay('shield')).includes('Play hit_shield'),
      absorptions('shield')[0] === absorb && absorptions('shield').at(-1) === 0,
      entered(replay('shield-accumulate')).filter(state => state === 'shield').length > 0,
    ],
    'scared it runs; burning it stays hidden, then emerges; electrocuted it leaves the shield': [
      entered(replay('scared')).join() === 'idle,premoving,idle',
      entered(replay('shield-fire'))
        .filter(state => state !== 'taunt')
        .join() === 'idle,hit_stunlock,shield,shield,shield_end,idle,premoving',
      entered(replay('shield-electrocute')).includes('electrocute'),
      absorptions('shield-electrocute').at(-1) === 0,
    ],
    'death with the cavespider sound': [
      entered(replay('death')).join() === 'idle,death,corpse',
      sounds(replay('death'))[0] === `${path}die`,
    ],
    'leashing unlocks mutator_hider and shows the DS_spider_caves happy face': [
      replay('leash').replay.operations.some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_hider')),
      replay('leash').replay.operations.some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'face,DS_spider_caves,happy_face',
      ),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider_hider configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    // The build DS_spider_caves is in ds_spider_caves.zip.
    buildArchive: 'ds_spider_caves.zip',
    bank: animBank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    locomotor: { walkspeed: values.SPIDER_HIDER_WALK_SPEED, runspeed: values.SPIDER_HIDER_RUN_SPEED },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_HIDER_HEALTH,
    combat: {
      damage: values.SPIDER_HIDER_DAMAGE,
      attackPeriod: values.SPIDER_HIDER_ATTACK_PERIOD,
      retarget: { period: retargetPeriod, dist: values.SPIDER_WARRIOR_TARGET_DIST },
    },
    // SGspider shield: health:SetAbsorptionAmount(SPIDER_HIDER_SHELL_ABSORB) until its onexit.
    shellAbsorb: absorptions('shield')[0],
    sanityAura: -values.SANITYAURA_MED,
    halloweenMoonMutation: args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated')[0],
    lunarMutationChance: lastWrite('inst', 'lunar_mutation_chance'),
    recipe: lastWrite('inst', 'recipe'),
    // SoundPath: dontstarve/creatures/cavespider/<event> for the spider_hider tag.
    soundPath: path,
    timelineFrames: { attack: frames('attack') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...spiderContracts(instance),
      create_hider: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'spider_hider', profile, config, signatures };
