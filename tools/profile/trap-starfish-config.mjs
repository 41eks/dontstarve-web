import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  firstArgs,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'TrapStarfishInstance';
const TRAP = 'trap_starfish';
const ITEM = 'dug_trap_starfish';
/** trap_starfish.lua on_explode: frames_until_anim_snap * FRAMES. */
const SNAP_DELAY = 8 / 30;
const TUNING = ['STARFISH_TRAP_DAMAGE', 'STARFISH_TRAP_RADIUS', 'STARFISH_TRAP_TIMING', 'STARFISH_TRAP_NOTDAY_RESET'];
/** The star_trap bank's frame counts, by clip, which GetCurrentAnimationNumFrames answers. */
const animationFrames = Object.fromEntries(
  [...bankClips('anim/star_trap.zip', 'star_trap')].map(([name, { entries }]) => [name, entries[0].frames]),
);

/** math.random() draws either side of on_anim_over's thresholds, and what each pushes before the looping idle. */
const IDLE_ROLLS = [0.39, 0.4, 0.79, 0.8];
/** prefabutil.lua MakePlacer's anim for dug_trap_starfish_placer. */
const PLACER_CLIP = 'trap_idle';
const animover = random => ({ event: ['animover'], random });
const status = { returns: ['inspectable', 'getstatus'] };
const master = (prefab, name, options = {}) => ({
  name: `${prefab}-${name}`,
  prefab,
  master: true,
  seed: 42,
  animationFrames,
  taskHandles: true,
  tuning: TUNING,
  ...options,
});

const profile = {
  file: 'prefabs/trap_starfish.lua',
  scenes: standardScenes('trap_starfish', {
    chains: ['blast'],
    prefabFiles: ['prefabs/trap_starfish.lua', 'prefabs/veggies.lua'],
    animations: { star_trap: ['star_trap.zip'], farm_plant_seeds: ['farm_plant_seeds.zip'] },
  }),
  requires: ['util', 'prefabutil'],
  // mainfunctions.lua GetTime: the recording's clock stands at 0, so a saved reset time is the task's whole delay.
  stubs: { gettime: 'GetTime = function() return 0 end' },
  scenarios: [
    { name: `${TRAP}-client`, prefab: TRAP, master: false, seed: 42 },
    // The two seeds draw different idle frames. The first rolls each branch of on_anim_over, is sprung by a target
    // beside an attackable creature, saves and loads its reset time and resets on that task.
    master(TRAP, 'master', {
      skins: true,
      findEntities: [
        { position: [0.5, 0, 0], attackable: true },
        { position: [1, 0, 0], attackable: false },
      ],
      steps: [
        // Either side of on_anim_over's .4 and .8 thresholds.
        ...IDLE_ROLLS.map(animover),
        status,
        { component: ['mine', 'Explode', 'victim'] },
        status,
        { taskAt: SNAP_DELAY },
        { save: true },
        { call: ['OnLoad', { reset_task_time_remaining: 5 }] },
        { save: true },
        { task: true },
        status,
      ],
    }),
    master(TRAP, 'master-seed-43', { seed: 43 }),
    // Sprung (deployed or loaded) twice, which replaces the reset task, then reset while trap_idle plays.
    master(TRAP, 'sprung', {
      steps: [{ component: ['mine', 'Spring'] }, { component: ['mine', 'Spring'] }, status, { task: true }],
    }),
    // Exploded without a target: no snap task.
    master(TRAP, 'explode-empty', { steps: [{ component: ['mine', 'Explode'] }] }),
    // Dug up, which deactivates it into its item.
    master(TRAP, 'dug', { steps: [{ work: ['SetOnFinishCallback'] }] }),
    { name: `${ITEM}-client`, prefab: ITEM, master: false, seed: 42 },
    master(ITEM, 'master', {
      steps: [{ field: ['deployable', 'ondeploy', 'self', 'point:3,0,-2', 'self'] }],
    }),
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['Vector3', 'three'],
    [instance, '../trap_starfish'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected ${what}: ${JSON.stringify(actual)}`);
  }
};
function alignment(recording) {
  const [value] = args(recording, 'components.mine', 'SetAlignment');
  if (value?.kind !== 'nil') {
    throw new Error('Expected SetAlignment(nil)');
  }
  return null;
}
const clipsOf = (recording, name, options) => ops(recording, 'AnimState', name, options).map(op => op.args);

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings[`${TRAP}-client`],
    trap = recordings[`${TRAP}-master`],
    seed43 = recordings[`${TRAP}-master-seed-43`],
    sprung = recordings[`${TRAP}-sprung`],
    empty = recordings[`${TRAP}-explode-empty`],
    dug = recordings[`${TRAP}-dug`],
    itemClient = recordings[`${ITEM}-client`],
    item = recordings[`${ITEM}-master`];
  const archives = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  if (archives.length !== 1 || archives[0] !== `anim/${bank}.zip` || bank !== build) {
    throw new Error('Unexpected trap_starfish art');
  }
  same(animAssets(itemClient), archives, 'dug_trap_starfish assets');
  same(
    [args(itemClient, 'AnimState', 'SetBank')[0], args(itemClient, 'AnimState', 'SetBuild')[0]],
    [bank, build],
    'item art',
  );
  const faceMode = facings(client);
  if (faceMode !== 1 || facings(itemClient) !== 1) {
    throw new Error('Unexpected trap_starfish face mode');
  }
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, archives[0], bank, faceMode);
  if (Object.keys(clipsNotInBank).length || dynamicClips.length) {
    throw new Error('Expected every trap_starfish clip in its bank');
  }
  // fn's PlayAnimation("idle", true), then mine:Reset() runs on_reset, which plays nothing while idle plays.
  same(clipsOf(client, 'PlayAnimation'), [['idle', true]], 'client plays');
  same(clipsOf(trap, 'PlayAnimation').slice(0, 1), [['idle', true]], 'master initial play');
  // SetFrame(math.random(n) - 1): each seed draws a frame of the clip, and the two differ.
  const frames = [trap, seed43].map(recording => one(recording, 'AnimState', 'SetFrame').args[0]);
  if (
    !frames.every(frame => Number.isInteger(frame) && frame >= 0 && frame < animationFrames.idle) ||
    frames[0] === frames[1]
  ) {
    throw new Error(`Expected two different idle frames in range, got ${frames}`);
  }
  // on_anim_over: below .4 idle_2, below .8 idle_3, each back to a looping idle; otherwise nothing.
  const pushes = clipsOf(trap, 'PushAnimation');
  same(
    pushes.slice(0, 6),
    [['idle_2'], ['idle', true], ['idle_3'], ['idle', true], ['idle_3'], ['idle', true]],
    'on_anim_over pushes',
  );
  // on_explode: trap, then a looping trap_idle; the snap after 8 frames and the reset after the notday preset.
  same(clipsOf(trap, 'PlayAnimation').slice(1), [['trap']], 'on_explode plays');
  same(pushes.slice(6), [['trap_idle', true]], 'on_explode push');
  const tuning = trap.scenario.tuning && trap.tuning;
  const reset = tuning.STARFISH_TRAP_NOTDAY_RESET;
  const delays = firstArgs(ops(trap, 'inst', 'DoTaskInTime'));
  if (delays[0] !== SNAP_DELAY || !(Math.abs(delays[1] - reset.BASE) <= reset.VARIANCE)) {
    throw new Error(`Unexpected on_explode tasks: ${delays}`);
  }
  same(ops(empty, 'inst', 'DoTaskInTime').length, 1, 'tasks of an empty explode');
  // do_snap hits the attackable creature with STARFISH_TRAP_DAMAGE, and the trap sound.
  same(
    ops(trap, 'components.combat', 'GetAttacked', { entity: null }).map(op => op.args[1]),
    [tuning.STARFISH_TRAP_DAMAGE],
    'snap attacks',
  );
  const [, , , , searchRadius, must, cant, oneof] = [0, ...one(trap, 'global', 'FindEntities', { entity: 0 }).args];
  same(searchRadius, tuning.STARFISH_TRAP_RADIUS, 'snap radius');
  const sounds = (recording, options) => firstArgs(ops(recording, 'SoundEmitter', 'PlaySound', options));
  const [snapSound] = sounds(trap);
  // getstatus: nil until sprung, then CLOSED; after the loaded reset task it is nil again.
  same(
    firstArgs(ops(trap, 'components.inspectable', 'getstatus', { kind: 'return' })),
    [{ kind: 'nil' }, 'CLOSED', { kind: 'nil' }],
    'getstatus',
  );
  // on_save writes the time left; on_load replaces the reset task with that time.
  const saves = firstArgs(ops(trap, 'inst', 'OnSave', { kind: 'return' }));
  same(saves[1], { reset_task_time_remaining: 5 }, 'saved reset time after load');
  if (!(Math.abs(saves[0].reset_task_time_remaining - reset.BASE) <= reset.VARIANCE)) {
    throw new Error('Unexpected saved reset time');
  }
  // on_sprung: a looping trap_idle at a random frame; the reset plays reset and the reset sound, then a looping idle.
  same(
    clipsOf(sprung, 'PlayAnimation').slice(1),
    [['trap_idle', true], ['trap_idle', true], ['reset']],
    'sprung plays',
  );
  // The second Spring cancels the first reset task.
  same(ops(sprung, 'task', 'Cancel').length, 1, 'replaced reset task');
  same(clipsOf(sprung, 'PushAnimation'), [['idle', true]], 'sprung push');
  const [resetSound] = sounds(sprung);
  // dug up: one dug_trap_starfish and the trap removed.
  same(firstArgs(ops(dug, 'components.lootdropper', 'SpawnLootPrefab')), [ITEM], 'dug loot');
  same(ops(dug, 'inst', 'Remove').length, 1, 'dug removal');
  const [workAction] = args(trap, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(trap, 'components.workable', 'SetWorkLeft');
  // The item: a looping inactive at a random frame; it deploys a sprung trap where it is placed.
  same(clipsOf(itemClient, 'PlayAnimation'), [['inactive', true]], 'item plays');
  const deployed = one(item, 'global', 'SpawnPrefab', { entity: 0 });
  same(deployed.args[0], TRAP, 'deployed prefab');
  const child = deployed.args[1].entity;
  same(
    clipsOf(item, 'PlayAnimation', { entity: child }).slice(1),
    [['trap_idle'], ['trap_idle', true]],
    'deployed plays',
  );
  same(one(item, 'Transform', 'SetPosition', { entity: child }).args, [3, 0, -2], 'deployed position');
  same(ops(item, 'inst', 'Remove').length, 1, 'deployed item removal');
  const [plantSound] = sounds(item, { entity: child });
  // MakePlacer("dug_trap_starfish_placer", "star_trap", "star_trap", "trap_idle") builds no recorded entity.
  if (!clips[PLACER_CLIP]) {
    throw new Error('The placer clip is not in the bank');
  }
  return {
    prefab: TRAP,
    item: ITEM,
    archive: archiveName(archives[0]),
    bank,
    initialClip: 'idle',
    itemClip: 'inactive',
    placerClip: PLACER_CLIP,
    facings: faceMode,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    scrapbookDamage: written(client, 'inst', 'scrapbook_damage'),
    nameoverride: written(trap, 'components.inspectable', 'nameoverride'),
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    hauntValue: written(trap, 'components.hauntable', 'hauntvalue'),
    mine: {
      radius: args(trap, 'components.mine', 'SetRadius')[0],
      // SetAlignment(nil): every creature on the ground triggers it.
      alignment: alignment(trap),
      reusable: args(trap, 'components.mine', 'SetReusable')[0],
      testTime: tuning.STARFISH_TRAP_TIMING,
    },
    snap: { must, cant, oneof },
    damage: tuning.STARFISH_TRAP_DAMAGE,
    snapDelay: SNAP_DELAY,
    reset: { base: reset.BASE, variance: reset.VARIANCE },
    idleChances: { idle_2: IDLE_ROLLS[1], idle_3: IDLE_ROLLS[3] },
    sounds: { snap: snapSound, reset: resetSound, plant: plantSound },
    itemStack: written(item, 'components.stackable', 'maxsize'),
    inheritMoisture: args(item, 'components.inventoryitem', 'InheritMoisture'),
    floater: args(item, 'components.floater', 'SetSize')[0],
  };
}

function signatures(snapshot) {
  const callback = parameters => ({ parameters, returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      trap_starfish: { parameters: [], returnType: instance },
      dug_trap_starfish: { parameters: [], returnType: 'ItemEntity' },
      on_anim_over: callback([instance]),
      do_snap: callback([instance]),
      reset: callback([instance]),
      start_reset_task: callback([instance]),
      on_explode: callback([instance, 'unknown']),
      on_reset: callback([instance]),
      on_sprung: callback([instance]),
      on_deactivate: callback([instance]),
      get_status: { parameters: [instance], returnType: "'CLOSED' | undefined" },
      on_starfish_dug_up: callback([instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`]),
      calculate_mine_test_time: { parameters: [], returnType: 'number' },
      on_save: callback([instance, 'EntityPersistData']),
      on_load: callback([instance, 'EntityPersistData']),
      on_deploy: callback(['ItemEntity', 'Vector3', 'unknown']),
    },
    registrations: [
      ...persistRegistrations(instance),
      ...workableRegistrations(instance).filter(registration => registration.name === 'SetOnFinishCallback'),
    ],
  });
}

export default { prefab: TRAP, profile, config, signatures };
