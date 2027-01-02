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
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, reader } from './hound-profile.mjs';
import { entered, plays, replayOps } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'ShadowtentacleInstance';
const BANK = 'tentacle_arm';
const clips = () => bankClips(`anim/${BANK}.zip`, BANK);
const tuning = ['TENTACLE_HEALTH', 'TENTACLE_DAMAGE', 'TENTACLE_ATTACK_PERIOD', 'SANITYAURA_MED'];

const master = (name, options = {}) => ({ name, master: true, seed: 42, stategraph: true, tuning, ...options });

/** SGshadowtentacle from tick 90, the tentacle at the origin. `replay.combat` runs combat.lua's range and cooldown. */
const replay = (name, { entities = [], ...options }, queries) =>
  master(name, {
    ...(queries && { queries }),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil'],
      entities,
      ...options,
    },
  });

const mob = (id, position, extra = {}) => ({ id, position, tags: ['_combat'], health: { dead: false }, ...extra });
/** ruins_bat.lua onattack: tentacle.owner = owner, then combat:SetTarget(target). */
const raised = target => [{ instanceField: ['owner', 'player'] }, { target }];
const player = mob('player', [3, 0, 0]);
/** taunt past .75 s, attack_pre, then both of attack's hits. */
const strike = [{ advance: 24 }, { animationDone: 'animover' }, { advance: 20 }];
const retract = [{ animationDone: 'animqueueover' }, { advance: 1 }, { animationDone: 'animover' }, { advance: 1 }];

const profile = {
  file: 'prefabs/shadowtentacle.lua',
  scenes: standardScenes('shadowtentacle', {
    chains: ['combat', 'freeze'],
    // `invisible` until it has a target, as the ruins bat gives it one.
    prepare: [{ target: ['subject', 'attacker'] }, { target: ['struck', 'attacker'] }],
    prefabFiles: ['prefabs/shadowtentacle.lua'],
    animations: { tentacle_arm: ['tentacle_arm.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  requires: ['class', 'util'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', { declarations: true }),
    // The struck creature fights the tentacle, which hands its aggro to the bat's owner at each hit.
    replay('replay-attack', {
      entities: [player, mob('pig', [2, 0, 0], { aggro: { self: true } })],
      steps: [...raised('pig'), ...strike, ...retract],
    }),
    // A target that fights another, one that may not target the owner, one without combat, and no owner: no hand-over.
    replay('replay-attack-other', {
      entities: [player, mob('pig', [2, 0, 0], { aggro: { self: false } })],
      steps: [...raised('pig'), ...strike],
    }),
    replay('replay-attack-ally', {
      entities: [player, mob('pig', [2, 0, 0], { aggro: { self: true, canTarget: false } })],
      steps: [...raised('pig'), ...strike],
    }),
    replay('replay-attack-wall', { entities: [player, mob('wall', [2, 0, 0])], steps: [...raised('wall'), ...strike] }),
    replay('replay-attack-unowned', {
      entities: [mob('pig', [2, 0, 0], { aggro: { self: true } })],
      steps: [{ target: 'pig' }, ...strike],
    }),
    // Lost between the hits: the second hit has no target; the attack still plays to its end.
    replay('replay-attack-lost', {
      entities: [player, mob('pig', [2, 0, 0], { aggro: { self: true } })],
      steps: [
        ...raised('pig'),
        { advance: 24 },
        { animationDone: 'animover' },
        { advance: 10 },
        { target: false },
        { advance: 10 },
        ...retract,
      ],
    }),
    // Out of the range of 2, it waits in taunt; once the target is lost, a finished clip retracts it.
    replay('replay-taunt-lost', {
      entities: [player, mob('pig', [2.1, 0, 0])],
      steps: [
        ...raised('pig'),
        { advance: 40 },
        { animationDone: 'animover' },
        { advance: 2 },
        { target: false },
        { animationDone: 'animover' },
        { advance: 1 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // ruins_bat.lua's nil target leaves it in idle, unseen; the constructor's DoTaskInTime(9, inst.Remove) ends it.
    replay('replay-idle', { entities: [player], steps: [{ advance: 60 }] }),
    {
      name: 'master-expired',
      master: true,
      seed: 42,
      taskHandles: true,
      steps: [{ run: ['combat', 'SetKeepTargetFunction', 'self'], capture: true }, { taskAt: 9 }],
    },
    // death only plays its clip; the 9 s task removes it.
    replay('replay-death', { steps: [{ advance: 1 }, { event: 'death' }, { advance: 45 }] }),
    // No handler takes `freeze`, so the CommonStates frozen states are entered here by name.
    replay(
      'replay-frozen',
      {
        steps: [
          { event: 'freeze' },
          { advance: 1 },
          { goToState: 'frozen' },
          { advance: 2 },
          { event: 'onthaw' },
          { advance: 2 },
          { event: 'unfreeze' },
          { advance: 1 },
        ],
      },
      { freezable: { IsThawing: false, IsFrozen: true } },
    ),
  ],
  typeImports: [[instance, '../shadowtentacle']],
};

function config(snapshot) {
  const { client, master: server, 'master-expired': expired, replay: recorded } = reader(snapshot);
  const { tuning: values } = server;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client).map(archiveName);
  const [radius, height] = args(client, 'Physics', 'SetCylinder');
  const [range] = args(server, 'components.combat', 'SetRange');
  const [damage] = args(server, 'components.combat', 'SetDefaultDamage');
  const [attackPeriod] = args(server, 'components.combat', 'SetAttackPeriod');
  const [health] = args(server, 'components.health', 'SetMaxHealth');
  const [aura] = args(server, 'components.sanityaura', 'aura', { kind: 'write' });
  const [lifetime, remove] = args(server, 'inst', 'DoTaskInTime');
  const [stategraph] = args(server, 'inst', 'SetStateGraph');
  const [graph] = snapshot.declarations.stategraphs[0].graphs;
  const [frozenSymbol, frozenBuild] = replayOps(recorded('frozen'), 'AnimState', 'call', 'OverrideSymbol')[0].args;
  const handedOver = name => replayOps(recorded(name), 'target.pig.combat', 'call', 'SetTarget').length;
  const hits = name => replayOps(recorded(name), 'components.combat', 'call', 'DoAttack').length;
  const attack = 'idle,taunt,attack_pre,attack';
  assertChecks('shadowtentacle', {
    'the black build on the tentacle_arm bank': [
      archives.join() === `${bank}.zip,${build}.zip`,
      bank === BANK,
      facings(client) === 1,
    ],
    'tuned health, combat and aura': [
      health === values.TENTACLE_HEALTH,
      damage === values.TENTACLE_DAMAGE,
      attackPeriod === values.TENTACLE_ATTACK_PERIOD,
      aura === -values.SANITYAURA_MED,
    ],
    'no loot, no save, a fixed life': [
      JSON.stringify(args(server, 'components.lootdropper', 'SetLoot')[0]) === '[]' ||
        JSON.stringify(args(server, 'components.lootdropper', 'SetLoot')[0]) === '{}',
      written(server, 'inst', 'persists') === false,
      remove?.name === 'inst.Remove',
    ],
    'SGshadowtentacle from idle': [stategraph === 'SGshadowtentacle', graph.initialState === 'idle'],
    'it strikes twice and is gone': [
      entered(recorded('attack')).join() === `${attack},attack_post`,
      hits('attack') === 2,
      replayOps(recorded('attack'), 'inst', 'call', 'Remove').length === 1,
    ],
    'only a target fighting it, that may target its owner, is handed over at each hit': [
      handedOver('attack') === 2,
      handedOver('attack-lost') === 1,
      ['attack-other', 'attack-ally', 'attack-unowned'].every(name => hits(name) === 2 && handedOver(name) === 0),
    ],
    'out of range it stays in taunt': [entered(recorded('taunt-lost')).join() === 'idle,taunt,attack_post'],
    'without a target it stays unseen until its task': [
      entered(recorded('idle')).join() === 'idle',
      plays(recorded('idle')).length === 1,
      ops(expired, 'inst', 'Remove').length === 1,
    ],
    'nothing handles freeze': [
      entered(recorded('frozen')).join() === 'idle,frozen,thaw,idle',
      !graph.events.some(({ name }) => name === 'freeze'),
      frozenSymbol === 'swap_frozen',
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive: `${bank}.zip`,
    bank,
    build,
    buildArchives: [`${build}.zip`, `${frozenBuild}.zip`],
    facings: 1,
    initialClip,
    loop,
    ...snapshotClips(snapshot, `anim/${bank}.zip`, bank, 1),
    clipSeconds: clipSeconds(clips(), snapshot.prefab),
    tags: tags(client, snapshot.file),
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    physics: { radius, height },
    scale: args(client, 'Transform', 'SetScale')[0],
    multColour: args(client, 'AnimState', 'SetMultColour'),
    stategraph,
    components: firstArgs(ops(server, 'inst', 'AddComponent')),
    health,
    combat: { range, damage, attackPeriod },
    sanityaura: aura,
    lifetime,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      shouldKeepTarget: { parameters: [], returnType: 'boolean' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'shadowtentacle', profile, config, signatures };
