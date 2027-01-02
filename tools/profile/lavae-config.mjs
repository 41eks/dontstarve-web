import { clipCatalog } from './clip-scan.mjs';
import {
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, attacked, player, reader } from './hound-profile.mjs';
import { entered, plays } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'LavaeInstance';
const clips = () => bankClips('anim/lavae.zip', 'lavae');

const tuning = [
  'LAVAE_HEALTH',
  'LAVAE_DAMAGE',
  'LAVAE_ATTACK_RANGE',
  'LAVAE_HIT_RANGE',
  'LAVAE_ATTACK_PERIOD',
  'LAVAE_LIFESPAN',
];
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'lavae',
  master: true,
  seed,
  tuning,
  stategraph: true,
  componentMethods: { health: ['Kill'] },
  state: { snowlevel: 0, wetness: 0 },
  ...options,
});
const replay = (name, seed, { declarations, state, players = [], ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    sourceComponents: ['entitytracker'],
    uiStrings: true, // componentutil.lua reads UI labels.
    players,
    state: { snowlevel: 0, wetness: 0, ...state },
    queries: { freezable: { IsFrozen: false, IsThawing: false } },
    spawnStubs: ['lavae_move_fx'],
    spawnStubMethods: ['SetVariation'],
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 3,
      random: 0.5,
      traceRandom: true,
      replicaHealth: true,
      oldTarget: true,
      startTick: 90,
      requires: [
        'componentutil',
        'physics',
        'mathutil',
        'simutil',
        'components/combat_replica',
        'components/grouptargeter',
      ],
      entities: [],
      ...options,
    },
  });

/** dragonfly.lua OnLavaeSpawn tracks the dragonfly as "mother"; its grouptargeter holds `targets`. */
const mother = (targets = [], position = [0, 0, 0]) => ({
  id: 'dragonfly',
  position,
  health: { dead: false },
  grouptargeter: targets,
});
const track = { componentCall: ['entitytracker', 'TrackEntity', 'mother', 'dragonfly'] };
const forget = { componentCall: ['entitytracker', 'ForgetEntity', 'mother'] };
const playerAt = position => ({ ...player, position });
const other = position => ({ ...player, id: 'player2', position });
/** The runtime replaces the target name in the step, so each step needs its own object. */
const doattack = () => ({ event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] });
const done = (event = 'animover') => ({ animationDone: event });
const reset = [{ advance: 46 }, { advance: 30 }];

const profile = {
  file: 'prefabs/lavae.lua',
  scenes: standardScenes('lavae', {
    chains: ['combat', 'freeze'],
    prefabFiles: [
      'prefabs/lavae.lua',
      'prefabs/lavae_move_fx.lua',
      'prefabs/hound.lua',
      'prefabs/fire.lua',
      'prefabs/firefx_light.lua',
      'prefabs/inv_rocks.lua',
      'prefabs/ash.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      lavae: ['lavae.zip'],
      fire: ['fire.zip'],
      ashes: ['ash.zip'],
      rocks: ['rocks.zip'],
      lavae_move_fx: ['lavae_move_fx.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/wander',
      'behaviours/doaction',
      'behaviours/attackwall',
      'behaviours/standstill',
    ],
  }),
  // lavaebrain.lua uses StandStill without requiring it: other brains have loaded it.
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'behaviours/standstill'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'lavae'),
  scenarios: [
    { name: 'client', prefab: 'lavae', master: false, seed: 42 },
    master('master', 42),
    // Animation completion follows the bank frame counts (idle 31, walk_pre 1, walk_loop 14, walk_pst 1, hit 17, taunt 24,
    // atk_pre 15 + atk 9 + atk_pst 12, death 35, frozen 7, shatter 25, sleep_pre 23, sleep_loop 49, sleep_pst 24). An
    // animover pushed at tick T reaches the graph at T + 1, as SGManager queues events. The engine does not move the
    // lavae here, so the steps move its target.
    // A mother without targets: idle restarts itself after 2 to 4 seconds.
    replay('replay-idle', 60, {
      declarations: true,
      entities: [mother()],
      steps: [track, { advance: 125 }],
    }),
    // No mother: the first retarget sets inst.reset, the brain sends it to a pond within 50, and GOHOME removes it.
    replay('replay-gohome', 61, {
      actions: ['GOHOME'],
      actionResults: true,
      entities: [
        { id: 'pond', position: [20, 0, 0], tags: ['lava'] },
        { id: 'pond2', position: [0, 0, 30], tags: ['lava'] },
        { id: 'far', position: [60, 0, 0], tags: ['lava'] },
      ],
      steps: [...reset, { advance: 24 }, done(), { advance: 1 }],
    }),
    // No pond either: the lavae is its own target.
    replay('replay-gohome-self', 62, {
      actions: ['GOHOME'],
      actionResults: true,
      steps: [...reset, { advance: 24 }, done(), { advance: 1 }],
    }),
    // The pond goes while the lavae hops: DoAction drops the invalid action and the lavae hops again, to itself.
    replay('replay-gohome-lost', 63, {
      actions: ['GOHOME'],
      actionResults: true,
      entities: [{ id: 'pond', position: [20, 0, 0], tags: ['lava'] }],
      steps: [...reset, { advance: 10 }, { removeTarget: 'pond' }, { advance: 27 }, done(), { advance: 1 }],
    }),
    // The mother's target closest to her, not to the lavae: taunt, walk, leap, taunt.
    replay('replay-chase', 64, {
      random: 0.3,
      entities: [playerAt([10, 0, 0]), other([-14, 0, 0]), mother(['player', 'player2'], [1, 0, 0])],
      steps: [
        track,
        { advance: 60 },
        done(),
        { advance: 2 },
        done(),
        { advance: 14 },
        done(),
        { advance: 6 },
        { moveTarget: ['player', 4, 0, 0] },
        { advance: 36 },
        done('animqueueover'),
        { advance: 24 },
        done(),
        { advance: 4 },
      ],
    }),
    // The leap alone, its frames and exit; a freeze during it.
    replay('replay-attack', 65, {
      stategraphOnly: true,
      entities: [playerAt([4, 0, 0]), mother(['player'])],
      steps: [
        track,
        { advance: 1 },
        { target: 'player' },
        doattack(),
        { advance: 36 },
        done('animqueueover'),
        { advance: 24 },
        done(),
        { advance: 110 },
        doattack(),
        { advance: 18 },
        { event: 'freeze' },
        { advance: 2 },
      ],
    }),
    // OnNewTarget listens for the death of a player target only while it is the target; the mother then picks another by
    // weight. Without her the target stays. LockTargetFn is what dragonfly.lua calls.
    replay('replay-target-death', 66, {
      stategraphOnly: true,
      random: 0.8,
      entities: [
        playerAt([4, 0, 0]),
        other([6, 0, 0]),
        { id: 'pig', position: [5, 0, 0], tags: ['_combat', 'pig'], health: { dead: false } },
        mother(['player', 'player2']),
      ],
      steps: [
        track,
        { instanceCall: 'LockTargetFn', args: ['player'] },
        { targetEvent: ['player', 'death'] },
        { targetEvent: ['player', 'death'] },
        { instanceCall: 'LockTargetFn', args: ['pig'] },
        { targetEvent: ['player2', 'death'] },
        { targetEvent: ['pig', 'death'] },
        { instanceCall: 'LockTargetFn', args: ['player'] },
        forget,
        { targetEvent: ['player', 'death'] },
        { advance: 1 },
      ],
    }),
    // KeepTargetFn: within 75 of the mother, and only while there is one.
    replay('replay-keep-target', 67, {
      stategraphOnly: true,
      entities: [playerAt([70, 0, 0]), mother(['player'])],
      steps: [
        track,
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['player', 80, 0, 0] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { moveTarget: ['player', 10, 0, 0] },
        forget,
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
        { advance: 1 },
      ],
    }),
    // attacked: hit, again during hit (not busy), never while taunting.
    replay('replay-attacked', 68, {
      stategraphOnly: true,
      entities: [playerAt([10, 0, 0]), mother()],
      steps: [
        track,
        { advance: 1 },
        attacked(),
        { advance: 5 },
        attacked(),
        { advance: 17 },
        done(),
        { advance: 2 },
        { goToState: 'taunt' },
        { advance: 3 },
        attacked(),
        { advance: 21 },
        done(),
        { advance: 2 },
      ],
    }),
    // Frozen: attacked breaks out into hit. Frozen again, thawed: unfreeze kills it, and death shatters it.
    replay('replay-freeze', 69, {
      stategraphOnly: true,
      entities: [playerAt([10, 0, 0]), mother()],
      steps: [
        track,
        { advance: 1 },
        { event: 'freeze' },
        { advance: 7 },
        attacked(),
        { advance: 17 },
        done(),
        { advance: 2 },
        { event: 'freeze' },
        { advance: 7 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 26 },
      ],
    }),
    // Unfrozen without thawing, and dying frozen.
    replay('replay-frozen-death', 70, {
      stategraphOnly: true,
      entities: [mother()],
      steps: [
        track,
        { advance: 1 },
        { event: 'freeze' },
        { advance: 4 },
        { event: 'unfreeze' },
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 2 },
      ],
    }),
    replay('replay-death', 71, {
      stategraphOnly: true,
      entities: [mother()],
      steps: [track, { advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 36 }],
    }),
    // The sleep states. The lavae has no sleeper, so only something else pushing gotosleep reaches them.
    replay('replay-sleep', 72, {
      stategraphOnly: true,
      entities: [mother()],
      steps: [
        track,
        { advance: 1 },
        { event: 'gotosleep' },
        { advance: 23 },
        done(),
        { advance: 4 },
        { event: 'onwakeup' },
        { advance: 24 },
        done(),
        { advance: 2 },
      ],
    }),
    // Walking on snow: the sizzle each loop, a trail puff every 3 frames across loops, five different variations in a row.
    replay('replay-walk-snow', 73, {
      stategraphOnly: true,
      random: 0.3,
      state: { snowlevel: 0.2 },
      entities: [mother()],
      steps: [
        track,
        { advance: 1 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 2 },
        done(),
        { advance: 14 },
        done(),
        { advance: 14 },
        done(),
        { advance: 4 },
        { locomotor: ['Stop'] },
        { advance: 2 },
        done(),
        { advance: 2 },
      ],
    }),
    // On wet ground, and with no puff drawn.
    replay('replay-walk-wet', 74, {
      stategraphOnly: true,
      state: { wetness: 16 },
      entities: [mother()],
      steps: [track, { advance: 1 }, { locomotor: ['WalkInDirection', 0] }, { advance: 2 }, done(), { advance: 8 }],
    }),
    // A haunt panics it: PanicTrigger runs before anything but the reset.
    replay('replay-haunt-panic', 75, {
      entities: [mother()],
      steps: [track, { advance: 2 }, { run: ['hauntable', 'SetOnHauntFn', 'self'], capture: true }, { advance: 40 }],
    }),
    // A wall in front: AttackWall leaps at it once its cooldown allows.
    replay('replay-wall', 76, {
      entities: [{ id: 'wall', position: [1, 0, 0], tags: ['wall', '_combat'], health: { dead: false } }, mother()],
      steps: [track, { advance: 160 }],
    }),
    // OnCollide ignites what burns and has no fuel.
    replay('replay-collide', 77, {
      stategraphOnly: true,
      entities: [
        { id: 'tree', position: [1, 0, 0], burning: false },
        { id: 'firepit', position: [1, 0, 1], burning: false, fueled: true },
        { id: 'rock', position: [0, 0, 1] },
        { id: 'gone', position: [0, 0, 1], burning: false },
        mother(),
      ],
      steps: [
        { removeTarget: 'gone' },
        ...['tree', 'firepit', 'rock', 'gone'].map(collide => ({ collide, velocity: [5.5, 0, 0] })),
        { advance: 1 },
      ],
    }),
    // selfdestruct kills it; another timer does not.
    replay('replay-selfdestruct', 78, {
      stategraphOnly: true,
      entities: [mother()],
      steps: [
        track,
        { event: 'timerdone', data: { name: 'other' } },
        { event: 'timerdone', data: { name: 'selfdestruct' } },
        { advance: 1 },
      ],
    }),
    // Asleep it goes only once reset.
    replay('replay-entitysleep', 79, {
      stategraphOnly: true,
      entities: [mother()],
      steps: [{ event: 'entitysleep' }, { advance: 46 }, { event: 'entitysleep' }, { advance: 1 }],
    }),
  ],
  typeImports: [
    [instance, '../lavae'],
    ['CombatInst', '../../../componets/src/combat'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const { client, master, replay, calls, spawned, visits } = reader(snapshot);
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const bankClipTable = clips();
  const catalog = clipCatalog({ plays: snapshot.clipPlays, bankClips: bankClipTable, facings: facings(client) });
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [retargetPeriod, retarget] = args(master, 'components.combat', 'SetRetargetFunction');
  const operations = (name, kind) => replay(name).replay.operations.filter(op => op.kind === kind);
  const results = name => operations(name, 'actionResult').map(op => op.args[0]);
  const returned = name => operations(name, 'return').map(op => op.args[0]);
  const targets = name =>
    calls(name, 'components.combat', 'SetTarget')
      .map(([target]) => target)
      .join();
  const loot = name =>
    ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === name).args[1];
  const names = name => loot(name).map(([prefab, chance]) => `${prefab}:${chance}`);
  const puffs = replay('walk-snow')
    .replay.operations.filter(op => op.name === 'SetVariation' && op.kind === 'call')
    .map(op => ({ tick: op.tick, args: op.args }));
  const [timer, lifespan] = args(master, 'components.timer', 'StartTimer');
  assertChecks('lavae', {
    'lavae bank and build in one archive, six-faced, idle once': [
      bank === 'lavae' && build === 'lavae',
      facings(client) === 6,
      JSON.stringify(args(client, 'AnimState', 'PlayAnimation')) === '["idle"]',
      Object.keys(catalog.clipsNotInBank).length === 0,
    ],
    'SGlavae from idle and lavaebrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGlavae',
      graph.initialState === 'idle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/lavaebrain.lua',
    ],
    'LAVAE_* stats': [
      args(master, 'components.health', 'SetMaxHealth')[0] === values.LAVAE_HEALTH,
      args(master, 'components.combat', 'SetDefaultDamage')[0] === values.LAVAE_DAMAGE,
      args(master, 'components.combat', 'SetAttackPeriod')[0] === values.LAVAE_ATTACK_PERIOD,
      args(master, 'components.combat', 'SetRange').join() ===
        [values.LAVAE_ATTACK_RANGE, values.LAVAE_HIT_RANGE].join(),
      retargetPeriod === 3 && retarget.name === 'RetargetFn',
      timer === 'selfdestruct' && lifespan === values.LAVAE_LIFESPAN,
    ],
    'five houndfires, or two and three rocks': [
      names('lavae_lava').join() === Array(5).fill('houndfire:1').join(),
      names('lavae_frozen').join() === ['houndfire:1', 'houndfire:1', 'rocks:1', 'rocks:1', 'rocks:1'].join(),
    ],
    'idle restarts itself': [new Set(entered(replay('idle'))).size === 1, entered(replay('idle')).length > 1],
    'go home to a pond, else to itself': [
      ...['gohome', 'gohome-self', 'gohome-lost'].map(
        name => results(name).join() === 'true' && calls(name, 'inst', 'Remove').length === 1,
      ),
      entered(replay('gohome')).join() === 'idle,idle,gohome',
      entered(replay('gohome-lost')).join() === 'idle,idle,gohome,gohome',
    ],
    'chase: taunt, walk, leap, taunt': [
      targets('chase') === 'player',
      entered(replay('chase')).join() === 'idle,taunt,idle,walk_start,walk,walk,attack,taunt,idle',
      JSON.stringify(calls('chase', 'components.combat', 'DoAttack')) === '[["player"]]',
    ],
    'leap: atk_pre, atk, atk_pst': [
      plays(replay('attack')).slice(1, 4).join() === 'Play atk_pre,Push atk loop,Push atk_pst' ||
        plays(replay('attack')).slice(1, 4).join() === 'Play atk_pre,Push atk,Push atk_pst',
      JSON.stringify(calls('attack', 'Physics', 'SetMotorVelOverride')) === '[[20,0,0],[20,0,0]]',
      entered(replay('attack')).join() === 'idle,attack,taunt,idle,idle,attack,frozen',
    ],
    'the mother chooses another target when a player target dies': [
      targets('target-death') === 'player,player2,pig,player',
    ],
    'the target is kept within 75 of the mother': [JSON.stringify(returned('keep-target')) === '[true,false,false]'],
    'hit unless busy, frozen included': [
      entered(replay('attacked')).join() === 'idle,hit,hit,idle,taunt,idle',
      entered(replay('freeze')).join() === 'idle,frozen,hit,idle,frozen,thaw,thaw_break',
      entered(replay('frozen-death')).join() === 'idle,frozen,thaw_break',
      entered(replay('death')).join() === 'idle,death',
    ],
    'a puff every 3 frames, five variations before one repeats': [
      puffs.length >= 10,
      puffs.every(({ args: [variation] }, i) => !puffs.slice(Math.max(0, i - 4), i).some(p => p.args[0] === variation)),
      spawned('walk-wet').length === 0,
    ],
    'panic, wall, fire, timer, sleep': [
      entered(replay('haunt-panic')).join() === 'idle,walk_start',
      visits('wall', 'AttackWall').some(visit => visit.after === 'SUCCESS'),
      calls('collide', 'target.tree.burnable', 'Ignite').length === 1,
      calls('collide', 'target.firepit.burnable', 'Ignite').length === 0,
      calls('selfdestruct', 'components.health', 'Kill').length === 1,
      calls('entitysleep', 'inst', 'Remove').length === 1,
    ],
  });
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  return {
    prefab: snapshot.prefab,
    archive: `${bank}.zip`,
    bank,
    build,
    facings: facings(client),
    ...catalog,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    clipSeconds: clipSeconds(new Map([...bankClipTable].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    light: {
      radius: args(client, 'Light', 'SetRadius')[0],
      falloff: args(client, 'Light', 'SetFalloff')[0],
      intensity: args(client, 'Light', 'SetIntensity')[0],
      colour: args(client, 'Light', 'SetColour'),
    },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: values.LAVAE_HEALTH,
    fireDamageScale: written(master, 'components.health', 'fire_damage_scale'),
    combat: {
      damage: values.LAVAE_DAMAGE,
      attackRange: values.LAVAE_ATTACK_RANGE,
      hitRange: values.LAVAE_HIT_RANGE,
      attackPeriod: values.LAVAE_ATTACK_PERIOD,
      retargetPeriod,
    },
    selfdestruct: { name: timer, time: lifespan },
    lootTables: { lavae_lava: loot('lavae_lava'), lavae_frozen: loot('lavae_frozen') },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      ...(shatterSymbol !== undefined && typeof shatterSymbol === 'string' && { shatterSymbol }),
      shatterOffset,
    },
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
  };
}

function signatures(snapshot) {
  const inst = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      OnCollide: { parameters: [instance, 'PrefabInstance | undefined'], returnType: 'void' },
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
      KeepTargetFn: { parameters: [instance, 'CombatInst'], returnType: 'boolean' },
      LockTarget: { parameters: [instance, 'CombatInst | undefined'], returnType: 'void' },
      OnNewTarget: {
        parameters: [instance, '{ readonly target?: CombatInst; readonly oldtarget?: CombatInst }'],
        returnType: 'void',
      },
      OnEntitySleep: inst,
      OnTimerDone: { parameters: [instance, '{ readonly name: string }'], returnType: 'void' },
    },
  });
}

export default { prefab: 'lavae', profile, config, signatures };
