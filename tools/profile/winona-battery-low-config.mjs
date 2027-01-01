import {
  animAssets,
  archiveName,
  args,
  clipSeconds,
  bankClips,
  facings,
  firstArgs,
  hammerWorkable,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { winonaBatteryLowScenes } from './winona-spotlight-scenes.mjs';

const instance = 'WinonaBatteryLowInstance';

/** fueled.lua itself runs; the others only record what is asked of them. The spotlight's scenes run them all (spotlight-power). */
const stubbed = {
  spawnStubs: ['collapse_small'],
  queries: {
    workable: { CanBeWorked: true },
    circuitnode: { IsConnected: true },
  },
  sourceComponents: ['fueled'],
  componentMethods: {
    deployhelper: ['AddRecipeFilter', 'AddKeyFilter', 'StopHelper'],
    portablestructure: ['SetOnDismantleFn'],
    circuitnode: [
      'SetRange',
      'SetFootprint',
      'SetOnConnectFn',
      'SetOnDisconnectFn',
      'ConnectTo',
      'Disconnect',
      'ForEachNode',
    ],
    battery: ['SetCanBeUsedFn', 'SetOnUsedFn', 'SetResolvePartialChargeMultFn'],
  },
};
const master = (name, steps, options = {}) => ({ name, master: true, seed: 42, ...stubbed, ...options, steps });
/** The frames of the clip it loads into (Lua 780). */
const animationFrames = {
  idle_charge: bankClips('anim/winona_battery_low.zip', 'winona_battery_low').get('idle_charge').entries[0].frames,
};
const status = { field: ['inspectable', 'getstatus', 'self'] };
const save = { save: true };

/**
 * prefabs/winona_battery_low.lua: the generator, whose chemical fuel powers what stands in its circuit and charges
 * whoever draws from it. It folds into winona_battery_low_item, which has its own profile. The skills, and adding the
 * shadow fuels they allow, are not in the scope of this profile.
 */
const profile = {
  file: 'prefabs/winona_battery_low.lua',
  requires: ['class', 'util', 'prefabutil', 'winona_battery_low_globals'],
  // sourcemodifierlist.lua asks whether a modifier's source is an entity, to forget it once removed.
  stubs: {
    winona_battery_low_globals: 'EntityScript = { is_instance = function() return false end } return true',
  },
  scenes: winonaBatteryLowScenes,
  scenarios: [
    { name: 'client', master: false, seed: 42, ...stubbed },
    master('master', [status, { component: ['fueled', 'GetCurrentSection'], capture: true }], {
      skins: true,
      tuning: [
        'WINONA_BATTERY_LOW_MAX_FUEL_TIME',
        'WINONA_BATTERY_LOW_FUEL_RATE_MULT',
        'WINONA_BATTERY_LOW_SHADOW_FUEL_RATE_MULT',
        'WINONA_BATTERY_MIN_LOAD',
        'WINONA_BATTERY_RANGE',
        'WINONA_ENGINEERING_FOOTPRINT',
      ],
    }),
    master('master-seed-43', [], { seed: 43 }),
    master('master-built', [{ event: ['onbuilt'] }, { task: true }, { event: ['animover'] }]),
    master('master-circuit', [
      { task: true },
      { run: ['circuitnode', 'SetOnConnectFn', 'self'] },
      { event: ['engineeringcircuitchanged'] },
      { call: ['OnEntitySleep'] },
      { call: ['OnEntityWake'] },
      { component: ['fueled', 'SetPercent', 0] },
      status,
      { component: ['fueled', 'SetPercent', 0.5] },
      { component: ['fueled', 'DoUpdate', 1] },
      { run: ['circuitnode', 'SetOnDisconnectFn', 'self'] },
    ]),
    master('master-hit', [
      { work: ['SetOnWorkCallback', 3, 1] },
      { event: ['animover'] },
      save,
      { work: ['SetOnFinishCallback'] },
    ]),
    master('master-burnt', [
      { run: ['burnable', 'SetOnBurntFn', 'self'] },
      status,
      save,
      { work: ['SetOnFinishCallback'] },
    ]),
    master('master-loaded', [{ call: ['OnLoad', {}] }, { call: ['OnLoadPostPass'] }, save], {
      animationFrames,
    }),
    // What a save left of shadow fuel is spent before the rest (Lua 563-577).
    master(
      'master-shadow',
      [
        { call: ['CheckElementalBattery'], capture: true },
        { call: ['OnLoad', { nightmare: 30 }] },
        { call: ['CheckElementalBattery'], capture: true },
        { call: ['OnLoad', { nightmare: 20, horror: 10 }] },
        { call: ['CheckElementalBattery'], capture: true },
        { call: ['ConsumeBatteryAmount', { fuel: 320, shard: 2 }, 2] },
        save,
        { call: ['ConsumeBatteryAmount', { fuel: 320, shard: 2 }] },
        { call: ['CheckElementalBattery'], capture: true },
        save,
        { call: ['OnUsedIndirectly', 'doer'] },
      ],
      { animationFrames },
    ),
    master('master-loaded-burnt', [{ call: ['OnLoad', { burnt: true }] }, save]),
  ],
  typeImports: [
    [instance, '../winona_battery_low'],
    ['FuelLevelsInst', '../winona_battery_low'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['WinonaBatteryLowItem', '../winona_battery_low'],
    ['BatteryCanBeUsedResult', '../../../componets/src/battery'],
    ['FuelItem', '../../../componets/src/fuel'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const { client, master: built } = recordings;
  const { tuning } = built;
  const [archive] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const filters = name => firstArgs(ops(client, 'components.deployhelper', name));
  // fueled.lua keeps what it is told, so its fuel types are read from their tags and its sections from a full one.
  const [chemical, nightmare] = tags(built)
    .filter(tag => tag.endsWith('_fueled'))
    .map(tag => tag.slice(0, -'_fueled'.length));
  const lightOverrides = Object.fromEntries(
    ops(client, 'AnimState', 'SetSymbolLightOverride').map(({ args: [symbol, value] }) => [symbol, value]),
  );
  assertChecks('winona_battery_low', {
    'one archive with bank and build': [archiveName(archive) === `${bank}.zip` && bank === build],
    'no stategraph and no brain': [!ops(built, 'inst', 'SetStateGraph').length, !ops(built, 'inst', 'SetBrain').length],
    'chemical fuel, and the shadows as well': [chemical === 'CHEMICAL', nightmare === 'NIGHTMARE'],
  });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    bank,
    build,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    ...snapshotClips(snapshot, archive, bank, facings(client)),
    clipSeconds: clipSeconds(
      new Map([...bankClips(archive, bank)].sort(([a], [b]) => a.localeCompare(b))),
      snapshot.prefab,
    ),
    skins: Object.fromEntries(
      built.skins.map(({ name, operations }) => [
        name,
        `dynamic/${operations.find(op => op.name === 'OverrideItemSkinSymbol').args[1]}.zip`,
      ]),
    ),
    skinSymbols: [
      ...new Set(built.skins[0].operations.filter(op => op.name === 'OverrideItemSkinSymbol').map(op => op.args[0])),
    ],
    tags: tags(client, snapshot.file),
    hidden: firstArgs(ops(client, 'AnimState', 'Hide')),
    lightOverrides,
    bloom: firstArgs(ops(client, 'AnimState', 'SetSymbolBloom')),
    physics: { radius: args(client, 'inst', 'SetPhysicsRadiusOverride')[0] },
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    minimap: { icon: args(client, 'MiniMapEntity', 'SetIcon')[0] },
    deployhelper: { recipes: filters('AddRecipeFilter'), keys: filters('AddKeyFilter') },
    fueled: {
      maxFuel: tuning.WINONA_BATTERY_LOW_MAX_FUEL_TIME,
      sections: ops(built, 'components.fueled', 'GetCurrentSection', { kind: 'return' })[0].args[0],
      fueltype: chemical,
      secondaryfueltype: nightmare,
      rateMult: tuning.WINONA_BATTERY_LOW_FUEL_RATE_MULT,
      shadowRateMult: tuning.WINONA_BATTERY_LOW_SHADOW_FUEL_RATE_MULT,
      minLoad: tuning.WINONA_BATTERY_MIN_LOAD,
    },
    circuitnode: {
      range: one(built, 'components.circuitnode', 'SetRange').args[0],
      footprint: args(built, 'components.circuitnode', 'SetFootprint')[0],
      connectsacrossplatforms: written(built, 'components.circuitnode', 'connectsacrossplatforms'),
      rangeincludesfootprint: written(built, 'components.circuitnode', 'rangeincludesfootprint'),
    },
    workable: hammerWorkable(built, snapshot.prefab),
    burnable: {
      fxLevel: args(built, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(built, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([built, recordings['master-seed-43']], 'medium'),
  };
}

function signatures(snapshot) {
  const contract = (parameters, returnType = 'void') => ({ parameters, returnType });
  const plain = contract([instance]);
  const node = contract([instance, 'PrefabInstance']);
  const player = 'PrefabInstance | undefined';
  const levels = "'_chemical_level' | '_nightmare_level' | '_horror_level'";
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance)],
    localContracts: {
      CalcFuelRateRescale: contract([instance], 'number'),
      CalcEfficiencyMult: contract([instance, 'number | undefined'], 'number'),
      ApplyEfficiencyBonus: plain,
      IsEngineerOnline: contract([instance], 'boolean'),
      ConfigureSkillTreeUpgrades: contract([instance, player], 'boolean'),
      OnUpdatePlacerHelper: contract(['PrefabInstance']),
      DoAddBatteryPower: node,
      OnBatteryTask: plain,
      StartBattery: plain,
      StopBattery: plain,
      UpdateCircuitPower: plain,
      OnCircuitChanged: plain,
      NotifyCircuitChanged: node,
      BroadcastCircuitChanged: plain,
      OnConnectCircuit: plain,
      OnDisconnectCircuit: plain,
      UpdateSoundLoop: contract([instance, 'number']),
      StartSoundLoop: plain,
      StopSoundLoop: plain,
      OnEntityWake: plain,
      RefreshFuelTypeEffects: plain,
      ClearAllFuelLevels: plain,
      AdjustLevelsByPriority: contract(['FuelLevelsInst', levels, levels, levels]),
      OnHitAnimOver: plain,
      PlayHitAnim: plain,
      OnWorkedBurnt: plain,
      OnBurnt: plain,
      GetStatus: contract([instance], "'BURNT' | 'BURNING' | 'OFF' | 'LOWPOWER' | undefined"),
      SetFuelEmpty: contract([instance, 'boolean']),
      OnFuelEmpty: plain,
      CanAddFuelItem: contract(['FuelLevelsInst', 'FuelItem | undefined', player], 'boolean'),
      OnAddFuelAdjustLevels: contract(['FuelLevelsInst', 'FuelItem', 'number', player]),
      OnAddFuelItem: contract([instance, 'FuelItem', 'number', player]),
      OnAddFuel: plain,
      OnUpdateFueled: plain,
      OnFuelSectionChange: contract(['number', 'number | undefined', instance]),
      CalcFuelMultiplier: contract(['FuelLevelsInst', 'FuelItem'], 'number'),
      CalcActualFuel: contract(
        [instance, player],
        'readonly [actual_fuel: number, efficiency_mult: number] | undefined',
      ),
      CanBeUsedAsBattery: contract([instance, player, 'number | undefined'], 'BatteryCanBeUsedResult'),
      UseAsBattery: contract([instance, player, 'number | undefined']),
      ResolvePartialChargeMult: contract([instance, player, 'number'], 'number'),
      CopyAllProperties: contract(['FuelLevelsInst', 'FuelLevelsInst']),
      CheckElementalBattery: contract([instance], "'horror' | 'nightmare' | undefined"),
      ChangeToItem: plain,
      OnDismantle: plain,
      ConsumeBatteryAmount: contract([instance, '{ readonly fuel: number }', 'number | undefined', player]),
      OnUsedIndirectly: contract([instance, player]),
      OnDeployed: contract([instance, 'WinonaBatteryLowItem', player]),
      OnInit: plain,
      OnLoadPostPass: plain,
      OnBuilt3: plain,
      OnBuilt2: plain,
      OnBuilt1: contract([instance, 'number']),
      DoBuiltOrDeployed: contract([instance, player, 'string', 'string', 'number', 'number']),
      OnBuilt: contract([instance, '{ builder?: PrefabInstance } | undefined']),
      OnEnableHelper: contract([instance, 'boolean', 'string | undefined', player]),
      OnStartHelper: plain,
    },
  });
}

export default {
  prefab: 'winona_battery_low',
  profile,
  config,
  signatures,
  catalog: config => ({
    winona_battery_low: {
      archive: config.archive,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
};
