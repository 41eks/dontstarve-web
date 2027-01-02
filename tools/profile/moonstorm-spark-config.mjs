import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'MoonstormSparkInstance';
const tuning = [
  'MOONSTORM_SPARK_DAMAGE',
  'ELECTRIC_DAMAGE_MULT',
  'ELECTRIC_WET_DAMAGE_MULT',
  'SEG_TIME',
  'PERISH_SLOW',
  'SPARK_PERISH_TIME',
];
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  tuning,
  requires: ['class', 'brain', 'behaviourtree', 'util', 'componentutil'],
  // SGspore's idle timeout reads GetCurrentAnimationLength from the mirrored bank.
  replayAnimationSeconds: () =>
    clipSeconds(bankClips('anim/charged_particle.zip', 'charged_particle'), 'charged_particle'),
  // componentutil.lua reads STRINGS.UI.OPTIONS at load; the placement labels are not used here.
  stubs: { strings: 'STRINGS = { UI = { OPTIONS = {} } }' },
  ...options,
});

/**
 * prefabs/moonstorm_spark.lua fn: the charged spark that follows nearby creatures, sets itself up as a flying
 * inventory item and fights through SGspore and sporebrain. The client returns at the pristine boundary; MasterSim adds
 * the components, the brain and the stategraph, starts the spark task and registers the pickup / drop / wake / sleep /
 * perish callbacks.
 */
const profile = {
  file: 'prefabs/moonstorm_spark.lua',
  scenes: standardScenes('moonstorm_spark', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/moonstorm_spark.lua'],
    animations: { charged_particle: ['charged_particle.zip'] },
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'componentutil'],
  // SGspore's idle timeout reads GetCurrentAnimationLength from the mirrored bank.
  replayAnimationSeconds: () =>
    clipSeconds(bankClips('anim/charged_particle.zip', 'charged_particle'), 'charged_particle'),
  // componentutil.lua reads STRINGS.UI.OPTIONS at load; the placement labels are not used here.
  stubs: { strings: 'STRINGS = { UI = { OPTIONS = {} } }' },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      declarations: true,
      // One attackable creature in the spark's 4-unit blast, one chargeable receiver, and a second seed for the
      // random spark delay.
      findEntities: [{ position: [1, 0, 0], attackable: true }],
      steps: [
        { call: ['OnEntityWake'] },
        { call: ['OnEntitySleep'] },
        { field: ['inventoryitem', 'SetOnPutInInventoryFn', 'self'] },
        { event: ['ondropped'] },
        // dospark, then dospark1's blast (FindEntities) and its two follow-up tasks.
        { task: true },
        { task: true },
        { task: true },
        { task: true },
        // perishable's onperish callback, then its 3-second removal task.
        { run: ['perishable', 'SetOnPerishFn', 'self'] },
        { task: true },
      ],
    }),
    master('master-seed-43', 43),
    // The SG: takeoff plays cough_out with its 14-frame timeline, then idles; a moving locomote enters moving.
    master('replay', 44, {
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        entities: [{ id: 'walker', position: [3, 0, 0], tags: ['character'] }],
        // takeoff's cough_out and its 14-frame timeline, then idle; wander moves it on the timeout, then the
        // target leaves, and death lands and removes it.
        steps: [
          { advance: 20 },
          { animationDone: 'animover' },
          { advance: 60 },
          { advance: 60 },
          { removeTarget: 'walker' },
          { advance: 60 },
          { event: 'death' },
          { advance: 60 },
          { animationDone: 'animover' },
          { advance: 5 },
        ],
      },
    }),
    // No creature nearby: the idle timeout re-enters idle, then death lands and its animover removes the spark.
    master('replay-idle-death', 45, {
      state: { isday: true },
      replay: {
        world: true,
        random: 0.5,
        startTick: 90,
        entities: [],
        steps: [
          { advance: 20 },
          { animationDone: 'animover' },
          { advance: 80 },
          { event: 'death' },
          { advance: 80 },
          { animationDone: 'animover' },
          { advance: 2 },
        ],
      },
    }),
  ],
  typeImports: [
    [instance, '../moonstorm_spark'],
    ['EntityEventData', '../../../componets/src/entityEvents'],
  ],
};

function config(snapshot) {
  const [client, masterRecording, otherSeed] = snapshot.recordings;
  const archives = animAssets(client);
  const [animation] = archives;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  if (
    archives.length !== 1 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported moonstorm_spark art layout');
  }
  const [r, g, b] = args(client, 'Light', 'SetColour');
  const [intensity] = args(client, 'Light', 'SetIntensity');
  const [falloff] = args(client, 'Light', 'SetFalloff');
  const [radius] = args(client, 'Light', 'SetRadius');
  const [enabled] = args(client, 'Light', 'Enable');
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [shadowEnabled] = args(client, 'DynamicShadow', 'Enable');
  const [perishTime] = args(masterRecording, 'components.perishable', 'SetPerishTime');
  const [workAction] = args(masterRecording, 'components.workable', 'SetWorkAction');
  // fn sets 1, and ondropped sets it back to 1.
  const workLefts = ops(masterRecording, 'components.workable', 'SetWorkLeft').map(op => op.args[0]);
  const [walkSpeed] = args(masterRecording, 'components.locomotor', 'walkspeed', { kind: 'write' });
  const [sg] = args(masterRecording, 'inst', 'SetStateGraph');
  const { tuning: values } = masterRecording;
  const sparkDelays = [masterRecording, otherSeed].map(recording =>
    ops(recording, 'inst', 'DoTaskInTime').map(op => op.args[0]),
  );
  const [firstDelay] = sparkDelays[0];
  if (
    enabled !== true ||
    shadowEnabled !== false ||
    initialLoop !== true ||
    perishTime !== values.SPARK_PERISH_TIME ||
    workAction?.name !== 'ACTIONS.NET' ||
    workLefts.some(workLeft => workLeft !== 1) ||
    walkSpeed !== 2 ||
    firstDelay < 5 ||
    firstDelay > 15 ||
    (sparkDelays[1][0] !== undefined && sparkDelays[1][0] === firstDelay)
  ) {
    throw new Error('Unexpected moonstorm_spark configuration');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    initialLoop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, facings(client)),
    clipSeconds: clipSeconds(
      new Map([...bankClips(animation, bank)].sort(([a], [b]) => a.localeCompare(b))),
      'charged_particle',
    ),
    tags: tags(client, snapshot.file),
    scrapbook: {
      damage: written(client, 'inst', 'scrapbook_damage'),
      animPercent: written(client, 'inst', 'scrapbook_animpercent'),
      anim: written(client, 'inst', 'scrapbook_anim'),
      animOffsetX: written(client, 'inst', 'scrapbook_animoffsetx'),
      animOffsetY: written(client, 'inst', 'scrapbook_animoffsety'),
    },
    light: { radius, intensity, falloff, colour: [r, g, b], enabled },
    shadow: { width: shadowWidth, height: shadowHeight, enabled: shadowEnabled },
    stategraph: sg,
    timing: {
      sparkDelay: { base: 5, variance: 10 },
      blastRadius: 4,
      blastInterval: 5 / 30,
      radiusAfterBlast: 1.5,
    },
    workable: { action: 'NET', workLeft: workLefts[0] },
    walkSpeed,
    perish: {
      time: perishTime,
      heldMultiplier: values.SEG_TIME * (3 / values.PERISH_SLOW),
      droppedMultiplier: 1,
    },
    damage: values.MOONSTORM_SPARK_DAMAGE,
    electricDamageMultiplier: values.ELECTRIC_DAMAGE_MULT,
    electricWetDamageMultiplier: values.ELECTRIC_WET_DAMAGE_MULT,
    inLimboRemoval: true,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
      dospark: { parameters: [instance], returnType: 'void' },
      dospark1: { parameters: [instance, 'unknown'], returnType: 'void' },
      dospark2: { parameters: [instance], returnType: 'void' },
      depleted: { parameters: [instance], returnType: 'void' },
      onpickup: { parameters: [instance], returnType: 'void' },
      ondropped: { parameters: [instance], returnType: 'void' },
      onload: { parameters: [instance], returnType: 'void' },
      onworked: { parameters: [instance, 'unknown'], returnType: 'void' },
      OnWake: { parameters: [instance], returnType: 'void' },
      OnSleep: { parameters: [instance], returnType: 'void' },
      DisplayAdjectiveFn: { parameters: [instance], returnType: 'string | undefined' },
    },
  });
}

export default { prefab: 'moonstorm_spark', profile, config, signatures };
