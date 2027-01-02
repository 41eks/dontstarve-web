import { animAssets, archiveName, args, clipSeconds, facings, ops } from './config-helpers.mjs';
import {
  assertChecks,
  attacked,
  attacker,
  chest,
  componentMethods,
  done,
  held,
  mound,
  reader,
  rock,
  signatures,
  slurtleClips,
  slurtleConfig,
  slurtleScenarios,
  slurtleSource,
  stealing,
} from './slurtle-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const { master, replay } = slurtleScenarios('slurtle');

/** Someone two units off, within SLURTLE_ATTACK_DIST. */
const near = { ...attacker, position: [2, 0, 0] };

/**
 * prefabs/slurtle.lua makeslurtle: commonfn with the build's own shell and slurtlebrain. It fights back, hides after 150
 * damage, eats and steals ELEMENTAL food, picks avocado bushes and explodes when it burns.
 */
const profile = {
  ...slurtleSource,
  // Until it has been washed ashore.
  scenes: standardScenes('slurtle', {
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    sinkFor: 400,
    prefabFiles: [
      'prefabs/slurtle.lua',
      'prefabs/slurtleslime.lua',
      'prefabs/slurtle_shellpieces.lua',
      'prefabs/hats.lua',
      'prefabs/armor_snurtleshell.lua',
      'prefabs/explode_small.lua',
      'prefabs/meats.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      slurtle: ['slurtle.zip'],
      slurtle_slime: ['slurtle_slime.zip'],
      slurtle_shellpieces: ['slurtle_shellpieces.zip'],
      explode: ['explode.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/standstill',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/useshield',
      'behaviours/wander',
      'behaviours/chaseandattack',
    ],
  }),
  brainConstants: {
    'brains/slurtlebrain.lua': ['MAX_CHASE_TIME', 'MAX_CHASE_DIST', 'SHIELD_TIME', 'SEE_FOOD_DIST', 'HUNGER_TOLERANCE'],
  },
  replayAnimationSeconds: () => clipSeconds(slurtleClips(), 'slurtle'),
  scenarios: [
    { name: 'client', prefab: 'slurtle', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      itemHunger: 7,
      tuning: [
        'SLURTLE_WALK_SPEED',
        'SLURTLE_HEALTH',
        'SLURTLE_EXPLODE_DAMAGE',
        'SLURTLE_DAMAGE',
        'SLURTLE_ATTACK_DIST',
        'SLURTLE_ATTACK_PERIOD',
        'SLURTLE_DAMAGE_UNTIL_SHIELD',
        'SLURTLE_SHELL_ABSORB',
        'HAUNT_SMALL',
        'HAUNT_COOLDOWN_MEDIUM',
        'HAUNT_PANIC_TIME_SMALL',
      ],
      spawnStubs: ['slurtleslime', 'explode_small_slurtle'],
      // OnInit, being hit, a meal and the fire; the snurtle's recordings run the rest of commonfn's callbacks.
      steps: [
        { task: true },
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { event: ['ifnotchanceloot'] },
        { run: ['eater', 'SetOnEatFn', 'self', 'item:rocks:ELEMENTAL'] },
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
        { run: ['burnable', 'SetOnIgniteFn', 'self'] },
        { run: ['burnable', 'SetOnExtinguishFn', 'self'] },
        { run: ['explosive', 'SetOnExplodeFn', 'self'] },
      ],
    }),
    replay('replay-wander', 60, {
      declarations: true,
      steps: [
        { advance: 59 },
        done('animover'),
        { advance: 30 },
        done('animover'),
        { advance: 30 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // A character nearby is no reason to act: only being hit makes it fight.
    replay('replay-ignore', 61, { entities: [near], steps: [{ advance: 20 }] }),
    // Under DAMAGE_UNTIL_SHIELD: hit_out, cut short by its bite, and another bite SLURTLE_ATTACK_PERIOD later.
    replay('replay-fight', 62, {
      entities: [near],
      steps: [{ advance: 1 }, attacked(100), { advance: 35 }, done('animover'), { advance: 118 }],
    }),
    // Out of reach: it walks after its target, and gives up when they are gone.
    replay('replay-chase', 63, {
      entities: [{ ...attacker, position: [10, 0, 0] }],
      steps: [
        { advance: 1 },
        { target: 'player' },
        { advance: 50 },
        done('animover'),
        { advance: 25 },
        done('animover'),
        { advance: 15 },
        { removeTarget: 'player' },
        { advance: 12 },
        done('animover'),
        { advance: 3 },
      ],
    }),
    // More than 150 damage: the shield comes before the fight, and the bite after it.
    replay('replay-shield', 64, {
      entities: [near],
      steps: [
        { advance: 1 },
        attacked(151),
        { advance: 40 },
        attacked(5),
        { advance: 10 },
        done('animover'),
        { advance: 70 },
        done('animqueueover'),
        { advance: 50 },
      ],
    }),
    replay('replay-projectile', 65, {
      steps: [{ advance: 1 }, { event: 'hostileprojectile', data: {} }, { advance: 20 }],
    }),
    // IsFoodValid: PICKUP through eat_pre at frame 11.
    replay('replay-pickup', 67, {
      ...stealing,
      entities: [{ ...rock, pickableItem: true }],
      steps: [{ advance: 18 }, done('animover'), { advance: 3 }],
    }),
    // A rock that fell five seconds ago is left alone.
    replay('replay-fresh', 68, {
      ...stealing,
      entities: [{ ...rock, pickableItem: true, timeAlive: 5 }],
      steps: [{ advance: 18 }],
    }),
    replay('replay-steal-chest', 70, {
      ...stealing,
      entities: [held, chest],
      steps: [{ advance: 25 }, done('animover'), { advance: 3 }],
    }),
    // Whoever has an inventory: thief.lua hits them and drops the rock.
    replay('replay-steal-player', 71, {
      ...stealing,
      entities: [
        held,
        {
          id: 'player',
          prefab: 'wilson',
          position: [1, 0, 0],
          timeAlive: 0,
          debuffs: [],
          tags: ['_combat', '_health', '_inventory', 'player'],
          health: { dead: false },
          holds: ['held'],
        },
      ],
      steps: [{ advance: 25 }, done('animover'), { advance: 3 }],
    }),
    // STEALFOOD_CANT_TAGS: not from its own kind.
    replay('replay-steal-kin', 72, {
      ...stealing,
      entities: [held, { ...chest, tags: ['_container', 'slurtle'] }],
      steps: [{ advance: 20 }],
    }),
    // An avocado bush: PICK through steal at frame 11, once.
    replay('replay-pick', 73, {
      actions: ['PICK'],
      actionResults: true,
      entities: [
        {
          id: 'bush',
          prefab: 'rock_avocado_bush',
          position: [1, 0, 0],
          timeAlive: 0,
          noncombat: true,
          debuffs: [],
          tags: ['plant', 'slurtlepickable'],
          pickable: true,
        },
      ],
      steps: [{ advance: 25 }, done('animover'), { advance: 3 }],
    }),
    replay('replay-home', 74, {
      actions: ['GOHOME'],
      actionResults: true,
      startTick: 2200,
      home: 'mound',
      entities: [mound],
      steps: [{ advance: 10 }, done('animover'), { advance: 1 }],
    }),
    replay('replay-death', 78, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 33 },
        done('animover'),
        { advance: 1 },
      ],
    }),
  ],
};

function config(snapshot) {
  const { client, master, states, plays, absorptions, calls } = reader(snapshot);
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  assertChecks('slurtle', {
    'slurtle bank and build with their own shell, four-faced': [
      animAssets(client).map(archiveName).join() === 'slurtle.zip,slurtle_snaily.zip',
      bank === 'slurtle' && build === 'slurtle' && facings(client) === 4,
      ops(client, 'AnimState', 'OverrideSymbol').length === 0,
    ],
    'SGslurtle and slurtlebrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGslurtle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/slurtlebrain.lua',
    ],
    'fights back': [
      states('ignore') === 'idle',
      states('fight') === 'idle,hit,attack,idle,attack',
      calls('fight', 'components.combat', 'SetTarget').length > 0,
      states('chase').includes('walk_start,walk'),
    ],
    'hides after more than SLURTLE_DAMAGE_UNTIL_SHIELD': [
      !states('fight').includes('shield'),
      states('shield').includes('shield') && states('shield').includes('shield_end'),
      plays('shield').includes('Play hit_shield'),
      absorptions('shield')[0] === values.SLURTLE_SHELL_ABSORB,
      states('projectile').includes('shield'),
    ],
    'eats, steals, picks, goes home, dies': [
      states('pickup').includes('eat_pre') && !states('fresh').includes('eat_pre'),
      states('steal-chest').includes('steal') && states('steal-player').includes('steal'),
      !states('steal-kin').includes('steal') && states('pick').includes('steal'),
      states('home').includes('action'),
      states('death') === 'idle,death',
    ],
  });
  return slurtleConfig(snapshot, {
    combat: {
      range: args(master, 'components.combat', 'SetRange')[0],
      damage: args(master, 'components.combat', 'SetDefaultDamage')[0],
      attackPeriod: args(master, 'components.combat', 'SetAttackPeriod')[0],
    },
  });
}

export default { prefab: 'slurtle', profile, config, signatures };
