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
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** The ported lightcrab is an item picked up alive, as the rabbit is; until it is ported, its inventory item class. */
const instance = 'ItemEntity';
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, ...options });
/** A replay of the graph alone, from idle, with the commonstates queries answered as for an awake, unfrozen crab. */
const common = (name, seed, steps, freezable = { IsFrozen: false, IsThawing: false }) =>
  master(name, seed, {
    queries: {
      freezable,
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      // On open ground: commonstates.lua onsleep finds no falling reason.
      drownable: { GetFallingReason: 'nil' },
    },
    spawnStubs: ['electrocute_fx'],
    replay: {
      stategraphOnly: true,
      world: true,
      scheduler: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil'],
      entities: [],
      steps: [{ advance: 1 }, ...steps],
    },
  });
const profile = {
  file: 'prefabs/lightcrab.lua',
  scenes: standardScenes('lightcrab', {
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    sinkFor: 400,
    prefabFiles: [
      'prefabs/lightcrab.lua',
      'prefabs/meats.lua',
      'prefabs/lightbulb.lua',
      'prefabs/slurtle_shellpieces.lua',
      'prefabs/ash.lua',
    ],
    animations: { slurtle_shellpieces: ['slurtle_shellpieces.zip'], bulb: ['bulb.zip'], lightcrab: ['lightcrab.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/wander',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/panic',
      'behaviours/avoidelectricfence',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util'],
  typeImports: [[instance, '@dontstarve-web/inventory']],
  brainConstants: ['AVOID_PLAYER_DIST', 'AVOID_PLAYER_STOP', 'SEE_BAIT_DIST'],
  replayAnimationSeconds: () => clipSeconds(bankClips('anim/lightcrab.zip', 'lightcrab'), 'lightcrab'),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      tuning: ['LIGHTCRAB_WALK_SPEED', 'LIGHTCRAB_RUN_SPEED', 'LIGHTCRAB_HEALTH', 'LIGHTCRAB_PERISH_TIME'],
      // The setters' callbacks: cooking with health plays the death sound, the wake test always wakes, and
      // MakeFeedableSmallLivestock's ondropped calls OnDropped, which stuns the crab.
      steps: [
        { run: ['cookable', 'SetOnCookedFn', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        { run: ['inventoryitem', 'SetOnDroppedFn', 'self'] },
      ],
    }),
    // A second seed draws different MakeSmallPropagator values, checked against the preset's ranges.
    master('master-seed', 43),
    // init goes to idle; math.random(10) - 7 picks idle (r <= 1), idle2 (r = 2) or idle3 (r = 3), each back to idle on
    // animover.
    master('replay-idle', 44, {
      declarations: true,
      replay: {
        stategraphOnly: true,
        world: true,
        random: 0.5,
        startTick: 90,
        entities: [],
        steps: [
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 1 },
          { random: 0.85 },
          { animationDone: 'animover' },
          { advance: 1 },
          { animationDone: 'animover' },
          { advance: 1 },
          { random: 0.95 },
          { animationDone: 'animover' },
          { advance: 1 },
          { animationDone: 'animover' },
          { advance: 1 },
        ],
      },
    }),
    // RunAway from a scarytoprey hunter: run_start / run / run_stop with StartRunSound and StopRunSound, whose stop is a
    // DoTaskInTime(0) task; the hunter's removal ends the run.
    master('replay-flee', 45, {
      replay: {
        world: true,
        scheduler: true,
        random: 0.5,
        startTick: 90,
        entities: [{ id: 'hunter', position: [2, 0, 0], tags: ['scarytoprey'] }],
        steps: [
          // idle3 and idle2 (math.random(10) - 7) hold the run until idle; then run_start, run and run again.
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          // run's timeout is its run_loop length: the run state re-enters itself.
          { advance: 30 },
          { removeTarget: 'hunter' },
          { advance: 12 },
          // run_stop's run_pst ends back in idle on animqueueover.
          { animationDone: 'animqueueover' },
          { advance: 3 },
        ],
      },
    }),
    // Wander waits WANDER_TIMING (10 + 10 * random s), then walks: walk_start, walk and walk_stop with the walk sound
    // loop.
    master('replay-wander', 49, {
      replay: {
        world: true,
        scheduler: true,
        random: 0.5,
        startTick: 90,
        entities: [],
        steps: [
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 460 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 200 },
          // walk_stop's walk_pst ends back in idle on animqueueover.
          { animationDone: 'animqueueover' },
          { advance: 3 },
        ],
      },
    }),
    // EatFoodAction finds the bait; eat plays idle3 then eat, and animqueueover clears the action unless
    // math.random() < 0.125 performs it.
    master('replay-eat-refused', 46, {
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        actions: ['EAT'],
        entities: [{ id: 'bait', position: [0.5, 0, 0], tags: ['edible_VEGGIE'], food: true }],
        steps: [{ advance: 2 }, { animationDone: 'animqueueover' }, { advance: 2 }],
      },
    }),
    master('replay-eat', 47, {
      replay: {
        world: true,
        random: 0.01,
        startTick: 90,
        actions: ['EAT'],
        entities: [{ id: 'bait', position: [0.5, 0, 0], tags: ['edible_VEGGIE'], food: true }],
        steps: [{ advance: 2 }, { animationDone: 'animqueueover' }, { advance: 2 }],
      },
    }),
    // Dropped, the crab is stunned (GetRandomWithVariance(6, 2) s) and can be picked up; trapped and stunbomb reach
    // their states, attacked plays hit, and death drops the loot.
    master('replay-stunned-hit-death', 48, {
      replay: {
        stategraphOnly: true,
        world: true,
        random: 0.5,
        startTick: 90,
        requires: ['componentutil'],
        entities: [],
        steps: [
          { drop: true },
          { advance: 200 },
          { random: 0.01 },
          { event: 'attacked', data: { damage: 10 } },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
          { event: 'trapped' },
          { advance: 35 },
          { event: 'stunbomb' },
          { advance: 2 },
          { event: 'death' },
          { advance: 2 },
          { animationDone: 'animover' },
          { advance: 2 },
        ],
      },
    }),
    // CommonStates.AddSleepStates: gotosleep enters sleep, whose animover enters sleeping; onwakeup wakes, whose
    // animover idles.
    common('replay-sleep', 50, [
      { event: 'gotosleep' },
      { advance: 2 },
      { animationDone: 'animover' },
      { advance: 2 },
      { animationDone: 'animover' },
      { advance: 2 },
      { event: 'onwakeup' },
      { advance: 2 },
      { animationDone: 'animover' },
      { advance: 2 },
    ]),
    // CommonStates.AddFrozenStates: freeze (frozen while IsFrozen), onthaw into thaw, unfreeze into hit, whose animover
    // idles.
    common(
      'replay-freeze',
      51,
      [
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 3 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
      { IsFrozen: true, IsThawing: false },
    ),
    // monkeyisland_portal.lua launches the crab into portal_spawn; its onupdate lands it (y <= .1) into hit at once,
    // since the replay entity stands on the ground, and onexit snaps y to 0.
    common('replay-portal-spawn', 53, [
      { goToState: 'portal_spawn' },
      { advance: 2 },
      { animationDone: 'animover' },
      { advance: 2 },
    ]),
    // CommonStates.AddElectrocuteStates: electrocute's loop, its timeout into the pst, whose animover idles.
    common('replay-electrocute', 52, [
      { event: 'electrocute', data: {} },
      { advance: 40 },
      { animationDone: 'animover' },
      { advance: 2 },
    ]),
  ],
};

/** Each replay's entered states, in order, with the tick they were entered at. */
const entered = recording =>
  recording.replay.operations.filter(op => op.kind === 'transition').map(op => `${op.tick}:${op.name}`);

/** The replay recordings by scenario name. */
const replays = snapshot =>
  Object.fromEntries(snapshot.recordings.filter(r => r.replay).map(r => [r.scenario.name, r]));

function config(snapshot) {
  const [client, master, seed] = snapshot.recordings;
  const replay = replays(snapshot);
  const distances = snapshot.declarations.brainConstants;
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/lightcrabbrain.lua');
  const root = brain.trees[0].root;
  const period = Number(root.arguments[1].expression);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  const faces = facings(client);
  const bank_clips = bankClips(animation, bank);
  const { tuning } = master;
  const [pickedUp, pickedUpAlive, nobounce] = ['canbepickedup', 'canbepickedupalive', 'nobounce'].map(name =>
    written(master, 'components.inventoryitem', name),
  );
  const [, , burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const randomLoot = ops(master, 'components.lootdropper', 'AddRandomLoot').map(op => op.args);
  const flee = entered(replay['replay-flee']);
  const eatCommits = name => replay[name].replay.operations.filter(op => op.kind === 'actionCommit').length;
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'lightcrab bank and build in lightcrab.zip, idle once, six-faced': [
      archiveName(animation) === 'lightcrab.zip',
      archives.length === 1,
      bank === 'lightcrab' && build === 'lightcrab',
      initialClip === 'idle' && initialLoop === undefined,
      faces === 6,
    ],
    'SGlightcrab and lightcrabbrain, PriorityNode every .25 s': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGlightcrab',
      args(master, 'inst', 'SetBrain')[0] === 'brains/lightcrabbrain.lua',
      root.call === 'PriorityNode' && period === 0.25,
    ],
    'idle picks idle, idle2 and idle3': [
      ['idle', 'idle2', 'idle3'].every(name =>
        entered(replay['replay-idle']).some(entry => entry.endsWith(`:${name}`)),
      ),
    ],
    'flee runs from the hunter, re-enters run on its timeout and stops': [
      ['run_start', 'run', 'run_stop', 'idle'].every(name => flee.some(entry => entry.endsWith(`:${name}`))),
      flee.filter(entry => entry.endsWith(':run')).length >= 3,
    ],
    'wander walks and stops': [
      ['walk_start', 'walk', 'walk_stop'].every(name =>
        entered(replay['replay-wander']).some(entry => entry.endsWith(`:${name}`)),
      ),
    ],
    'eat performs the action only under math.random() < 0.125': [
      eatCommits('replay-eat') === 1,
      eatCommits('replay-eat-refused') === 0,
    ],
    'stunned, hit, trapped and death': [
      ['stunned', 'hit', 'trapped', 'death'].every(name =>
        entered(replay['replay-stunned-hit-death']).some(entry => entry.endsWith(`:${name}`)),
      ),
    ],
    'common sleep, frozen, electrocute and portal_spawn states': [
      ['sleep', 'sleeping', 'wake'].every(name => entered(replay['replay-sleep']).some(e => e.endsWith(`:${name}`))),
      ['frozen', 'thaw', 'hit'].every(name => entered(replay['replay-freeze']).some(e => e.endsWith(`:${name}`))),
      ['electrocute', 'electrocute_pst'].every(name =>
        entered(replay['replay-electrocute']).some(e => e.endsWith(`:${name}`)),
      ),
      entered(replay['replay-portal-spawn']).some(e => e.endsWith(':portal_spawn')),
    ],
  };
  const failed = Object.entries(checks).filter(([, results]) => !results.every(Boolean));
  if (failed.length) {
    throw new Error(`Unsupported lightcrab: ${failed.map(([name]) => name).join('; ')}`);
  }
  const light = name => args(client, 'Light', name);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    initialClip,
    initialLoop: false,
    facings: faces,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: faces }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), 'lightcrab'),
    lightOverride: args(client, 'AnimState', 'SetLightOverride')[0],
    light: {
      radius: light('SetRadius')[0],
      intensity: light('SetIntensity')[0],
      falloff: light('SetFalloff')[0],
      colour: light('SetColour'),
      enabled: light('Enable')[0],
    },
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      // MakeCharacterPhysics(inst, 20, 0.5), then phys:SetCapsule(0.25, 0.5).
      capsule: ops(client, 'Physics', 'SetCapsule').at(-1).args,
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    runspeed: written(master, 'components.locomotor', 'runspeed'),
    brain: {
      period,
      hunter: { see: distances.AVOID_PLAYER_DIST, safe: distances.AVOID_PLAYER_STOP },
      bait: { see: distances.SEE_BAIT_DIST },
    },
    diet: args(master, 'components.eater', 'SetDiet'),
    inventoryitem: {
      canbepickedup: pickedUp,
      canbepickedupalive: pickedUpAlive,
      nobounce,
      sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    },
    cookProduct: written(master, 'components.cookable', 'product'),
    health: tuning.LIGHTCRAB_HEALTH,
    murderSound: written(master, 'components.health', 'murdersound'),
    incinerateSound: written(master, 'inst', 'incineratesound'),
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    loot: { numrandomloot: written(master, 'components.lootdropper', 'numrandomloot'), random: randomLoot },
    hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      symbol: burnSymbol,
    },
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0], symbol: shatterSymbol },
    propagator: propagator([master, seed], 'small'),
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      cooldown: written(master, 'components.hauntable', 'cooldown'),
    },
    tuning: {
      LIGHTCRAB_WALK_SPEED: tuning.LIGHTCRAB_WALK_SPEED,
      LIGHTCRAB_RUN_SPEED: tuning.LIGHTCRAB_RUN_SPEED,
      LIGHTCRAB_PERISH_TIME: tuning.LIGHTCRAB_PERISH_TIME,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      // inventoryitem:SetOnDroppedFn via MakeFeedableSmallLivestock (standardcomponents.lua).
      OnDropped: { parameters: [instance], returnType: 'void' },
      // cookable.lua OnCooked: oncooked(self.inst, cooker, chef).
      OnCookedFn: { parameters: [instance, 'unknown', 'unknown'], returnType: 'void' },
      // sleeper.lua SetWakeTest: waketestfn(self.inst, self.lasttesttime).
      ShouldWake: { parameters: [instance, 'number'], returnType: 'boolean' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [],
  });
}

export default { prefab: 'lightcrab', profile, config, signatures };
