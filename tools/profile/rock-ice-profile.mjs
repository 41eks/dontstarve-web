import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${what}`);
  }
}

/** The STAGES names in order; `inst._stage` holds the 0-based index. */
const STAGES = ['dryup', 'empty', 'short', 'medium', 'tall'];
const season = (name, seasonprogress = 0, snowlevel = 0) => ({
  isspring: name === 'spring',
  issummer: name === 'summer',
  isautumn: name === 'autumn',
  iswinter: name === 'winter',
  seasonprogress,
  snowlevel,
  issnowcovered: snowlevel > 0,
});

/** What the three files read outside themselves: the strings, and temperatureoverrider.lua's GetLocalTemperature. */
const engine = `STRINGS = { NAMES = { ROCK_ICE = "ROCK_ICE", ROCK_ICE_MELTED = "ROCK_ICE_MELTED" } }
function GetLocalTemperature(inst) return TheWorld.state.temperature end`;

/** onload: `inst.stage` jumps to the saved stage. */
const load = (stage, data = {}) => ({ call: ['OnLoad', { stage, ...data }] });
const save = { save: true };
const status = { field: ['inspectable', 'getstatus', 'self'] };
const work = (worker, workleft = 0, numworks = 1) => ({
  worker,
  work: ['SetOnWorkCallback', workleft, numworks],
});
const CHARACTER = 'entity:character:';
const OTHER = 'entity:epic:';
/** The worker's own SoundEmitter, which plays the smash once the boulder is gone. */
const voiced = { fixture: `select(2, ...)("${CHARACTER}").entity:AddSoundEmitter()` };
const event = (name, data) => ({ event: [name, ...(data ? [data] : [])] });
const world = name => ({ event: [name], world: true });

/**
 * One ice boulder. `timer` is the timer its stage change runs from, `puddle` whether it has the ice_puddle child, and
 * `scenarios` are its own, given the shared `master` builder. `init` is the step that gives a new boulder its first
 * stage.
 */
export function rockIceProfile({
  init,
  prefab,
  instance,
  timer,
  puddle,
  tuning = [],
  scenarios,
  scenes,
  extraConfig,
  contracts,
  typeImports = [],
}) {
  const file = `prefabs/${prefab}.lua`;
  const splash = 'ice_splash';
  /** The timer's task has ended when timerdone arrives (timer.lua OnTimerDone), so it can be started again. */
  const timerdone = [{ component: ['timer', 'StopTimer', timer] }, event('timerdone', { name: timer })];
  const master = (name, options = {}) => ({
    name,
    prefab,
    master: true,
    seed: 42,
    taskHandles: true,
    removeInvalidates: true,
    state: { ...season('winter'), temperature: 0 },
    tuning: ['ICE_MINE', ...tuning],
    ...options,
  });
  const shared = [
    { name: 'client', prefab, master: false, seed: 42 },
    // A dedicated server has no puddle and draws no splash.
    master('master-dedicated', { dedicated: true, steps: [init] }),
    master('master', { steps: [init, status, save] }),
    master('master-seed-43', { seed: 43 }),
    master('master-snow', { state: season('winter', 0, 0.5), steps: [init] }),
    // The first stage of a new boulder, by season.
    ...(init.taskAt ? ['spring', 'summer', 'autumn'] : []).map(name =>
      master(`master-${name}`, { state: season(name), steps: [init] }),
    ),
    // A character takes one stage per finished work, down to the puddle.
    master('master-work', {
      steps: [
        init,
        voiced,
        work(CHARACTER, 1),
        work(CHARACTER),
        work('entity:shadowminion:'),
        work(CHARACTER),
        status,
        save,
      ],
    }),
    // Anything else, or a critical hit, takes them all.
    master('master-work-snap', { steps: [init, work(OTHER)] }),
    master('master-work-critical', { steps: [init, work(CHARACTER, 0, 1000)] }),
    // A fire melts one stage in 4 seconds, unless it goes out.
    master('master-firemelt', {
      steps: [init, event('firemelt'), event('firemelt'), event('stopfiremelt'), event('stopfiremelt')],
    }),
    master('master-firemelt-done', { steps: [init, event('firemelt'), { taskAt: 4 }, event('stopfiremelt'), save] }),
    master('master-load', {
      steps: [
        load('short'),
        ...(init.taskAt ? [init] : []),
        { call: ['OnLoad', {}] },
        { call: ['OnLoad'] },
        save,
        load('medium'),
        load('tall'),
      ],
    }),
  ];
  const profile = {
    file,
    scenes,
    requires: ['simutil', 'mathutil'],
    stubs: { [`${prefab}/engine`]: engine },
    prefabFiles: [...(puddle ? ['prefabs/ice_puddle.lua'] : []), 'prefabs/ice_splash.lua'],
    scenarios: [...shared, ...scenarios({ master, timerdone, init, load, save, status, work, event, world, season })],
  };

  /** The puddle or splash the recording spawned first: its art and construction. */
  function child(recording, name) {
    const spawned = ops(recording, 'global', 'SpawnPrefab', { entity: 0 }).find(op => op.args[0] === name);
    expect(spawned, `${prefab} without ${name}`);
    const entity = spawned.args[1].id ?? spawned.args[1].entity ?? spawned.args[1];
    const at = (target, method) => ops(recording, target, method, { entity })[0]?.args;
    const [bank] = at('AnimState', 'SetBank');
    const [build] = at('AnimState', 'SetBuild');
    const [initialClip] = at('AnimState', 'PlayAnimation');
    const plays = ops(recording, 'AnimState', 'PlayAnimation', { entity }).map(op => op.args[0]);
    const catalog = clipCatalog({
      plays: plays.map(clip => ({ clip, file: `prefabs/${name}.lua`, line: 0, within: 'fn' })),
      bankClips: bankClips(`anim/${name}.zip`, bank),
      facings: 1,
    });
    expect(!Object.keys(catalog.clipsNotInBank).length, `${name} clips`);
    const order = at('AnimState', 'SetSortOrder')?.[0];
    return {
      prefab: name,
      archive: `${name}.zip`,
      bank,
      build,
      initialClip,
      clips: catalog.clips,
      tags: firstArgs(ops(recording, 'inst', 'AddTag', { entity })),
      persists: written(recording, 'inst', 'persists', { entity }),
      ...(order === undefined ? {} : { sortOrder: order }),
    };
  }

  function config(snapshot) {
    const recordings = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
    const { client, master: first } = recordings;
    const [bank] = args(client, 'AnimState', 'SetBank');
    const [build] = args(client, 'AnimState', 'SetBuild');
    const [animation, ...others] = animAssets(client);
    expect(animation === `anim/${bank}.zip` && bank === build && !others.length, `${prefab} art layout`);
    expect(facings(client) === 1, `${prefab} facings`);
    expect(ops(client, 'AnimState', 'PlayAnimation').length === 0, `${prefab} clip before its first stage`);
    // Every clip SetStage plays on the boulder is in its bank; `empty` and `dryup` hide it, so theirs are the puddle's.
    const played = snapshot.recordings.flatMap(r => firstArgs(ops(r, 'AnimState', 'PlayAnimation')));
    const catalog = snapshotClips(snapshot, animation, bank, 1);
    expect(played.length && played.every(clip => Object.hasOwn(catalog.clips, clip)), `${prefab} clips`);
    const { stages, order } = readStages(recordings);
    const worked = recordings['master-work'];
    const smash = ops(worked, 'SoundEmitter', 'PlaySound', { entity: null });
    const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
    const [action] = args(first, 'components.workable', 'SetWorkAction');
    expect(action?.name === 'ACTIONS.MINE', `${prefab} work action`);
    return {
      prefab,
      archive: archiveName(animation),
      bank,
      build,
      facings: 1,
      ...catalog,
      tags: tags(client, file),
      minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      physics: {
        radius: args(client, 'Physics', 'SetCapsule')[0],
        height: args(client, 'Physics', 'SetCapsule')[1],
      },
      snow: { symbol: snowSymbol, build: snowBuild, source: snowSource },
      stageOrder: order,
      stages,
      components: firstArgs(ops(first, 'inst', 'AddComponent')),
      workable: { action: 'MINE', workLeft: ops(first, 'components.workable', 'SetWorkLeft')[0].args[0] },
      hauntCooldown: written(first, 'components.hauntable', 'cooldown'),
      loot: ops(worked, 'components.lootdropper', 'SpawnLootPrefab')[0].args[0],
      sounds: { smash: smash[0].args[0] },
      timer,
      firemeltDelay: ops(recordings['master-firemelt'], 'inst', 'DoTaskInTime').at(-1).args[0],
      dryupRemoveDelay: 2,
      ...(puddle ? { puddle: child(client, 'ice_puddle') } : {}),
      splash: child(recordings['master-firemelt-done'], splash),
      ...extraConfig(recordings, { ops, args, written, expect, same }),
    };
  }

  /**
   * STAGES as the recordings show it: each stage's clip, whether the rock shows, its work and most ice. A stage without
   * the rock plays no clip on the boulder itself.
   */
  function readStages(recordings) {
    const icecount = { short: 2, medium: 2, tall: 3 };
    const mine = recordings.master.tuning.ICE_MINE;
    const workOf = { dryup: -1, empty: -1, short: mine, medium: mine * 0.67, tall: mine * 0.67 };
    const animation = { dryup: 'dryup', empty: 'melted', short: 'low', medium: 'med', tall: 'full' };
    const loaded = recordings['master-load'];
    const shown = firstArgs(ops(loaded, 'AnimState', 'PlayAnimation'));
    const works = firstArgs(ops(loaded, 'components.workable', 'SetWorkLeft')).slice(1);
    expect(same(shown, ['low', 'med', 'full']), `${prefab} stage clips ${shown}`);
    expect(same(works, [workOf.short, workOf.medium, workOf.tall]), `${prefab} stage work ${works}`);
    return {
      order: STAGES,
      stages: Object.fromEntries(
        STAGES.map(name => [
          name,
          {
            animation: animation[name],
            showrock: workOf[name] > 0,
            work: workOf[name],
            ...(name === 'dryup' ? { isdriedup: true } : {}),
            ...(icecount[name] ? { icecount: icecount[name] } : {}),
          },
        ]),
      ),
    };
  }

  const self = { parameters: [instance], returnType: 'void' };
  const stageName = 'RockIceStage';
  const source = 'RockIceStageSource | undefined';
  const signatures = snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: [
        ['EntityPersistData', '../saveRecord'],
        [instance, `../${prefab}`],
        [stageName, '../rock_ice_stages'],
        ['RockIceStageSource', '../rock_ice_stages'],
        ['WorkableOnWorkFn', '../../../componets/src/workable'],
        ...typeImports,
      ],
      staticContracts: prefabContract(instance),
      localContracts: {
        DeserializeStage: { parameters: [instance], returnType: 'number' },
        OnStageDirty: self,
        SerializeStage: { parameters: [instance, 'number', source], returnType: 'void' },
        SetStage: { parameters: [instance, stageName, source, 'boolean | undefined'], returnType: 'void' },
        _OnFireMelt: self,
        StartFireMelt: self,
        StopFireMelt: self,
        GetStatus: { parameters: [instance], returnType: 'string | undefined' },
        ...contracts({ instance, self }),
      },
      registrations: [
        ...workableRegistrations(instance).filter(({ name }) => name === 'SetOnWorkCallback'),
        ...persistRegistrations(instance, ['OnSave', 'OnLoad']),
      ],
    });
  return { prefab, profile, config, signatures };
}
