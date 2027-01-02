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

const prefab = 'carpentry_station';
const file = `prefabs/${prefab}.lua`;
const instance = 'PrefabInstance';
/** The one blade carpentry_blades.lua builds; its fn runs, so its tech tree and build come from the source. */
const BLADE = 'carpentry_blade_moonglass';
const blade = `prefab:${BLADE}`;

const prototyper = (method, ...parameters) => ({ component: ['prototyper', method, ...parameters] });
const holder = (method, ...parameters) => ({
  component: ['inventoryitemholder', method, ...parameters],
  capture: true,
});
const turnOn = prototyper('TurnOn', 'doer');
const turnOff = prototyper('TurnOff', 'doer');
const craft = CARPENTRY => prototyper('Activate', 'doer', { name: 'recipe', level: { CARPENTRY } });
const trees = { ...prototyper('GetTechTrees'), capture: true };
const queueAt = currentAnimation => ({ currentAnimation });
const status = { returns: ['inspectable', 'getstatus'] };
const save = { save: true };
const hit = { work: ['SetOnWorkCallback', 1, 1] };
const hammer = { work: ['SetOnFinishCallback'] };
const ignite = { component: ['burnable', 'Ignite'] };
const load = (...data) => ({ call: ['OnLoad', ...data] });

const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  taskHandles: true,
  spawnStubs: ['collapse_small'],
  componentMethods: {
    inventoryitemholder: ['SetAllowedTags', 'SetOnItemGivenFn', 'SetOnItemTakenFn'],
    inventoryitem: ['HibernateLivingItem', 'InheritWorldWetnessAtTarget', 'OnDropped'],
  },
  ...options,
});
/** The original prototyper and inventoryitemholder components call the station's callbacks. */
const used = (name, steps, options = {}) =>
  master(name, {
    sourceComponents: ['prototyper', 'inventoryitemholder'],
    instanceMethods: ['AddChild', 'RemoveChild', 'RemoveFromScene'],
    instanceQueries: { GetSaveRecord: { prefab: BLADE } },
    queries: { inventoryitem: { GetGrandOwner: 'nil' } },
    doer: { prefab: 'wilson', inventory: true },
    position: [10, 0, 20],
    steps,
    ...options,
  });

const profile = {
  file,
  prefabFiles: ['prefabs/carpentry_blades.lua'],
  requires: ['util', 'prefabutil'],
  scenes: standardScenes('carpentry_station', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: ['prefabs/carpentry_station.lua', 'prefabs/flint.lua', 'prefabs/ash.lua', 'prefabs/veggies.lua'],
    animations: {
      carpentry_station: ['carpentry_station.zip'],
      flint: ['flint.zip'],
      ashes: ['ash.zip'],
      farm_plant_seeds: ['farm_plant_seeds.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // prefabutil.lua MakePlacer("carpentry_station_placer", "carpentry_station", "carpentry_station", "idle").
    { name: 'placer', prefab: `${prefab}_placer`, master: false, seed: 42 },
    // Stand-in components, so the snapshot keeps every setter and field write of the constructor.
    master('master', { tuning: ['HAUNT_TINY'] }),
    // A second draw of MakeSmallPropagator's random ranges.
    master('master-seed-43', { seed: 43 }),
    // Every queue a builder's visit makes, with the clip each callback finds playing.
    used('master-prototyper', [
      { event: ['onbuilt'] },
      turnOn,
      queueAt('proximity_loop'),
      hit,
      queueAt('proximity_loop'),
      turnOff,
      turnOn,
      craft(2),
      turnOff,
      turnOn,
      craft(3),
      craft(0),
      prototyper('Activate', 'doer'),
      turnOff,
      queueAt('idle'),
      hit,
      queueAt('idle'),
      turnOn,
      status,
      save,
    ]),
    // The moon glass blade raises the tech level and overrides the build until it is taken, dropped or lost.
    used('master-blade', [
      trees,
      holder('CanTake', 'doer'),
      holder('GiveItem', blade, 'doer'),
      trees,
      holder('CanGive', blade, 'doer'),
      holder('OnSave'),
      save,
      holder('TakeItem', 'doer'),
      trees,
      holder('OnSave'),
      holder('GiveItem', blade, 'doer'),
      // InventoryItemHolder._onitemmissing: the held blade leaves by another way.
      { event: ['ondropped'] },
      trees,
      holder('OnLoad', { item: { prefab: BLADE } }),
      trees,
    ]),
    // An item with no blade_tech_tree goes back to its giver.
    used('master-rejected-blade', [
      holder('GiveItem', blade, 'doer'),
      { field: ['inventoryitemholder', 'onitemgivenfn', 'self', 'item:log:', 'doer'] },
      trees,
    ]),
    used('master-hammered', [holder('GiveItem', blade, 'doer'), turnOn, ignite, save, hammer]),
    // Burning up removes the prototyper while it is on and drops the blade.
    used('master-burnt', [
      holder('GiveItem', blade, 'doer'),
      turnOn,
      { run: ['burnable', 'SetOnBurntFn', 'self'] },
      status,
      save,
      hit,
      hammer,
    ]),
    used('master-load', [load(), load({}), load({ burnt: true }), status, save], { populating: true }),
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

const returned = (recording, target, name) => ops(recording, target, name, { kind: 'return' }).map(op => op.args);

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
  expect(animation === `anim/${build}.zip` && bank === build && !others.length, 'art layout');
  const catalog = snapshotClips(snapshot, animation, bank, facings(client));
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, 'clips outside its bank');

  expect(
    same(queue(scenario('prototyper')), [
      'Play place', // OnBuilt
      'Push idle',
      'Push proximity_loop loop', // turned on during place
      'Play hit_open',
      'Push proximity_loop loop',
      'Push idle', // turned off
      'Push proximity_loop loop', // turned on before the loop ends
      'Play use',
      'Push proximity_loop loop',
      'Push idle',
      'Push proximity_loop loop', // turned on during use
      ...Array(3).fill(['Play use', 'Push proximity_loop loop']).flat(),
      'Push idle',
      'Play hit_open',
      'Push idle',
      'Play proximity_loop loop', // turned on from idle
    ]),
    'animation queues',
  );
  expect(
    same(queue(scenario('hammered')), ['Play proximity_loop loop']) &&
      same(queue(scenario('burnt')), ['Play proximity_loop loop', 'Play burnt loop']) &&
      same(queue(scenario('load')), ['Play burnt loop']),
    'burnt animation',
  );
  const saves = name => returned(scenario(name), 'inst', 'OnSave').map(([data]) => data);
  expect(
    same(
      ['prototyper', 'blade', 'hammered', 'burnt', 'load'].map(name => saves(name)[0]),
      [{}, {}, { burnt: true }, { burnt: true }, { burnt: true }],
    ),
    'save data',
  );
  const statuses = name => returned(scenario(name), 'components.inspectable', 'getstatus').map(([value]) => value);
  expect(same(statuses('burnt'), ['BURNT']) && same(statuses('load'), ['BURNT']), 'burnt status');

  const blades = scenario('blade');
  const levels = returned(blades, 'components.prototyper', 'GetTechTrees').map(([tree]) => tree);
  const trees = written(built, 'components.prototyper', 'trees');
  const [, bladeTrees] = levels;
  expect(same(levels, [trees, bladeTrees, trees, trees, bladeTrees]) && !same(trees, bladeTrees), 'tech trees');
  expect(
    same(returned(scenario('rejected-blade'), 'components.prototyper', 'GetTechTrees'), [[trees]]),
    'returned blade',
  );
  const [bladeBuild, ...otherBuilds] = new Set(firstArgs(ops(blades, 'AnimState', 'AddOverrideBuild')));
  expect(
    !otherBuilds.length && firstArgs(ops(blades, 'AnimState', 'ClearOverrideBuild')).every(b => b === bladeBuild),
    'blade build',
  );
  const heldRecords = returned(blades, 'components.inventoryitemholder', 'OnSave').map(([data]) => data);
  expect(same(heldRecords[0], { item: { prefab: BLADE } }), 'held blade record');

  // EFFECTS_BUILD_BY_TECH_LEVEL, in the order the scenario crafts at levels 2 and 3; level 0 overrides nothing.
  const shavings = ops(scenario('prototyper'), 'AnimState', 'OverrideSymbol').map(op => op.args);
  expect(
    shavings.length === 2 && shavings.every(([symbol, , source]) => symbol === 'woodshaving' && source === symbol),
    'woodshaving overrides',
  );

  const hammered = scenario('hammered');
  const lootCalls = recording =>
    recording.operations.filter(op => op.target === 'components.lootdropper').map(op => [op.name, ...op.args]);
  expect(same(lootCalls(hammered), [['DropLoot']]) && lootCalls(scenario('burnt'))[0]?.[1] === 'ash', 'loot');
  const collapse = ops(hammered, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0]);
  const material = hammered.operations.find(op => op.name === 'SetMaterial').args[0];
  expect(same(collapse, ['collapse_small']), 'collapse effect');

  const sounds = name => ops(scenario(name), 'SoundEmitter', 'PlaySound').map(op => op.args);
  const [[place], [loop, loopName], [off], , [use]] = sounds('prototyper');
  const [fxPrefab, , fxSymbol] = args(built, 'components.burnable', 'AddBurnFX');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: facings(client),
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    ...catalog,
    clipSeconds: clipSeconds(bankClips(animation, bank), prefab),
    tags: tags(client, file),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physics: { radius: physicsRadius, height: physicsHeight },
    placer: {
      prefab: placer.scenario.prefab,
      bank: args(placer, 'AnimState', 'SetBank')[0],
      build: args(placer, 'AnimState', 'SetBuild')[0],
      clip: placerClip,
      loop: placerLoop,
    },
    components: firstArgs(ops(built, 'inst', 'AddComponent')),
    trees,
    blade: { prefab: BLADE, trees: bladeTrees, build: bladeBuild },
    allowedTags: args(built, 'components.inventoryitemholder', 'SetAllowedTags')[0],
    effectsBuildByTechLevel: { 2: shavings[0][1], 3: shavings[1][1] },
    effectsSymbol: shavings[0][0],
    workable: hammerWorkable(built, prefab),
    collapse: { prefab: collapse[0], material },
    burnable: {
      fxPrefab,
      fxSymbol,
      fxLevel: args(built, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(built, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([built, seed43], 'small'),
    hauntValue: args(built, 'components.hauntable', 'SetHauntValue')[0],
    sounds: { place, loop, loopName, off, use },
  };
}

const callback = (target, name, parameters, returnType = 'void', kind = 'write') => ({
  target,
  name,
  kind,
  parameters,
  returnType,
});
const bladeItem = 'ItemEntity & { blade_tech_tree?: TechTree; build_override?: string }';

export default {
  prefab,
  profile,
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: [
        ['EntityPersistData', '../saveRecord'],
        ['ItemEntity', '@dontstarve-web/inventory'],
        ['PrefabInstance', '../prefabInstance'],
        ['TechTree', '../../../componets/src/techtree'],
        ['WorkableOnFinishFn', '../../../componets/src/workable'],
        ['WorkableOnWorkFn', '../../../componets/src/workable'],
      ],
      staticContracts: prefabContract(instance),
      registrations: [
        ...persistRegistrations(instance),
        ...workableRegistrations(instance),
        callback('components.inspectable', 'getstatus', [instance], "'BURNT' | undefined"),
        callback('components.prototyper', 'onturnon', [instance]),
        callback('components.prototyper', 'onturnoff', [instance]),
        callback('components.prototyper', 'onactivate', [
          instance,
          instance,
          '{ readonly level: Readonly<Partial<TechTree>> } | undefined',
        ]),
        callback(
          'components.inventoryitemholder',
          'SetOnItemGivenFn',
          [instance, bladeItem, `${instance} | undefined`],
          'void',
          'call',
        ),
        callback(
          'components.inventoryitemholder',
          'SetOnItemTakenFn',
          [instance, bladeItem, `${instance} | undefined`],
          'void',
          'call',
        ),
      ],
      localContracts: { OnBuilt: { parameters: [instance], returnType: 'void' } },
    }),
  catalog: ({ archive, initialClip, clips, physics }) => ({
    [prefab]: {
      archive,
      idleAnimation: initialClip,
      burntAnimation: clips.burnt.name,
      radius: physics.radius,
    },
  }),
};
