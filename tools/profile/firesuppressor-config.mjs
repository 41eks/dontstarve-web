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
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { firesuppressorScenes } from './firesuppressor-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'FireSuppressorInstance';
const firefighterClips = () => bankClips('anim/firefighter.zip', 'firefighter');

const section = (now, before) => ({ run: ['fueled', 'SetSectionCallback', now, before, 'self'] });
const run = (component, setter, ...args) => ({ run: [component, setter, 'self', ...args] });

const spawnStubs = ['collapse_small', 'snowball'];
const projectile = { spawnComponents: { snowball: ['complexprojectile'] } };
const projectileMethods = { complexprojectile: ['SetHorizontalSpeed', 'SetGravity', 'Launch'] };
/** The components only record what the constructor and the callbacks ask of them. */
const stubbed = {
  spawnStubs,
  ...projectile,
  stategraph: true,
  componentFields: { fueled: { currentfuel: 600, maxfuel: 2400 } },
  queries: { fueled: { IsEmpty: false }, firedetector: { IsEmergency: false } },
  componentMethods: {
    ...projectileMethods,
    machine: ['TurnOn', 'TurnOff'],
    fueled: ['SetDepletedFn', 'SetSections', 'StartConsuming', 'StopConsuming', 'IsEmpty'],
    firedetector: [
      'SetOnFindFireFn',
      'SetOnBeginEmergencyFn',
      'SetOnEndEmergencyFn',
      'SetOnBeginWarningFn',
      'SetOnUpdateWarningFn',
      'SetOnEndWarningFn',
      'Activate',
      'Deactivate',
      'ActivateEmergencyMode',
      'IsEmergency',
    ],
    wateryprotection: ['AddIgnoreTag', 'SpreadProtectionAtPoint'],
  },
};
/** The components that decide run themselves. */
const sourced = {
  spawnStubs,
  ...projectile,
  componentMethods: projectileMethods,
  stategraph: true,
  sourceComponents: ['machine', 'fueled', 'firedetector', 'wateryprotection', 'workable'],
  componentUpdates: true,
  dispatchEvents: true,
  componentReferences: true,
};

const over = [{ animationDone: 'animover' }, { advance: 1 }];
const hit = { componentCall: ['workable', 'WorkedBy_Internal', 'player', 0] };

/**
 * prefabs/firesuppressor.lua: the Ice Flingomatic, its warning light and its placer. The replay drives SGfiresuppressor
 * with the original machine, fueled, firedetector and workable.
 */
const profile = {
  file: 'prefabs/firesuppressor.lua',
  // actions.lua gives each action its id, which the original workable makes its tag of.
  stubs: { firesuppressor_actions: 'ACTIONS.HAMMER.id = "HAMMER" ACTIONS.CHOP.id = "CHOP"' },
  requires: ['class', 'util', 'prefabutil'],
  replayAnimationSeconds: () => clipSeconds(firefighterClips(), 'firesuppressor'),
  scenes: firesuppressorScenes,
  scenarios: [
    {
      name: 'client',
      master: false,
      seed: 42,
      steps: [
        { field: ['deployhelper', 'onenablehelper', 'self', true] },
        { field: ['deployhelper', 'onenablehelper', 'self', true] },
        { field: ['deployhelper', 'onenablehelper', 'self', false] },
      ],
    },
    {
      name: 'placer',
      prefab: 'firesuppressor_placer',
      master: false,
      seed: 42,
      componentMethods: { placer: ['LinkEntity'] },
    },
    // The light fades in a frame at a time, and out again.
    { name: 'glow-client', prefab: 'firesuppressor_glow', master: false, seed: 42 },
    {
      name: 'glow-fade',
      prefab: 'firesuppressor_glow',
      master: true,
      seed: 42,
      steps: [{ task: true }],
    },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      ...stubbed,
      tuning: ['FIRESUPPRESSOR_MAX_FUEL_TIME', 'FIRE_DETECTOR_RANGE', 'EMERGENCY_BURNT_NUMBER'],
      steps: [
        section(9, 10),
        section(9, 9),
        section(0, 1),
        run('firedetector', 'SetOnBeginWarningFn', 1),
        run('firedetector', 'SetOnUpdateWarningFn', 2),
        run('firedetector', 'SetOnUpdateWarningFn', 0),
        run('firedetector', 'SetOnEndWarningFn', 0),
        run('firedetector', 'SetOnBeginEmergencyFn', 2),
        run('firedetector', 'SetOnEndEmergencyFn', 0),
        run('fueled', 'SetTakeFuelFn'),
        run('fueled', 'SetDepletedFn'),
        { field: ['inspectable', 'getstatus', 'self'] },
        { field: ['machine', 'caninteractfn', 'self'] },
        { event: ['onbuilt'] },
        { save: true },
        { call: ['OnLoad', {}] },
        { call: ['LaunchProjectile', { x: 6, y: 0, z: 8 }] },
        run('firedetector', 'SetOnFindFireFn', { x: 6, y: 0, z: 0 }),
        { call: ['OnEntitySleep'] },
        { call: ['OnRemoveEntity'] },
        { work: ['SetOnWorkCallback', 3, 1] },
        { work: ['SetOnFinishCallback'] },
      ],
    },
    {
      name: 'master-skinned',
      master: true,
      seed: 42,
      ...stubbed,
      instanceQueries: { GetSkinBuild: 'firesuppressor_robot' },
      steps: [section(4, 5)],
    },
    {
      name: 'master-graph',
      master: true,
      seed: 42,
      declarations: true,
      ...sourced,
      replay: {
        startTick: 90,
        scheduler: true,
        world: true,
        entities: [
          { id: 'player', position: [2, 0, 0], tags: ['player'] },
          { id: 'fire', position: [6, 0, 0], tags: ['fire'] },
        ],
        steps: [
          { advance: 1 },
          // As the constructor left it: switched on.
          { goToState: 'turn_on', data: false },
          { advance: 1 },
          ...over,
          { advance: 17 },
          ...over,
          { event: 'putoutfire', data: { firePos: { x: 6, y: 0, z: 0 } } },
          { advance: 1 },
          ...over,
          { advance: 7 },
          // The next fire, while it shoots.
          { event: 'putoutfire', data: { firePos: { x: 0, y: 0, z: 9 } } },
          { advance: 9 },
          // Busy: a blow does not show.
          hit,
          ...over,
          ...over,
          hit,
          { advance: 1 },
          ...over,
          { componentCall: ['machine', 'TurnOff'] },
          { advance: 1 },
          // Switched off, it shoots at nothing.
          { event: 'putoutfire', data: { firePos: { x: 6, y: 0, z: 0 } } },
          ...over,
          hit,
          { advance: 1 },
          ...over,
          // What it does of its own while it is off: one burnt is a warning, two and a fire an emergency.
          { componentCall: ['firedetector', 'RaiseEmergencyLevel', 1] },
          ...over,
          { advance: 25 },
          hit,
          { advance: 1 },
          ...over,
          { componentCall: ['firedetector', 'LowerEmergencyLevel', 1] },
          ...over,
          { componentCall: ['firedetector', 'RaiseEmergencyLevel', 2] },
          ...over,
          { advance: 120 },
          ...over,
          { componentCall: ['firedetector', 'Deactivate'] },
          ...over,
          { goToState: 'place' },
          ...over,
          { advance: 1 },
        ],
      },
    },
  ],
  typeImports: [
    [instance, '../firesuppressor'],
    ['FireSuppressorGlowInstance', '../firesuppressor'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['Vector3', 'three'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
const art = (recording, options) => ({
  bank: args(recording, 'AnimState', 'SetBank', options)[0],
  build: args(recording, 'AnimState', 'SetBuild', options)[0],
});
/** The states the replay went through, in order. */
const entered = ({ replay }) => replay.operations.filter(op => op.kind === 'enter').map(op => op.name);

function config(snapshot) {
  const { client, placer, master, ...recordings } = byName(snapshot);
  const glow = recordings['glow-client'];
  const graph = recordings['master-graph'];
  const skinned = recordings['master-skinned'];
  const { FIRESUPPRESSOR_MAX_FUEL_TIME, FIRE_DETECTOR_RANGE } = master.tuning;
  const [archive, helperArchive, meterArchive] = animAssets(client);
  const [glowArchive] = animAssets(glow);
  const body = art(client);
  const light = art(glow);
  const range = art(placer);
  const plays = (file, bank) =>
    clipCatalog({ plays: file, bankClips: bankClips(`anim/${bank}.zip`, bank), facings: 1 });
  const of = (...targets) =>
    snapshot.clipPlays.filter(({ target, within }) => targets.includes(within === 'glow_fn' ? 'inst._glow' : target));
  const [meter, meterBuild, full] = args(client, 'AnimState', 'OverrideSymbol');
  const skins = Object.fromEntries(
    master.skins.map(({ entity, name, operations }) => {
      const [setSkin, meterSkin, ...rest] = operations;
      if (
        rest.length ||
        setSkin.name !== 'SetSkin' ||
        setSkin.args[1] !== body.build ||
        JSON.stringify(meterSkin.args) !== JSON.stringify([meter, setSkin.args[0], full, entity, meterBuild])
      ) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  const spreads = name => written(master, 'components.wateryprotection', name);
  const colours = ops(master, 'Light', 'SetColour').map(op => op.args);
  const launch = ops(master, 'components.complexprojectile', 'SetHorizontalSpeed', { entity: null })[0].args[0];
  // Each check names an assumption the port relies on; a failed one fails generation and --check.
  const checks = {
    'one archive with bank and build, one facing': [
      archiveName(archive) === `${body.bank}.zip` && body.bank === body.build,
      facings(client) === 1,
      archiveName(meterArchive) === `${meterBuild}.zip`,
      archiveName(glowArchive) === `${light.bank}.zip` && light.bank === light.build,
      archiveName(helperArchive) === `${range.bank}.zip` && range.bank === range.build,
    ],
    'SGfiresuppressor from idle_off, without a brain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGfiresuppressor',
      snapshot.declarations.stategraphs[0].graphs[0].initialState === 'idle_off',
      ops(master, 'inst', 'SetBrain').length === 0,
    ],
    'switched on by the constructor': [ops(client, 'components.machine', 'TurnOn').length === 0],
    // yellow at one, green at none, red from the third on; off without a level.
    'the light of each level': [
      ops(master, 'inst', '_warninglevel', { kind: 'write' })
        .map(op => op.args[0])
        .join() === 'off,yellow,green,off,red',
    ],
    'the meter changes with the section, once': [
      ops(master, 'AnimState', 'OverrideSymbol')
        .map(op => op.args[2])
        .join() === '10,9,0',
      JSON.stringify(ops(skinned, 'AnimState', 'OverrideItemSkinSymbol')[0].args.slice(0, 3)) ===
        '["swap_meter","firesuppressor_robot","4"]',
    ],
    // easing.linear(100, 15, 3, 225): at 10 of 15 away.
    'the speed grows with the distance': [Math.abs(launch - (15 + (3 * 100) / FIRE_DETECTOR_RANGE ** 2)) < 1e-9],
    'low on fuel at a quarter': [
      ops(master, 'components.inspectable', 'getstatus', { kind: 'return' })[0].args[0] === 'LOWFUEL',
    ],
    'collapse_small in metal, and nothing saved': [
      ops(master, 'inst', 'SetMaterial', { entity: null })[0].args[0] === 'metal',
      JSON.stringify(ops(master, 'inst', 'OnSave', { kind: 'return' })[0].args[0]) === '{}',
    ],
    'the replay enters every state': [
      snapshot.declarations.stategraphs[0].graphs[0].states.every(({ name }) => entered(graph).includes(name)),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported firesuppressor configuration: ${failed.join('; ')}`);
  }
  const lights = name => args(client, 'Light', name)[0];
  const scale = args(placer, 'Transform', 'SetScale')[0];
  const catalog = plays(of('inst', 'placer2'), body.bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    ...body,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    facings: 1,
    ...catalog,
    clipSeconds: clipSeconds(new Map([...firefighterClips()].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    skins,
    tags: tags(client, snapshot.file),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
    },
    physics: { radius: args(client, 'Physics', 'SetCapsule')[0], height: args(client, 'Physics', 'SetCapsule')[1] },
    meter: { archive: archiveName(meterArchive), symbol: meter, build: meterBuild, full },
    light: {
      intensity: lights('SetIntensity'),
      radius: lights('SetRadius'),
      falloff: lights('SetFalloff'),
      colours: { green: args(client, 'Light', 'SetColour'), yellow: colours[1], red: colours.at(-1) },
    },
    glow: {
      prefab: 'firesuppressor_glow',
      archive: archiveName(glowArchive),
      ...light,
      initialClip: args(glow, 'AnimState', 'PlayAnimation')[0],
      // GetWarningLevelLight's "off" is no clip: SetWarningLevelLight plays only those with a colour.
      ...plays(of('inst._glow'), light.bank),
      tags: tags(glow),
      lightOverride: args(glow, 'AnimState', 'SetLightOverride')[0],
      finalOffset: args(glow, 'AnimState', 'SetFinalOffset')[0],
    },
    helper: {
      archive: archiveName(helperArchive),
      ...range,
      ...plays(of('inst.helper'), range.bank),
      scale,
      tags: tags(placer),
    },
    scrapbookSpeechStatus: written(master, 'inst', 'scrapbook_speechstatus'),
    machine: { cooldowntime: written(master, 'components.machine', 'cooldowntime') },
    fueled: {
      sections: args(master, 'components.fueled', 'SetSections')[0],
      maxFuel: FIRESUPPRESSOR_MAX_FUEL_TIME,
      bonusmult: written(master, 'components.fueled', 'bonusmult'),
      secondaryfueltype: written(master, 'components.fueled', 'secondaryfueltype'),
    },
    wateryprotection: {
      extinguishheatpercent: spreads('extinguishheatpercent'),
      temperaturereduction: spreads('temperaturereduction'),
      witherprotectiontime: spreads('witherprotectiontime'),
      addcoldness: spreads('addcoldness'),
      ignoretags: firstArgs(ops(master, 'components.wateryprotection', 'AddIgnoreTag')),
    },
    projectile: {
      prefab: 'snowball',
      range: FIRE_DETECTOR_RANGE,
      gravity: ops(master, 'components.complexprojectile', 'SetGravity', { entity: null })[0].args[0],
    },
    workable: hammerWorkable(master, snapshot.prefab),
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
  };
}

function signatures(snapshot) {
  const level = { parameters: [instance, 'number'], returnType: 'void' };
  const plain = { parameters: [instance], returnType: 'void' };
  const instant = { parameters: [instance, 'boolean | undefined'], returnType: 'void' };
  const glow = { parameters: ['FireSuppressorGlowInstance'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance)],
    localContracts: {
      LaunchProjectile: { parameters: [instance, 'Vector3'], returnType: 'void' },
      SpreadProtectionAtPoint: { parameters: [instance, 'Vector3'], returnType: 'void' },
      OnFindFire: { parameters: [instance, 'Vector3'], returnType: 'void' },
      GetWarningLevelLight: {
        parameters: ['number | undefined'],
        returnType: "'off' | 'green' | 'yellow' | 'red'",
      },
      SetWarningLevelLight: { parameters: [instance, 'number | undefined'], returnType: 'void' },
      TurnOff: instant,
      TurnOn: instant,
      OnBeginEmergency: level,
      OnEndEmergency: level,
      OnBeginWarning: level,
      OnUpdateWarning: level,
      OnEndWarning: level,
      OnFuelEmpty: plain,
      OnAddFuel: plain,
      OnFuelSectionChange: { parameters: ['number', 'number', instance], returnType: 'void' },
      CanInteract: { parameters: [instance], returnType: 'boolean' },
      getstatus: { parameters: [instance, 'unknown'], returnType: "'LOWFUEL' | 'ON'" },
      OnEntitySleep: plain,
      OnRemoveEntity: plain,
      oninit: plain,
      onbuilt: plain,
      OnEnableHelper: { parameters: [instance, 'boolean'], returnType: 'void' },
      onfade: glow,
      onisondirty: glow,
      oninitglow: glow,
      glow_fn: { parameters: [], returnType: 'FireSuppressorGlowInstance' },
      placer_postinit_fn: { parameters: ['PrefabInstance'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'firesuppressor',
  profile,
  config,
  signatures,
  catalog: config => ({
    firesuppressor: {
      archive: config.archive,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
};
