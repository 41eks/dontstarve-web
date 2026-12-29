import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eventPort, isPushed } from './event-ports.mjs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * The Lua → TS API map (packages/prefab/docs/lua-api-map.md) as the extractor reads it: the arguments the engine passes
 * to a callback registered through a shared entity API, and the TS form the map gives each registration.
 *
 * - `defaultCallbackContracts` types the callbacks a recording registers through `inst:ListenForEvent`,
 *   `inst:WatchWorldState`, `inst:DoTaskInTime` and `inst:DoPeriodicTask`, so a profile's signatures need no
 *   per-prefab registration for them. A profile's own `registrations` still win, as for a listener on another entity.
 * - `apiHints` adds `// API map:` notes under a scaffold hole that registers one, as unit-hints.mjs does for lengths.
 */

/** Default prefab persistence callbacks shared by profiles and scaffold analysis. */
export const PREFAB_PERSIST_SLOTS = ['OnSave', 'OnPreLoad', 'OnLoad'];

/** The imports the default contracts use, relative to packages/prefab/src/generated. */
export const API_TYPE_IMPORTS = [
  ['EventData', '../../../componets/src/entityEvents'],
  ['WorldMoonPhase', '@dontstarve-web/signals'],
  ['WorldNightmarePhase', '@dontstarve-web/signals'],
  ['WorldPhase', '@dontstarve-web/signals'],
  ['WorldSeason', '@dontstarve-web/signals'],
  ['PrefabInstance', '../prefabInstance'],
];

/**
 * Contracts of the local functions a file passes to a shared builder, by the static use tools/profile/record.mjs lists:
 * prefabutil.lua MakePlacer's postinit_fn runs on the placer entity, which DeployPlacer / BuildingPlacer create as a
 * plain PrefabInstance (lua-api-map.md). A profile's own staticContracts win.
 */
export const API_STATIC_CONTRACTS = new Map([['MakePlacer', { parameters: ['PrefabInstance'], returnType: 'void' }]]);

/**
 * The EntityScript methods whose TS form in lua-api-map.md is the same call under the TS name (`inst:AddTag(tag)` →
 * `inst.addTag(tag)`). `tags` marks the methods that take their tags as one array: Lua's varargs and its table form
 * both become `(['a', 'b'])`. The Lua aliases `HasAllTags` and `HasAnyTag` have no TS alias. `task` marks the
 * entityscript.lua tasks, which call `fn(inst, ...)` with the arguments from `extraFrom` on: the TS task takes
 * `fn(inst)` only, so the draft moves those arguments into a closure, and drops a nil `initialdelay` (the argument at
 * that index), which defaults to the period in both. `returnsBoolean` marks the methods that return a boolean, so
 * that `a:HasTag("x") or b` drafts `||` rather than `??`. JS drafts use this table for an entity receiver; any other
 * method keeps its Lua name.
 */
export const ENTITY_METHODS = new Map([
  ['AddTag', { name: 'addTag' }],
  ['RemoveTag', { name: 'removeTag' }],
  ['HasTag', { name: 'hasTag', returnsBoolean: true }],
  ['AddOrRemoveTag', { name: 'AddOrRemoveTag' }],
  ['HasTags', { name: 'HasTags', tags: true, returnsBoolean: true }],
  ['HasAllTags', { name: 'HasTags', tags: true, returnsBoolean: true }],
  ['HasOneOfTags', { name: 'HasOneOfTags', tags: true, returnsBoolean: true }],
  ['HasAnyTag', { name: 'HasOneOfTags', tags: true, returnsBoolean: true }],
  ['Remove', { name: 'remove' }],
  ['ListenForEvent', { name: 'ListenForEvent' }],
  ['PushEvent', { name: 'PushEvent' }],
  ['PushEventImmediate', { name: 'PushEventImmediate' }],
  ['RemoveEventCallback', { name: 'RemoveEventCallback' }],
  ['DoTaskInTime', { name: 'DoTaskInTime', task: { extraFrom: 2 } }],
  ['DoPeriodicTask', { name: 'DoPeriodicTask', task: { extraFrom: 3, initialdelay: 2 } }],
  ['PushEventInTime', { name: 'PushEventInTime' }],
  ['IsValid', { name: 'isValid', returnsBoolean: true }],
  ['IsAsleep', { name: 'IsAsleep', returnsBoolean: true }],
  ['CancelAllPendingTasks', { name: 'CancelAllPendingTasks' }],
  ['SetPrefabName', { name: 'SetPrefabName' }],
  ['PerformBufferedAction', { name: 'PerformBufferedAction', returnsBoolean: true }],
  ['ClearBufferedAction', { name: 'ClearBufferedAction' }],
]);

/**
 * Registrations whose callback the source calls with values other than entities: the method, the index of its callback
 * argument and the indices of the callback's parameters that receive such a value (`WatchWorldState("isday", fn)` calls
 * `fn(inst, value)`). JS drafts treat any other name as a possible entity (see scaffold-js-api.mjs isEntityReceiver);
 * these parameters keep their Lua method names. Only a method one component owns belongs here, matched by its name
 * alone: `SetOnHit` is combat's `onhitfn(inst, attacker, damage)` and complexprojectile's `(inst, attacker, target)`.
 * `ListenForEvent`'s `data` is not one either: `onputininventory` passes the owner itself.
 */
export const CALLBACK_VALUE_PARAMETERS = new Map([
  // entityscript.lua WatchWorldState: fn(inst, value).
  ['WatchWorldState', { argument: 1, values: [1] }],
  // equippable.lua onequiptomodelfn(inst, owner, from_ground); inventoryitem.lua onpickupfn(inst, pickupguy, src_pos).
  ['SetOnEquipToModel', { argument: 0, values: [2] }],
  ['SetOnPickupFn', { argument: 0, values: [2] }],
  // workable.lua onwork(inst, worker, workleft, numworks).
  ['SetOnWorkCallback', { argument: 0, values: [2, 3] }],
]);

/**
 * stategraph.lua StateGraphInstance methods and their TS form on `StateGraphInstance` (packages/stategraphs/src/
 * stategraph.ts): the same call under the camelCase name (`inst.sg:GoToState(s)` → `inst.sg.goToState(s)`).
 * `InNewState` and `GetTimeInState` keep their Lua names. JS drafts use this table for a receiver that is an `.sg` field;
 * any other StateGraphInstance method keeps its Lua name.
 * `returnsBoolean` marks the methods that return a boolean, as in ENTITY_METHODS.
 */
export const SG_METHODS = new Map([
  ['GoToState', { name: 'goToState' }],
  ['HasState', { name: 'hasState', returnsBoolean: true }],
  ['AddStateTag', { name: 'addStateTag' }],
  ['RemoveStateTag', { name: 'removeStateTag' }],
  ['HasStateTag', { name: 'hasStateTag', returnsBoolean: true }],
  ['HasAnyStateTag', { name: 'hasAnyStateTag', returnsBoolean: true }],
  ['SetTimeout', { name: 'setTimeout' }],
  ['PushEvent', { name: 'pushEvent' }],
  ['HandleEvent', { name: 'handleEvent' }],
  ['HandleEvents', { name: 'handleEvents' }],
  ['ClearBufferedEvents', { name: 'clearBufferedEvents' }],
  ['IsListeningForEvent', { name: 'isListeningForEvent' }],
  ['StartAction', { name: 'startAction' }],
  ['InNewState', { name: 'InNewState' }],
  ['GetTimeInState', { name: 'GetTimeInState' }],
]);

const CYCLE_PORT =
  'a createMemo on the world Cycle signal (WorldContentKey.Cycle) and a createEffect that calls fn only when the value changes, stopped in inst.onRemove (fireflies.ts WatchIsNight)';
const NIGHTMARE_PORT =
  'watchNightmarePhase(inst, world.getWatchWorldContent, fn) when only the look follows it (atrium_statue.ts), followNightmarePhase when it changes saved state (nightmarelight.ts)';
const content = key =>
  `world.getWatchWorldContent(WorldContentKey.${key}, stop => inst.onRemove(stop)) and an effect that calls fn when the value changes`;

/**
 * worldstate.lua: the value WatchWorldState passes as fn's second argument, and the map's TS form. `| undefined`
 * where the world may publish no such state.
 */
const WORLD_STATES = {
  ...Object.fromEntries(['isday', 'isdusk', 'isnight'].map(state => [state, { type: 'boolean', port: CYCLE_PORT }])),
  ...Object.fromEntries(
    ['iscaveday', 'iscavedusk', 'iscavenight'].map(state => [state, { type: 'boolean', port: CYCLE_PORT }]),
  ),
  phase: { type: 'WorldPhase', port: CYCLE_PORT },
  cavephase: { type: 'WorldPhase', port: CYCLE_PORT },
  ...Object.fromEntries(
    ['isfullmoon', 'isnewmoon', 'iswaxingmoon', 'isalterawake'].map(state => [
      state,
      { type: 'boolean', port: content('Moon') },
    ]),
  ),
  moonphase: {
    type: 'WorldMoonPhase | undefined',
    port: `${content('Moon')} on moon.value.phase; a callback that StopWatchingWorldState-s itself stops that effect first (hotspring.ts watchMoonPhase)`,
  },
  season: { type: 'WorldSeason | undefined', port: `${content('Season')} (beehive.ts SeasonalSpawnChanges)` },
  ...Object.fromEntries(
    ['isautumn', 'iswinter', 'isspring', 'issummer'].map(state => [
      state,
      { type: 'boolean', port: content('Season') },
    ]),
  ),
  remainingdaysinseason: { type: 'number', port: content('Season') },
  elapseddaysinseason: { type: 'number', port: content('Season') },
  nightmarephase: { type: 'WorldNightmarePhase', port: NIGHTMARE_PORT },
  ...Object.fromEntries(
    ['isnightmarecalm', 'isnightmarewarn', 'isnightmarewild', 'isnightmaredawn'].map(state => [
      state,
      { type: 'boolean', port: NIGHTMARE_PORT },
    ]),
  ),
  iscavefullmoon: { type: 'boolean', port: content('Moon') },
  israining: { type: 'boolean', port: content('PrecipType') },
  issnowing: { type: 'boolean', port: content('PrecipType') },
  cycles: { type: 'number', port: 'no world signal publishes the day count yet; add it in packages/signals' },
  snowlevel: { type: 'number', port: `${content('SnowLevel')} with createRenderEffect (pond.ts)` },
  issnowcovered: { type: 'boolean', port: content('SnowCovered') },
  isacidraining: { type: 'boolean', port: content('IsAcidRaining') },
  iswet: { type: 'boolean', port: content('IsWet') },
  wetness: { type: 'number', port: content('Wetness') },
  temperature: { type: 'number', port: content('Temperature') },
  precipitationrate: { type: 'number', port: content('PrecipitationRate') },
  moisture: { type: 'number', port: content('Moisture') },
};

/** The states of worldstate.lua that are a number or a string; every other one, `is<name>`, is a boolean. */
const NUMBER_STATES = new Set(
  `time timeinphase cycles nightmaretime nightmaretimeinphase elapseddaysinseason seasonprogress remainingdaysinseason
  autumnlength winterlength springlength summerlength temperature moisture moistureceil pop precipitationrate snowlevel
  lunarhaillevel lunarhailrate wetness`.split(/\s+/),
);
const STRING_STATES = new Set('phase cavephase moonphase cavemoonphase nightmarephase season precipitation'.split(' '));
const BOOLEAN_STATES = new Set(
  `isday isdusk isnight iscaveday iscavedusk iscavenight isfullmoon isnewmoon iswaxingmoon isalterawake iscavefullmoon
  iscavenewmoon iscavewaxingmoon isnightmarecalm isnightmarewarn isnightmarewild isnightmaredawn isspring issummer
  isautumn iswinter israining issnowing issnowcovered isacidraining islunarhailing iswet`.split(/\s+/),
);
/** The Lua type of `TheWorld.state.<name>`, undefined for a name worldstate.lua does not set. */
export function worldStateType(name) {
  return BOOLEAN_STATES.has(name)
    ? 'boolean'
    : NUMBER_STATES.has(name)
      ? 'number'
      : STRING_STATES.has(name)
        ? 'string'
        : undefined;
}

/**
 * The watched name's arguments after the inst and its TS form. worldstate.lua SetVariable also calls the watchers of
 * `start<toggle>` / `stop<toggle>` as the toggle's `is<toggle>` state turns true / false, with no value.
 */
function worldState(name) {
  if (Object.hasOwn(WORLD_STATES, name)) {
    return { values: [WORLD_STATES[name].type], port: WORLD_STATES[name].port };
  }
  const toggle = /^(?:start|stop)(.+)$/.exec(name)?.[1];
  if (toggle && Object.hasOwn(WORLD_STATES, `is${toggle}`)) {
    return { values: [], toggle: `is${toggle}`, port: WORLD_STATES[`is${toggle}`].port };
  }
  return undefined;
}

/** `'name'` for a TS string literal type. */
const literal = name => `'${String(name).replace(/[\\']/g, '\\$&')}'`;

/** Shared by recorded registrations and source-only listener bindings. */
export const eventDataType = event => `EventData<${literal(event)}>`;

/**
 * The parameter types the engine passes to the callback of one recorded registration on the recorded entity, or
 * undefined when the shared table does not cover it: `[callbackArgumentIndex, parameterTypes]`.
 */
function registrationContract(operation, instance) {
  if (operation.target !== 'inst' || operation.kind !== 'call') {
    return undefined;
  }
  const [first, , third] = operation.args;
  const parameters = registrationParameters(
    operation.name,
    first,
    operation.args.length,
    instance,
    third !== undefined,
  );
  return parameters && [1, parameters];
}

/** Shared by the recording and the source index. The first two arguments are the event/key/delay and the callback. */
export function registrationParameters(name, first, arity, instance, hasSource) {
  switch (name) {
    case 'ListenForEvent':
      return typeof first === 'string' && !hasSource ? [instance, eventDataType(first)] : undefined;
    case 'WatchWorldState':
      return typeof first === 'string'
        ? [instance, ...(worldState(first)?.values ?? [worldStateType(first) ?? 'unknown'])]
        : undefined;
    case 'DoTaskInTime':
    case 'DoPeriodicTask': {
      const extra = arity - (name === 'DoPeriodicTask' ? 3 : 2);
      return [instance, ...Array(Math.max(0, extra)).fill('unknown')];
    }
    default:
      return undefined;
  }
}

/**
 * The contracts of the callbacks `recordings` register through the shared APIs, keyed by `keyOf(callback)`. A callback
 * registered more than once gets the union of the types at each position; a position some registration does not pass
 * also admits undefined.
 */
export function defaultCallbackContracts(snapshots, instance, keyOf) {
  const collected = new Map();
  for (const { recordings } of snapshots) {
    for (const { entity, operations } of recordings) {
      for (const operation of operations) {
        if (operation.entity !== entity) {
          continue;
        }
        const contract = registrationContract(operation, instance);
        const callback = contract && operation.args[contract[0]];
        if (callback?.kind !== 'callback') {
          continue;
        }
        const key = keyOf(callback);
        const lists = collected.get(key) ?? [];
        collected.set(key, lists);
        if (!lists.some(list => list.join() === contract[1].join())) {
          lists.push(contract[1]);
        }
      }
    }
  }
  return new Map(
    [...collected].map(([key, lists]) => [key, { parameters: unionParameters(lists), returnType: 'void' }]),
  );
}

export function unionParameters(lists) {
  const length = Math.max(...lists.map(list => list.length));
  const parameters = Array.from({ length }, (_, index) => {
    const types = [...new Set(lists.map(list => list[index] ?? 'undefined'))];
    return types.includes('unknown') ? 'unknown' : types.join(' | ');
  });
  return parameters;
}

/** The string value of a Lua string literal node, or undefined for any other node. */
function stringValue(node) {
  return node?.type === 'StringLiteral' ? (node.value ?? node.raw.slice(1, -1)) : undefined;
}

/** Each call below `node`, without descending into nested function bodies. */
function* calls(node) {
  if (!node || typeof node.type !== 'string') {
    return;
  }
  if (node.type === 'CallExpression') {
    yield node;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'range' || (node.type === 'FunctionDeclaration' && key === 'body')) {
      continue;
    }
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child === 'object' && typeof child.type === 'string') {
        yield* calls(child);
      }
    }
  }
}

/**
 * The API map notes for one scaffold hole: an `// API map:` line for each `WatchWorldState` or `ListenForEvent` the
 * statement makes, naming the callback's TS parameter types and the map's TS form, and for each Lua public function
 * it calls by its global name that has no same-name TS function (PUBLIC_FUNCTIONS). Empty when it makes none.
 */
export function apiHints(node) {
  const notes = new Set();
  for (const call of calls(node)) {
    const fn = call.base.type === 'Identifier' && !call.base.isLocal ? PUBLIC_FUNCTIONS.get(call.base.name) : undefined;
    if (fn?.port === 'ported') {
      notes.add(`// API map: ${call.base.name} is ported as ${fn.ts}.`);
    } else if (fn?.port === 'missing') {
      notes.add(
        `// API map: ${call.base.name} (${fn.lua}) has no TS port; add the smallest source-faithful one to ${fn.module} with Lua's parameters and mark it same in PUBLIC_FUNCTIONS (lua-api-types.mjs).`,
      );
    }
    const name = call.base.type === 'MemberExpression' ? call.base.identifier.name : undefined;
    const owner =
      call.base.type === 'MemberExpression' && call.base.base.type === 'MemberExpression'
        ? call.base.base.identifier.name
        : undefined;
    const handleNote = name && HANDLE_NOTES.get(owner + ':' + name);
    if (handleNote) {
      notes.add(`// API map: ${owner}:${name} ${handleNote}`);
    }
    const event = stringValue(call.arguments[0]);
    if (event === undefined) {
      continue;
    }
    if (name === 'WatchWorldState') {
      const state = worldState(event);
      const calledAs = state?.toggle
        ? `fn(inst) as ${state.toggle} turns ${event.startsWith('start') ? 'true' : 'false'}`
        : `fn(inst, ${state?.values[0]})`;
      notes.add(
        state
          ? `// API map: WatchWorldState("${event}", fn) calls ${calledAs}; port it as ${state.port}.`
          : `// API map: WatchWorldState("${event}") is not in tools/lua-extractor/lua-api-types.mjs; add it there and to lua-api-map.md with the world signal that publishes it.`,
      );
    } else if (name === 'ListenForEvent' && call.base.indexer === ':') {
      const [, listener, source] = call.arguments;
      const external = source && source.type !== 'NilLiteral';
      const receiver = call.base.base.name ?? 'inst';
      const sender = external ? (source.name ?? 'source') : receiver;
      const callback = listener?.name ?? 'fn';
      const port = eventPort(event);
      if (port) {
        notes.add(`// API map: ListenForEvent("${event}", ${callback}): ${port}.`);
        continue;
      }
      const registration = `${receiver}.ListenForEvent(${literal(event)}, ${callback}${external ? ', ' + sender : ''})`;
      const dispatch = `${callback}(${sender}, data)`;
      const note = external
        ? ' A TheWorld source uses the injected worldEvents.on.'
        : ' The pusher registers the data shape in EntityEventData.';
      notes.add(
        `// API map: ${registration} dispatches ${dispatch} with data: ${eventDataType(event)}.${note}${isPushed(event) ? '' : ' No TS code pushes it yet.'}`,
      );
    }
  }
  return [...notes];
}

/**
 * Engine handle calls whose TS form is not a statement of their own, by `<handle>:<method>`: the note says where the
 * port writes it instead (lua-api-map.md has the same rows).
 */
const ROTATION_FACING =
  "has no call of its own: the prefab's instance subclass overrides setRotation to call super.setRotation(degrees) and then this.sprite.setFacingRotation(degrees, ";
/** The facings changed after the constructor, as a component or a stategraph does: a later setRotation has to keep them. */
const switchedFacing = (call, port) =>
  ` Where it changes at run time, the subclass keeps the number of facings, its setRotation uses it, and the code calls inst.${call} of that subclass (${port}); PrefabInstance has none.`;
const HANDLE_NOTES = new Map([
  ['entity:AddTransform', "has no TS call: the PrefabInstance's Transform, made by its constructor, is the root."],
  [
    'entity:AddAnimState',
    "has no TS call: inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.",
  ],
  [
    'Transform:SetFourFaced',
    ROTATION_FACING + '4) (lightninggoat.ts).' + switchedFacing('SetFourFaced()', 'knight.ts'),
  ],
  ['Transform:SetSixFaced', ROTATION_FACING + '6) (beefalo.ts).' + switchedFacing('SetSixFaced()', 'knight.ts')],
  [
    'Transform:SetEightFaced',
    ROTATION_FACING +
      '8); OnGround art that follows the camera calls SetEightFaced(inst, world.cameraFacing) (eightFaced.ts) instead.' +
      switchedFacing('SetEightFaced()', 'nightmarecreature.ts'),
  ],
  [
    'Transform:SetTwoFaced',
    'is written as sprite.setFacing(twoFacingFromRotation(rotation, heading)), following the camera heading (birds.ts).' +
      switchedFacing('SetFacings(2)', 'dragonfly.ts'),
  ],
  [
    'Physics:SetMotorVelOverride',
    'is written as inst.physics.SetMotorVelOverride(dstUnitsToWorld(x), y, z) (PhysicsState); it drives the body over the motor until ClearMotorVelOverride (SGrook.ts run_stop).',
  ],
  ['Physics:ClearMotorVelOverride', 'is written as inst.physics.ClearMotorVelOverride() (PhysicsState).'],
  [
    'Transform:SetNoFaced',
    'is written as this.sprite.setFacing(0) (mandrake_active.ts).' +
      switchedFacing('SetNoFaced()', 'mandrake_active.ts'),
  ],
]);

const SAME = Object.freeze({ port: 'same' });
const MISSING = Object.freeze({ port: 'missing' });
/** `same`, exported from another module than the Lua file's (see PUBLIC_FUNCTION_TABLE). */
const sameIn = module => Object.freeze({ port: 'same', module });

/**
 * The global functions of the Lua files a scaffold may call by name, in Lua source order, with the TS module where a
 * same-name port of each file's functions goes: `[luaFile, module, [[name, port], ...]]`.
 * - `same`: the module (or `sameIn`'s) exports a function of the same name that takes Lua's parameters and reads
 *   TheWorld from inst.worldServices, so the draft keeps the call; lua-api-types.test.mjs checks the exports both ways.
 * - `ported`: the project writes it another way, which `ts` gives.
 * - `missing`: nothing ports it yet; a port adds the smallest source-faithful one to the module with Lua's parameters
 *   and marks it `same` here.
 * Scaffold holes that call a `ported` or `missing` function get an `// API map:` note (apiHints); lua-api-map.md has
 * the details.
 */
const PUBLIC_FUNCTION_TABLE = [
  [
    'standardcomponents.lua',
    'packages/prefab/src/standardcomponents.ts',
    [
      [
        'DefaultIgniteFn',
        { port: 'ported', ts: "Propagator's default ignite, which the Make*Burnable / Make*Propagator ports use" },
      ],
      ['DefaultBurnFn', SAME],
      ['DefaultBurntFn', SAME],
      ['DefaultExtinguishFn', SAME],
      ['DefaultBurntStructureFn', SAME],
      ['DefaultBurntCorpseFn', MISSING],
      ['DefaultExtinguishCorpseFn', MISSING],
      ['MakeSmallBurnable', SAME],
      ['MakeMediumBurnable', SAME],
      ['MakeLargeBurnable', SAME],
      ['MakeSmallPropagator', SAME],
      ['MakeMediumPropagator', SAME],
      ['MakeLargePropagator', SAME],
      ['MakeSmallBurnableCharacter', SAME],
      ['MakeMediumBurnableCharacter', SAME],
      ['MakeLargeBurnableCharacter', SAME],
      ['MakeSmallBurnableCorpse', MISSING],
      ['MakeMediumBurnableCorpse', MISSING],
      ['MakeLargeBurnableCorpse', MISSING],
      ['MakeTinyFreezableCharacter', SAME],
      ['MakeSmallFreezableCharacter', SAME],
      ['MakeMediumFreezableCharacter', SAME],
      ['MakeLargeFreezableCharacter', SAME],
      ['MakeHugeFreezableCharacter', SAME],
      ['MakeInventoryPhysics', SAME],
      ['MakeProjectilePhysics', MISSING],
      ['MakeCharacterPhysics', SAME],
      ['MakeFlyingCharacterPhysics', SAME],
      ['MakeTinyFlyingCharacterPhysics', MISSING],
      ['MakeGiantCharacterPhysics', MISSING],
      ['MakeFlyingGiantCharacterPhysics', SAME],
      ['MakeGhostPhysics', SAME],
      ['MakeTinyGhostPhysics', SAME],
      ['ChangeToGhostPhysics', MISSING],
      ['ChangeToFlyingCharacterPhysics', MISSING],
      ['ChangeToCharacterPhysics', SAME],
      ['ChangeToGiantCharacterPhysics', MISSING],
      ['ChangeToObstaclePhysics', SAME],
      ['ChangeToWaterObstaclePhysics', SAME],
      ['ChangeToInventoryItemPhysics', MISSING],
      ['MakeCollidesWithElectricField', SAME],
      ['ClearCollidesWithElectricField', MISSING],
      ['ChangeToInventoryPhysics', SAME],
      ['MakeObstaclePhysics', SAME],
      ['MakeWaterObstaclePhysics', SAME],
      ['MakeSmallObstaclePhysics', SAME],
      ['MakeHeavyObstaclePhysics', SAME],
      ['MakeSmallHeavyObstaclePhysics', SAME],
      ['MakePondPhysics', SAME],
      ['MakeGolfBallPhysics', MISSING],
      ['MakeGolfObstaclePhysics', MISSING],
      ['RemovePhysicsColliders', SAME],
      ['MakeNoGrowInWinter', SAME],
      ['MakeSnowCoveredPristine', SAME],
      ['MakeSnowCovered', SAME],
      [
        'UpdateLunarHailBuildup',
        { port: 'ported', ts: "the display's snow symbol, from LunarHailBuildup's amount (display spriteState.ts)" },
      ],
      ['MakeLunarHailBuildup', SAME],
      ['RemoveLunarHailBuildup', SAME],
      ['SetLunarHailBuildupAmountSmall', SAME],
      ['SetLunarHailBuildupAmountMedium', SAME],
      ['SetLunarHailBuildupAmountLarge', SAME],
      ['MakeSmallPerishableCreaturePristine', SAME],
      ['MakeSmallPerishableCreature', SAME],
      ['MakeSmallPerishableCreatureAlwaysPerishing', MISSING],
      ['MakeFeedableSmallLivestockPristine', SAME],
      ['MakeFeedableSmallLivestock', SAME],
      ['MakeDragonflyBait', { port: 'ported', ts: 'nothing: DST keeps it as an empty function for mods' }],
      ['MakeHauntable', SAME],
      ['MakeHauntableLaunch', SAME],
      ['MakeHauntableLaunchAndSmash', MISSING],
      ['MakeHauntableWork', SAME],
      ['MakeHauntableWorkAndIgnite', SAME],
      ['MakeHauntableFreeze', MISSING],
      ['MakeHauntableIgnite', SAME],
      ['MakeHauntableLaunchAndIgnite', SAME],
      ['MakeHauntableChangePrefab', SAME],
      ['MakeHauntableLaunchOrChangePrefab', MISSING],
      ['MakeHauntablePerish', MISSING],
      ['MakeHauntableLaunchAndPerish', SAME],
      ['MakeHauntablePanic', SAME],
      ['MakeHauntablePanicAndIgnite', SAME],
      ['MakeHauntablePlayAnim', MISSING],
      ['MakeHauntableGoToState', MISSING],
      ['MakeHauntableGoToStateWithChanceFunction', MISSING],
      ['MakeHauntableDropFirstItem', SAME],
      ['MakeHauntableLaunchAndDropFirstItem', SAME],
      ['AddHauntableCustomReaction', SAME],
      ['AddHauntableDropItemOrWork', MISSING],
      ['ToggleOffCharacterCollisions', SAME],
      ['ToggleOnCharacterCollisions', SAME],
      ['ToggleOffAllObjectCollisions', SAME],
      ['ToggleOnAllObjectCollisionsAt', SAME],
      ['PreventCharacterCollisionsWithPlacedObjects', SAME],
      ['PreventTargetingOnAttacked', MISSING],
      ['AddDefaultRippleSymbols', MISSING],
      ['MakeInventoryFloatable', SAME],
      ['MakeDeployableFertilizerPristine', MISSING],
      ['MakeDeployableFertilizer', MISSING],
      ['RemoveFromRegrowthManager', MISSING],
      ['AddToRegrowthManager', MISSING],
      ['MakeForgeRepairable', SAME],
      ['MakeWaxablePlant', MISSING],
      ['MakeCraftingMaterialRecycler', MISSING],
      ['IsWithinHermitCrabArea', MISSING],
      ['MakeHermitCrabAreaListener', MISSING],
      ['MakeFumaroleToolPristine', MISSING],
      ['MakeFumaroleTool', MISSING],
    ],
  ],
  [
    'prefabutil.lua',
    'packages/prefab/src/standardcomponents.ts',
    [
      [
        'MakePlacer',
        {
          port: 'ported',
          ts: "the deployable's `placer` declaration (`addComponent(inst, 'deployable', Deployable, ..., { placer })`), or `buildingPlacer(declaration, id)` for a building; its postinit_fn runs on the placer entity (API_STATIC_CONTRACTS)",
        },
      ],
      ['MakeDeployableKitItem', MISSING],
    ],
  ],
  [
    'componentutil.lua',
    'packages/componets/src/componentutil.ts',
    [
      ['IsEntityDead', SAME],
      ['IsEntityDeadOrGhost', SAME],
      ['IsEntityElectricImmune', SAME],
      ['GetStackSize', MISSING],
      ['HandleDugGround', MISSING],
      ['FindVirtualOceanEntity', MISSING],
      ['PushAwayItemsOnBoatPlace', SAME],
      ['TempTile_HandleTileChange_Ocean', MISSING],
      ['TempTile_HandleTileChange_Ocean_Warn', MISSING],
      ['TempTile_HandleTileChange_Void', MISSING],
      ['TempTile_HandleTileChange_Void_Warn', MISSING],
      ['TempTile_HandleTileChange', MISSING],
      ['TempTile_HandleTileChange_Warn', MISSING],
      ['Bridge_DeployCheck_Helper', MISSING],
      ['DecayCharlieResidueAndGoOnCooldownIfItExists', MISSING],
      ['DecayCharlieResidueIfItExists', MISSING],
      ['MakeRoseTarget_CreateFuel', SAME],
      ['MakeRoseTarget_CreateFuel_IncreasedHorror', SAME],
      ['HasMeatInInventoryFor_Checker', { port: 'ported', ts: 'private predicate used by HasMeatInInventoryFor' }],
      ['HasMeatInInventoryFor', SAME],
      ['SetDesiredMaxTakeCountFunction', MISSING],
      ['GetDesiredMaxTakeCountFunction', MISSING],
      ['IsFoodSourcePickable', MISSING],
      ['GetWobyCourierChestPosition', MISSING],
      ['UpdateAxisAlignmentValues', MISSING],
      ['CycleAxisAlignmentValues', MISSING],
      ['ClearSpotForRequiredPrefabAtXZ', MISSING],
      ['GetCombatFxSize', MISSING],
      ['GetElectrocuteFxAnim', MISSING],
      ['CanEntityBeElectrocuted', SAME],
      ['CalcEntityElectrocuteDuration', SAME],
      ['SpawnElectricHitSparks', MISSING],
      ['LightningStrikeAttack', MISSING],
      ['StrikeLightningAtPoint', MISSING],
      ['GetMigrationPortalFromMigrationData', sameIn('src/migration.ts')],
      ['GetMigrationPortalLocation', sameIn('src/migration.ts')],
      ['GetActionPassableTestFnAt', MISSING],
      ['GetActionPassableTestFn', MISSING],
      ['IsFlyingPermittedFromPointToPoint_BypassVault', MISSING],
      ['IsFlyingPermittedFromPointToPoint', MISSING],
      ['IsFlyingPermittedFromPoint', MISSING],
      ['IsTeleportingPermittedFromPointToPoint', MISSING],
      ['IsTeleportLinkingPermittedFromPoint', MISSING],
      ['EntityHasCorpse', SAME],
      ['CanEntityBeGestaltMutated', MISSING],
      ['CanEntityBeNonGestaltMutated', MISSING],
      ['GetLunarPreRiftMutationChance', MISSING],
      ['GetLunarRiftMutationChance', MISSING],
      ['CanLunarPreRiftMutateFromCorpse', MISSING],
      ['CanLunarRiftMutateFromCorpse', MISSING],
      ['CanEntityBecomeCorpse', MISSING],
      ['TryEntityToCorpse', MISSING],
      ['CanApplyPlayerDamageMod', MISSING],
      ['PlayerDamageMod', MISSING],
      ['GetArmorImpactSound', SAME],
      ['GetWallImpactSound', SAME],
      ['GetObjectImpactSound', SAME],
      ['GetCreatureImpactSound', SAME],
      ['ConvertTopologyIdToData', MISSING],
      ['GetPlayerDeathDescription', MISSING],
      ['GetTopologyDataAtPoint', MISSING],
      ['GetTopologyDataAtInst', MISSING],
      ['MakeComponentAnInventoryItemSource', MISSING],
      ['RemoveComponentInventoryItemSource', MISSING],
      ['GetHermitCrabOccupiedGrid', MISSING],
      ['IsInValidHermitCrabDecorArea', MISSING],
      ['IsEntityGestaltProtected', MISSING],
      ['IsPointCoveredByBlocker', MISSING],
      ['EntityHasSetBonus', MISSING],
      ['CreatingJoustingData', MISSING],
      ['GetEntityLuck', MISSING],
      [
        'GetLuckChance',
        {
          port: 'ported',
          ts: 'the plain chance: the project has no luck stat (LootDropper.GetChance, braincommon.ts)',
        },
      ],
      [
        'GetEntityLuckChance',
        {
          port: 'ported',
          ts: 'the plain chance: the project has no luck stat (LootDropper.GetChance, braincommon.ts)',
        },
      ],
      ['GetEntitiesLuckChance', MISSING],
      ['GetEntityLuckWeightedTable', MISSING],
      [
        'TryLuckRoll',
        {
          port: 'ported',
          ts: 'the plain chance: the project has no luck stat (LootDropper.GetChance, braincommon.ts)',
        },
      ],
      ['MakeItemSocketable_Client', MISSING],
      ['MakeItemSocketable_Server', MISSING],
      ['MakeInstSocketHolder_Client', MISSING],
      ['ShouldItemMimicBeRevealedFor', MISSING],
      ['GetArmorWagpunkRange', MISSING],
      ['DeactivateInventoryItemBeforeLaunch', SAME],
      ['DoDeltaMoistureToEntity', SAME],
      ['GetEntityMoisture', MISSING],
      ['DoDeltaTemperatureToEntity', MISSING],
      ['SetEntityTemperature', SAME],
      ['GetEntityTemperature', SAME],
    ],
  ],
  [
    'physics.lua',
    'packages/prefab/src/physics.ts',
    [
      ['OnPhysicsCollision', MISSING],
      ['TryTeleportToLaunchPos', SAME],
      ['Launch', SAME],
      ['Launch2', SAME],
      ['LaunchAt', SAME],
      ['LaunchToXZ', MISSING],
      ['DestroyEntity', sameIn('packages/prefab/src/destroyEntity.ts')],
      ['LaunchArea', MISSING],
      ['LaunchAndClearArea', MISSING],
    ],
  ],
  [
    'worldtiledefs.lua',
    'packages/prefab/src/worldtiledefs.ts',
    [
      ['GroundImage', MISSING],
      ['GroundAtlas', MISSING],
      ['GetTileInfo', sameIn('packages/prefab/src/groundTiles.ts')],
      ['LookupTileInfo', MISSING],
      ['PlayFootstep', SAME],
    ],
  ],
  [
    'worldsettingsutil.lua',
    'packages/prefab/src/worldsettingsutil.ts',
    [
      ['WorldSettings_ChildSpawner_PreLoad', SAME],
      ['WorldSettings_ChildSpawner_SpawnPeriod', SAME],
      ['WorldSettings_ChildSpawner_RegenPeriod', SAME],
      ['WorldSettings_Timer_PreLoad', MISSING],
      ['WorldSettings_Timer_PreLoad_Fix', MISSING],
      ['WorldSettings_Spawner_PreLoad', MISSING],
      ['WorldSettings_Spawner_SpawnDelay', MISSING],
      ['WorldSettings_Pickable_PreLoad', MISSING],
      ['WorldSettings_Pickable_RegenTime', MISSING],
    ],
  ],
];

/** PUBLIC_FUNCTION_TABLE by function name: `{ lua, module, port, ts? }`. */
export const PUBLIC_FUNCTIONS = new Map(
  PUBLIC_FUNCTION_TABLE.flatMap(([lua, module, functions]) =>
    functions.map(([name, port]) => [name, { lua, module, ...port }]),
  ),
);

/**
 * The prefabs world_fx.ts plays (the keys of its FX_PREFABS), which a draft spawns through the world's fx instead of
 * spawnPrefab. Read from the TS source, so a newly ported effect needs no entry here.
 */
export const WORLD_FX_PREFABS = worldFxPrefabs();

const fxLuaNames = new Map();
/** The prefabs DST's fx.lua table defines, which world_fx.ts ports: `{ name = "small_puff", ... }`. */
function fxLuaPrefabs(root) {
  if (!fxLuaNames.has(root)) {
    const file = join(root, 'fx.lua');
    const source = existsSync(file) ? readFileSync(file, 'utf8') : '';
    fxLuaNames.set(root, new Set([...source.matchAll(/\bname\s*=\s*"([^"]+)"/g)].map(([, name]) => name)));
  }
  return fxLuaNames.get(root);
}

/**
 * Whether WorldFx.spawn plays the prefab `id`: an fx.lua effect, which world_fx.ts ports into its FX_PREFABS (a port adds
 * the ones it lacks), or lightning.lua's, which it also spawns. `root` is the DST scripts directory.
 */
export function isWorldFx(id, root) {
  return WORLD_FX_PREFABS.has(id) || id === 'lightning' || (root !== undefined && fxLuaPrefabs(root).has(id));
}

/** structure_collapse_fx.lua's prefabs, which WorldFx.collapse spawns by size: `collapse_small` → `small`. */
export const COLLAPSE_SIZES = new Map([
  ['collapse_small', 'small'],
  ['collapse_big', 'big'],
]);

/** The keys of world_fx.ts's FX_PREFABS and of the generated FX_LUA_PREFABS it spreads (fx-definitions.mjs). */
function worldFxPrefabs() {
  const names = new Set();
  for (const [path, table] of [
    ['../../packages/prefab/src/world_fx.ts', 'FX_PREFABS'],
    ['../../packages/prefab/src/generated/fxDefinitions.ts', 'FX_LUA_PREFABS'],
  ]) {
    objectKeys(fileURLToPath(new URL(path, import.meta.url)), table).forEach(name => names.add(name));
  }
  if (!names.size) {
    throw new Error('No FX_PREFABS in packages/prefab/src/world_fx.ts');
  }
  return names;
}

/** The property names of the object literal `const table = { ... }` in `file`. */
function objectKeys(file, table) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const names = new Set();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      let value = declaration.initializer;
      while (value && (ts.isSatisfiesExpression(value) || ts.isAsExpression(value))) {
        value = value.expression;
      }
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.name.text === table &&
        value &&
        ts.isObjectLiteralExpression(value)
      ) {
        for (const property of value.properties) {
          if (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
            names.add(property.name.text);
          }
        }
      }
    }
  }
  return names;
}
