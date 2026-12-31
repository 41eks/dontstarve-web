import { clipCatalog } from './clip-scan.mjs';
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
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { winonaSpotlightScenes } from './winona-spotlight-scenes.mjs';

const instance = 'WinonaSpotlightInstance';
const spotlightClips = () => bankClips('anim/winona_spotlight.zip', 'winona_spotlight');

/** The components only record what the constructor and the callbacks ask of them; the scenes run the originals. */
const stubbed = {
  spawnStubs: ['collapse_small', 'winona_battery_sparks'],
  queries: { workable: { CanBeWorked: true }, circuitnode: { IsConnected: true } },
  componentMethods: {
    deployhelper: ['AddRecipeFilter', 'AddKeyFilter', 'StopHelper'],
    updatelooper: ['AddOnUpdateFn', 'RemoveOnUpdateFn'],
    portablestructure: ['SetOnDismantleFn'],
    colouradder: ['AttachChild', 'PushColour', 'PopColour'],
    circuitnode: [
      'SetRange',
      'SetFootprint',
      'SetOnConnectFn',
      'SetOnDisconnectFn',
      'ConnectTo',
      'Disconnect',
      'ForEachNode',
    ],
    powerload: ['SetLoad'],
  },
};
const master = (name, steps, options = {}) => ({ name, master: true, seed: 42, ...stubbed, ...options, steps });
const status = { field: ['inspectable', 'getstatus', 'self'] };
const save = { save: true };
const finish = { work: ['SetOnFinishCallback'] };
/** Winona, who knows both skills of the spotlight. */
const engineer = {
  fixture: `local _, argument = ...
    local doer = argument("doer")
    doer.IsValid = function() return true end
    doer.HasTag = function(_, tag) return tag == "handyperson" end
    doer.userid = "winona"
    doer.components.skilltreeupdater = { IsActivated = function() return true end }`,
};
/** The placer of a battery within its range, out of it, and put away. */
const underBattery = `local inst = ...
  for _, case in ipairs({ { x = 3, valid = true }, { x = 30, valid = true }, { x = 3, valid = false } }) do
    inst.components.deployhelper.onenablehelper(inst, true, "winona_battery_low", setmetatable({}, { __index = {
      prefab = "winona_battery_low_item_placer",
      IsValid = function() return case.valid end,
      Transform = { GetWorldPosition = function() return case.x, 0, 0 end },
      AnimState = { GetAddColour = function() return 0.25, 0.75, 0.25, 0 end },
    } }))
    inst.components.deployhelper.onenablehelper(inst, false)
  end`;
const loads = (...saves) => saves.map(saved => ({ call: ['OnLoad', saved] }));

/**
 * prefabs/winona_spotlight.lua: the spotlight, its turning head and light, and the placer of its item. There is no
 * stategraph and no brain; what the light does over time is in the scenes (winona-spotlight-scenes.mjs).
 */
const profile = {
  file: 'prefabs/winona_spotlight.lua',
  requires: ['class', 'util', 'prefabutil'],
  scenes: winonaSpotlightScenes,
  scenarios: [
    {
      name: 'client',
      master: false,
      seed: 42,
      ...stubbed,
      steps: [
        { fixture: 'local inst = ... inst:AddTag("HAMMER_workable")' },
        { field: ['deployhelper', 'onenablehelper', 'self', true] },
        { field: ['deployhelper', 'onenablehelper', 'self', false] },
        // Over another spotlight's ring; and under a battery's placer, whose colour the ring takes within its range.
        { field: ['deployhelper', 'onenablehelper', 'self', true, 'winona_spotlight'] },
        { field: ['deployhelper', 'onenablehelper', 'self', false] },
        { fixture: underBattery },
        { field: ['deployhelper', 'onstarthelper', 'self'] },
        // Still unfolding, it shows no ring.
        { currentAnimation: 'place' },
        { field: ['deployhelper', 'onstarthelper', 'self'] },
      ],
    },
    { name: 'head-client', prefab: 'winona_spotlight_head', master: false, seed: 42 },
    {
      name: 'placer',
      prefab: 'winona_spotlight_item_placer',
      master: false,
      seed: 42,
      componentMethods: { placer: ['LinkEntity'] },
    },
    master('master', [status], {
      skins: true,
      tuning: [
        'WINONA_SPOTLIGHT_RADIUS',
        'WINONA_SPOTLIGHT_MIN_RANGE',
        'WINONA_SPOTLIGHT_MAX_RANGE',
        'WINONA_SPOTLIGHT_POWER_LOAD_ON',
        'WINONA_SPOTLIGHT_POWER_LOAD_OFF',
        'WINONA_BATTERY_RANGE',
        'WINONA_ENGINEERING_FOOTPRINT',
      ],
    }),
    master('master-seed-43', [], { seed: 43 }),
    master('master-built', [
      engineer,
      { event: ['onbuilt', { builder: 'doer' }] },
      { task: true },
      { event: ['animover'] },
    ]),
    master('master-circuit', [
      { task: true },
      { run: ['circuitnode', 'SetOnConnectFn', 'self'] },
      { call: ['AddBatteryPower', 1] },
      { event: ['engineeringcircuitchanged'] },
      { call: ['OnEntitySleep'] },
      { call: ['OnEntityWake'] },
      { run: ['circuitnode', 'SetOnDisconnectFn', 'self'] },
      { call: ['OnRemoveEntity'] },
    ]),
    master('master-destroyed', [
      { work: ['SetOnWorkCallback', 3, 1] },
      save,
      finish,
      status,
      save,
      { event: ['animover'] },
      { task: true },
    ]),
    // While it burns; and as the world is made, without its animation.
    master('master-destroyed-burning', [{ populating: true }, finish, { populating: false }], {
      queries: { ...stubbed.queries, burnable: { IsBurning: true } },
    }),
    master('master-skinned', [{ run: ['circuitnode', 'SetOnConnectFn', 'self'] }], {
      instanceQueries: { GetSkinBuild: 'winona_spotlight_fancy' },
    }),
    master('master-burnt', [{ run: ['burnable', 'SetOnBurntFn', 'self'] }, status, save, finish, { task: true }]),
    master('master-dismantled', [{ run: ['portablestructure', 'SetOnDismantleFn', 'self'] }]),
    master('master-loaded', [
      ...loads({ lightdir: -90, lightdist: 14, power: 1500, heated: true, ranged: true, engineerid: 'winona' }),
      save,
    ]),
    master('master-loaded-dark', [...loads({ lightdir: -135 }), save]),
    // Never turned on.
    master('master-loaded-new', [{ call: ['OnLoad'] }, save]),
    master('master-loaded-burnt', [...loads({ burnt: true, lightdir: 45 }), save]),
    master('master-loaded-destroyed', [...loads({ destroyed: true }), save]),
  ],
  typeImports: [
    [instance, '../winona_spotlight'],
    ['WinonaSpotlightHeadInstance', '../winona_spotlight'],
    ['WinonaSpotlightLightInstance', '../winona_spotlight'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['Vector3', 'three'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

const art = (recording, options) => ({
  bank: args(recording, 'AnimState', 'SetBank', options)[0],
  build: args(recording, 'AnimState', 'SetBuild', options)[0],
});

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const { client, placer, master: built } = recordings;
  const head = recordings['head-client'];
  const { tuning } = built;
  const [archive, helperArchive, batteryArchive] = animAssets(client);
  const body = art(client);
  const range = art(placer);
  // The light, the light shaft and the two placer children are the entities their own constructors made.
  const owner = (recording, target, name, value) =>
    recording.operations.find(op => op.target === target && op.name === name && op.args[0] === value).entity;
  const light = client.operations.find(op => op.target === 'Light').entity;
  const shaft = owner(head, 'AnimState', 'PlayAnimation', 'light_shimmer');
  const battery = owner(placer, 'AnimState', 'SetBank', 'winona_battery_placement');
  const ghost = owner(placer, 'AnimState', 'PlayAnimation', 'idle_placer');
  const lights = name => args(client, 'Light', name, { entity: light });
  const plays = (bank, clipFacings, keep) =>
    clipCatalog({
      plays: snapshot.clipPlays.filter(keep),
      bankClips: bankClips(`anim/${bank}.zip`, bank),
      facings: clipFacings,
    });
  const ring = ({ within }) => within === 'CreatePlacerRing' || within === 'CreatePlacerBatteryRing';
  const symbols = operations => operations.map(({ args: [symbol] }) => symbol);
  const skins = Object.fromEntries(
    built.skins.map(({ name, operations }) => {
      const overrides = operations.filter(op => op.name === 'OverrideItemSkinSymbol');
      const [, build] = overrides[0].args;
      const [base, onHead] = [built.entity, overrides.at(-1).entity].map(entity =>
        symbols(
          overrides.filter(
            op => op.entity === entity || (entity === built.entity && op.entity !== overrides.at(-1).entity),
          ),
        ),
      );
      if (!base.length || base.join() !== onHead.join() || overrides.some(op => op.args[1] !== build)) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${build}.zip`];
    }),
  );
  const radii = [client, recordings['master-loaded']].map(recording =>
    ['RADIUS', 'MIN_RANGE', 'MAX_RANGE'].map(name => firstArgs(ops(recording, 'inst', name, { kind: 'write' })).at(-1)),
  );
  const [plain, ranged] = radii.map(([radius, min, max]) => ({ radius, min, max }));
  const saved = name => ops(recordings[name], 'inst', 'OnSave', { kind: 'return' }).at(-1).args[0];
  const filters = name => firstArgs(ops(client, 'components.deployhelper', name));
  assertChecks('winona_spotlight', {
    'one archive with bank and build of the base and the head': [
      archiveName(archive) === `${body.bank}.zip` && body.bank === body.build,
      JSON.stringify(art(head)) === JSON.stringify(body),
      facings(client) === 8 && facings(head) === 8,
      archiveName(helperArchive) === `${range.bank}.zip`,
      archiveName(batteryArchive) === `${art(placer, { entity: battery }).bank}.zip`,
    ],
    'no stategraph and no brain': [!ops(built, 'inst', 'SetStateGraph').length, !ops(built, 'inst', 'SetBrain').length],
    'the ranges of TUNING': [
      plain.radius === tuning.WINONA_SPOTLIGHT_RADIUS,
      plain.min === tuning.WINONA_SPOTLIGHT_MIN_RANGE,
      plain.max === tuning.WINONA_SPOTLIGHT_MAX_RANGE,
    ],
    'saved as it stands': [
      JSON.stringify(saved('master-destroyed')) === '{"destroyed":true}',
      saved('master-burnt').burnt === true,
      saved('master-loaded-destroyed').destroyed === true,
      saved('master-loaded').engineerid === 'winona',
    ],
    'burns for twenty seconds': [args(built, 'components.burnable', 'SetBurnTime')[0] === 20],
  });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    ...body,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    facings: 8,
    ...plays(body.bank, 1, play => !ring(play)),
    clipSeconds: clipSeconds(new Map([...spotlightClips()].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    skins,
    skinSymbols: [...new Set(symbols(built.skins[0].operations.filter(op => op.name === 'OverrideItemSkinSymbol')))],
    tags: tags(client, snapshot.file),
    hidden: symbols(ops(client, 'AnimState', 'Hide')),
    dummies: symbols(ops(client, 'AnimState', 'OverrideSymbol')),
    physics: { radius: args(client, 'inst', 'SetPhysicsRadiusOverride')[0] },
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    minimap: { icon: args(client, 'MiniMapEntity', 'SetIcon')[0] },
    range: plain,
    rangeUpgraded: ranged,
    light: {
      falloff: lights('SetFalloff')[0],
      intensity: lights('SetIntensity')[0],
      colour: lights('SetColour'),
      tags: tags({ ...client, entity: light }),
    },
    head: {
      prefab: 'winona_spotlight_head',
      initialClip: args(head, 'AnimState', 'PlayAnimation')[0],
      tags: tags(head),
      hidden: symbols(ops(head, 'AnimState', 'Hide', {})).filter(symbol => !symbol.startsWith('light')),
      finalOffset: args(head, 'AnimState', 'SetFinalOffset')[0],
      shaft: {
        clip: 'light_shimmer',
        symbol: args(head, 'Follower', 'FollowSymbol', { entity: shaft })[1],
        lightOverride: args(head, 'AnimState', 'SetLightOverride', { entity: shaft })[0],
        tags: tags({ ...head, entity: shaft }),
      },
    },
    helper: {
      archive: archiveName(helperArchive),
      ...range,
      ...plays('winona_spotlight_placement', 1, ({ within }) => within === 'CreatePlacerRing'),
      scale: args(placer, 'AnimState', 'SetScale'),
      tags: tags(placer),
      key: written(placer, 'inst', 'deployhelper_key'),
      ghostClip: args(placer, 'AnimState', 'PlayAnimation', { entity: ghost })[0],
    },
    batteryRing: {
      archive: archiveName(batteryArchive),
      ...art(placer, { entity: battery }),
      ...plays('winona_battery_placement', 1, ({ within }) => within === 'CreatePlacerBatteryRing'),
      scale: args(placer, 'AnimState', 'SetScale', { entity: battery }),
    },
    deployhelper: { recipes: filters('AddRecipeFilter'), keys: filters('AddKeyFilter') },
    circuitnode: {
      range: args(built, 'components.circuitnode', 'SetRange')[0],
      footprint: args(built, 'components.circuitnode', 'SetFootprint')[0],
      connectsacrossplatforms: written(built, 'components.circuitnode', 'connectsacrossplatforms'),
      rangeincludesfootprint: written(built, 'components.circuitnode', 'rangeincludesfootprint'),
    },
    powerload: { on: tuning.WINONA_SPOTLIGHT_POWER_LOAD_ON, off: tuning.WINONA_SPOTLIGHT_POWER_LOAD_OFF },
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
  const flag = contract([instance, 'boolean']);
  const light = contract(['WinonaSpotlightLightInstance']);
  const lightFlag = contract(['WinonaSpotlightLightInstance', 'boolean']);
  const player = 'PrefabInstance | undefined';
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance)],
    localContracts: {
      OnIsSummer: contract([instance, 'boolean | undefined']),
      StartHeatWatcher: plain,
      StopHeatWatcher: plain,
      ApplySkillBonuses: plain,
      ConfigureSkillTreeUpgrades: contract([instance, player], 'boolean'),
      OnUpdatePlacerHelper: contract(['PrefabInstance']),
      CreatePlacerBatteryRing: contract([], 'PrefabInstance'),
      CreatePlacerRing: contract([], 'PrefabInstance'),
      OnEnableHelper: contract([instance, 'boolean', 'string | undefined', player]),
      OnStartHelper: plain,
      SetHeadTilt: contract(['WinonaSpotlightHeadInstance', 'number', 'boolean']),
      SetLedEnabled: flag,
      SetLedStatusOn: plain,
      SetLedStatusOff: plain,
      SetLedStatusBlink: flag,
      _DoEnableHeat_Server: lightFlag,
      _DoEnableHeat_Client: lightFlag,
      Light_TurnOn: light,
      Light_TurnOff: light,
      Light_AddHeat: light,
      Light_RemoveHeat: light,
      Light_SetRadius: contract(['WinonaSpotlightLightInstance', 'number']),
      CreateLight: contract([], 'WinonaSpotlightLightInstance'),
      SetTarget: contract([instance, player]),
      HasOtherLight: contract([instance, 'PrefabInstance'], 'boolean'),
      UpdateTarget: plain,
      UpdateLightValues: contract([instance, 'number', 'number']),
      OnUpdateLightCommon: plain,
      OnUpdateLightClient: plain,
      OnLightDistDirty: plain,
      OnStartHum: plain,
      EnableHum: flag,
      NotifyCircuitChanged: contract([instance, 'PrefabInstance']),
      OnCircuitChanged: plain,
      EnableLight: flag,
      OnUpdateLightServer: contract([instance, 'number']),
      EnableTargetSearch: flag,
      OnIsDarkOrCold: plain,
      SetPowered: contract([instance, 'boolean', 'number | undefined']),
      OnEntitySleep: plain,
      OnEntityWake: plain,
      OnRemoveEntity: plain,
      OnBuilt2: contract([instance, player]),
      OnBuilt3: plain,
      DoBuiltOrDeployed: contract([instance, player, 'number', 'string']),
      OnBuilt: contract([instance, '{ builder?: PrefabInstance } | undefined']),
      ChangeToItem: contract([instance], 'ItemEntity'),
      OnDeath2: plain,
      OnWorkedBurnt: plain,
      OnBurnt: plain,
      OnDismantle: plain,
      GetStatus: contract([instance], "'OFF' | 'BURNT' | undefined"),
      AddBatteryPower: contract([instance, 'number']),
      OnUpdateSparks: plain,
      DoWireSparks: plain,
      OnConnectCircuit: plain,
      OnDisconnectCircuit: plain,
      OnInit: plain,
      CreateLightShaft: contract([], 'PrefabInstance'),
      Head_SetHeated: contract(['WinonaSpotlightHeadInstance', 'boolean']),
      OnHeadEntityReplicated: contract(['WinonaSpotlightHeadInstance']),
      headfn: contract([], 'WinonaSpotlightHeadInstance'),
      CreatePlacerSpotlight: contract([], 'PrefabInstance'),
      placer_postinit_fn: contract(['PrefabInstance']),
      OnDeploy: contract(['ItemEntity', 'Vector3', player]),
      itemfn: contract([], 'ItemEntity'),
    },
  });
}

export default {
  prefab: 'winona_spotlight',
  profile,
  config,
  signatures,
  catalog: config => ({
    winona_spotlight: {
      archive: config.archive,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
};
