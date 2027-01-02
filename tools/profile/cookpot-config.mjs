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
import { cookpotScenes } from './cookpot-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'cookpot';
const file = `prefabs/${prefab}.lua`;
const instance = 'CookPotInstance';
const ART = 'cook_pot';
const ARCHIVE = `anim/${ART}.zip`;

/** What each scenario cooks: the recipe's ingredients, its product and its cooktime multiplier of BASE_COOK_TIME. */
const MEATBALLS = { product: 'meatballs', ingredients: ['meat', 'carrot', 'carrot', 'carrot'], cooktime: 0.75 };
const ICECREAM = { product: 'icecream', ingredients: ['ice', 'goatmilk', 'honey', 'honey'], cooktime: 0.5 };
const WETGOOP = { product: 'wetgoop', ingredients: ['ice', 'ice', 'ice', 'ice'], cooktime: 0.25 };
/** A hat: its art is another build's symbol, and its cookpot_perishtime of 0 never spoils it in the pot. */
const HAT = { product: 'batnosehat', ingredients: ['batnose', 'kelp', 'goatmilk', 'ice'], cooktime: 2 };
const BASE_COOK_TIME = 60 * 0.3333;
const cookSeconds = ({ cooktime }) => BASE_COOK_TIME * cooktime;
const SPOILED = 'spoiled_food';
/** An additems entry no recipe takes, which container:GiveItem drops beside the pot. */
const REFUSED = 'log';

/** Who opens, fills, lights and empties the pot: a player with an inventory. */
const COOK = 'entity:player:inventory';
const setUp = {
  fixture: `
  local _, argument = ...
  cook = argument("${COOK}")
  cook.userid, cook.player_classified = "KU_cook", {}
  cook.components.inventory.opencontainers = {}
  -- An ingredient as container.lua sees it; \`percent\` is its freshness, if it perishes.
  ingredient = function(name, percent)
    local item = CreateEntity()
    item.entity:AddTransform()
    item.prefab = name
    item:AddComponent("inventoryitem")
    if percent ~= nil then
      item:AddComponent("perishable")
      rawset(item.components.perishable, "GetPercent", function() return percent end)
    end
    return item
  end
`,
};
const container = code => ({ fixture: `local inst = ... inst.components.container:${code}` });
const open = container('Open(cook)');
const close = container('Close(cook)');
const give = (name, percent) => container(`GiveItem(ingredient("${name}", ${percent ?? 'nil'}))`);
const fill = ({ ingredients }, percent) => ingredients.map(name => give(name, percent));
const start = { fixture: 'local inst = ... inst.components.stewer:StartCooking(cook)' };
/** The recorded doer, as StartCooking's own caller passes it; without one the pot has no chef. */
const startAlone = { component: ['stewer', 'StartCooking'] };
const harvest = { component: ['stewer', 'Harvest', COOK], capture: true };
const longUpdate = seconds => ({ component: ['stewer', 'LongUpdate', seconds] });
const status = { field: ['inspectable', 'getstatus', 'self'] };
const hit = workleft => ({ work: ['SetOnWorkCallback', workleft, 1] });
const hammer = { work: ['SetOnFinishCallback'] };
const burnUp = { run: ['burnable', 'SetOnBurntFn', 'self'] };
const save = { save: true };
/** stewer:OnSave, which GetPersistData calls beside the prefab's. */
const saveStewer = { component: ['stewer', 'OnSave'], capture: true };
const load = (...data) => ({ call: ['OnLoad', ...data] });
const loadStewer = data => ({ component: ['stewer', 'OnLoad', data] });
/** The stewer's task of that delay runs, at the time it falls due. */
const due = (seconds, time = seconds) => ({ time, taskAt: seconds });

const master = (name, options = {}) => ({
  name,
  prefab,
  master: true,
  seed: 42,
  taskHandles: true,
  sortDependencies: true,
  sortAssets: true,
  spawnStubs: ['collapse_small'],
  componentMethods: { stewer: [] },
  ...options,
});
/** stewer.lua and container.lua themselves run and call the prefab's callbacks. */
const used = (name, steps, options = {}) =>
  master(name, {
    position: [10, 0, 20],
    sourceComponents: ['stewer', 'container'],
    componentUpdates: true,
    dispatchEvents: true,
    componentReferences: true,
    componentMethods: { inventoryitem: ['OnPutInInventory', 'OnRemoved', 'OnDropped'], burnable: ['Extinguish'] },
    componentFields: { inventoryitem: { cangoincontainer: true } },
    queries: { burnable: { IsBurning: false } },
    // What the pot spawns: its products, which perish except the ones without a perishtime, and OnLoadPostPass's items.
    spawnStubs: ['collapse_small', 'meatballs', 'icecream', 'wetgoop', 'batnosehat', SPOILED, 'carrot', REFUSED],
    spawnStubPhysics: true,
    spawnComponents: {
      meatballs: ['perishable'],
      icecream: ['perishable'],
      wetgoop: ['perishable'],
      [SPOILED]: ['stackable'],
      carrot: ['inventoryitem'],
      [REFUSED]: ['inventoryitem'],
    },
    steps: [setUp, ...steps],
    ...options,
  });
/** Closed with four ingredients in it. */
const filled = (recipe, percent) => [open, ...fill(recipe, percent), close];
const burning = { queries: { burnable: { IsBurning: true } } };

const PERISH_MED = 10 * 480;
/** 1 - (1 - 0.5) * 0.5: the product of half fresh ingredients starts at three quarters. */
const HALF_FRESH = 0.75;

/**
 * prefabs/cookpot.lua's cookpot. It sets no stategraph and no brain: its behaviour is the callbacks of its stewer, its
 * container, its workable, its burnable and onbuilt, so the steps of the MasterSim scenarios are its replays. The
 * archive_cookpot of the same file is not recorded.
 */
const profile = {
  file,
  requires: ['class', 'util', 'prefabutil'],
  stubs: {
    // The recipes and containers.lua name UI strings the recording does not read; no mod adds a recipe.
    cookpot_globals: `
      local text = {}
      text.__index = function() return setmetatable({}, text) end
      STRINGS = setmetatable({}, text)
      ModManager = { GetEnabledModNames = function() return {} end }
      -- oceanfishdef.lua keys its schools by ocean tile; tiledefs.lua, which names the tiles, needs the engine.
      setmetatable(_G, { __newindex = function(env, name, value)
        rawset(env, name, value)
        if name == "WORLD_TILES" then
          setmetatable(value, { __index = function(_, tile) return GROUND[tile] end })
        end
      end })
    `,
    'screens/redux/riftconfirmscreen': 'return {}',
  },
  scenes: cookpotScenes,
  standardSceneReferences: { sinking: 'boat' },
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42, sortDependencies: true, sortAssets: true },
    // prefabutil.lua MakePlacer("cookpot_placer", "cook_pot", "cook_pot", "idle_empty").
    { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42 },
    // Stand-in components, so the snapshot keeps every setter and field write of the constructor.
    master('master', { skins: true, tuning: ['BASE_COOK_TIME', 'HAUNT_TINY', 'PERISH_MED'] }),
    // A second draw of MakeSmallPropagator's random ranges.
    master('master-seed-43', { seed: 43 }),
    // Built, filled, lit, hit while it cooks and when it is done, then emptied by its chef.
    used('master-cook', [
      { event: ['onbuilt'] },
      status,
      ...filled(MEATBALLS, 0.5),
      start,
      status,
      hit(3),
      { time: 5, ...save },
      saveStewer,
      due(cookSeconds(MEATBALLS)),
      status,
      hit(2),
      { time: 1000, ...saveStewer },
      harvest,
      status,
      harvest,
    ]),
    // Lit from its open container, which StartCooking closes; the product spoils in the pot. Nobody takes it.
    used('master-spoil', [
      open,
      ...fill(MEATBALLS, 1),
      startAlone,
      due(cookSeconds(MEATBALLS)),
      due(PERISH_MED, cookSeconds(MEATBALLS) + PERISH_MED),
      status,
      saveStewer,
      { component: ['stewer', 'Harvest'], capture: true },
    ]),
    // The pot levels: icecream fills the pot low, wetgoop to the middle; both of fresh and unperishable ingredients.
    used('master-low', [...filled(ICECREAM), start, due(cookSeconds(ICECREAM)), harvest]),
    used('master-mid', [...filled(WETGOOP), start, due(cookSeconds(WETGOOP)), harvest]),
    // The hat cooks for longer than the 15 seconds getstatus tells apart, and keeps.
    used('master-hat', [
      ...filled(HAT, 0.5),
      start,
      status,
      { time: 30, ...status },
      due(cookSeconds(HAT)),
      saveStewer,
      harvest,
    ]),
    // onhit while empty, closed and open; the last hit, then onhammered drops what is in it.
    used('master-hit', [hit(3), open, give('meat', 1), hit(2), hit(0), hammer]),
    // onhammered harvests a finished product beside the pot, and drops nothing of one that still cooks.
    used('master-hammer-done', [...filled(MEATBALLS, 1), start, due(cookSeconds(MEATBALLS)), hammer]),
    used('master-hammer-cooking', [...filled(MEATBALLS, 1), start, hammer]),
    // Burning: it saves as burnt, and hammering puts the fire out first.
    used('master-burning', [save, hammer], burning),
    // Burnt down while cooking, open with an ingredient, and with a finished product; then inspected, hit and hammered.
    used('master-burnt-cooking', [...filled(MEATBALLS, 1), start, burnUp, status, save, hit(0), hammer]),
    used('master-burnt-open', [open, give('meat', 1), burnUp]),
    used('master-burnt-done', [...filled(MEATBALLS, 1), start, due(cookSeconds(MEATBALLS)), burnUp]),
    used('master-load', [load(), load({}), save, load({ burnt: true }), save], { populating: true }),
    // stewer:OnLoad: still cooking, done, done and spoiled, and done before its product began to spoil.
    used('master-load-cooking', [
      loadStewer({
        product: 'icecream',
        remainingtime: 20,
        product_spoilage: HALF_FRESH,
        chef_id: 'KU_cook',
        ingredient_prefabs: ICECREAM.ingredients,
      }),
      status,
      due(20),
      saveStewer,
    ]),
    used('master-load-done', [
      loadStewer({
        done: true,
        product: 'meatballs',
        product_spoilage: 1,
        spoiltime: PERISH_MED,
        remainingtime: 100,
      }),
      status,
      due(100),
      status,
    ]),
    used('master-load-spoiled', [loadStewer({ done: true, product: SPOILED, product_spoilage: 1 }), status, harvest]),
    used('master-load-restart', [
      loadStewer({ done: true, product: 'meatballs', product_spoilage: HALF_FRESH }),
      { task: true },
      status,
    ]),
    used('master-load-empty', [loadStewer({}), status]),
    // stewer:LongUpdate: into the cooking, past its end into the spoiling, further into it and past it.
    used('master-long-update', [
      ...filled(MEATBALLS, 1),
      start,
      longUpdate(5),
      saveStewer,
      longUpdate(100),
      saveStewer,
      longUpdate(1000),
      saveStewer,
      longUpdate(PERISH_MED),
      saveStewer,
    ]),
    // A set piece's data.additems, one of which is no ingredient. creatureStubs gives the spawned items their prefab.
    used(
      'master-additems',
      [
        { call: ['OnLoadPostPass', {}] },
        { call: ['OnLoadPostPass', {}, {}] },
        { call: ['OnLoadPostPass', {}, { additems: ['carrot', REFUSED] }] },
      ],
      { creatureStubs: ['carrot', REFUSED] },
    ),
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

/** skinprefabs.lua's cookpot skins: cookpot_init_fn is only SetSkin(build_name, "cook_pot"), of the skin's own build. */
function skinArchives(recording, build) {
  return Object.fromEntries(
    recording.skins.map(({ name, spawned, operations: [setSkin, ...rest] }) => {
      const [skinBuild, base] = setSkin.args;
      expect(!rest.length && !spawned.length && setSkin.name === 'SetSkin' && base === build, `init_fn of ${name}`);
      return [name, `dynamic/${skinBuild}.zip`];
    }),
  );
}

/** The recorded Play and Push calls of the prefab's callbacks, after the constructor's idle_empty. */
const queue = recording =>
  recording.operations
    .filter(op => op.entity === recording.entity && op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name))
    .slice(1)
    .map(({ name, args: [clip, loop] }) => `${name.slice(0, 4)} ${clip}${loop === true ? ' loop' : ''}`);

const OPENED = 'Play cooking_pre_loop';
const CLOSED = 'Play idle_empty';
const COOKING = 'Play cooking_loop loop';
const DONE = ['Play cooking_pst', 'Push idle_full'];
const STRUCK_EMPTY = ['Play hit_empty', 'Push idle_empty'];
const BURNT = 'Play burnt loop';
const COOKED = [OPENED, CLOSED, COOKING, ...DONE];
/** Each scenario's animation queue. A spoiled product changes the pot's symbols and plays nothing. */
const QUEUES = {
  cook: [
    ...['Play place', 'Push idle_empty', OPENED, CLOSED, COOKING],
    ...['Play hit_cooking', 'Push cooking_loop loop', ...DONE, 'Play hit_full', 'Push idle_full', CLOSED],
  ],
  // StartCooking closes the pot once it cooks, so onclose keeps cooking_loop.
  spoil: [OPENED, COOKING, ...DONE, CLOSED],
  low: [...COOKED, CLOSED],
  mid: [...COOKED, CLOSED],
  hat: [...COOKED, CLOSED],
  // Hitting an open pot closes it: onclose's idle_empty, then hit_empty.
  hit: [...STRUCK_EMPTY, OPENED, CLOSED, ...STRUCK_EMPTY, ...STRUCK_EMPTY],
  'hammer-done': [...COOKED, CLOSED],
  'hammer-cooking': [OPENED, CLOSED, COOKING],
  burning: [],
  'burnt-cooking': [OPENED, CLOSED, COOKING, BURNT],
  'burnt-open': [OPENED, BURNT],
  'burnt-done': [...COOKED, BURNT],
  load: [BURNT],
  'load-cooking': [COOKING, ...DONE],
  'load-done': ['Play idle_full'],
  'load-spoiled': ['Play idle_full', CLOSED],
  'load-restart': [COOKING, ...DONE],
  'load-empty': [],
  'long-update': COOKED,
  additems: [],
};
const STATUSES = {
  cook: ['EMPTY', 'COOKING_SHORT', 'DONE', 'EMPTY'],
  spoil: ['DONE'],
  hat: ['COOKING_LONG', 'COOKING_SHORT'],
  'burnt-cooking': ['BURNT'],
  'load-cooking': ['COOKING_LONG'],
  'load-done': ['DONE', 'DONE'],
  'load-spoiled': ['DONE'],
  'load-restart': ['DONE'],
  'load-empty': ['EMPTY'],
};

/** SetProductSymbol: which swap_<level> each product shows, and the build and symbol it draws there. */
function products(recordings) {
  const shown = {};
  const symbols = new Set();
  for (const recording of recordings) {
    const calls = recording.operations.filter(op => op.entity === recording.entity && op.source.file === file);
    calls.forEach((op, index) => {
      if (op.name !== 'OverrideSymbol') {
        return;
      }
      const layers = calls.slice(index - 3, index);
      const levels = layers.filter(({ name }) => name === 'Show').map(({ args: [layer] }) => layer);
      expect(
        levels.length === 1 && same(firstArgs(layers), ['swap_high', 'swap_mid', 'swap_low']),
        `layers of ${op.args[2]}`,
      );
      const [symbol, build, source] = op.args;
      symbols.add(symbol);
      shown[source] = { level: levels[0], build };
    });
  }
  expect(same([...symbols], ['swap_cooked']), 'product symbol');
  return shown;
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
  const animations = animAssets(client);
  expect(animations.includes(ARCHIVE) && bank === ART && build === ART && facings(client) === 1, 'art layout');
  const own = snapshot.clipPlays.filter(play => play.within !== 'cookpot_archive');
  const catalog = snapshotClips({ ...snapshot, clipPlays: own }, ARCHIVE, bank, facings(client));
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');

  for (const [name, expected] of Object.entries(QUEUES)) {
    const recorded = queue(scenario(name));
    expect(same(recorded, expected), `animation queue of ${name}: ${JSON.stringify(recorded)}`);
  }
  for (const [name, expected] of Object.entries(STATUSES)) {
    const recorded = ops(scenario(name), 'components.inspectable', 'getstatus', { kind: 'return' });
    expect(same(firstArgs(recorded), expected), `status of ${name}: ${JSON.stringify(firstArgs(recorded))}`);
  }
  const saves = name => firstArgs(ops(scenario(name), 'inst', 'OnSave', { kind: 'return' }));
  const burnt = { burnt: true };
  expect(
    same(['cook', 'burning', 'burnt-cooking', 'load'].map(saves), [[{}], [burnt], [burnt], [{}, burnt]]),
    'save data',
  );

  const sounds = Object.fromEntries(
    snapshot.recordings.flatMap(recording =>
      ops(recording, 'SoundEmitter', 'PlaySound').map(({ args: [path] }) => [
        path.slice(path.lastIndexOf('/') + 1),
        path,
      ]),
    ),
  );
  const { cook_pot_craft, cookingpot, cookingpot_close, cookingpot_finish, cookingpot_open, cookingpot_rattle } =
    sounds;
  expect(Object.keys(sounds).length === 6, `sounds ${Object.keys(sounds)}`);
  const looping = ops(scenario('cook'), 'SoundEmitter', 'PlaySound').filter(op => op.args[1] !== undefined);
  expect(same([...new Set(looping.map(op => op.args[1]))], ['snd']), 'looping sound');

  const food = products(snapshot.recordings);
  expect(food.batnosehat === undefined && food[SPOILED].level === 'swap_mid', 'products');
  const { tuning } = built;
  expect(Math.abs(tuning.BASE_COOK_TIME - BASE_COOK_TIME) < 1e-9 && tuning.PERISH_MED === PERISH_MED, 'tuning');
  const [collapse] = args(scenario('hit'), 'global', 'SpawnPrefab', { entity: 0 });
  const [material] = args(scenario('hit'), 'inst', 'SetMaterial', { entity: null });
  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const lastSnow = name => ops(recordings[name], 'AnimState', 'OverrideSymbol').at(-1).args[2];
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [fxPrefab, fxOffset] = args(built, 'components.burnable', 'AddBurnFX');
  const light = name => args(client, 'Light', name);
  return {
    prefab,
    archive: archiveName(ARCHIVE),
    // cook_pot_food.zip and every recipe's overridebuild, which the Lua lists once per recipe.
    foodArchives: [...new Set(animations.filter(path => path !== ARCHIVE && !path.includes('/ui_')).map(archiveName))],
    bank,
    build,
    facings: facings(client),
    initialClip: clip,
    loop: loop ?? false,
    skins: skinArchives(built, build),
    ...catalog,
    clipSeconds: clipSeconds(bankClips(ARCHIVE, bank), prefab),
    tags: tags(client, file),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physics: { radius: physicsRadius, height: physicsHeight },
    light: {
      enabled: light('Enable')[0],
      radius: light('SetRadius')[0],
      falloff: light('SetFalloff')[0],
      intensity: light('SetIntensity')[0],
      colour: light('SetColour'),
    },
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
    components: firstArgs(ops(built, 'inst', 'AddComponent')),
    container: {
      widget: args(built, 'components.container', 'WidgetSetup')[0],
      panelArchive: archiveName(animations.find(path => path.includes('/ui_'))),
      skipopensnd: written(built, 'components.container', 'skipopensnd'),
      skipclosesnd: written(built, 'components.container', 'skipclosesnd'),
    },
    // SetProductSymbol's recorded products: a recipe without an overridebuild draws its own name from foodBuild.
    productSymbol: 'swap_cooked',
    foodBuild: food[SPOILED].build,
    products: food,
    workable: hammerWorkable(built, prefab),
    collapse: { prefab: collapse, material },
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
    propagator: propagator([built, seed43], 'small'),
    hauntValue: args(built, 'components.hauntable', 'SetHauntValue')[0],
    // The "snd" loops are named; the others play once.
    sounds: {
      place: cook_pot_craft,
      open: cookingpot_open,
      close: cookingpot_close,
      finish: cookingpot_finish,
      idle: [cookingpot, 'snd'],
      rattle: [cookingpot_rattle, 'snd'],
    },
    tuning,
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
        [instance, '../cook_pot'],
        ['EntityPersistData', '../saveRecord'],
        ['NewEnts', '../prefabInstance'],
        ['WorkableOnFinishFn', '../../../componets/src/workable'],
        ['WorkableOnWorkFn', '../../../componets/src/workable'],
      ],
      staticContracts: prefabContract(instance),
      registrations: [...persistRegistrations(instance), ...workableRegistrations(instance)],
      localContracts: {
        startcookfn: self,
        onopen: self,
        onclose: self,
        SetProductSymbol: { parameters: [instance, 'string', 'string | undefined'], returnType: 'void' },
        spoilfn: self,
        ShowProduct: self,
        donecookfn: self,
        continuedonefn: self,
        continuecookfn: self,
        harvestfn: self,
        getstatus: { parameters: [instance], returnType: 'string' },
        onbuilt: self,
        onloadpostpass: { parameters: [instance, 'NewEnts', 'EntityPersistData | undefined'], returnType: 'void' },
        cookpot_common: self,
        cookpot_common_master: self,
        MakeCookPot: {
          parameters: ['string', ...Array(2).fill(`(inst: ${instance}) => void`), 'unknown', 'readonly string[]'],
          returnType: 'unknown',
        },
      },
    }),
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: ({ archive, initialClip, skins }) => ({
    [prefab]: { archive, idleAnimation: initialClip, skinArchives: skins },
  }),
};
