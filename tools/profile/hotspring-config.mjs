import {
  animAssets,
  archiveName,
  args,
  facings as faceMode,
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

const instance = 'HotspringInstance';
const tuning = [
  'HOTSPRING_WORK',
  'HOTSPRING_IDLE',
  'HOTSPRING_GLOW',
  'HOTSPRING_HEAT',
  'HOTSPRING_GEM_DROP_CHANCE',
  'HOTSPRING_TICK_PERIOD',
  'HOTSPRING_HEALTH_PER_SECOND',
  'HOTSPRING_SANITY_PER_SECOND',
];
const status = { returns: ['inspectable', 'getstatus'] };
const heat = { returns: ['heater', 'heatfn'] };
const observed = [status, heat, { save: true }];
const bomb = { component: ['bathbombable', 'OnBathBombed'] };
const fullMoon = { watch: ['isfullmoon', true] };
const periodic = { periodic: true };
const mine = remaining => ({ work: ['SetOnWorkCallback', remaining] });
const finish = { work: ['SetOnFinishCallback'] };
const master = (name, seed, steps, options = {}) => ({
  name,
  master: true,
  seed,
  taskHandles: true,
  // The steam fx are separate prefabs of fx.lua; only which one is spawned matters here.
  spawnStubs: ['crater_steam_fx', 'slow_steam_fx'],
  state: { isfullmoon: false, moonphase: 'threequarter' },
  steps,
  ...options,
});
const load = (name, data, options) =>
  master(name, 42, [{ populating: true }, { call: ['OnLoad', data] }, { populating: false }, ...observed], options);

const profile = {
  file: 'prefabs/hotspring.lua',
  scenes: standardScenes('hotspring', {
    chains: ['blast'],
    prefabFiles: ['prefabs/hotspring.lua', 'prefabs/fx.lua'],
    animations: { crater_pool: ['crater_pool.zip'], slow_steam: ['slow_steam.zip'] },
    // Turned to glass, which is what can be mined.
    prepare: [{ load: ['subject', { glassed: true }] }, { advance: 5 }],
  }),
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // Every state in turn: passive, bathed, glassed, mined empty, waiting to refill, refilled.
    master(
      'master-cycle',
      42,
      [
        ...observed,
        periodic,
        bomb,
        ...observed,
        periodic,
        fullMoon,
        ...observed,
        ...Array(6).fill(periodic),
        mine(4),
        mine(3),
        mine(1),
        finish,
        ...observed,
        { watch: ['moonphase', 'new'] },
        ...observed,
        { task: true },
        ...observed,
      ],
      { tuning },
    ),
    // Other delays, sparkles and steam variants: seed 42 drops a red gem, 43 no gem and 51 a blue gem.
    ...[43, 51].map(seed =>
      master(`master-seed-${seed}`, seed, [
        bomb,
        fullMoon,
        ...Array(4).fill(periodic),
        finish,
        { watch: ['moonphase', 'new'] },
        { task: true },
      ]),
    ),
    master('master-sleep', 42, [{ call: ['OnEntitySleep'] }, { call: ['OnEntityWake'] }]),
    master('master-bombed-at-full-moon', 42, [bomb, ...observed], {
      state: { isfullmoon: true, moonphase: 'full' },
    }),
    load('master-load-delay-refill', { delay_refill: true }),
    load('master-load-glassed', { glassed: true }),
    load('master-load-empty', { empty: true }),
    load('master-load-bathbombed', { isbathbombed: true }),
  ],
  // choose_anim_by_level's sparkles.
  clipDomains: () => ({ 'math.random(2)': ['1', '2'], 'math.random(3)': ['1', '2', '3'] }),
  typeImports: [
    [instance, '../hotspring'],
    ['HotspringGlassLevel', '../hotspring'],
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

function config(snapshot) {
  const find = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const client = find('client'),
    cycle = find('master-cycle'),
    masters = snapshot.recordings.filter(({ scenario }) => scenario.master),
    drawn = masters.filter(recording => ops(recording, 'inst', 'DoTaskInTime').length);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...otherArchives] = animAssets(client);
  const facings = faceMode(client);
  if (animation !== `anim/${bank}.zip` || bank !== build || otherArchives.length || facings !== 1) {
    throw new Error('Unsupported hotspring art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, facings);
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every hotspring clip to be enumerated and in its bank');
  }
  const play = (within, kind, clip, loop) => {
    if (!snapshot.clipPlays.some(p => p.within === within && p.kind === kind && p.clip === clip && p.loop === loop)) {
      throw new Error(`Expected hotspring ${within} to ${kind} ${clip} with loop=${loop}`);
    }
    return clip;
  };
  const played = (within, kind) =>
    snapshot.clipPlays.filter(p => p.within === within && p.kind === kind).map(({ clip }) => clip);
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  if (loop !== true) {
    throw new Error('Expected a looping hotspring idle');
  }

  // The glass levels, lowest first, as choose_anim_by_level's arguments.
  const sparkleClips = played('push_special_idle', 'push').filter(clip => clip.includes('_sparkle'));
  const glassLevels = played('OnGlassSpringMined', 'play').map(idle => ({
    idle: play('push_special_idle', 'push', idle, 'omitted'),
    sparkles: sparkleClips.filter(clip => clip.startsWith(`${idle}_sparkle`)),
  }));
  if (glassLevels.length !== 3 || glassLevels.flatMap(({ sparkles }) => sparkles).length !== sparkleClips.length) {
    throw new Error('Expected three hotspring glass levels');
  }
  const mined = firstArgs(ops(cycle, 'AnimState', 'PlayAnimation')).filter(clip =>
    glassLevels.some(({ idle }) => idle === clip),
  );
  if (mined.join() !== ['glass_full', 'glass_med', 'glass_low'].join()) {
    throw new Error(`Unexpected hotspring mining clips: ${mined}`);
  }

  const { tuning: values } = cycle;
  const thirds = values.HOTSPRING_WORK / 3;
  if (!Number.isInteger(thirds)) {
    throw new Error('Unexpected hotspring work');
  }
  // StartFx's first delay is math.random() * DELAY, or the fixed one Refill passes.
  const fxDelays = masters.map(recording => {
    const [period, , delay] = ops(recording, 'inst', 'DoPeriodicTask')[0].args;
    if (period !== values.HOTSPRING_IDLE.BASE || !(delay >= 0 && delay < values.HOTSPRING_IDLE.DELAY)) {
      throw new Error(`Unexpected hotspring fx task in ${recording.scenario.name}`);
    }
    return delay;
  });
  const refillFxDelay = ops(cycle, 'inst', 'DoPeriodicTask').at(-1).args[2];
  // delay_refill's 0.25 + math.random(), and push_special_idle's math.random(1, 3).
  const refillDelays = drawn.map(recording => {
    const [delay] = args(recording, 'inst', 'DoTaskInTime');
    if (!(delay >= 0.25 && delay < 1.25)) {
      throw new Error(`Unexpected hotspring refill delay in ${recording.scenario.name}`);
    }
    return delay;
  });
  const sparkleTicks = drawn.flatMap(recording =>
    firstArgs(ops(recording, 'inst', '_glass_sparkle_tick', { kind: 'write' })),
  );
  if (sparkleTicks.some(tick => !Number.isInteger(tick) || tick < -1 || tick > 3) || !sparkleTicks.includes(3)) {
    throw new Error('Unexpected hotspring sparkle ticks');
  }
  if (new Set(fxDelays).size < 3 || new Set(refillDelays).size !== drawn.length) {
    throw new Error('Expected distinct hotspring draws');
  }

  const steam = prefix => client.prefabDependencies.filter(prefab => prefab.startsWith(prefix));
  const crater = steam('crater_steam_fx'),
    slow = steam('slow_steam_fx');
  const [slowDraw, craterDraw] = firstArgs(ops(cycle, 'global', 'SpawnPrefab', { entity: 0 }));
  if (!slow.includes(slowDraw) || !crater.includes(craterDraw)) {
    throw new Error('Unexpected hotspring steam');
  }
  const gems = drawn.flatMap(recording => firstArgs(ops(recording, 'components.lootdropper', 'SpawnLootPrefab')));
  if (gems.join() !== 'redgem,bluegem') {
    throw new Error(`Expected the seeds to drop one gem of each colour, got ${gems}`);
  }

  // Each saved state's getstatus, heat and OnSave data, in the order master-cycle passes through them.
  const returned = (target, name) =>
    firstArgs(ops(cycle, target, name, { kind: 'return' })).map(v => (v?.kind ? null : v));
  const cycleStates = {
    status: returned('components.inspectable', 'getstatus'),
    heat: returned('components.heater', 'heatfn'),
    saved: returned('inst', 'OnSave').map(data => Object.keys(data).join()),
  };
  const { ACTIVE, PASSIVE } = values.HOTSPRING_HEAT;
  const expected = {
    status: [null, null, 'GLASS', 'EMPTY', 'EMPTY', null],
    heat: [PASSIVE, ACTIVE, 0, 0, 0, PASSIVE],
    saved: ['', 'isbathbombed', 'glassed', 'empty', 'delay_refill', ''],
  };
  if (JSON.stringify(cycleStates) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected hotspring states: ${JSON.stringify(cycleStates)}`);
  }

  const layering = recording => ({
    layers: firstArgs(ops(recording, 'AnimState', 'SetLayer')),
    orders: firstArgs(ops(recording, 'AnimState', 'SetSortOrder')),
  });
  const background = layering(client);
  const glassed = layering(find('master-load-glassed'));
  if (background.layers.length !== 1 || glassed.layers.at(-1) === background.layers[0] || glassed.orders.at(-1) !== 0) {
    throw new Error('Unexpected hotspring layers');
  }
  const [workAction] = args(cycle, 'components.workable', 'SetWorkAction');
  const [workLeft, reglassedWork] = firstArgs(ops(cycle, 'components.workable', 'SetWorkLeft'));
  if (workAction.name !== 'ACTIONS.MINE' || workLeft !== values.HOTSPRING_WORK || reglassedWork !== workLeft) {
    throw new Error('Unexpected hotspring work');
  }
  const [glassify, refill] = firstArgs(ops(cycle, 'SoundEmitter', 'PlaySound')).slice(2);
  const [splash, bathbomb] = firstArgs(ops(cycle, 'SoundEmitter', 'PlaySound'));
  const [enabled] = args(client, 'Light', 'Enable');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  if (enabled !== false || physicsHeight !== 2) {
    throw new Error('Unexpected hotspring light or physics');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    facings,
    initialClip,
    ...catalog,
    plays: {
      bathed: {
        pre: play('OnBathBombed', 'play', 'bath_bomb', false),
        glow: play('OnBathBombed', 'push', 'glow_pre', false),
        loop: play('OnBathBombed', 'push', 'glow_loop', true),
      },
      glassed: {
        pre: play('TurnToGlassed', 'play', 'glassify', 'omitted'),
        idle: play('TurnToGlassed', 'push', 'glass_full', false),
      },
      empty: play('RemoveGlass', 'play', 'empty', 'omitted'),
      refill: { pre: play('Refill', 'play', 'refill', false), idle: play('Refill', 'push', initialClip, true) },
    },
    glassLevels,
    tags: tags(client),
    glassTag: tags(find('master-load-glassed')).at(-1),
    sortOrder: background.orders[0],
    physicsRadius,
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    noWetPrefix: written(client, 'inst', 'no_wet_prefix'),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    light: {
      radius: args(client, 'Light', 'SetRadius')[0],
      intensity: args(client, 'Light', 'SetIntensity')[0],
      falloff: args(client, 'Light', 'SetFalloff')[0],
      colour: args(client, 'Light', 'SetColour'),
    },
    heat: { active: ACTIVE, passive: PASSIVE },
    work: { action: 'MINE', workLeft, saved: written(cycle, 'components.workable', 'savestate') },
    loot: args(cycle, 'components.lootdropper', 'SetLoot')[0],
    gems: { chance: values.HOTSPRING_GEM_DROP_CHANCE, prefabs: ['bluegem', 'redgem'] },
    steam: { bathed: crater, plain: slow },
    fx: {
      period: values.HOTSPRING_IDLE.BASE,
      initialDelay: { min: 0, maxExclusive: values.HOTSPRING_IDLE.DELAY },
      refillDelay: refillFxDelay,
      sparkleTicks: { min: 1, max: 3 },
    },
    refillDelay: { min: 0.25, maxExclusive: 1.25 },
    bathingPoolRadius: one(cycle, 'components.bathingpool', 'SetRadius').args[0],
    sounds: { splash, bathbomb, glassify, refill },
  };
}

const entityCallback = { parameters: [instance], returnType: 'void' };
const flagged = { parameters: [instance, 'boolean'], returnType: 'void' };
const optionalFlag = { parameters: [instance, 'boolean | undefined'], returnType: 'void' };

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      choose_anim_by_level: {
        parameters: ['number', ...Array(3).fill('HotspringGlassLevel')],
        returnType: 'HotspringGlassLevel',
      },
      push_special_idle: entityCallback,
      StartFx: { parameters: [instance, 'number | undefined'], returnType: 'void' },
      StopFx: entityCallback,
      EnableBathingPool: flagged,
      SetGlassedLayering: flagged,
      Refill: optionalFlag,
      RemoveGlass: entityCallback,
      TurnToGlassed: optionalFlag,
    },
    registrations: [
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
      { target: 'components.heater', name: 'heatfn', kind: 'write', parameters: [instance], returnType: 'number' },
      { target: 'components.bathbombable', name: 'SetOnBathBombedFn', kind: 'call', ...entityCallback },
      ...workableRegistrations(instance),
      ...persistRegistrations(instance),
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', ...entityCallback },
      { target: 'inst', name: 'OnEntityWake', kind: 'write', ...entityCallback },
    ],
  });
}

export default { prefab: 'hotspring', profile, config, signatures };
