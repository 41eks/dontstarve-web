import {
  animAssets,
  archiveName,
  args,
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

const instance = 'OversizedVeggie';
const OVERSIZED = 'potato_oversized';
const ROTTEN = 'potato_oversized_rotten';

const master = (name, seed, steps = [], options = {}) => ({
  name,
  prefab: OVERSIZED,
  master: true,
  seed,
  state: { cycles: 11 },
  tuning: ['HEAVY_SPEED_MULT', 'PERISH_MED'],
  componentMethods: { weighable: ['Initialize', 'SetWeight'] },
  spawnStubs: [ROTTEN],
  steps,
  ...options,
});
const perish = { run: ['perishable', 'SetOnPerishFn', 'self'] };
const hammer = { work: ['SetOnFinishCallback'], worker: 'doer' };
const burn = { run: ['burnable', 'SetOnBurntFn', 'self'] };

/**
 * prefabs/veggies.lua MakeVeggie("potato", true): the giant potato an unstressed farm_plant_potato drops, and what it
 * rots into. Neither has a stategraph or brain, so the MasterSim scenarios' steps are their replays.
 */
const profile = {
  file: 'prefabs/veggies.lua',
  requires: ['class', 'util', 'mathutil'],
  scenes: standardScenes('potato_oversized', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: [
      'prefabs/veggies.lua',
      'prefabs/spoiledfood.lua',
      'prefabs/ash.lua',
      'prefabs/seeds.lua',
      'prefabs/underwater_salvageable.lua',
    ],
    animations: {
      farm_plant_potato: ['farm_plant_potato.zip'],
      farm_plant_seeds: ['farm_plant_seeds.zip'],
      seeds: ['seeds.zip'],
      potato: ['potato.zip'],
      spoiled: ['spoiled_food.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', prefab: OVERSIZED, master: false, seed: 42 },
    master('master', 42),
    // The carrier's swap_body shows the symbolswapdata's symbol while the potato is worn.
    master('carried', 42, [], { equip: {}, sourceComponents: ['symbolswapdata'] }),
    // Another seed draws another weight, last loot and propagator values.
    master('second-seed', 43),
    master('perish-ground', 44, [perish], { queries: { inventoryitem: { GetGrandOwner: 'nil' } } }),
    // Carried by anyone but a gym, it turns to one spoiled_food for each piece of loot.
    master('perish-carried', 45, [perish], {
      queries: { inventoryitem: { GetGrandOwner: 'tagged:player' } },
      componentFields: { lootdropper: { loot: ['potato', 'potato', 'potato_seeds', 'potato_seeds', 'potato'] } },
    }),
    master('hammered', 46, [hammer]),
    master('burnt', 47, [burn]),
    // A record without from_plant counts as grown; the harvest day is the saved one.
    master('save-load', 48, [
      { save: true },
      { call: ['OnPreLoad', { from_plant: false, harvested_on_day: 7 }] },
      { save: true },
      { call: ['OnPreLoad', { harvested_on_day: 9 }] },
      { save: true },
    ]),
    { name: 'rotten-client', prefab: ROTTEN, master: false, seed: 42 },
    master('rotten-master', 42, [], { prefab: ROTTEN }),
    master('rotten-carried', 42, [], { prefab: ROTTEN, equip: {}, sourceComponents: ['symbolswapdata'] }),
    master('rotten-hammered', 46, [hammer], { prefab: ROTTEN }),
    master('rotten-burnt', 47, [burn], { prefab: ROTTEN }),
  ],
  typeImports: [
    [instance, '../veggies_oversized'],
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['EquipmentOwner', '@dontstarve-web/signals'],
  ],
};

/** One prefab's client and MasterSim recordings as the fields its TS constructor reads. */
function oversizedConfig(snapshot, prefix = '') {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const client = recording(`${prefix}client`);
  const master = recording(`${prefix}master`);
  const carried = recording(`${prefix}carried`);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idle, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const archives = [...new Set(animAssets(client).map(archiveName))];
  if (archives.length !== 1 || archives[0] !== `${build}.zip` || bank !== build) {
    throw new Error('Expected the giant potato to draw the crop bank and build from one archive');
  }
  const clips = snapshotClips(snapshot, animAssets(client)[0], bank, 1);
  if (!Object.hasOwn(clips.clips, idle)) {
    throw new Error(`${idle} is not in ${bank}`);
  }
  const [carrier] = ops(carried, 'AnimState', 'OverrideSymbol', { entity: null }).filter(
    op => op.entity !== carried.entity,
  );
  const [symbol, swapBuild, sourceSymbol] = carrier.args;
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  return {
    client,
    master,
    clips,
    fields: {
      archive: archives[0],
      bank,
      build,
      idle,
      loop,
      tags: tags(client, snapshot.file),
      gymweight: written(client, 'inst', 'gymweight'),
      physicsRadius: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
      heavyRadius: args(master, 'components.heavyobstaclephysics', 'SetRadius')[0],
      cangoincontainer: written(master, 'components.inventoryitem', 'cangoincontainer'),
      sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
      equipslot: written(master, 'components.equippable', 'equipslot'),
      walkspeedmult: written(master, 'components.equippable', 'walkspeedmult'),
      workable: {
        action: workAction.name.slice('ACTIONS.'.length),
        workLeft: args(master, 'components.workable', 'SetWorkLeft')[0],
      },
      symbolSwapData: args(master, 'components.symbolswapdata', 'SetData'),
      carrierSymbol: { symbol, build: swapBuild, sourceSymbol },
      burnable: {
        fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
        burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      },
    },
  };
}

function config(snapshot) {
  const fresh = oversizedConfig(snapshot);
  const rotten = oversizedConfig(snapshot, 'rotten-');
  const second = snapshot.recordings.find(({ scenario }) => scenario.name === 'second-seed');
  const { master } = fresh;
  return {
    prefab: snapshot.prefab,
    ...fresh.fields,
    ...fresh.clips,
    baseName: written(fresh.client, 'inst', '_base_name'),
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    weighable: {
      type: written(master, 'components.weighable', 'type'),
      minMax: args(master, 'components.weighable', 'Initialize'),
    },
    propagator: propagator([master, second], 'medium'),
    rotten: {
      prefab: ROTTEN,
      ...rotten.fields,
      nameoverride: written(rotten.master, 'components.inspectable', 'nameoverride'),
      image: args(rotten.master, 'components.inventoryitem', 'ChangeImageName')[0],
      loot: args(rotten.master, 'components.lootdropper', 'SetLoot')[0],
      pickable: {
        removeWhenPicked: written(rotten.master, 'components.pickable', 'remove_when_picked'),
        useLootdropperForProduct: written(rotten.master, 'components.pickable', 'use_lootdropper_for_product'),
        picksound: written(rotten.master, 'components.pickable', 'picksound'),
      },
    },
    tuning: master.tuning,
  };
}

const voidFn = (...rest) => ({ parameters: [instance, ...rest], returnType: 'void' });

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance, ['OnSave', 'OnPreLoad'])],
    localContracts: {
      oversized_calcweightcoefficient: { parameters: ['string'], returnType: 'number' },
      oversized_onequip: voidFn('EquipmentOwner'),
      oversized_onunequip: voidFn('EquipmentOwner'),
      oversized_onfinishwork: voidFn('unknown'),
      oversized_onburnt: voidFn(),
      oversized_makeloots: { parameters: [instance, 'string'], returnType: 'string[]' },
      oversized_onperish: voidFn(),
      Oversized_OnSave: voidFn('EntityPersistData'),
      Oversized_OnPreLoad: voidFn('EntityPersistData'),
    },
  });
}

export default { prefab: OVERSIZED, profile, config, signatures };
