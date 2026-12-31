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
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const file = 'prefabs/tent.lua';
const instance = 'TentInstance';
/** The cawnival hut's SKIN_FX_PREFAB. */
const BUSH = 'carnival_sparkle_bush';
const CAWNIVAL = 'siestahut_cawnival';
const BUSH_FILE = `prefabs/${BUSH}.lua`;
/** The engine's skin change after fn; the config checks the fx prefab against the skins of skinprefabs.lua. */
const CAWNIVAL_SKIN = `
  local inst = ...
  require("prefabskin")
  SKIN_FX_PREFAB.${CAWNIVAL} = { "${BUSH}" }
  siestahut_init_fn(inst, "${CAWNIVAL}")
`;
/**
 * What differs between the two prefabs of the file: their common_fn arguments, their uses, and the temperature at which
 * temperaturetick changes a sleeper (the tent warms below 40, the hut cools above it) with the change it makes.
 */
const PREFABS = {
  tent: { art: 'tent', uses: 'TENT_USES', temperature: 20, change: 1 },
  siestahut: { art: 'siesta_canopy', uses: 'SIESTA_CANOPY_USES', temperature: 50, change: -1 },
};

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

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${file} ${what}`);
  }
}

/** The recorded Play and Push calls of the prefab's callbacks, after the constructor's idle. */
const queue = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .slice(1)
    .map(({ name, args: [clip, loop] }) => `${name.slice(0, 4)} ${clip}${loop === true ? ' loop' : ''}`);

/**
 * skinprefabs.lua's skins: each init_fn is only basic_init_fn's SetSkin(build_name, the base build), except the cawnival
 * hut's, which also schedules its SKIN_FX_PREFAB (skinFx).
 */
function skinArchives(recording, build) {
  return Object.fromEntries(
    recording.skins.map(({ name, spawned, operations: [setSkin, ...rest] }) => {
      const extra = name === CAWNIVAL ? ['vfx_fx', 'DoTaskInTime'] : [];
      expect(
        same(
          rest.map(op => op.name),
          extra,
        ) &&
          !spawned.length &&
          setSkin?.name === 'SetSkin' &&
          same(setSkin.args, [name, build]),
        `init_fn of ${name}`,
      );
      return [name, `dynamic/${name}.zip`];
    }),
  );
}

/**
 * siestahut_init_fn's child of the cawnival skin and siestahut_clear_fn's removal of it. The child is a networked proxy;
 * its first task makes the local entity that is drawn (carnival_sparkle_bush.lua PlayAnim).
 */
function skinFx(built, dressed, clipPlays) {
  const [, vfx, task] = built.skins.find(({ name }) => name === CAWNIVAL).operations;
  const [low, span] = [1, 1.2];
  const again = ops(dressed, 'inst', 'DoTaskInTime').at(-1);
  for (const [delay] of [task.args, again.args]) {
    expect(delay >= low && delay < low + span, `delay of ${CAWNIVAL}`);
  }
  const { entity: proxy } = args(dressed, 'global', 'SpawnPrefab', { entity: 0 })[1];
  const { entity: drawn } = args(dressed, 'inst', 'fx_ent', { entity: proxy, kind: 'write' })[0];
  const [animation] = [`anim/${BUSH}.zip`];
  const look = (target, name) => args(dressed, target, name, { entity: drawn });
  const [bank] = look('AnimState', 'SetBank');
  const [build] = look('AnimState', 'SetBuild');
  const [clip, loop] = look('AnimState', 'PlayAnimation');
  const [, symbol, x, y, z] = args(dressed, 'Follower', 'FollowSymbol', { entity: proxy });
  expect(vfx.args[0] === BUSH && bank === BUSH && build === BUSH, `${BUSH} art`);
  expect(args(dressed, 'inst', 'Remove', { entity: proxy }).length === 0, `removal of ${BUSH}`);
  const catalog = snapshotClips({ clipPlays }, animation, bank, 1);
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, `${BUSH} clips`);
  return {
    skin: CAWNIVAL,
    prefab: BUSH,
    delay: { low, span },
    follow: { symbol, offset: [x, y, z] },
    archive: archiveName(animation),
    bank,
    build,
    clip,
    loop,
    scale: look('AnimState', 'SetScale'),
    finalOffset: look('AnimState', 'SetFinalOffset')[0],
    tags: firstArgs(ops(dressed, 'inst', 'AddTag', { entity: drawn })),
    clips: catalog.clips,
  };
}

const callback = (...parameters) => ({ parameters: [instance, ...parameters], returnType: 'void' });

/**
 * prefabs/tent.lua's tent() or siestahut(), both built on common_fn. Neither sets a stategraph or a brain: their
 * behaviour is the callbacks of their components, events and tasks, so the steps of the MasterSim scenarios are their
 * replays. Each profile covers its own prefab; --unexecuted lists the other one's branches.
 */
export function tentProfile(prefab) {
  const { art, uses, temperature, change } = PREFABS[prefab];
  const archive = `anim/${art}.zip`;
  const seconds = clipSeconds(bankClips(archive, art), art);
  /** Only tent() sets inst.sleep_anim. */
  const sleepAnimated = prefab === 'tent';

  const master = (name, options = {}) => ({
    name,
    prefab,
    master: true,
    seed: 42,
    uiStrings: true,
    taskHandles: true,
    spawnStubs: ['collapse_big'],
    componentMethods: { sleepingbag: ['SetTemperatureTickFn', ...(sleepAnimated ? [] : ['SetSleepPhase'])] },
    ...options,
  });
  /** The original sleepingbag and finiteuses components call the tent's callbacks. */
  const used = (name, steps, options = {}) =>
    master(name, {
      sourceComponents: ['sleepingbag', 'finiteuses'],
      ...(sleepAnimated ? { animationLength: seconds.sleep_loop } : {}),
      componentMethods: { sleepingbaguser: ['DoSleep', 'DoWakeUp'], temperature: ['SetTemperature'] },
      queries: { temperature: { GetCurrent: temperature } },
      position: [10, 0, 20],
      steps,
      ...options,
    });

  const profile = {
    file,
    ...(prefab === 'siestahut' ? { prefabFiles: [BUSH_FILE] } : {}),
    requires: ['class', 'util', 'mathutil', 'simutil', 'prefabutil', 'componentutil'],
    scenes: standardScenes(prefab, {
      chains: ['blast', 'fire', 'sinking'],
      prefabFiles: ['prefabs/tent.lua', 'prefabs/silk.lua', 'prefabs/rope.lua', 'prefabs/ash.lua'],
      animations: {
        tent: ['tent.zip'],
        siesta_canopy: ['siesta_canopy.zip'],
        silk: ['silk.zip'],
        rope: ['rope.zip'],
        ashes: ['ash.zip'],
      },
    }),
    scenarios: [
      { name: 'client', prefab, master: false, seed: 42, uiStrings: true },
      // prefabutil.lua MakePlacer("tent_placer", "tent", "tent", "idle").
      { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42, uiStrings: true },
      // Stand-in components, so the snapshot keeps every setter and field write of the constructor.
      master('master', {
        skins: true,
        tuning: [
          uses,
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
        ...(sleepAnimated ? [{ periodic: true }] : []),
        temperatureTick,
        wake,
        hit,
        sleep,
        hit,
        save,
      ]),
      // A sleeper at the target temperature is left as they are; one with no temperature is left alone.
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
      // siestahut_init_fn's follower, spawned by its task once the cawnival skin is set; then the reskin's clear_fn.
      ...(prefab === 'siestahut'
        ? [
            master('master-cawnival', {
              steps: [
                { fixture: CAWNIVAL_SKIN },
                { task: true },
                // carnival_sparkle_bush.lua PlayAnim: the entity that is drawn, made by the bush's first task.
                { on: BUSH, task: true },
                { fixture: 'local inst = ... siestahut_clear_fn(inst)' },
              ],
            }),
          ]
        : []),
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
    expect(animation === archive && bank === art && build === art && !others.length, 'art layout');
    // onsleep plays inst.sleep_anim, which tent() sets once and siestahut() leaves unset, so that it plays nothing.
    const sleepAnim = sleepAnimated ? written(built, 'inst', 'sleep_anim') : undefined;
    const bushPlay = play => play.file === BUSH_FILE;
    const clipPlays = snapshot.clipPlays
      .filter(play => !bushPlay(play))
      .flatMap(({ dynamic, ...play }) =>
        dynamic === 'inst.sleep_anim'
          ? sleepAnimated
            ? [{ ...play, clip: sleepAnim }]
            : []
          : [dynamic ? { ...play, dynamic } : play],
      );
    const catalog = snapshotClips({ ...snapshot, clipPlays }, animation, bank, facings(client));
    expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');
    expect(sleepAnim === (sleepAnimated ? 'sleep_loop' : undefined), 'sleep_anim');

    // A tent loops sleep_loop while it is slept in and pushes idle on waking; the hut keeps its idle.
    const slept = sleepAnimated ? ['Play sleep_loop loop'] : [];
    const woken = sleepAnimated ? ['Push idle loop'] : [];
    const struck = ['Play hit', 'Push idle loop'];
    const expectedQueues = {
      // onbuilt; a sleep; onhit while empty; a second sleep that onhit ends, whose onwake pushes idle again.
      sleep: ['Play place', 'Push idle loop', ...slept, ...woken, ...struck, ...slept, ...struck, ...woken],
      ignite: [...slept, ...woken],
      finished: [...slept, ...woken, 'Play destroy'],
      'hit-finished': [...slept, ...struck, ...woken, 'Play destroy'],
      // DefaultBurntStructureFn plays burnt before RemoveComponent("sleepingbag") wakes the sleeper.
      burnt: [...slept, 'Play burnt loop', ...woken],
      'burnt-finished': [...slept, 'Play burnt loop', ...woken],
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
    expect(Math.abs(change) === tuning.SLEEP_TEMP_PER_TICK, 'temperature change');
    const changed = ops(scenario('sleep'), 'components.temperature', 'SetTemperature', { entity: null });
    expect(changed.length === 1 && changed[0].args[0] === temperature + change, 'temperature tick');
    for (const name of ['warm', 'no-temperature']) {
      expect(
        !ops(scenario(name), 'components.temperature', 'SetTemperature', { entity: null }).length,
        `temperature tick of ${name}`,
      );
    }

    const loops = ops(scenario('finished'), 'inst', 'DoPeriodicTask').map(op => op.args);
    expect(
      loops.length === (sleepAnimated ? 2 : 0) && loops.every(([len]) => len === seconds.sleep_loop),
      'sleep sounds',
    );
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
      clipSeconds: seconds,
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
      // tent()'s sleep_anim, with startsleepsound's initial delays and its period, onsleep's GetCurrentAnimationLength();
      // siestahut()'s day phase and is_cooling.
      ...(sleepAnimated
        ? { sleepAnim, sleepSounds: { period: seconds.sleep_loop, delays: loops.map(args => args[2]) } }
        : {
            sleepPhase: args(built, 'components.sleepingbag', 'SetSleepPhase')[0],
            isCooling: written(built, 'inst', 'is_cooling'),
            skinFx: skinFx(built, scenario('cawnival'), snapshot.clipPlays.filter(bushPlay)),
          }),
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
      sounds: { place, ...(sleepAnimated ? { sleeping } : {}), collapsing, twirl },
      tuning,
    };
  }

  return {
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
}
