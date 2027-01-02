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
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'icebox';
const file = `prefabs/${prefab}.lua`;
const instance = 'IceBoxInstance';
const ARCHIVE = 'anim/ice_box.zip';

/** The skins whose opened box breathes frost until it closes, and the prefab of skinprefabs.lua's fx_prefab[1]. */
const FROST = {
  icebox_advent: 'icebox_advent_fx',
  icebox_crystal: 'icebox_crystal_fx',
  icebox_kitchen: 'icebox_kitchen_fx',
  icebox_porcelain: 'icebox_porcelain_fx',
  icebox_victorian: 'icebox_victorian_frost_fx',
};
/** The skin whose opened box lets bats out, and its fx_prefab[2]. */
const COFFIN = 'icebox_coffin';
const BATS = 'icebox_coffin_bat_fx';
const fxFile = fx => `prefabs/${fx}.lua`;

const built = { event: ['onbuilt'] };
// container.lua Open passes onopenfn { doer = doer }, Close passes onclosefn the doer; icebox.lua's take only inst.
const open = { field: ['container', 'onopenfn', 'self'] };
const close = { field: ['container', 'onclosefn', 'self'] };
const hit = workleft => ({ work: ['SetOnWorkCallback', workleft, 1] });
const hammer = { work: ['SetOnFinishCallback'] };
// container.lua's own events, which prefabskin.lua's listeners take.
const opened = { event: ['onopen'] };
const closed = { event: ['onclose'] };

/** The engine's skin change after fn. skinprefabs.lua fills SKIN_FX_PREFAB through the original CreatePrefabSkin. */
const wear = skin => ({
  fixture: `
  local inst = ...
  require("prefabskin")
  require("prefabs/skinprefabs")
  rawset(inst, "GetSkinName", function() return "${skin}" end)
  icebox_init_fn(inst, "${skin}")
`,
});
const undress = { fixture: 'local inst = ... icebox_clear_fn(inst)' };
/** PlayBatFX draws with an entity of its own, which no SpawnPrefab names: keep it and its newest task. */
const watchBats = {
  fixture: `
  local create = CreateEntity
  CreateEntity = function(...)
    bat = create(...)
    local schedule = bat.DoTaskInTime
    rawset(bat, "DoTaskInTime", function(self, seconds, fn, ...)
      bat_task = table.pack(fn, ...)
      return schedule(self, seconds, fn, ...)
    end)
    return bat
  end
`,
};
const flutter = {
  fixture: `
  while bat_task do
    local task = bat_task
    bat_task = nil
    task[1](bat, table.unpack(task, 2, task.n))
  end
`,
};

const master = (name, options = {}) => ({
  name,
  prefab,
  master: true,
  seed: 42,
  spawnStubs: ['collapse_small'],
  ...options,
});
const skinned = (name, options) => master(`master-${name}`, { taskHandles: true, position: [10, 0, 20], ...options });
const fxSeconds = skin => clipSeconds(bankClips(`anim/dynamic/${skin}.zip`, skin), skin);
/** Into the current loop when the box closes: Kill waits for the rest of it. */
const CLOSED_AT = 0.5;

/**
 * prefabs/icebox.lua fn(), with prefabskin.lua's icebox_init_fn and the FX prefabs of its skins. None sets a stategraph
 * or a brain: the behaviour is the callbacks of the container, the workable, onbuilt and the FX's tasks, so the steps of
 * the MasterSim scenarios are their replays.
 */
const profile = {
  file,
  prefabFiles: [...Object.values(FROST), BATS].map(fxFile),
  requires: ['class', 'prefabutil'],
  scenes: standardScenes(prefab, {
    chains: ['blast', 'sinking'],
    contents: ['meat'],
    prefabFiles: [file, 'prefabs/meats.lua', 'prefabs/gears.lua', 'prefabs/goldnugget.lua'],
    animations: {
      [prefab]: ['ice_box.zip'],
      meat: ['meat.zip'],
      gears: ['gears.zip'],
      goldnugget: ['gold_nugget.zip'],
    },
  }),
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42 },
    // prefabutil.lua MakePlacer("icebox_placer", "icebox", "ice_box", "closed").
    { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42 },
    master('master', { skins: true, tuning: ['HAUNT_COOLDOWN_SMALL'] }),
    // Built, opened and closed, then hammered down: workable.lua runs onwork on the last hit too, before onfinish.
    master('master-use', { position: [10, 0, 20], steps: [built, open, close, open, hit(1), hit(0), hammer] }),
    // onhaunt is _hauntempty: a haunt neither drops an item nor works the box.
    master('master-haunt', { steps: [{ run: ['hauntable', 'SetOnHauntFn', 'self'] }] }),
    // MakeSnowCovered and UpdateLunarHailBuildup by TheWorld.state.issnowcovered and the hail's state.
    master('master-snow', { state: { issnowcovered: true }, lunarHailWorkable: true }),
    master('master-hail', { lunarHailWorkable: true }),
    // A frost skin: a second onopen keeps the frost; closing, or a reskin, lets its loop end, plays pst and removes it.
    ...Object.entries(FROST).map(([skin, fx]) =>
      skinned(skin, {
        animationLengths: fxSeconds(skin),
        currentAnimationTime: CLOSED_AT,
        steps: [
          wear(skin),
          opened,
          opened,
          { on: fx, currentAnimation: 'loop' },
          closed,
          { on: fx, call: ['Kill'] },
          { on: fx, task: true },
          closed,
          opened,
          undress,
        ],
      }),
    ),
    // Worn while the box is open, a skin starts its frost at once.
    skinned('reskin-open', {
      animationLengths: fxSeconds('icebox_crystal'),
      steps: [open, wear('icebox_crystal')],
    }),
    // The bats, no more often than every 1.3 seconds. Each seed draws one of the three clips.
    ...[42, 43, 44, 45, 46].map(seed =>
      skinned(`${COFFIN}-${seed}`, {
        seed,
        steps: [
          wear(COFFIN),
          opened,
          { time: 1.2, ...opened },
          { time: 1.3, ...opened },
          watchBats,
          { on: BATS, taskAt: 0 },
          flutter,
          undress,
        ],
      }),
    ),
  ],
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${prefab} ${what}`);
  }
}

/** skinprefabs.lua's icebox skins: icebox_init_fn is SetSkin, the skin's FX prefabs and the listeners those need. */
function skinArchives(recording, build) {
  return Object.fromEntries(
    recording.skins.map(({ name, spawned, operations: [setSkin, ...rest] }) => {
      const frost = FROST[name];
      expect(!spawned.length && setSkin?.name === 'SetSkin' && same(setSkin.args, [name, build]), `init_fn of ${name}`);
      const fx = rest.map(({ kind, name, args: [first] }) => (kind === 'write' ? [name, first] : first));
      const nil = { kind: 'nil' };
      expect(
        same(
          fx,
          frost
            ? [['frost_fx', frost], ['open_fx', nil], 'onopen', 'onclose', 'onremove']
            : [['frost_fx', nil], ['open_fx', BATS], 'onopen'],
        ),
        `FX of ${name}: ${JSON.stringify(fx)}`,
      );
      return [name, `dynamic/${name}.zip`];
    }),
  );
}

/** What the prefab's callbacks do, in order, after the constructor; the collapse FX's own construction is left out. */
function effects(recording) {
  const { operations } = recording;
  const constructed = operations.findLastIndex(op => op.name === 'SetOnHauntFn');
  return operations
    .slice(constructed + 1)
    .filter(op => op.kind === 'call' && op.target !== 'Transform' && op.target !== 'entity')
    .map(({ name, args: [first] }) => (first === undefined ? name : `${name} ${first}`));
}

/** The FX entities icebox_opened spawned, in order. */
const spawnedFx = (recording, fx) =>
  ops(recording, 'global', 'SpawnPrefab', { entity: 0 })
    .filter(op => op.args[0] === fx)
    .map(op => op.args[1].entity);

/** One frost FX: its art, the symbols it takes from the box's skin and its clips. */
function frostFx(recording, skin, fx, clipPlays, build) {
  const [first, second, ...more] = spawnedFx(recording, fx);
  expect(first !== undefined && second !== undefined && !more.length, `${fx} spawns`);
  const look = name => args(recording, 'AnimState', name, { entity: first });
  const seconds = fxSeconds(skin);
  const overrides = ops(recording, 'AnimState', 'OverrideItemSkinSymbol', { entity: first }).map(op => op.args);
  const symbols = overrides.map(([symbol]) => symbol);
  expect(
    overrides.every(
      ([symbol, source, sourceSymbol, , base]) => source === skin && sourceSymbol === symbol && base === build,
    ),
    `${fx} symbols ${JSON.stringify(overrides)}`,
  );
  const plays = recording.operations
    .filter(op => op.entity === first && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .map(({ name, args: [clip, loop] }) => [name, clip, loop ?? null]);
  expect(
    same(plays, [
      ['PlayAnimation', 'pre', null],
      ['PushAnimation', 'loop', null],
      ['PlayAnimation', 'pst', null],
    ]),
    `${fx} clips ${JSON.stringify(plays)}`,
  );
  // Kill waits for the end of the current clip, then OnKillTask for pst and two frames.
  const delays = ops(recording, 'inst', 'DoTaskInTime', { entity: first }).map(op => op.args[0]);
  const linger = delays[1] - seconds.pst;
  expect(
    delays.length === 2 && Math.abs(delays[0] - (seconds.loop - CLOSED_AT)) < 1e-9,
    `${fx} Kill ${JSON.stringify(delays)}`,
  );
  expect(Math.abs(linger - 2 / 30) < 1e-9, `${fx} OnKillTask`);
  // The second frost is the one icebox_clear_fn kills.
  expect(ops(recording, 'inst', 'DoTaskInTime', { entity: second }).length === 1, `${fx} icebox_clear_fn`);
  expect(look('SetBank')[0] === skin && look('SetBuild')[0] === build, `${fx} art`);
  const catalog = snapshotClips(
    { clipPlays: clipPlays.filter(play => play.file === fxFile(fx)) },
    `anim/dynamic/${skin}.zip`,
    skin,
    1,
  );
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, `${fx} clips`);
  return {
    prefab: fx,
    archive: `dynamic/${skin}.zip`,
    bank: skin,
    build,
    symbols,
    finalOffset: look('SetFinalOffset')[0],
    tags: firstArgs(ops(recording, 'inst', 'AddTag', { entity: first })),
    clips: catalog.clips,
    clipSeconds: seconds,
  };
}

/** The coffin's bats: PlayBatFX's entity, one of three clips and its flutter. */
function batFx(recordings, clipPlays) {
  const looks = recordings.map(recording => {
    // Opened at 0, 1.2 and 1.3 seconds: the second is within the box's 1.3 seconds.
    const spawned = spawnedFx(recording, BATS);
    expect(spawned.length === 2, `${BATS} spawns`);
    const [{ entity }] = ops(recording, 'AnimState', 'SetBank', { entity: null }).filter(op => op.args[0] === COFFIN);
    const look = name => args(recording, 'AnimState', name, { entity });
    const sounds = ops(recording, 'SoundEmitter', 'PlaySound', { entity }).map(op => op.args);
    const waits = ops(recording, 'inst', 'DoTaskInTime', { entity }).map(op => op.args);
    expect(
      waits.length === sounds.length - 1 && waits.every(([wait]) => [5, 6].includes(Math.round(wait * 30))),
      'flutter waits',
    );
    return {
      clip: look('PlayAnimation')[0],
      build: look('SetBuild')[0],
      finalOffset: look('SetFinalOffset')[0],
      tags: firstArgs(ops(recording, 'inst', 'AddTag', { entity })),
      sound: sounds[0][0],
      volumes: sounds.map(([, , volume]) => volume),
      lifetime: ops(recording, 'inst', 'DoTaskInTime', { entity: spawned[0] }).map(op => op.args[0]),
    };
  });
  const [{ clip: _clip, lifetime, ...look }] = looks;
  expect(
    looks.every(({ clip: _, lifetime: __, ...other }) => same(other, look)),
    `${BATS} looks`,
  );
  expect(same(lifetime, [0, 1]), `${BATS} tasks ${JSON.stringify(lifetime)}`);
  // "bat" .. variation, of math.random(3).
  const clips = [...new Set(looks.map(({ clip }) => clip))].sort();
  expect(same(clips, ['bat1', 'bat2', 'bat3']), `${BATS} clips ${JSON.stringify(clips)}`);
  const plays = clipPlays
    .filter(play => play.file === fxFile(BATS))
    .flatMap(({ dynamic, ...play }) => (dynamic ? clips.map(clip => ({ ...play, clip })) : [play]));
  const catalog = snapshotClips({ clipPlays: plays }, `anim/dynamic/${COFFIN}.zip`, COFFIN, 1);
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, `${BATS} clips in the bank`);
  return {
    prefab: BATS,
    archive: `dynamic/${COFFIN}.zip`,
    bank: COFFIN,
    ...look,
    buildArchive: `${look.build}.zip`,
    clips: catalog.clips,
    clipSeconds: fxSeconds(COFFIN),
    // icebox_opened's inst._open_fx_time.
    cooldown: 1.3,
  };
}

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
  const { client, placer, master: construction, 'master-use': used } = recordings;
  for (const recording of snapshot.recordings) {
    expect(
      !ops(recording, 'inst', 'SetStateGraph').length && !ops(recording, 'inst', 'SetBrain').length,
      'stategraph or brain',
    );
    expect(!ops(recording, 'inst', 'OnSave', { kind: 'write' }).length, 'OnSave');
  }

  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, panel, ...others] = animAssets(client);
  expect(animation === ARCHIVE && bank === prefab && build === 'ice_box' && !others.length, 'art layout');
  const own = snapshot.clipPlays.filter(play => play.file === file);
  const catalog = snapshotClips({ ...snapshot, clipPlays: own }, animation, bank, facings(client));
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');

  const [idle, idleName] = args(client, 'SoundEmitter', 'PlaySound');
  const [, place, opening, closing] = ops(used, 'SoundEmitter', 'PlaySound').map(op => op.args[0]);
  const struck = ['PlayAnimation hit', 'DropEverything', 'PushAnimation closed', 'Close'];
  const [collapse] = args(used, 'global', 'SpawnPrefab', { entity: 0 });
  const [material] = args(used, 'inst', 'SetMaterial', { entity: null });
  const opens = ['PlayAnimation open', `PlaySound ${opening}`];
  const recorded = effects(used);
  const expected = [
    ...['PlayAnimation place', 'PushAnimation closed', `PlaySound ${place}`],
    ...opens,
    ...['PlayAnimation close', `PlaySound ${closing}`],
    ...opens,
    ...struck,
    ...struck,
    ...['DropLoot', 'DropEverything', `SpawnPrefab ${collapse}`, `SetMaterial ${material}`, 'Remove'],
  ];
  expect(same(recorded, expected), `callbacks: ${JSON.stringify(recorded)}`);
  expect(!effects(recordings['master-haunt']).length, 'haunt');

  const skins = skinArchives(construction, build);
  expect(same(Object.keys(skins).sort(), [...Object.keys(FROST), COFFIN].sort()), 'skins');
  const frost = Object.fromEntries(
    Object.entries(FROST).map(([skin, fx]) => [
      skin,
      frostFx(recordings[`master-${skin}`], skin, fx, snapshot.clipPlays, build),
    ]),
  );
  expect(spawnedFx(recordings['master-reskin-open'], FROST.icebox_crystal).length === 1, 'reskin while open');

  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const lastSnow = name => ops(recordings[name], 'AnimState', 'OverrideSymbol').at(-1).args[2];
  const hauntCooldown = written(construction, 'components.hauntable', 'cooldown');
  expect(hauntCooldown === construction.tuning.HAUNT_COOLDOWN_SMALL, 'tuning');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: facings(client),
    initialClip: clip,
    loop: loop ?? false,
    skins,
    ...catalog,
    clipSeconds: clipSeconds(bankClips(ARCHIVE, prefab), prefab),
    tags: tags(client, file),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    snow: {
      symbol: snowSymbol,
      build: snowBuild,
      source: snowSource,
      buildup: lastSnow('master-hail'),
      snowyBuildup: lastSnow('master-snow'),
    },
    placer: {
      prefab: placer.scenario.prefab,
      bank: args(placer, 'AnimState', 'SetBank')[0],
      build: args(placer, 'AnimState', 'SetBuild')[0],
      clip: placerClip,
      loop: placerLoop,
    },
    components: firstArgs(ops(construction, 'inst', 'AddComponent')),
    container: {
      widget: args(construction, 'components.container', 'WidgetSetup')[0],
      panelArchive: archiveName(panel),
      skipopensnd: written(construction, 'components.container', 'skipopensnd'),
      skipclosesnd: written(construction, 'components.container', 'skipclosesnd'),
    },
    workable: hammerWorkable(construction, prefab),
    collapse: { prefab: collapse, material },
    hauntCooldown,
    sounds: { idle: [idle, idleName], place, open: opening, close: closing },
    frostFx: frost,
    openFx: {
      [COFFIN]: batFx(
        snapshot.recordings.filter(({ scenario }) => scenario.name.startsWith(`master-${COFFIN}`)),
        snapshot.clipPlays,
      ),
    },
  };
}

const self = { parameters: [instance], returnType: 'void' };

export default {
  prefab,
  profile,
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: [
        [instance, '../icebox'],
        ['WorkableOnFinishFn', '../../../componets/src/workable'],
        ['WorkableOnWorkFn', '../../../componets/src/workable'],
      ],
      staticContracts: prefabContract(instance),
      registrations: workableRegistrations(instance),
      localContracts: { onopen: self, onclose: self, onbuilt: self },
    }),
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: ({ archive, initialClip, skins }) => ({
    [prefab]: { archive, idleAnimation: initialClip, skinArchives: skins },
  }),
};
