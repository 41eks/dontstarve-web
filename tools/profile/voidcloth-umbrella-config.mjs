import { isDeepStrictEqual } from 'node:util';

import { animAssets, archiveName, args, facings, firstArgs, ops, snapshotClips, tags } from './config-helpers.mjs';
import { floatingConfig, heldItemGround, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const FX = 'voidcloth_umbrella_fx';

const tuning = [
  'VOIDCLOTH_UMBRELLA_PERISHTIME',
  'VOIDCLOTH_UMBRELLA_DOME_RADIUS',
  'VOIDCLOTH_UMBRELLA_DOME_RATE',
  'VOIDCLOTH_UMBRELLA_SHADOW_LEVEL',
  'WATERPROOFNESS_ABSOLUTE',
  'INSULATION_LARGE',
  'DAPPERNESS_MED',
  'SANITYAURA_SMALL',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

const componentMethods = {
  waterproofer: ['SetEffectiveness'],
  insulator: ['SetInsulation', 'SetSummer'],
  highlightchild: ['SetOwner'],
  colouraddersync: ['SetColourChangedFn'],
  colouradder: ['AttachChild'],
};

/** The components whose original Lua runs, so that one callback reaches the next as in the game. */
const sourceComponents = [
  'raindome',
  'rainimmunity',
  'fueled',
  'equippable',
  'machine',
  'forgerepairable',
  'updatelooper',
];

const scenario = (name, master, options = {}) => ({
  name,
  master,
  seed: 42,
  sourceComponents,
  componentUpdates: true,
  taskHandles: true,
  componentMethods,
  state: { isacidraining: false },
  tuning,
  ...options,
});
const master = (name, steps, options) => scenario(name, true, { steps, ...options });

const component = (...call) => ({ component: call });
const capture = (...call) => ({ component: call, capture: true });
const WEARER = 'entity:player';
/** A player: its inventory records Unequip and GiveItem, and Unequip runs equippable:Unequip as inventory.lua does. */
const wearer = (tags = []) => ({
  fixture: `local inst, argument = ...
    local owner = argument('${WEARER}')
    owner.entity:AddAnimState() owner.entity:AddDynamicShadow()
    owner:AddComponent('colouradder')
    local recorded = owner:AddComponent('inventory')
    owner.components.inventory = {
      Unequip = function(_, slot) recorded:Unequip(slot) inst.components.equippable:Unequip(owner) return inst end,
      GiveItem = function(_, ...) recorded:GiveItem(...) end,
    }
    ${tags.map(tag => `owner:AddTag('${tag}')`).join(' ')}
    inst.components.inventoryitem.owner = owner`,
});
const equip = component('equippable', 'Equip', WEARER);
const unequip = component('equippable', 'Unequip', WEARER);
/** entityscript.lua's class test, by which sourcemodifierlist.lua follows an entity that is a modifier's source. */
const entitySources = { fixture: 'EntityScript = { is_instance = function() return true end }' };
/** What the scene's local FX are: CLIENT_TriggerFX keeps no reference to the two entities it creates. */
const watchLocalFx = {
  fixture: `local create = CreateEntity
    local_fx = {}
    CreateEntity = function() local made = create() local_fx[#local_fx + 1] = made return made end`,
};
/** Run each local FX's updates, one per frame, until it removes itself. */
const playLocalFx = {
  fixture: `for _, fx in ipairs(local_fx) do
      while fx.t < 0.5 do fx.components.updatelooper:OnUpdate(FRAMES) end
    end`,
};
/** forgerepair.lua's OnRepair on a fueled target: a kit fills it. */
const repair = {
  fixture: `local inst = ...
    inst.components.forgerepairable:Repair(nil, { components = { forgerepair = {
      repairmaterial = FORGEMATERIALS.VOIDCLOTH,
      OnRepair = function(_, target) target.components.fueled:SetPercent(1) return true end,
    } } })`,
};
/** The raindome's search: an entity standing under it, then nothing. */
const underDome = found => ({
  fixture: `local inst, argument = ...
    TheSim.FindEntities = function() return { ${found ? "argument('entity:inspectable')" : ''} } end
    inst.components.raindome:OnUpdate(3)`,
});
const save = [capture('fueled', 'OnSave'), capture('machine', 'OnSave')];

const profile = {
  file: 'prefabs/voidcloth_umbrella.lua',
  scenes: standardScenes('voidcloth_umbrella', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/voidcloth_umbrella.lua'],
    animations: { umbrella_voidcloth: ['umbrella_voidcloth.zip'] },
  }),
  requires: ['class', 'util'],
  scenarios: [
    scenario('client', false, {
      steps: [
        { task: true },
        watchLocalFx,
        { event: ['voidcloth_umbrella.triggerfx'] },
        { fixture: 'local inst = ... inst.isbroken:set(true)' },
        { event: ['isbrokendirty'] },
        { fixture: 'local inst = ... inst.isbroken:set(false)' },
        { event: ['isbrokendirty'] },
      ],
    }),
    master(
      'master',
      [
        wearer(),
        equip,
        capture('equippable', 'GetDapperness', WEARER, true),
        unequip,
        { call: ['OnRemoveEntity'], on: FX },
      ],
      { skins: true },
    ),
    master('master-dedicated', [wearer(), equip, unequip, component('machine', 'TurnOn')], { dedicated: true }),
    master('master-re-equip', [wearer(), equip, equip]),
    master('master-acid-rain', [
      entitySources,
      wearer(),
      component('fueled', 'SetPercent', 0.5),
      equip,
      { periodic: true },
      capture('fueled', 'OnSave'),
      { watch: ['isacidraining', true] },
      { periodic: true },
      { periodic: true },
      capture('fueled', 'OnSave'),
      { watch: ['isacidraining', false] },
      { periodic: true },
      capture('fueled', 'OnSave'),
      { watch: ['isacidraining', true] },
      unequip,
      component('machine', 'TurnOn'),
      { periodic: true },
      capture('fueled', 'OnSave'),
    ]),
    master('master-equip-to-model', [wearer(['equipmentmodel']), equip]),
    master('master-perish-worn', [
      wearer(),
      component('fueled', 'OnLoad', { fuel: 1 }),
      equip,
      { periodic: true },
      ...save,
      repair,
      ...save,
    ]),
    master('master-perish-unequipped', [component('fueled', 'MakeEmpty'), component('machine', 'TurnOn'), repair]),
    master('master-load-empty', [component('fueled', 'OnLoad', { fuel: 0 }), { call: ['OnLoad'] }]),
    master('master-load', [{ call: ['OnLoad'] }]),
    master('master-dome', [
      watchLocalFx,
      component('machine', 'TurnOn'),
      playLocalFx,
      { task: true },
      { periodic: true },
      ...save,
      underDome(true),
      underDome(true),
      { event: ['exitlimbo'] },
      component('machine', 'TurnOff'),
      { event: ['exitlimbo'] },
    ]),
    master('master-dome-off', [
      component('machine', 'TurnOn'),
      underDome(true),
      underDome(false),
      component('machine', 'TurnOff'),
      component('machine', 'TurnOn'),
    ]),
    master('master-dome-perish', [
      component('fueled', 'OnLoad', { fuel: 1.5 }),
      component('machine', 'TurnOn'),
      { periodic: true },
    ]),
    master('master-dome-load', [
      { populating: true },
      component('fueled', 'OnLoad', { fuel: 100 }),
      component('machine', 'OnLoad', { ison: true }),
      { call: ['OnLoad'] },
    ]),
    master('master-dome-asleep', [component('machine', 'TurnOn'), component('machine', 'TurnOff')], { asleep: true }),
    master('master-pocket', [component('machine', 'TurnOn'), { event: ['onputininventory'] }], {
      queries: { inventoryitem: { IsHeld: true } },
    }),
    master('master-pocket-broken', [
      component('fueled', 'MakeEmpty'),
      { currentAnimation: 'idle' },
      { event: ['floater_startfloating'] },
    ]),
    scenario('master-floating', true, { floating: true }),
    // No fuel at all, so OnLoad breaks it before it lands on the water.
    scenario('master-floating-broken', true, {
      tuningOverrides: { VOIDCLOTH_UMBRELLA_PERISHTIME: 0 },
      instanceCalls: [['OnLoad']],
      floating: true,
    }),
    scenario('fx-client', false, {
      prefab: FX,
      steps: [
        { call: ['OnEntityReplicated'] },
        {
          fixture: `local inst, argument = ...
            local owner = argument('${WEARER}')
            inst.entity:SetParent(owner.entity)
            inst:OnEntityReplicated()`,
        },
        { run: ['colouraddersync', 'SetColourChangedFn', 'self', 0.5, 0.25, 0, 1] },
      ],
    }),
  ],
};

const FILE = profile.file;

const find = (snapshot, name) => {
  const recording = snapshot.recordings.find(recording => recording.scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
};

const expect = (what, actual, expected) => {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`Unexpected voidcloth_umbrella ${what}: ${JSON.stringify(actual)}`);
  }
};

const UMBRELLA = 1;
/** The first entity a scenario's steps create: the wearer. */
const OWNER = 2;

/** What an entity does on `targets`, in order, as [name, ...args]; a callback or a reference is left out of the args. */
const does = (recording, targets, { entity = UMBRELLA, only, from = 0 } = {}) =>
  recording.operations
    .slice(from)
    .filter(
      op =>
        op.entity === entity && op.kind === 'call' && targets.includes(op.target) && (!only || only.includes(op.name)),
    )
    .map(({ name, args = [] }) => [
      name,
      ...args.filter(arg => !['callback', 'reference', 'luaFunction'].includes(arg?.kind)),
    ]);

/** The index of the first operation after the constructor: fn's last is inst.OnLoad. */
const steps = recording =>
  recording.operations.findIndex(op => op.entity === UMBRELLA && op.kind === 'write' && op.name === 'OnLoad') + 1;

/** The clips and sounds of the umbrella and its shadow, after its constructor. */
const shows = recording => does(recording, ['AnimState', 'SoundEmitter', 'DynamicShadow'], { from: steps(recording) });
const saved = (recording, name) =>
  ops(recording, `components.${name}`, 'OnSave', { kind: 'return' }).map(op => op.args[0]);
const saves = recording => saved(recording, 'fueled').map(data => data.fuel ?? 'full');

/** One SetIsBroken: the bank swap it declares and the floater settings of OnIsBrokenDirty. */
function floatState(recording, index) {
  const at = name => ops(recording, 'components.floater', name)[index].args;
  const [bankSwap, floatIndex, swap] = at('SetBankSwapOnFloat');
  expect('float bank swap', bankSwap, true);
  return {
    size: at('SetSize')[0],
    verticalOffset: at('SetVerticalOffset')[0],
    scale: at('SetScale')[0],
    bankSwap: { floatIndex, build: swap.sym_build, symbol: swap.sym_name, bank: swap.bank, anim: swap.anim },
  };
}

/** One of the two entities CLIENT_TriggerFX creates: its art, then the colour and scale of each of its frames. */
function localFx(recording, clip, finalOffset) {
  const { entity } = recording.operations.find(
    op => op.target === 'AnimState' && op.name === 'PlayAnimation' && op.args[0] === clip,
  );
  const alphas = ops(recording, 'AnimState', 'SetMultColour', { entity }).map(({ args: [, , , alpha] }) => alpha);
  const scales = firstArgs(ops(recording, 'AnimState', 'SetScale', { entity }));
  const times = firstArgs(ops(recording, 'inst', 't', { entity, kind: 'write' }));
  // `inst.t = 0` and its update by 0, then one update a frame; the one that reaches WAVE_FX_LEN removes it instead.
  expect(`${clip} frames`, [alphas.length, scales.length, times.length], [16, 16, 18]);
  expect(`${clip} removal`, ops(recording, 'inst', 'Remove', { entity }).length, 1);
  expect(`${clip} tags`, firstArgs(ops(recording, 'inst', 'AddTag', { entity })), ['FX']);
  expect(`${clip} offset`, firstArgs(ops(recording, 'AnimState', 'SetFinalOffset', { entity })), finalOffset);
  const length = 0.5;
  const mult = scales[0] / (2 - 1.7);
  alphas.forEach((alpha, i) => {
    const k = (1 - times[i + 1] / length) ** 2;
    if (Math.abs(alpha - k) > 1e-9 || Math.abs(scales[i] - (2 - 1.7 * k) * mult) > 1e-9) {
      throw new Error(`Unexpected ${clip} frame ${i}`);
    }
  });
  return { clip, length, scale: { from: scales[0], to: 2 * mult }, frames: alphas.length };
}

function config(snapshot) {
  const client = find(snapshot, 'client');
  const recordedMaster = find(snapshot, 'master');
  const t = recordedMaster.tuning;

  const [asset, ...otherAssets] = animAssets(client);
  const [bank] = args(recordedMaster, 'AnimState', 'SetBank');
  const [build] = args(recordedMaster, 'AnimState', 'SetBuild');
  const [idle] = args(recordedMaster, 'AnimState', 'PlayAnimation');
  expect('ground art', [archiveName(asset), otherAssets, bank], [`${build}.zip`, [], build]);
  const clips = snapshotClips(snapshot, asset, bank, facings(client));
  if (Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('The voidcloth_umbrella plays an unresolved clip');
  }

  const pristine = recording => tags({ ...recording, operations: recording.operations.slice(0, 60) }, FILE);
  const allTags = pristine(recordedMaster);
  expect('client tags', pristine(client), allTags);
  expect('skins', recordedMaster.skins, []);

  const floater = floatState(recordedMaster, 0);
  const worn = find(snapshot, 'master-perish-worn');
  const dropped = find(snapshot, 'master-perish-unequipped');
  const broken = floatState(worn, 1);
  expect('broken floats', floatState(dropped, 1), broken);
  for (const recording of [worn, dropped]) {
    expect('repaired float', floatState(recording, 2), floater);
  }

  // OnEquip / OnUnequip on the wearer.
  const wearing = does(recordedMaster, ['AnimState', 'DynamicShadow'], { entity: OWNER });
  const swap = ['OverrideSymbol', 'swap_object', build, 'swap_umbrella'];
  const shadow = { equipped: [2.2, 1.4], unequipped: [1.3, 0.6] };
  const [putOn, takeOff] = [
    [swap, ['Show', 'ARM_carry'], ['Hide', 'ARM_normal'], ['SetSize', ...shadow.equipped]],
    [
      ['Hide', 'ARM_carry'],
      ['Show', 'ARM_normal'],
      ['SetSize', ...shadow.unequipped],
    ],
  ];
  expect('equip', wearing, [...putOn, ...takeOff]);
  // Equipped again without an unequip, the old _fx goes first.
  const again = find(snapshot, 'master-re-equip');
  const spawned = ops(again, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[1].entity);
  expect('fx', [spawned.length, ops(again, 'inst', 'Remove', { entity: spawned[0] }).length], [2, 1]);
  expect('fx kept', ops(again, 'inst', 'Remove', { entity: spawned[1] }).length, 0);

  // voidcloth_umbrella_fx and its local twin, which draws the frames in front.
  const symbol = 'swap_object';
  const follows = recording =>
    recording.operations.filter(op => op.name === 'FollowSymbol').map(op => op.args.slice(1));
  const none = { kind: 'nil' };
  const frames = [
    [symbol, none, none, none, true, none, 0, 2],
    [symbol, none, none, none, true, none, 5, 8],
  ];
  expect('fx frames', follows(recordedMaster), frames);
  expect('dedicated fx frames', follows(find(snapshot, 'master-dedicated')), frames.slice(0, 1));
  const fxClient = find(snapshot, 'fx-client');
  expect('client fx frames', follows(fxClient), frames.slice(1));
  const [, localFxEntity] = [...new Set(fxClient.operations.filter(op => op.name === 'SetBank').map(op => op.entity))];
  expect('fx colour', args(fxClient, 'AnimState', 'SetAddColour', { entity: localFxEntity }), [0.5, 0.25, 0, 1]);
  const [fxClip, fxLoop] = args(fxClient, 'AnimState', 'PlayAnimation');
  const [lightSymbol, light] = args(fxClient, 'AnimState', 'SetSymbolLightOverride');

  // OnIsAcidRaining: acid rain refuels the worn umbrella at the rate it is otherwise used at; taken off, it is used
  // at the dome's rate again.
  const acid = find(snapshot, 'master-acid-rain');
  const half = t.VOIDCLOTH_UMBRELLA_PERISHTIME / 2;
  expect('acid rain', saves(acid), [half - 1, half + 1, half, half - t.VOIDCLOTH_UMBRELLA_DOME_RATE]);
  const model = find(snapshot, 'master-equip-to-model');
  expect(
    'equip to model',
    [ops(model, 'task', 'Cancel').length, ops(model, 'inst', 'StopWatchingWorldState').length],
    [1, 1],
  );

  // OnPerish: worn, it goes back to the inventory without the `broken` tag or name; anywhere else it gets both.
  const event = 'umbrellaranout';
  expect(
    'worn perish',
    does(worn, ['AnimState', 'DynamicShadow', 'components.inventory', 'inst'], {
      entity: OWNER,
      from: steps(worn),
      only: ['Show', 'Hide', 'SetSize', 'OverrideSymbol', 'Unequip', 'GiveItem', 'PushEvent'],
    }),
    [
      ...putOn,
      ['Unequip', 'hands'],
      ...takeOff,
      ['GiveItem'],
      ['PushEvent', event, { equipslot: 'hands', prefab: snapshot.prefab }],
    ],
  );
  expect(
    'worn perish saves',
    [saves(worn), saved(worn, 'machine')],
    [
      [0, 'full'],
      [{ ison: false }, { ison: false }],
    ],
  );
  const [brokenClip] = args(worn, 'AnimState', 'PlayAnimation', { line: 115 });
  const names = recording => firstArgs(ops(recording, 'components.inspectable', 'nameoverride', { kind: 'write' }));
  const tagged = recording => firstArgs(ops(recording, 'inst', 'AddTag')).includes('broken');
  const [nameoverride] = names(dropped);
  expect('worn broken names', [names(worn), tagged(worn)], [[none], false]);
  expect('broken names', [names(dropped), tagged(dropped)], [[nameoverride, none], true]);
  expect('broken plays', shows(dropped), [
    ['PlayAnimation', brokenClip],
    ['PlayAnimation', idle],
  ]);
  for (const recording of [worn, dropped]) {
    expect('removed components', firstArgs(ops(recording, 'inst', 'RemoveComponent')), ['equippable']);
  }
  expect(
    'loaded empty',
    [shows(find(snapshot, 'master-load-empty')), tagged(find(snapshot, 'master-load-empty'))],
    [[['PlayAnimation', brokenClip]], true],
  );
  expect('loaded', shows(find(snapshot, 'master-load')), []);

  // turnon / turnoff.
  const dome = find(snapshot, 'master-dome');
  const sound = name => `meta2/voidcloth_umbrella/${name}`;
  const loop = ['PlaySound', sound('barrier_lp'), 'loop'];
  const kill = ['KillSound', 'loop'];
  const close = ['PlaySound', sound('barrier_close')];
  const enable = on => ['Enable', on];
  const opened = [enable(false), ['PlayAnimation', 'barrier_pre'], ['PushAnimation', 'barrier_loop'], loop];
  const closed = [enable(true), ['PlayAnimation', 'barrier_pst'], ['PushAnimation', idle, false], kill, close];
  // `exitlimbo` re-enables the shadow in the engine, so it is put out again unless the dome is on.
  expect('dome', shows(dome), [...opened, enable(true), ...closed, enable(false)]);
  expect('dome toggled', shows(find(snapshot, 'master-dome-off')), [...opened, ...closed, ...opened]);
  const already = [enable(true), ['PlayAnimation', 'barrier_loop', true], loop];
  expect('dome loaded', shows(find(snapshot, 'master-dome-load')), already);
  const quiet = [enable(false), ['PlayAnimation', idle], kill];
  expect('dome asleep', shows(find(snapshot, 'master-dome-asleep')), [...already, ...quiet]);
  expect('dome pocketed', shows(find(snapshot, 'master-pocket')), [...opened, ...quiet]);
  expect('broken pocketed', shows(find(snapshot, 'master-pocket-broken')), [
    ['PlayAnimation', brokenClip],
    ['PlayAnimation', brokenClip],
  ]);
  expect('dome perished', shows(find(snapshot, 'master-dome-perish')), [
    ...opened,
    enable(false),
    ['PlayAnimation', brokenClip],
    kill,
    close,
    ['PlayAnimation', brokenClip],
  ]);
  expect(
    'dome saves',
    [saves(dome), saved(dome, 'machine')],
    [[t.VOIDCLOTH_UMBRELLA_PERISHTIME - t.VOIDCLOTH_UMBRELLA_DOME_RATE], [{ ison: true }]],
  );
  const dedicated = find(snapshot, 'master-dedicated');
  expect('dedicated dome', [ops(dedicated, 'net', 'push', { entity: 0 }).length, shows(dedicated)], [1, opened]);
  const [[openDelay], [closeDelay]] = ops(dome, 'inst', 'DoTaskInTime')
    .filter(op => op.source.file === FILE)
    .map(op => op.args);
  const [[cooldown]] = ops(dome, 'inst', 'DoTaskInTime')
    .filter(op => op.source.file === 'components/machine.lua')
    .map(op => op.args);
  const aura = Object.fromEntries(
    ['aura', 'max_distsq'].map(name => [name, args(dome, 'components.sanityaura', name, { kind: 'write' })[0]]),
  );
  expect('aura', aura, { aura: -t.SANITYAURA_SMALL, max_distsq: t.VOIDCLOTH_UMBRELLA_DOME_RADIUS ** 2 });

  // raindome.lua: what stands under the dome is immune until it leaves or the dome goes.
  for (const name of ['master-dome', 'master-dome-off']) {
    const immunity = find(snapshot, name).operations.filter(
      op =>
        op.target === 'inst' && ['AddComponent', 'RemoveComponent'].includes(op.name) && op.args[0] === 'rainimmunity',
    );
    expect(
      `${name} immunity`,
      immunity.map(op => op.name),
      ['AddComponent', 'RemoveComponent'],
    );
  }

  const [
    {
      args: [dapperness],
    },
  ] = ops(recordedMaster, 'components.equippable', 'GetDapperness', { kind: 'return' });
  expect('dapperness', dapperness, -t.DAPPERNESS_MED);
  const [effectiveness] = args(recordedMaster, 'components.waterproofer', 'SetEffectiveness');
  const [insulation] = args(recordedMaster, 'components.insulator', 'SetInsulation');
  const [shadowlevel] = args(recordedMaster, 'components.shadowlevel', 'SetDefaultLevel');
  args(recordedMaster, 'components.insulator', 'SetSummer');
  expect(
    'tuning',
    [effectiveness, insulation, shadowlevel],
    [t.WATERPROOFNESS_ABSOLUTE, t.INSULATION_LARGE, t.VOIDCLOTH_UMBRELLA_SHADOW_LEVEL],
  );
  expect('repair tag', firstArgs(ops(worn, 'inst', 'AddTag')).includes('forgerepairable_voidcloth'), true);
  const [groundShadow] = ops(recordedMaster, 'DynamicShadow', 'SetSize').map(op => op.args);

  return {
    prefab: snapshot.prefab,
    archive: archiveName(asset),
    bank,
    build,
    idle,
    tags: allTags,
    shadow: { ground: groundShadow, ...shadow },
    floater,
    floating: floatingConfig(find(snapshot, 'master-floating'), floater),
    equip: { symbol, sourceSymbol: swap[3] },
    fx: {
      prefab: FX,
      clip: fxClip,
      loop: fxLoop,
      symbol,
      frames: frames.map(frame => frame.slice(-2)),
      symbolLightOverride: { [lightSymbol]: light },
    },
    equippable: { dapperness, is_magic_dapperness: true },
    fueled: { fuelType: 'MAGIC', maxFuel: t.VOIDCLOTH_UMBRELLA_PERISHTIME, acidRainRate: -1 },
    waterproofer: { effectiveness },
    insulator: { insulation, summer: true },
    shadowlevel,
    repairMaterial: 'voidcloth',
    broken: {
      clip: brokenClip,
      tag: 'broken',
      nameoverride,
      floater: broken,
      floating: floatingConfig(find(snapshot, 'master-floating-broken'), broken),
      event,
    },
    machine: { cooldowntime: cooldown, groundonly: true },
    dome: {
      radius: t.VOIDCLOTH_UMBRELLA_DOME_RADIUS,
      rate: t.VOIDCLOTH_UMBRELLA_DOME_RATE,
      sanityaura: aura,
      shadowDelay: { on: openDelay, off: closeDelay },
      sounds: {
        activate: args(dome, 'SoundEmitter', 'PlaySound', { entity: null, line: 226 })[0],
        loop: loop[1],
        close: close[1],
      },
      localFx: [localFx(dome, 'barrier_rim', []), localFx(dome, 'barrier_dome', [7])],
    },
    haunt: launchHaunt(recordedMaster),
    ...clips,
  };
}

function signatures(snapshot) {
  const item = { parameters: ['ItemEntity'], returnType: 'void' };
  const equip = { parameters: ['ItemEntity', 'PrefabInstance'], returnType: 'void' };
  const flag = { parameters: ['ItemEntity', 'boolean'], returnType: 'void' };
  const fx = { parameters: ['PrefabInstance'], returnType: 'void' };
  const create = { parameters: [], returnType: 'PrefabInstance' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: [
      ['ItemEntity', '@dontstarve-web/inventory'],
      ['PrefabInstance', '../prefabInstance'],
    ],
    localContracts: {
      OnIsAcidRaining: flag,
      OnEquip: equip,
      OnUnequip: equip,
      OnEquipToModel: { parameters: ['ItemEntity', 'PrefabInstance', 'boolean | undefined'], returnType: 'void' },
      SetupEquippable: item,
      OnIsBrokenDirty: item,
      SetIsBroken: flag,
      OnPerish: item,
      OnRepaired: item,
      WaveFxOnUpdate: { parameters: ['PrefabInstance', 'number'], returnType: 'void' },
      CreateWaveFX: create,
      CreateDomeFX: create,
      CLIENT_TriggerFX: item,
      SERVER_TriggerFX: item,
      SetShadow: flag,
      turnon: item,
      turnoff: item,
      topocket: item,
      OnExitLimbo: item,
      OnLoad: item,
      UmbrellaFn: { parameters: [], returnType: 'ItemEntity' },
      CreateFxFollowFrame: create,
      FxOnRemoveEntity: fx,
      FxColourChanged: {
        parameters: ['PrefabInstance', 'number', 'number', 'number', 'number'],
        returnType: 'void',
      },
      FxOnEntityReplicated: fx,
      FxAttachToOwner: { parameters: ['PrefabInstance', 'PrefabInstance'], returnType: 'void' },
      FollowSymbolFxFn: create,
    },
  });
}

export default {
  prefab: 'voidcloth_umbrella',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: {
      skinArchives: {},
      maxFuel: config.fueled.maxFuel,
      ground: heldItemGround({ ...config, swapBuild: config.build, loop: false }),
    },
  }),
};
