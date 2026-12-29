import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'CampfireInstance';
const tuning = [
  'CAMPFIRE_RAIN_RATE',
  'CAMPFIRE_FUEL_MAX',
  'CAMPFIRE_FUEL_START',
  'TINY_FUEL',
  'HAUNT_CHANCE_OCCASIONAL',
  'HAUNT_SMALL',
  'HAUNT_COOLDOWN_HUGE',
];
const spawnStubs = ['collapse_small', 'ash', 'charcoal'];
/** fueled.lua itself runs: its levels and sections call the prefab's callbacks. */
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  taskHandles: true,
  sourceComponents: ['fueled'],
  spawnStubs,
  state: { israining: false, precipitationrate: 0 },
  ...options,
});
const fuel = (method, ...values) => ({ component: ['fueled', method, ...values] });
/** burnable.lua 380-382: Ignite starts the consumption; the recorded burnable only notes the call. */
const burning = fuel('StartConsuming');
const status = { field: ['inspectable', 'getstatus', 'self'] };

/** The flame is campfirefire.lua, which Burnable:SpawnFX makes: packages/prefab/src/campfirefire.ts. */
const profile = {
  file: 'prefabs/campfire.lua',
  requires: ['class', 'util', 'prefabutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, { skins: true, burnFxData: true, tuning }),
    // The fire burns down through its sections from full, which queues the charcoal, to nothing: the charcoal it leaves.
    master('master-burn-out', 43, {
      steps: [
        { task: true },
        burning,
        status,
        fuel('DoDelta', 200),
        status,
        { save: true },
        fuel('DoUpdate', 60),
        status,
        fuel('DoUpdate', 60),
        status,
        fuel('DoUpdate', 90),
        status,
        fuel('DoUpdate', 60),
        status,
        { taskAt: 1 },
      ],
    }),
    // Never full again, it leaves ash. onextinguish empties it, as something puts it out.
    master('master-extinguish', 44, { steps: [{ event: ['onextinguish'] }, { save: true }] }),
    // updatefuelrate in the rain, and in the rain with an immunity.
    master('master-rain', 45, {
      state: { israining: true, precipitationrate: 0.5 },
      steps: [
        burning,
        fuel('DoUpdate', 1),
        { fixture: 'local inst = ... inst.components.rainimmunity = {}' },
        fuel('DoUpdate', 1),
      ],
    }),
    master('master-fuel', 46, {
      steps: [
        { event: ['onbuilt'] },
        // fueled.lua 197-230 with a fuel item (cutgrass's MED_FUEL).
        {
          fixture:
            'local inst = ... inst.components.fueled:TakeFuelItem({ components = { fuel = { fueltype = "BURNABLE", ' +
            'fuelvalue = 45, Taken = function() end } }, GetIsWet = function() return false end, Remove = function() end })',
        },
        { run: ['hauntable', 'SetOnHauntFn', 'self'], random: 0.75 },
        { run: ['hauntable', 'SetOnHauntFn', 'self'], random: 0.25 },
        { save: true },
      ],
    }),
    master('master-hammered', 47, { steps: [{ work: ['SetOnFinishCallback', 0] }] }),
    // OnLoad after fueled:OnLoad: a saved queued_charcoal is kept below the top section.
    master('master-load', 48, {
      steps: [
        { call: ['OnLoad'] },
        { call: ['OnLoad', {}] },
        { save: true },
        fuel('OnLoad', { fuel: 50 }),
        { call: ['OnLoad', { queued_charcoal: true }] },
        { save: true },
        burning,
        fuel('DoUpdate', 50),
      ],
    }),
  ],
  typeImports: [
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['EntityPersistData', '../saveRecord'],
    [instance, '../campfire'],
  ],
};

const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function config(snapshot) {
  const byName = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
  const { client, master: built } = byName;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  if (animation !== `anim/${build}.zip` || others.length || facings(client) !== 1 || loop !== false) {
    throw new Error('Unsupported campfire art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, 1);
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every campfire clip in its bank');
  }
  const skins = Object.fromEntries(
    built.skins.map(({ name, operations }) => {
      // campfire_init_fn: the skin, then the registered fire's x, y and z, which FixFX applies.
      const [setSkin, ...moves] = operations.filter(op => op.name !== 'HasTag');
      const fixFx = moves.pop();
      if (
        setSkin?.name !== 'SetSkin' ||
        setSkin.args[1] !== build ||
        fixFx?.name !== 'FixFX' ||
        moves.map(op => `${op.target}.${op.name}`).join() !==
          ['x', 'y', 'z'].map(axis => `components.burnable.fxdata1.${axis}`).join()
      ) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, { archive: `dynamic/${setSkin.args[0]}.zip`, fxOffset: moves.map(op => op.args[0]) }];
    }),
  );
  const [prefab, offset, followSymbol, followAsChild] = args(built, 'components.burnable', 'AddBurnFX');
  if (args(built, 'components.workable', 'SetWorkAction')[0]?.kind !== 'nil') {
    throw new Error('Expected the campfire to have no work action');
  }
  // onfuelchange's range and heat of each section, from every recording that reaches it.
  const sections = {};
  for (const recording of snapshot.recordings.slice(1)) {
    const read = name => firstArgs(ops(recording, 'components.propagator', name, { kind: 'write' }));
    const levels = ops(recording, 'inst', 'PushEvent')
      .filter(op => op.args[0] === 'onfueldsectionchanged' && op.args[1].newsection > 0)
      .map(op => op.args[1].newsection);
    const [ranges, outputs] = [read('propagaterange'), read('heatoutput')];
    if (ranges.length !== levels.length || outputs.length !== levels.length) {
      throw new Error(`Unexpected campfire sections in ${recording.scenario.name}`);
    }
    levels.forEach((level, i) => {
      const section = { propagaterange: ranges[i], heatoutput: outputs[i] };
      if (sections[level] !== undefined && !same(sections[level], section)) {
        throw new Error(`Conflicting campfire section ${level}`);
      }
      sections[level] = section;
    });
  }
  if (!same(Object.keys(sections), ['1', '2', '3', '4'])) {
    throw new Error(`Expected four campfire sections, found ${Object.keys(sections)}`);
  }
  const { tuning: t } = built;
  const [erodeDelay] = ops(byName['master-burn-out'], 'inst', 'DoTaskInTime').at(-1).args;
  const statuses = [
    ...new Set(returned(byName['master-burn-out'], 'components.inspectable', 'getstatus')),
    // Section 2, which the recorded burn-down passes over.
    'LOW',
  ];
  const haunts = returned(byName['master-fuel'], 'components.hauntable', 'SetOnHauntFn');
  if (
    !same(statuses, ['NORMAL', 'HIGH', 'EMBERS', 'OUT', 'LOW']) ||
    !same(haunts, [false, true]) ||
    written(byName['master-fuel'], 'components.hauntable', 'hauntvalue') !== t.HAUNT_SMALL ||
    args(built, 'components.hauntable', 'SetHauntValue')[0] !== t.HAUNT_SMALL ||
    written(built, 'components.hauntable', 'cooldown') !== t.HAUNT_COOLDOWN_HUGE
  ) {
    throw new Error('Unexpected campfire status or haunt');
  }
  const [addFuelSound, ...sounds] = new Set(firstArgs(ops(byName['master-fuel'], 'SoundEmitter', 'PlaySound')));
  if (sounds.length) {
    throw new Error(`Unexpected campfire sounds ${sounds}`);
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    initialClip,
    ...catalog,
    skins,
    tags: tags(client),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    components: firstArgs(ops(built, 'inst', 'AddComponent')),
    burnable: {
      fxPrefab: prefab,
      offset: [offset.x, offset.y, offset.z],
      followSymbol,
      followAsChild,
    },
    fueled: { maxfuel: t.CAMPFIRE_FUEL_MAX, start: t.CAMPFIRE_FUEL_START, rainRate: t.CAMPFIRE_RAIN_RATE },
    sections,
    haunt: {
      chance: t.HAUNT_CHANCE_OCCASIONAL,
      value: t.HAUNT_SMALL,
      cooldown: t.HAUNT_COOLDOWN_HUGE,
      fuel: t.TINY_FUEL,
    },
    erodeDelay,
    addFuelSound,
  };
}

function signatures(snapshot) {
  const setter = (component, name, parameters, returnType = 'void', kind = 'call') => ({
    target: `components.${component}`,
    name,
    kind,
    parameters,
    returnType,
  });
  const callback = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    // fueled.lua's callbacks: the original component keeps them, so no setter call is recorded.
    localContracts: {
      ontakefuel: callback,
      updatefuelrate: callback,
      onupdatefueled: callback,
      onfuelchange: { parameters: ['number', 'number', instance], returnType: 'void' },
      onextinguish: callback,
      onbuilt: callback,
      OnInit: callback,
    },
    registrations: [
      ...workableRegistrations(instance),
      ...persistRegistrations(instance, ['OnSave', 'OnLoad']),
      setter('inspectable', 'getstatus', [instance], 'string', 'write'),
      setter('hauntable', 'SetOnHauntFn', [instance], 'boolean'),
    ],
  });
}

export default {
  prefab: 'campfire',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    campfire: {
      archive: config.archive,
      idleAnimation: config.initialClip,
      skinArchives: Object.fromEntries(Object.entries(config.skins).map(([name, { archive }]) => [name, archive])),
    },
  }),
};
