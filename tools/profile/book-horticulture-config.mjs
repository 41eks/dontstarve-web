import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const BOOK = 'book_horticulture';
const SPELL = 'book_horticulture_spell';
const FX = 'fx_plants_small_under_book';
const spellInst = 'BookHorticultureSpell';

/** A plant with `growable` whose magicgrowable is set; `returns` holds what its methods answer. */
const magic = (returns = { DoMagicGrowth: true }) => ({
  growable: { fields: { magicgrowable: true, domagicgrowthfn: returns.DoMagicGrowth }, returns },
});
/** One plant for each way out of trygrowth: those it leaves alone, then those it grows. */
const REFUSED = [
  // None of the four components: not a target.
  { tags: ['plant'] },
  { inlimbo: true, components: magic() },
  { components: { ...magic(), witherable: { returns: { IsWithered: true } } } },
  { components: { growable: { fields: { magicgrowable: true }, returns: { DoGrowth: false } } } },
  // A growable that magic may not grow falls through to its pickable.
  {
    components: {
      growable: {},
      pickable: { fields: { caninteractwith: true }, returns: { CanBePicked: true } },
    },
  },
  { components: { pickable: { returns: { CanBePicked: false, FinishGrowing: false } } } },
  { components: { crop: { fields: { rate: 0 } } } },
  { components: { crop: { fields: { rate: 0.5 }, returns: { DoGrow: false } } } },
  { components: { harvestable: { returns: { CanBeHarvested: false } } } },
];
const GROWN = [
  { components: magic() },
  { components: { ...magic(), simplemagicgrower: { returns: { StartGrowing: true } } } },
  { components: magic({ DoGrowth: true }) },
  { tags: ['tree'], components: { growable: { returns: { DoGrowth: true } } } },
  { components: { pickable: { returns: { CanBePicked: false, FinishGrowing: true, ConsumeCycles: true } } } },
  { components: { crop: { fields: { rate: 0.5 }, returns: { DoGrow: true } } } },
  {
    tags: ['mushroom_farm'],
    components: { harvestable: { returns: { CanBeHarvested: true, IsMagicGrowable: true, DoMagicGrowth: true } } },
  },
  {
    tags: ['mushroom_farm'],
    components: { harvestable: { returns: { CanBeHarvested: true, IsMagicGrowable: false, Grow: true } } },
  },
];

/** The original Book component reads the book; then `tasks` of the spell's GrowNext tasks run. */
const read = (name, findEntities, tasks = 0) => ({
  name,
  prefab: BOOK,
  master: true,
  seed: 42,
  doer: { tags: ['player'] },
  sourceComponents: ['book'],
  findEntities,
  steps: [
    { component: ['book', 'OnRead', 'doer'], capture: true },
    ...Array.from({ length: tasks }, () => ({ spawnedTask: SPELL })),
  ],
});
const master = (name, seed) => ({
  name,
  prefab: BOOK,
  master: true,
  seed,
  componentMethods: { book: ['SetOnRead', 'SetOnPeruse', 'SetReadSanity', 'SetPeruseSanity', 'SetFx'] },
  tuning: ['HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY', 'LAUNCH_SPEED_SMALL'],
});
const load = (data, steps = []) => [{ call: ['OnLoadPostPass', { a: { entity: { GUID: 'a' } } }, data] }, ...steps];

/**
 * prefabs/books.lua `book_horticulture`, the spell entity its read spawns and the FX under its reader. None has a
 * stategraph or brain, so the MasterSim scenarios' steps are their replays. The book has no vanilla skins.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: standardScenes('book_horticulture', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/books.lua', 'prefabs/ash.lua'],
    animations: { books: ['books.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', prefab: BOOK, master: false, seed: 42 },
    master('master', 42),
    // Another seed draws other propagator values.
    master('second-seed', 43),
    read('read-nothing', []),
    read('read-branches', [...REFUSED, ...GROWN], GROWN.length),
    // Twelve plants, of which one read grows BOOK_GARDENING_MAX_TARGETS.
    read(
      'read-limit',
      Array.from({ length: 12 }, () => ({ components: magic() })),
      9,
    ),
    { name: 'spell-client', prefab: SPELL, master: false, seed: 42 },
    // A saved target that is gone is skipped; the saved maximize is not read back (Lua 143 reads inst.maximize).
    {
      name: 'spell-load',
      prefab: SPELL,
      master: true,
      seed: 42,
      steps: load({ targets: ['a', 'gone'], count: 3, maximize: true }, [{ save: true }]),
    },
    { name: 'spell-load-empty', prefab: SPELL, master: true, seed: 42, steps: load({}, [{ task: true }]) },
    { name: 'fx', prefab: FX, master: true, seed: 42 },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['BookReader', '../books'],
    ['BookResult', '../../../componets/src/book'],
    [spellInst, '../book_horticulture_spell'],
    ['GrowthTarget', '../book_horticulture_spell'],
    ['EntityPersistData', '../saveRecord'],
    ['NewEnts', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const [client, first, fx] = ['client', 'master', 'fx'].map(recording);
  const component = (name, method) => args(first, `components.${name}`, method);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idle, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const [size] = args(client, 'components.floater', 'SetSize');
  const [scale] = args(client, 'components.floater', 'SetScale');
  // MakeBook's def.name and MakeFX's anim are arguments, so the clip scan lists both as dynamicClips.
  const resolve = (path, bank, clip) => {
    const { clips } = snapshotClips(
      { ...snapshot, clipPlays: [{ clip, kind: 'play', target: 'inst', file: snapshot.file, line: 0 }] },
      path,
      bank,
      1,
    );
    if (!Object.hasOwn(clips, clip)) {
      throw new Error(`${clip} is not in ${path} bank ${bank}`);
    }
    return clips[clip];
  };
  const { clipsNotInBank, dynamicClips } = snapshotClips(snapshot, `anim/${build}.zip`, bank, 1);
  const find = ops(recording('read-limit'), 'global', 'FindEntities', { entity: 0 })[0].args;
  const spell = recording('spell-load');
  const counts = recording('read-limit')
    .operations.filter(op => op.name === '_count')
    .map(op => op.args[0]);
  const [fxBank] = args(fx, 'AnimState', 'SetBank');
  const [fxBuild] = args(fx, 'AnimState', 'SetBuild');
  const [fxAnim] = args(fx, 'AnimState', 'PlayAnimation');
  const fail = recording('read-nothing').operations.find(op => op.kind === 'return').args;
  if (counts[0] !== 10 || counts.length !== 10 || fail[0] !== false) {
    throw new Error('Unexpected book_horticulture spell recording');
  }
  return {
    prefab: snapshot.prefab,
    archive: animAssets(client)
      .map(archiveName)
      .find(name => name === `${build}.zip`),
    bank,
    build,
    idle,
    loop,
    clips: { [idle]: resolve(`anim/${build}.zip`, bank, idle) },
    clipsNotInBank,
    dynamicClips,
    tags: tags(client, snapshot.file),
    floater: { size, scale },
    swapBuild: written(first, 'inst', 'swap_build'),
    swapPrefix: written(first, 'inst', 'swap_prefix'),
    fxUnder: written(first, 'inst', 'def').fx_under,
    uses: component('finiteuses', 'SetMaxUses')[0],
    readSanity: component('book', 'SetReadSanity')[0],
    peruseSanity: component('book', 'SetPeruseSanity')[0],
    fuel: written(first, 'components.fuel', 'fuelvalue'),
    burnable: {
      fxLevel: component('burnable', 'SetFXLevel')[0],
      burnTime: component('burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([first, recording('second-seed')], 'small'),
    haunt: launchHaunt(first),
    failReason: fail[1],
    spell: {
      prefab: SPELL,
      tags: tags(spell),
      radius: find[3],
      cantTags: find[5],
      oneofTags: find[6],
      maxTargets: counts[0],
    },
    fx: {
      prefab: FX,
      archive: `${fxBuild}.zip`,
      bank: fxBank,
      anim: fxAnim,
      facings: facings(fx),
      tags: tags(fx),
      clips: { [fxAnim]: resolve(`anim/${fxBuild}.zip`, fxBank, fxAnim) },
    },
  };
}

function signatures(snapshot) {
  const bookFn = { parameters: ['ItemEntity', 'BookReader'], returnType: 'BookResult' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: new Map(),
    registrations: [
      { target: 'components.book', name: 'SetOnRead', kind: 'call', ...bookFn },
      { target: 'components.book', name: 'SetOnPeruse', kind: 'call', ...bookFn },
      {
        target: 'inst',
        name: 'OnSave',
        kind: 'write',
        parameters: [spellInst, 'EntityPersistData'],
        returnType: 'readonly string[]',
      },
      {
        target: 'inst',
        name: 'OnLoadPostPass',
        kind: 'write',
        parameters: [spellInst, 'NewEnts', 'EntityPersistData'],
        returnType: 'void',
      },
    ],
    localContracts: {
      trygrowth: { parameters: ['GrowthTarget', 'boolean | undefined'], returnType: 'boolean' },
      GrowNext: { parameters: [spellInst], returnType: 'void' },
      book_horticulture_spell_OnSave: {
        parameters: [spellInst, 'EntityPersistData'],
        returnType: 'readonly string[]',
      },
      book_horticulture_spell_OnLoadPostPass: {
        parameters: [spellInst, 'NewEnts', 'EntityPersistData'],
        returnType: 'void',
      },
      book_horticulture_spell_fn: { parameters: [], returnType: spellInst },
      do_book_horticulture_spell: {
        parameters: ['number', 'number', 'number', 'boolean | undefined'],
        returnType: 'BookResult',
      },
    },
  });
}

export default { prefab: BOOK, profile, config, signatures };
