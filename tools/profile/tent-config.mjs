import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'tent';
const file = `prefabs/${prefab}.lua`;
const instance = 'TentInstance';
const ARCHIVE = `anim/${prefab}.zip`;
/** The tent bank's clip lengths; onsleep's GetCurrentAnimationLength() reads sleep_loop's. */
const CLIP_SECONDS = clipSeconds(bankClips(ARCHIVE, prefab), prefab);
const SLEEP_LOOP_SECONDS = CLIP_SECONDS.sleep_loop;

/** Who sleeps in the tent: an entity with the two components sleepingbag.lua and temperaturetick ask for. */
const SLEEPER = 'entity:player:sleepingbaguser,temperature';
const bag = (method, ...parameters) => ({ component: ['sleepingbag', method, ...parameters] });
const sleep = bag('DoSleep', SLEEPER);
const wake = bag('DoWakeUp');
const lastUse = { component: ['finiteuses', 'SetUses', 1] };
const hit = { work: ['SetOnWorkCallback', 3, 1] };
const hammer = { work: ['SetOnFinishCallback'] };
const ignite = { component: ['burnable', 'Ignite'] };
const burnUp = { run: ['burnable', 'SetOnBurntFn', 'self'] };
const save = { save: true };
const load = (...data) => ({ call: ['OnLoad', ...data] });
const temperatureTick = {
  fixture: `local inst, argument = ...
  inst.components.sleepingbag.temperaturetickfn(inst, argument("${SLEEPER}"))`,
};
/**
 * The engine's inst:PushEvent("onignite") reaches the callback the sleeper registered with the tent as its source. The
 * wrapper keeps that callback and tail-calls the recorded method, so the call is still recorded at its tent.lua line.
 */
const hearIgnite = {
  fixture: `local _, argument = ... local sleeper = argument("${SLEEPER}") local listen = sleeper.ListenForEvent
  rawset(sleeper, "ListenForEvent", function(self, event, fn, source)
    if event == "onignite" then heard_ignite = function() fn(source) end end
    return listen(self, event, fn, source)
  end)`,
};
const pushIgnite = { fixture: 'heard_ignite()' };

const master = (name, options = {}) => ({
  name,
  prefab,
  master: true,
  seed: 42,
  uiStrings: true,
  taskHandles: true,
  spawnStubs: ['collapse_big'],
  componentMethods: { sleepingbag: ['SetTemperatureTickFn'] },
  ...options,
});
/** The original sleepingbag and finiteuses components call the tent's callbacks. */
const used = (name, steps, options = {}) =>
  master(name, {
    sourceComponents: ['sleepingbag', 'finiteuses'],
    animationLength: SLEEP_LOOP_SECONDS,
    componentMethods: { sleepingbaguser: ['DoSleep', 'DoWakeUp'], temperature: ['SetTemperature'] },
    queries: { temperature: { GetCurrent: 20 } },
    position: [10, 0, 20],
    steps,
    ...options,
  });

/**
 * prefabs/tent.lua tent(), built on common_fn("tent", "tent", "tent.png", nil, onbuilt_tent). It sets no stategraph and no
 * brain: its behaviour is the callbacks of its components, events and tasks, so the steps of the MasterSim scenarios are
 * its replays. siestahut() and what only it reaches (onbuilt_siestahut, is_cooling, no sleep_anim) are another prefab's.
 */
const profile = {
  file,
  requires: ['class', 'util', 'mathutil', 'simutil', 'prefabutil', 'componentutil'],
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42, uiStrings: true },
    // prefabutil.lua MakePlacer("tent_placer", "tent", "tent", "idle").
    { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42, uiStrings: true },
    // Stand-in components, so the snapshot keeps every setter and field write of the constructor.
    master('master', {
      skins: true,
      tuning: [
        'TENT_USES',
        'SLEEP_HEALTH_PER_TICK',
        'SLEEP_HUNGER_PER_TICK',
        'SLEEP_WETNESS_PER_TICK',
        'SLEEP_TICK_PERIOD',
        'SLEEP_TARGET_TEMP_TENT',
        'SLEEP_TEMP_PER_TICK',
      ],
    }),
    // A second draw of MakeMediumPropagator's random ranges.
    master('master-seed-43', { seed: 43 }),
    // Built, then a whole sleep, a hit while empty and a hit that wakes the sleeper.
    used('master-sleep', [
      { event: ['onbuilt'] },
      sleep,
      { periodic: true },
      temperatureTick,
      wake,
      hit,
      sleep,
      hit,
      save,
    ]),
    // A sleeper at the target temperature is not warmed; one with no temperature is left alone.
    used('master-warm', [sleep, temperatureTick], { queries: { temperature: { GetCurrent: 40 } } }),
    used('master-no-temperature', [sleep, temperatureTick], { queries: { temperature: { GetCurrent: 'nil' } } }),
    // Fire wakes the sleeper through the onignite the sleeper listens for, and the burning tent saves as burnt.
    used('master-ignite', [hearIgnite, sleep, ignite, pushIgnite, save, hammer]),
    // The last use collapses the tent when its sleeper wakes.
    used('master-finished', [lastUse, sleep, wake, { task: true }, { event: ['animover'] }]),
    // The last use is spent by the hit that wakes the sleeper.
    used('master-hit-finished', [lastUse, sleep, hit]),
    // Burnt down while in use: RemoveComponent("sleepingbag") wakes the sleeper; then hit and hammered.
    used('master-burnt', [sleep, burnUp, save, hit, hammer]),
    // The last use spent as the tent burns down under its sleeper: onfinished returns at the burnt tag.
    used('master-burnt-finished', [lastUse, sleep, burnUp]),
    used('master-load', [load(), load({}), load({ burnt: true }), save], { populating: true }),
  ],
  typeImports: [
    [instance, '../tent'],
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
    ['SleepingBagSleeper', '../../../componets/src/sleepingbag'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${prefab} ${what}`);
  }
}

/** The recorded Play and Push calls of the prefab's callbacks, after the constructor's idle. */
const queue = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .slice(1)
    .map(({ name, args: [clip, loop] }) => `${name.slice(0, 4)} ${clip}${loop === true ? ' loop' : ''}`);

/** skinprefabs.lua's tent skins: each tent_init_fn is only basic_init_fn's SetSkin(build_name, "tent"). */
function skinArchives(recording, build) {
  return Object.fromEntries(
    recording.skins.map(({ name, spawned, operations: [setSkin, ...rest] }) => {
      expect(
        !rest.length && !spawned.length && setSkin?.name === 'SetSkin' && same(setSkin.args, [name, build]),
        `init_fn of ${name}`,
      );
      return [name, `dynamic/${name}.zip`];
    }),
  );
}

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
  const { client, placer, master: built, 'master-seed-43': seed43 } = recordings;
  const scenario = name => recordings[`master-${name}`];
  for (const recording of snapshot.recordings) {
    expect(
      !ops(recording, 'inst', 'SetStateGraph').length && !ops(recording, 'inst', 'SetBrain').length,
      'stategraph or brain',
    );
  }

  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  expect(animation === ARCHIVE && bank === prefab && build === prefab && !others.length, 'art layout');
  // onsleep plays inst.sleep_anim, which tent() sets once.
  const sleepAnim = written(built, 'inst', 'sleep_anim');
  const clipPlays = snapshot.clipPlays.map(({ dynamic, ...play }) =>
    dynamic === 'inst.sleep_anim' ? { ...play, clip: sleepAnim } : dynamic ? { ...play, dynamic } : play,
  );
  const catalog = snapshotClips({ ...snapshot, clipPlays }, animation, bank, facings(client));
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');
  expect(sleepAnim === 'sleep_loop', 'sleep_anim');

  const slept = ['Play sleep_loop loop', 'Push idle loop'];
  const struck = ['Play hit', 'Push idle loop'];
  const expectedQueues = {
    // onbuilt_tent; a sleep; onhit while empty; a second sleep that onhit ends, whose onwake pushes idle again.
    sleep: ['Play place', 'Push idle loop', ...slept, ...struck, slept[0], ...struck, slept[1]],
    ignite: slept,
    finished: [...slept, 'Play destroy'],
    'hit-finished': [slept[0], ...struck, slept[1], 'Play destroy'],
    // DefaultBurntStructureFn plays burnt before RemoveComponent("sleepingbag") wakes the sleeper.
    burnt: [slept[0], 'Play burnt loop', slept[1]],
    'burnt-finished': [slept[0], 'Play burnt loop', slept[1]],
    load: ['Play burnt loop'],
  };
  for (const [name, expected] of Object.entries(expectedQueues)) {
    expect(same(queue(scenario(name)), expected), `animation queue of ${name}`);
  }
  const saves = name => ops(scenario(name), 'inst', 'OnSave', { kind: 'return' }).map(op => op.args[0]);
  expect(
    same(
      ['sleep', 'ignite', 'burnt', 'load'].map(name => saves(name)[0]),
      [{}, { burnt: true }, { burnt: true }, { burnt: true }],
    ),
    'save data',
  );
  const { tuning } = built;
  const warmed = ops(scenario('sleep'), 'components.temperature', 'SetTemperature', { entity: null });
  expect(warmed.length === 1 && warmed[0].args[0] === 20 + tuning.SLEEP_TEMP_PER_TICK, 'temperature tick');
  for (const name of ['warm', 'no-temperature']) {
    expect(
      !ops(scenario(name), 'components.temperature', 'SetTemperature', { entity: null }).length,
      `temperature tick of ${name}`,
    );
  }

  const [firstLoop, secondLoop, ...moreLoops] = ops(scenario('finished'), 'inst', 'DoPeriodicTask').map(op => op.args);
  expect(!moreLoops.length && [firstLoop, secondLoop].every(([len]) => len === SLEEP_LOOP_SECONDS), 'sleep sounds');
  const sounds = name => ops(scenario(name), 'SoundEmitter', 'PlaySound').map(op => op.args[0]);
  const [place, sleeping] = sounds('sleep');
  const [collapsing, twirl] = sounds('finished');
  const [collapse] = args(scenario('ignite'), 'global', 'SpawnPrefab', { entity: 0 });
  const [fxPrefab, fxOffset] = args(built, 'components.burnable', 'AddBurnFX');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: facings(client),
    initialClip: clip,
    loop,
    skins: skinArchives(built, build),
    ...catalog,
    clipSeconds: CLIP_SECONDS,
    tags: tags(client, file),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physics: { radius: physicsRadius, height: physicsHeight },
    snow: { symbol: snowSymbol, build: snowBuild, source: snowSource },
    placer: {
      prefab: placer.scenario.prefab,
      bank: args(placer, 'AnimState', 'SetBank')[0],
      build: args(placer, 'AnimState', 'SetBuild')[0],
      clip: placerClip,
      loop: placerLoop,
    },
    components: firstArgs(ops(built, 'inst', 'AddComponent')),
    workable: hammerWorkable(built, prefab),
    collapse: {
      prefab: collapse,
      material: args(scenario('ignite'), 'inst', 'SetMaterial', { entity: null })[0],
    },
    maxUses: args(built, 'components.finiteuses', 'SetMaxUses')[0],
    sleepingbag: {
      health_tick: written(built, 'components.sleepingbag', 'health_tick'),
      hunger_tick: written(built, 'components.sleepingbag', 'hunger_tick'),
      dryingrate: written(built, 'components.sleepingbag', 'dryingrate'),
    },
    sleepAnim,
    // startsleepsound's initial delays, and its period: onsleep's GetCurrentAnimationLength().
    sleepSounds: { period: SLEEP_LOOP_SECONDS, delays: [firstLoop[2], secondLoop[2]] },
    finishedSoundDelay: args(scenario('finished'), 'inst', 'DoTaskInTime', { line: 73 })[0],
    lunarHail: {
      totalWork: args(built, 'components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: args(built, 'components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
    },
    burnable: {
      fxPrefab,
      fxOffset: [fxOffset.x, fxOffset.y, fxOffset.z],
      fxLevel: args(built, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(built, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([built, seed43], 'medium'),
    hauntCooldown: written(built, 'components.hauntable', 'cooldown'),
    sounds: { place, sleeping, collapsing, twirl },
    tuning,
  };
}

const callback = (...parameters) => ({ parameters: [instance, ...parameters], returnType: 'void' });

export default {
  prefab,
  profile,
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: profile.typeImports,
      staticContracts: prefabContract(instance, [['DoTaskInTime', callback()]]),
      registrations: [...persistRegistrations(instance), ...workableRegistrations(instance)],
      localContracts: {
        PlaySleepLoopSoundTask: callback('unknown'),
        stopsleepsound: callback(),
        startsleepsound: callback('number'),
        onfinished: callback(),
        onbuilt_tent: callback(),
        onbuilt_siestahut: callback(),
        // The sleeper listens for the tent's onignite: fn(source).
        onignite: callback(),
        // sleepingbag.lua passes the sleeper; the project's component passes its sleepingbaguser.
        onwake: callback('SleepingBagSleeper', 'boolean'),
        onsleep: callback('SleepingBagSleeper'),
        temperaturetick: callback('SleepingBagSleeper'),
        common_fn: {
          parameters: ['string', 'string', 'string', 'string | undefined', `(inst: ${instance}) => void`],
          returnType: instance,
        },
      },
    }),
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: ({ archive, initialClip, skins }) => ({
    [prefab]: { archive, idleAnimation: initialClip, skinArchives: skins },
  }),
};
