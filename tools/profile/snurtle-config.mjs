import { animAssets, archiveName, args, clipSeconds, facings } from './config-helpers.mjs';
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

const { master, replay } = slurtleScenarios('snurtle');

/**
 * prefabs/slurtle.lua makesnurtle: commonfn with the slurtle_snaily shell and slurtlesnailbrain. It flees characters,
 * hides after 10 damage, eats and steals ELEMENTAL food and explodes when it burns.
 */
const profile = {
  ...slurtleSource,
  // Until it has been washed ashore.
  scenes: standardScenes('snurtle', {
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
      armor_slurtleshell: ['armor_slurtleshell.zip'],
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
    'brains/slurtlesnailbrain.lua': [
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'SHIELD_TIME',
      'SEE_FOOD_DIST',
      'HUNGER_TOLERANCE',
    ],
  },
  replayAnimationSeconds: () => clipSeconds(slurtleClips(), 'snurtle'),
  scenarios: [
    { name: 'client', prefab: 'snurtle', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      itemHunger: 7,
      tuning: [
        'SNURTLE_WALK_SPEED',
        'SNURTLE_HEALTH',
        'SNURTLE_EXPLODE_DAMAGE',
        'SNURTLE_DAMAGE_UNTIL_SHIELD',
        'SLURTLE_SHELL_ABSORB',
        'HAUNT_SMALL',
        'HAUNT_COOLDOWN_MEDIUM',
        'HAUNT_PANIC_TIME_SMALL',
      ],
      spawnStubs: ['slurtleslime', 'explode_small_slurtle'],
      steps: [
        // OnInit remembers its home.
        { task: true },
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { event: ['ifnotchanceloot'] },
        // 7 hunger: one slime, 1 left; the second meal makes 8, one more slime.
        { run: ['eater', 'SetOnEatFn', 'self', 'item:rocks:ELEMENTAL'] },
        { run: ['eater', 'SetOnEatFn', 'self', 'item:rocks:ELEMENTAL'] },
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
        { run: ['burnable', 'SetOnIgniteFn', 'self'] },
        { run: ['burnable', 'SetOnExtinguishFn', 'self'] },
        { run: ['explosive', 'SetOnExplodeFn', 'self'] },
      ],
    }),
    // A meal under SPAWN_SLIME_VALUE, and one worth two slimes.
    master('small-meal', 43, {
      itemHunger: 1,
      steps: [{ run: ['eater', 'SetOnEatFn', 'self', 'item:flint:ELEMENTAL'] }],
    }),
    master('big-meal', 44, {
      itemHunger: 12,
      spawnStubs: ['slurtleslime'],
      steps: [{ run: ['eater', 'SetOnEatFn', 'self', 'item:rocks:ELEMENTAL'] }],
    }),
    // idle, then a wander from its home.
    replay('replay-wander', 60, {
      declarations: true,
      locations: { home: [0, 0, 0] },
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
    // A character within RUN_AWAY_DIST: it walks away, idling aloud one walk in three, and stops once they are gone.
    replay('replay-flee', 61, {
      random: 0.3,
      entities: [{ ...attacker, position: [5, 0, 0] }],
      steps: [
        { advance: 4 },
        done('animover'),
        { advance: 21 },
        done('animover'),
        { advance: 10 },
        { removeTarget: 'player' },
        { advance: 10 },
        done('animover'),
        { advance: 3 },
      ],
    }),
    // HUNTER_PARAMS: whoever wears the acid salve is no hunter.
    replay('replay-salve', 62, {
      entities: [{ ...attacker, position: [5, 0, 0], debuffs: ['healingsalve_acidbuff'] }],
      steps: [{ advance: 20 }],
    }),
    // Under DAMAGE_UNTIL_SHIELD: hit_out and back.
    replay('replay-attacked', 63, {
      stategraphOnly: true,
      entities: [attacker],
      steps: [{ advance: 1 }, attacked(5), { advance: 12 }, done('animover'), { advance: 2 }],
    }),
    // 11 damage: shield; attacked there it plays hit_shield, idles and hides again; out two seconds after the last hit.
    replay('replay-shield', 64, {
      entities: [attacker],
      steps: [
        { advance: 1 },
        attacked(11),
        { advance: 40 },
        attacked(5),
        { advance: 10 },
        done('animover'),
        { advance: 70 },
        done('animqueueover'),
        { advance: 5 },
      ],
    }),
    // A hostile projectile hides it, and an epicscare does.
    replay('replay-projectile', 65, {
      steps: [{ advance: 1 }, { event: 'hostileprojectile', data: {} }, { advance: 20 }],
    }),
    replay('replay-scared', 66, {
      steps: [{ advance: 1 }, { event: 'epicscare', data: { duration: 3 } }, { advance: 60 }],
    }),
    // A loose rock: PICKUP through eat_pre at frame 11.
    replay('replay-pickup', 67, {
      ...stealing,
      entities: [{ ...rock, pickableItem: true }],
      steps: [{ advance: 18 }, done('animover'), { advance: 3 }],
    }),
    // EAT through eat_loop's timeout, two to five seconds in (the brain sends it for a rock its inventory holds).
    replay('replay-eat', 68, {
      ...stealing,
      stategraphOnly: true,
      entities: [rock],
      steps: [{ advance: 1 }, { bufferedAction: { name: 'EAT', target: 'rocks' } }, { advance: 110 }],
    }),
    // Hit while it eats: the food drops.
    replay('replay-eat-hit', 69, {
      ...stealing,
      stategraphOnly: true,
      entities: [rock, attacker],
      steps: [
        { advance: 1 },
        { bufferedAction: { name: 'EAT', target: 'rocks' } },
        { advance: 20 },
        attacked(5),
        { advance: 5 },
      ],
    }),
    // Out of a chest and out of the pockets of someone who wears the salve no longer hides: STEAL at frame 11.
    replay('replay-steal-chest', 70, {
      ...stealing,
      entities: [held, chest],
      steps: [{ advance: 25 }, done('animover'), { advance: 3 }],
    }),
    // A `player` without the character tag, whom RunAway ignores: DoAttack, then the dropped rock.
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
          tags: ['_combat', '_health', 'player'],
          health: { dead: false },
          holds: ['held'],
        },
      ],
      steps: [{ advance: 25 }, done('animover'), { advance: 3 }],
    }),
    // The victim moves off before frame 11: no steal.
    replay('replay-steal-gone', 72, {
      ...stealing,
      entities: [held, chest],
      steps: [{ advance: 5 }, { moveTarget: ['held', 6, 0, 0] }, { advance: 20 }, done('animover'), { advance: 1 }],
    }),
    // More than HUNGER_TOLERANCE since lastmeal 0: home, unless it burns.
    replay('replay-home', 73, {
      actions: ['GOHOME'],
      actionResults: true,
      startTick: 2200,
      home: 'mound',
      entities: [mound],
      steps: [{ advance: 10 }, done('animover'), { advance: 1 }],
    }),
    replay('replay-home-burning', 74, {
      actions: ['GOHOME'],
      actionResults: true,
      startTick: 2200,
      home: 'mound',
      entities: [{ ...mound, burning: true }],
      steps: [{ advance: 10 }],
    }),
    replay('replay-freeze', 75, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { advance: 1 },
        { event: 'freeze' },
        { advance: 10 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 12 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 76, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'electrocute', data: {} }, { advance: 60 }, done('animover'), { advance: 2 }],
    }),
    // By name: taunt has no caller; attack has none in a brain that never fights.
    replay('replay-states', 77, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { goToState: 'taunt' },
        { advance: 47 },
        done('animover'),
        { advance: 1 },
        { event: 'doattack' },
        { advance: 25 },
        done('animover'),
        { advance: 1 },
      ],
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
  const { client, master, states, plays, absorptions } = reader(snapshot);
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const files = animAssets(client).map(archiveName);
  const [symbol, shellBuild, shellSymbol] = args(client, 'AnimState', 'OverrideSymbol');
  assertChecks('snurtle', {
    'slurtle bank and build with the snaily shell, four-faced': [
      files.join() === 'slurtle.zip,slurtle_snaily.zip',
      bank === 'slurtle' && build === 'slurtle' && facings(client) === 4,
      symbol === 'shell' && shellBuild === 'slurtle_snaily' && shellSymbol === 'shell',
    ],
    'SGslurtle and slurtlesnailbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGslurtle',
      args(master, 'inst', 'SetBrain')[0] === 'brains/slurtlesnailbrain.lua',
    ],
    'hides and comes out': [
      states('attacked') === 'idle,hit,idle',
      states('shield').includes('shield') && states('shield').includes('shield_end'),
      plays('shield').includes('Play hit_shield'),
      absorptions('shield')[0] === values.SLURTLE_SHELL_ABSORB && absorptions('shield').at(-1) === 0,
      states('projectile').includes('shield'),
      states('scared').includes('shield'),
    ],
    'flees, eats, steals, goes home': [
      states('flee').includes('walk'),
      !states('salve').includes('walk'),
      states('pickup').includes('eat_pre'),
      states('eat').includes('eat_loop'),
      states('steal-chest').includes('steal') && states('steal-player').includes('steal'),
      states('home').includes('action') && !states('home-burning').includes('action'),
    ],
    'freezes, dies': [states('freeze').includes('frozen,thaw'), states('death') === 'idle,death'],
  });
  return slurtleConfig(snapshot, {
    shell: { symbol, archive: `${shellBuild}.zip`, build: shellBuild, sourceSymbol: shellSymbol },
  });
}

export default { prefab: 'snurtle', profile, config, signatures };
