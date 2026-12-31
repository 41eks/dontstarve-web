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

const prefab = 'saltbox';
const file = `prefabs/${prefab}.lua`;
const instance = 'SaltBoxInstance';
const ARCHIVE = `anim/${prefab}.zip`;

const built = { event: ['onbuilt'] };
// container.lua Open passes onopenfn { doer = doer }, Close passes onclosefn the doer; saltbox.lua's take only inst.
const open = { field: ['container', 'onopenfn', 'self'] };
const close = { field: ['container', 'onclosefn', 'self'] };
const hit = workleft => ({ work: ['SetOnWorkCallback', workleft, 1] });
const hammer = { work: ['SetOnFinishCallback'] };

const master = (name, options = {}) => ({
  name,
  prefab,
  master: true,
  seed: 42,
  spawnStubs: ['collapse_small'],
  componentMethods: { preserver: ['SetPerishRateMultiplier'] },
  ...options,
});

/**
 * prefabs/saltbox.lua fn(). It sets no stategraph and no brain: its behaviour is the callbacks of its container, its
 * workable and onbuilt, so the steps of the MasterSim scenarios are its replays.
 */
const profile = {
  file,
  requires: ['prefabutil'],
  scenes: standardScenes('saltbox', {
    chains: ['blast', 'sinking'],
    contents: ['meat'],
    prefabFiles: [
      'prefabs/saltbox.lua',
      'prefabs/saltrock.lua',
      'prefabs/gem.lua',
      'prefabs/cutstone.lua',
      'prefabs/meats.lua',
    ],
    animations: {
      saltbox: ['saltbox.zip'],
      salt: ['salt.zip'],
      gems: ['gems.zip'],
      cutstone: ['cutstone.zip'],
      meat: ['meat.zip'],
    },
  }),
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42 },
    // prefabutil.lua MakePlacer("saltbox_placer", "saltbox", "saltbox", "closed").
    { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42 },
    master('master', { skins: true, tuning: ['PERISH_SALTBOX_MULT', 'HAUNT_COOLDOWN_SMALL'] }),
    // Built, opened and closed, then hammered down: workable.lua runs onwork on the last hit too, before onfinish.
    master('master-use', { position: [10, 0, 20], steps: [built, open, close, open, hit(1), hit(0), hammer] }),
    // onhaunt is _hauntempty: a haunt neither drops an item nor works the box.
    master('master-haunt', { steps: [{ run: ['hauntable', 'SetOnHauntFn', 'self'] }] }),
    // MakeSnowCovered and UpdateLunarHailBuildup by TheWorld.state.issnowcovered and the hail's state.
    master('master-snow', { state: { issnowcovered: true }, lunarHailWorkable: true }),
    master('master-hail', { lunarHailWorkable: true }),
  ],
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${prefab} ${what}`);
  }
}

/** skinprefabs.lua's saltbox skins: each saltbox_init_fn is only basic_init_fn's SetSkin(build_name, "saltbox"). */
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

/** What the prefab's callbacks do, in order, after the constructor; the collapse FX's own construction is left out. */
function effects(recording) {
  const { operations } = recording;
  const constructed = operations.findLastIndex(op => op.name === 'SetOnHauntFn');
  return operations
    .slice(constructed + 1)
    .filter(op => op.kind === 'call' && op.target !== 'Transform' && op.target !== 'entity')
    .map(({ name, args: [first] }) => (first === undefined ? name : `${name} ${first}`));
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
  expect(animation === ARCHIVE && bank === prefab && build === prefab && !others.length, 'art layout');
  const catalog = snapshotClips(snapshot, animation, bank, facings(client));
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');

  const sounds = Object.fromEntries(
    ops(used, 'SoundEmitter', 'PlaySound').map(({ args: [path] }) => [path.slice(path.lastIndexOf('/') + 1), path]),
  );
  const struck = ['PlayAnimation hit', 'DropEverything', 'PushAnimation closed', 'Close'];
  const [collapse] = args(used, 'global', 'SpawnPrefab', { entity: 0 });
  const [material] = args(used, 'inst', 'SetMaterial', { entity: null });
  const opened = ['PlayAnimation open', `PlaySound ${sounds.open}`];
  const recorded = effects(used);
  const expected = [
    ...['PlayAnimation place', 'PushAnimation closed', `PlaySound ${sounds.place}`],
    ...opened,
    ...['PlayAnimation close', `PlaySound ${sounds.close}`],
    ...opened,
    ...struck,
    ...struck,
    ...['DropLoot', 'DropEverything', `SpawnPrefab ${collapse}`, `SetMaterial ${material}`, 'Remove'],
  ];
  expect(same(recorded, expected), `callbacks: ${JSON.stringify(recorded)}`);
  expect(!effects(recordings['master-haunt']).length, 'haunt');

  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const lastSnow = name => ops(recordings[name], 'AnimState', 'OverrideSymbol').at(-1).args[2];
  const { tuning } = construction;
  const [perishRate] = args(construction, 'components.preserver', 'SetPerishRateMultiplier');
  const hauntCooldown = written(construction, 'components.hauntable', 'cooldown');
  expect(perishRate === tuning.PERISH_SALTBOX_MULT && hauntCooldown === tuning.HAUNT_COOLDOWN_SMALL, 'tuning');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: facings(client),
    initialClip: clip,
    loop: loop ?? false,
    skins: skinArchives(construction, build),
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
    perishRate,
    workable: hammerWorkable(construction, prefab),
    collapse: { prefab: collapse, material },
    lunarHail: {
      totalWork: args(construction, 'components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: args(construction, 'components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
    },
    hauntCooldown,
    sounds,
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
        [instance, '../saltbox'],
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
