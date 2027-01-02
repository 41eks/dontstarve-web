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
/** spider.lua moon_assets: ds_spider_basic, the spider_moon bank and ds_spider_moon build, and its boat hop. */
const archives = ['ds_spider_basic', 'ds_spider_moon', 'ds_spider_moon_boat_jump'];
const bank = 'spider_moon';
const { master, replay } = spiderScenarios('spider_moon', archives, bank);
/** DoSpikeAttack's moonspider_spike: a stub whose position, SetOwner and spike symbol are recorded. */
const spike = { spawn: ['moonspider_spike'], spawnMethods: ['SetOwner'], spawnAnimState: true };

const tuning = [
  ...commonTuning,
  'SPIDER_MOON_HEALTH',
  'SPIDER_MOON_DAMAGE',
  'SPIDER_MOON_SPIKE_DAMAGE',
  'SPIDER_MOON_ATTACK_PERIOD',
  'SPIDER_WARRIOR_ATTACK_RANGE',
  'SPIDER_WARRIOR_HIT_RANGE',
  'SPIDER_WARRIOR_MELEE_RANGE',
  'SPIDER_WARRIOR_TARGET_DIST',
  'SPIDER_HIDER_WALK_SPEED',
  'SPIDER_HIDER_RUN_SPEED',
  'SANITYAURA_MED',
];

/** What its standard scenes load. */
const sceneOptions = {
  prefabFiles: [
    'prefabs/spider.lua',
    'prefabs/meats.lua',
    'prefabs/silk.lua',
    'prefabs/spidergland.lua',
    'prefabs/moonspider_spike.lua',
  ],
  animations: {
    spider_moon: ['ds_spider_basic.zip', 'ds_spider_moon.zip'],
    monstermeat: ['meat_monster.zip'],
    silk: ['silk.zip'],
    spider_gland: ['spider_gland.zip'],
    spider_spike: ['spider_spike.zip'],
  },
  // Its brain uses behaviours that other brains load.
  extraModules: ['behaviours/faceentity', 'behaviours/follow'],
};

/**
 * prefabs/spider.lua: create_moon → create_common("spider_moon", "ds_spider_moon", "spider_moon",
 * spider_moon_common_init) (spider_white's web symbol, scale 1.25, lunar_aligned and soulless), then the moon spider's
 * stats, WarriorRetarget every second, the medium aura, DoSpikeAttack and LoadCorpseData, the mutator_moon recipe and
 * the graph memory that keeps it from leaving a corpse or mutating. create_common and the shared callbacks are the
 * spider profile's (spider-config.mjs); these scenarios record the moon spider's own values and its SGspider branches
 * (spike_attack, spike_attack_pst, hit).
 */
const profile = {
  file: 'prefabs/spider.lua',
  scenes: [
    ...standardScenes('spider_moon', {
      chains: ['combat', 'freeze', 'setOnFire', 'sinking'],
      sinkFor: 400,
      ...sceneOptions,
    }),
    ...standardScenes('spider_moon', {
      chains: ['hiredCombat'],
      // Its spikes come up around what is out of its reach, and most miss: with this seed enough of them hit.
      seed: 5,
      // Webber's tags (prefabs/webber.lua). His gift wins over every spider within 15.
      gift: 'monstermeat',
      leaderTags: ['spiderwhisperer', 'playermonster', 'monster'],
      nearAt: [-16, 0, 0],
      // Six spikes of 10, up to three of them each 3 s, before it gives up the chase.
      fight: 720,
      ...sceneOptions,
    }),
  ],
  requires: spiderRequires,
  brainConstants: spiderBrainConstants,
  scenarios: [
    { name: 'client', prefab: 'spider_moon', master: false, seed: 42, componentMethods },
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
      ],
    }),
    // Wander, as replay-wander of the spider: the walk sounds take SoundPath's spider_moon creature.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 83 },
        { animationDone: 'animover' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // A character five units away, beyond SPIDER_WARRIOR_MELEE_RANGE 3 and inside the attack range 6: WarriorRetarget
    // (period 1) finds it, the battle cry taunts, and doattack enters spike_attack (hide; Attack and attack_grunt at
    // frame 2, DoSpikeAttack at the target's position at 14), whose animover enters spike_attack_pst (hit_shield, then
    // unhide), whose animqueueover idles.
    replay('replay-spike', 61, {
      ...spike,
      // DoSpikeAttack's bounded draws (shuffleArray, math.random(2, 4)); the world replay fixes math.random() at .5.
      traceRandom: true,
      entities: [{ ...player, position: [5, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 12 },
        { animationDone: 'animqueueover' },
        { advance: 3 },
      ],
    }),
    // A character two units away, inside the melee range: doattack enters attack.
    replay('replay-melee', 62, {
      ...spike,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        { advance: 62 },
        { animationDone: 'animover' },
        { advance: 50 },
        { animationDone: 'animover' },
        { advance: 3 },
      ],
    }),
    // attacked while idle: a moon spider plays hit (it can still attack), not hit_stunlock.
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
    // attacked in spike_attack: its attack tag keeps it there.
    replay('replay-attacked-spiking', 64, {
      ...spike,
      stategraphOnly: true,
      entities: [{ ...player, position: [5, 0, 0] }],
      steps: [
        { goToState: 'spike_attack', dataTarget: 'player' },
        { advance: 1 },
        { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 2 },
      ],
    }),
    // spike_attack keeps the position the target had on entry: the target leaves, and frame 14 still spikes there.
    replay('replay-spike-target-removed', 67, {
      ...spike,
      // DoSpikeAttack's bounded draws (shuffleArray, math.random(2, 4)); the world replay fixes math.random() at .5.
      traceRandom: true,
      stategraphOnly: true,
      entities: [{ ...player, position: [5, 0, 0] }],
      steps: [
        { goToState: 'spike_attack', dataTarget: 'player' },
        { advance: 5 },
        { removeTarget: 'player' },
        { advance: 14 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // death with the spider_moon die sound, into corpse. Not recorded: corpse frame 1 (TryReplaceWithCorpsePrefab),
    // where sg.mem.nocorpse finds no corpse prefab (EntityHasCorpse) and the spider takes NOCLICK, stops persisting and
    // erodes: ErodeAway runs a thread (inst:StartThread), which the replay engine lacks.
    replay('replay-death', 65, {
      stategraphOnly: true,
      steps: [
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 36 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // startleashing under a leader that can learn but does not know mutator_moon: the ds_spider_moon happy face.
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
  ],
  // The port's SpiderInstance and the shared signatures' types.
  typeImports: [[instance, '../spider'], ['Vector3', 'three'], ...spiderTypeImports],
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
  const aura = returned(master, 'components.sanityaura', 'aurafn');
  const clips = spiderClips(archives, bank);
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) });
  const path = 'turnoftides/creatures/together/spider_moon/';
  const spikes = name =>
    replay(name).replay.operations.filter(op => op.name === 'SpawnPrefab' && op.args[0] === 'moonspider_spike');
  const spikeOps = (name, target, method) =>
    replay(name).replay.operations.filter(
      op => op.entity !== 1 && op.target === target && op.name === method && op.kind === 'call',
    );
  const checks = {
    'spider_moon bank in ds_spider_moon, ds_spider_moon build, four-faced': [
      JSON.stringify(files) === JSON.stringify(archives.map(archive => `${archive}.zip`)),
      animBank === bank && build === 'ds_spider_moon',
      JSON.stringify(initialPlay) === '["idle"]',
      facings(client) === 4,
      tags(client).includes('spider_moon'),
    ],
    'spider_moon_common_init: spider_white web, scale 1.25, lunar_aligned and soulless': [
      args(client, 'AnimState', 'OverrideSymbol').join() === 'web,spider_white,web',
      args(client, 'Transform', 'SetScale').join() === '1.25,1.25,1.25',
      tags(client).includes('lunar_aligned') && tags(client).includes('soulless'),
    ],
    'SGspider and spiderbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGspider',
      args(master, 'inst', 'SetBrain')[0] === 'brains/spiderbrain.lua',
    ],
    'SPIDER_MOON_* stats over create_common': [
      last('components.health', 'SetMaxHealth')[0] === values.SPIDER_MOON_HEALTH,
      last('components.combat', 'SetDefaultDamage')[0] === values.SPIDER_MOON_DAMAGE,
      last('components.combat', 'SetAttackPeriod')[0] === values.SPIDER_MOON_ATTACK_PERIOD,
      attackRange === values.SPIDER_WARRIOR_ATTACK_RANGE && hitRange === values.SPIDER_WARRIOR_HIT_RANGE,
      retargetPeriod === 1 && retarget.name === 'WarriorRetarget',
      lastWrite('components.locomotor', 'walkspeed') === values.SPIDER_HIDER_WALK_SPEED,
      lastWrite('components.locomotor', 'runspeed') === values.SPIDER_HIDER_RUN_SPEED,
      lastWrite('components.sanityaura', 'aura') === -values.SANITYAURA_MED,
      lastWrite('inst', 'recipe') === 'mutator_moon',
      lastWrite('inst', 'save_in_foreign_childspawner') === true,
    ],
    'aura: -SANITYAURA_MED, none for a spiderwhisperer': [aura[0] === -values.SANITYAURA_MED, aura[1] === 0],
    'wander walks with the spider_moon sounds': [
      entered(replay('wander')).join() === 'idle,premoving,moving,moving',
      sounds(replay('wander')).every(sound => sound.startsWith(path)),
    ],
    'spike beyond the melee range: spike_attack spikes at frame 14, then spike_attack_pst and idle': [
      entered(replay('spike')).includes('spike_attack'),
      entered(replay('spike'))
        .slice(entered(replay('spike')).indexOf('spike_attack'))
        .join() === 'spike_attack,spike_attack_pst,idle',
      combatCalls('spike', 'StartAttack').length === 1,
      JSON.stringify(frames('spike_attack')) === '[2,2,14]',
      spikes('spike').length >= 2 && spikes('spike').length <= 4,
      spikeOps('spike', 'inst', 'SetOwner').length === spikes('spike').length,
      sounds(replay('spike')).includes(`${path}Attack`) && sounds(replay('spike')).includes(`${path}attack_grunt`),
    ],
    'a target removed mid-spike: frame 14 still spikes at its entry position': [
      spikes('spike-target-removed').length >= 2,
      entered(replay('spike-target-removed')).join() === 'idle,spike_attack,spike_attack_pst',
    ],
    'melee inside the melee range: attack': [
      entered(replay('melee')).includes('attack'),
      !entered(replay('melee')).includes('spike_attack'),
      spikes('melee').length === 0,
    ],
    'attacked: hit, not hit_stunlock; not while spiking': [
      entered(replay('attacked')).join() === 'idle,hit,idle',
      entered(replay('attacked-spiking')).join() === 'idle,spike_attack',
    ],
    'death with the spider_moon sound': [sounds(replay('death'))[0] === `${path}die`],
    'leashing unlocks mutator_moon and shows the ds_spider_moon happy face': [
      replay('leash').replay.operations.some(op => op.name === 'UnlockRecipe' && op.args.includes('mutator_moon')),
      replay('leash').replay.operations.some(
        op => op.name === 'OverrideSymbol' && op.args.join() === 'face,ds_spider_moon,happy_face',
      ),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported spider_moon configuration: ${failed.join('; ')}`);
  }
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    // The build ds_spider_moon is in ds_spider_moon.zip; spider_moon_common_init's web symbol is spider_white's.
    buildArchive: 'ds_spider_moon.zip',
    webSymbol: { symbol: 'web', build: 'spider_white', archive: 'spider_white.zip' },
    scale: args(client, 'Transform', 'SetScale')[0],
    bank: animBank,
    build,
    initialClip: initialPlay[0],
    facings: facings(client),
    ...catalog,
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    locomotor: { walkspeed: values.SPIDER_HIDER_WALK_SPEED, runspeed: values.SPIDER_HIDER_RUN_SPEED },
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.SPIDER_MOON_HEALTH,
    combat: {
      damage: values.SPIDER_MOON_DAMAGE,
      attackPeriod: values.SPIDER_MOON_ATTACK_PERIOD,
      attackRange,
      hitRange,
      meleeRange: values.SPIDER_WARRIOR_MELEE_RANGE,
      retarget: { period: retargetPeriod, dist: values.SPIDER_WARRIOR_TARGET_DIST },
    },
    // moonspider_spike.lua: the damage each spike deals through its spider's combat.
    spikeDamage: values.SPIDER_MOON_SPIKE_DAMAGE,
    sanityAura: -values.SANITYAURA_MED,
    recipe: lastWrite('inst', 'recipe'),
    // SoundPath: turnoftides/creatures/together/spider_moon/<event> for the spider_moon tag.
    soundPath: path,
    timelineFrames: { spikeAttack: frames('spike_attack'), attack: frames('attack') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...spiderContracts(instance),
      create_moon: { parameters: [], returnType: instance },
      spider_moon_common_init: { parameters: [instance], returnType: 'void' },
      // SGspider spike_attack's frame 14: inst:DoSpikeAttack(the target position spike_attack kept).
      DoSpikeAttack: { parameters: [instance, 'Vector3'], returnType: 'void' },
      // commonstates.lua's corpse mutation: mutant:LoadCorpseData(corpse).
      LoadCorpseData: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
    },
  });
}

export default { prefab: 'spider_moon', profile, config, signatures };
