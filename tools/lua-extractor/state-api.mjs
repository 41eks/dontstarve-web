import { ENTITY_METHODS, SG_METHODS } from './lua-api-types.mjs';
import { componentMethod } from './ts-components.mjs';

// Receiver + method, never the method name alone. Owners describe observable Lua state,
// not the internal layout of the engine. tsOwner documents the API. Only explicit templates are usable by the state drafter.
const methods = new Map();
const componentNames = new Map();
export function componentName(id) {
  return componentNames.get(id) ?? id;
}

export function receiverAPI(value, method) {
  if (value?.receiver !== 'component') {
    return stateAPI(value?.receiver, method);
  }
  const api = stateAPI(value.owner, method);
  if (api) {
    return api.kind === 'lua-retained' ? api : undefined;
  }
  return portedComponentCall(value.owner, method);
}

/**
 * A method of the ported TS component class with the Lua name, which accepts the Lua call's arguments. It drafts as a
 * statement only: whether it changes state is unknown, so a use inside an expression needs a registered query (below).
 * Arguments with a length unit keep the hole, as the TS method's unit is unknown.
 */
function portedComponentCall(owner, method) {
  const ts = componentMethod(owner, method);
  if (!ts) {
    return undefined;
  }
  const name = ts.className + '.' + method;
  return {
    kind: 'component',
    owner: name,
    access: 'call',
    tsOwner: name + ' (' + ts.path + ')',
    draft: {
      template: method + '($args)',
      minArgs: ts.required,
      maxArgs: ts.accepted,
      private: ts.private,
      unitless: true,
    },
  };
}

function register(receiver, method, kind, owner, access, tsOwner, result, draft, note) {
  if (kind === 'lua-retained') {
    componentNames.set(receiver.toLowerCase(), receiver);
  }
  const key = receiver + ':' + method;
  if (methods.has(key)) {
    throw new Error('Duplicate state API ' + key);
  }
  methods.set(
    key,
    Object.freeze({
      kind,
      owner,
      access,
      tsOwner,
      note,
      result: result && Object.freeze(result),
      draft: draft && Object.freeze(draft),
    }),
  );
}

function retained(receiver, method, field, access, tsOwner, result, draft) {
  register(receiver, method, 'engine-retained', receiver + '.' + field, access, tsOwner, result, draft);
}

// The read expression returns a TS vector for a Lua triple. Its scalar components
// have the unit of that vector. Conversion is needed only at a DST/world boundary.
for (const [field, setter, getter, read, unit] of [
  ['position', 'SetPosition', 'GetWorldPosition', 'getPosition', 'world'],
  ['rotation', 'SetRotation', 'GetRotation', 'rotation', 'degrees'],
  ['scale', 'SetScale', 'GetScale', 'scale', 'ratio'],
]) {
  const property = 'set' + setter.slice(3);
  const result =
    field === 'rotation'
      ? { valueType: 'number', unit }
      : { valueType: field === 'position' ? 'Vector3' : 'ReadonlyVector3', arity: 3, unit };
  retained('Transform', setter, field, 'write', 'PrefabInstance.' + property, undefined, {
    template: property + '($args)',
    target: 'entity',
    arity: field === 'rotation' ? 1 : 3,
    unit,
  });
  retained('Transform', getter, field, 'read', 'PrefabInstance.' + read, result, {
    template: read + (field === 'position' ? '()' : ''),
    target: 'entity',
    arity: 0,
  });
}
register(
  'EntityScript',
  'GetPosition',
  'engine-retained',
  'Transform.position',
  'read',
  'PrefabInstance.getPosition',
  { valueType: 'Vector3', unit: 'world' },
  { template: 'getPosition()', arity: 0 },
);

for (const [method, field, tsOwner] of [
  ['SetBank', 'bank'],
  ['SetBuild', 'build'],
  ['PlayAnimation', 'animation'],
  ['PushAnimation', 'queue'],
  ['SetPercent', 'animation'],
  ['SetFinalOffset', 'finalOffset', 'SpriteState.setDepthOffset / setBehindFoot / attachFx'],
  ['SetFrame', 'frame', 'SpriteState.setFrame'],
  ['SetDeltaTimeMultiplier', 'playbackRate'],
  ['SetMultColour', 'multColour'],
  ['SetAddColour', 'addColour'],
  // The art alone, unlike Transform:SetScale: its own field, so the two never share a setter.
  ['SetScale', 'scale'],
  ['SetLightOverride', 'lightOverride', 'SpriteState.setLightOverride'],
  ['OverrideSymbol', 'symbolOverrides', 'SpriteState.setSymbolOverride'],
  ['ClearOverrideSymbol', 'symbolOverrides', 'SpriteState.setSymbolOverride'],
  ['Hide', 'layers', 'SpriteState.hideLayer'],
  ['Show', 'layers', 'SpriteState.showLayer'],
  ['HideSymbol', 'symbols', 'SpriteState.setSymbolHidden'],
  ['ShowSymbol', 'symbols', 'SpriteState.setSymbolHidden'],
]) {
  // Sprite adapters involving offsets, assets or symbol resolution need additional context.
  const draft =
    method === 'SetFrame'
      ? { template: 'sprite.setFrame($args)', adapter: 'sprite', target: 'entity', arity: 1 }
      : tsOwner
        ? undefined
        : { template: method + '($args)' };
  retained('AnimState', method, field, 'write', tsOwner ?? 'InstanceAnimState.' + method, undefined, draft);
}
for (const [method, field] of [
  ['IsCurrentAnimation', 'animation'],
  ['GetCurrentAnimationFrame', 'frame'],
  ['GetCurrentAnimationLength', 'length'],
  ['GetCurrentAnimationTime', 'time'],
]) {
  const result =
    method === 'IsCurrentAnimation'
      ? { valueType: 'boolean' }
      : { valueType: 'number', unit: field === 'frame' ? 'frames' : 'seconds' };
  retained('AnimState', method, field, 'read', 'InstanceAnimState.' + method, result, {
    template: method + '($args)',
    arity: method === 'IsCurrentAnimation' ? 1 : 0,
  });
}
for (const method of ['SetRadius', 'SetIntensity', 'SetFalloff', 'SetColour', 'Enable']) {
  const field = method === 'Enable' ? 'enabled' : method.slice(3).toLowerCase();
  retained('Light', method, field, 'write', 'PrefabInstance.light.set');
}
retained('Light', 'GetCalculatedRadius', 'calculatedRadius', 'read', undefined, { valueType: 'number', unit: 'dst' });
retained('Light', 'IsEnabled', 'enabled', 'read', undefined, { valueType: 'boolean' });
retained('Follower', 'FollowSymbol', 'attachment', 'write', 'SpriteState.attachFx');

// Rendering context decides the facing, layer and ordering adapters. A known
// state change need not have a direct equivalent on InstanceAnimState.
for (const method of ['SetNoFaced', 'SetTwoFaced', 'SetFourFaced', 'SetSixFaced', 'SetEightFaced']) {
  retained('Transform', method, 'facing', 'write', 'SpriteState.setFacing / setFacingRotation');
}
for (const [method, field, tsOwner] of [
  ['SetLayer', 'layer', 'SpriteState.setLayer'],
  ['SetSortOrder', 'sortOrder', 'SpriteState.setMeshOrder'],
  ['SetOrientation', 'orientation', 'SpriteState.setGround'],
  ['SetBloomEffectHandle', 'bloom'],
  ['ClearBloomEffectHandle', 'bloom'],
  ['ClearSymbolBloom', 'symbolBloom'],
  ['SetSymbolMultColour', 'symbolColour'],
  ['SetRayTestOnBB', 'rayTest'],
  ['OverrideMultColour', 'multColour'],
  ['SetTime', 'time'],
  ['OverrideItemSkinSymbol', 'symbolOverrides', 'InstanceAnimState.OverrideItemSkinSymbol'],
  ['AddOverrideBuild', 'overrideBuilds', 'InstanceAnimState.AddOverrideBuild'],
  ['ClearOverrideBuild', 'overrideBuilds', 'InstanceAnimState.ClearOverrideBuild'],
]) {
  retained('AnimState', method, field, 'write', tsOwner);
}
for (const [method, field, arity] of [
  ['SetSymbolLightOverride', 'symbolLightOverrides', 2],
  ['SetSymbolBloom', 'symbolBloom', 1],
  ['SetOceanBlendParams', 'oceanBlend', 1],
  ['SetFloatParams', 'floatParams', 3],
]) {
  retained('AnimState', method, field, 'write', 'InstanceAnimState.' + method, undefined, {
    template: method + '($args)',
    arity,
  });
}
retained(
  'AnimState',
  'AnimDone',
  'animation',
  'read',
  'InstanceAnimState.AnimDone',
  { valueType: 'boolean' },
  { template: 'AnimDone()', arity: 0 },
);
retained(
  'AnimState',
  'GetCurrentAnimationNumFrames',
  'numFrames',
  'read',
  'SpriteState.numFrames',
  { valueType: 'number', unit: 'frames' },
  { template: 'sprite.numFrames', adapter: 'sprite', target: 'entity', arity: 0 },
);
retained(
  'AnimState',
  'GetSkinBuild',
  'skinBuild',
  'read',
  'ItemEntity.GetSkinBuild',
  { valueType: 'string | undefined' },
  { template: 'GetSkinBuild?.()', target: 'entity', arity: 0 },
);
retained('DynamicShadow', 'SetSize', 'size', 'write');
retained('DynamicShadow', 'Enable', 'enabled', 'write');
for (const name of ['Icon', 'Priority', 'Enabled', 'CanUseCache', 'DrawOverFogOfWar']) {
  const method = 'Set' + name;
  retained(
    'MiniMapEntity',
    method,
    name[0].toLowerCase() + name.slice(1),
    'write',
    'MiniMapState.' + method,
    undefined,
    { template: method + '($args)', arity: 1 },
  );
}

// physicsState.ts keeps shape dimensions in DST units. Positions and motor speeds
// use world units. The collider is notified only after its entity has moved.
for (const [method, field, minArgs, maxArgs = minArgs, unit] of [
  ['SetMass', 'mass', 1],
  ['SetFriction', 'friction', 1],
  ['SetRestitution', 'restitution', 1],
  ['SetDamping', 'damping', 1],
  ['SetCapsule', 'shape', 1, 2, 'dst'],
  ['SetSphere', 'shape', 1, 1, 'dst'],
  ['SetCylinder', 'shape', 2, 2, 'dst'],
  ['SetCollisionGroup', 'group', 1],
  ['SetCollisionMask', 'mask', 0, Infinity],
  ['ClearCollisionMask', 'mask', 0],
  ['CollidesWith', 'mask', 1],
  ['ClearCollidesWith', 'mask', 1],
  ['SetActive', 'active', 1],
  ['SetDontRemoveOnSleep', 'dontRemoveOnSleep', 1],
  ['SetMotorVel', 'motor', 1, 3, 'world'],
  ['Stop', 'motor', 0],
]) {
  retained('Physics', method, field, 'write', 'PhysicsState.' + method, undefined, {
    template: method + '($args)',
    minArgs,
    maxArgs,
    unit,
  });
}
for (const [method, field, valueType, unit] of [
  ['IsActive', 'active', 'boolean'],
  ['GetMass', 'mass', 'number'],
  ['GetRadius', 'shape', 'number | undefined', 'dst'],
  ['GetMotorSpeed', 'motor', 'number', 'world'],
]) {
  retained(
    'Physics',
    method,
    field,
    'read',
    'PhysicsState.' + method,
    { valueType, unit },
    { template: method + '()', arity: 0 },
  );
}
retained('Physics', 'SetVel', 'velocity', 'write');
retained('Physics', 'GetVelocity', 'velocity', 'read');
retained('Physics', 'SetCollides', 'collides', 'write');
retained('Physics', 'SetCollisionCallback', 'callback', 'write', 'PhysicsState.SetCollisionCallback');
register(
  'Physics',
  'Teleport',
  'engine-retained',
  'Transform.position',
  'write',
  'PrefabInstance.setPosition + PhysicsState.Teleport',
  undefined,
  { target: 'entity', template: 'setPosition($args)', arity: 3, unit: 'world', after: 'physics.Teleport()' },
);

// Only constants shared with components/physicsState.ts have a TS spelling.
const collisionGroups = new Set([
  'GROUND',
  'BOAT_LIMITS',
  'LAND_OCEAN_LIMITS',
  'LIMITS',
  'WORLD',
  'ITEMS',
  'OBSTACLES',
  'CHARACTERS',
  'FLYERS',
  'SANITY',
  'SMALLOBSTACLES',
  'GIANTS',
]);
export function collisionGroup(name) {
  return collisionGroups.has(name) ? 'COLLISION.' + name : undefined;
}

// Sound slots are presentation operations, even though they are names on an engine handle.
// The fourth PlaySound argument is client prediction. Never drop an unevaluated argument.
for (const [method, minArgs, maxArgs = minArgs] of [
  ['PlaySound', 1, 3],
  ['PlaySoundWithParams', 1, 3],
  ['KillSound', 1],
  ['KillAllSounds', 0],
  ['PlayingSound', 1],
  ['SetParameter', 3],
  ['SetVolume', 2],
  ['OverrideVolumeMultiplier', 1],
]) {
  const read = method === 'PlayingSound';
  register(
    'SoundEmitter',
    method,
    'presentation',
    'SoundEmitter.' + method,
    read ? 'read' : 'call',
    'SoundEmitter.' + method,
    read ? { valueType: 'boolean' } : undefined,
    { template: method + '($args)', minArgs, maxArgs },
  );
}

// netvars.lua lists the constructors. A bare :set() or :value() is not evidence of replication.
const netvars = new Set([
  'net_bool',
  'net_tinybyte',
  'net_smallbyte',
  'net_byte',
  'net_shortint',
  'net_ushortint',
  'net_int',
  'net_uint',
  'net_float',
  'net_hash',
  'net_string',
  'net_entity',
  'net_bytearray',
  'net_smallbytearray',
  'net_ushortarray',
]);
export function networkReceiver(name) {
  return name === 'net_event' ? 'net_event' : netvars.has(name) ? 'netvar' : undefined;
}
function network(receiver, method, access, note, result, draft) {
  register(receiver, method, 'network', receiver + '.' + method, access, undefined, result, draft, note);
}
const skipNetwork = 'skip replication in single-player';
network('entity', 'AddNetwork', 'call', skipNetwork, { receiver: 'Network' });
for (const method of ['SetPristine', 'FlushLocalDirtyNetVars']) {
  network('entity', method, 'call', skipNetwork);
}
for (const method of ['SetClassifiedTarget', 'AddUserFlag', 'RemoveUserFlag']) {
  network('Network', method, 'call', skipNetwork);
}
for (const method of [
  'IsDedicated',
  'GetIsClient',
  'GetIsMasterSimulation',
  'GetPVPEnabled',
  'GetServerIsClientHosted',
  'IsServerPaused',
  'IsOnlineMode',
]) {
  const dedicated = method === 'IsDedicated';
  network(
    'TheNet',
    method,
    'read',
    dedicated ? 'false in single-player' : 'check local game rules',
    { valueType: 'boolean' },
    dedicated ? { literal: 'false', arity: 0 } : undefined,
  );
}
for (const method of [
  'GetServerGameMode',
  'GetClientTable',
  'GetClientTableForUser',
  'GetUserID',
  'GetSessionIdentifier',
  'GetServerMaxPlayers',
]) {
  network('TheNet', method, 'read', 'check local game rules');
}
network('netvar', 'value', 'read', 'read the local owner');
network('netvar', 'set', 'write', 'write through the local owner and preserve dirty handlers');
network('netvar', 'set_local', 'write', 'local write without dirty notification');
network('net_event', 'push', 'call', 'preserve the local event');
register(
  'entity',
  'SetCanSleep',
  'lifecycle',
  'Entity.sleep',
  'call',
  undefined,
  undefined,
  undefined,
  'check tile activity and alwaysActive',
);

// Use the shared StateGraphInstance names. Only predicates and the time query are safe in expression position.
for (const [method, mapping] of SG_METHODS) {
  const predicate = mapping.returnsBoolean || method === 'IsListeningForEvent' || method === 'InNewState';
  const result = predicate
    ? { valueType: 'boolean' }
    : method === 'GetTimeInState'
      ? { valueType: 'number', unit: 'seconds' }
      : undefined;
  register(
    'sg',
    method,
    'stategraph',
    'StateGraphInstance.' + method,
    result ? 'read' : 'call',
    'StateGraphInstance.' + mapping.name,
    result,
    {
      template: mapping.name + '($args)',
      arity: method === 'GetTimeInState' || method === 'InNewState' ? 0 : undefined,
    },
  );
}
// Lua HandleEvent dispatches immediately, while its PushEvent queues the event for the graph's next HandleEvents. The TS
// pushEvent dispatches at once, which differs from PushEvent's timing.
register(
  'sg',
  'HandleEvent',
  'stategraph',
  'StateGraphInstance.HandleEvent',
  'call',
  undefined,
  undefined,
  undefined,
  'immediate dispatch requires a handler',
);

// entityscript.lua forwards tag operations to self.entity. Other methods can produce
// events, handles or lifecycle changes without being retained engine properties.
for (const [access, names] of [
  ['write', ['AddTag', 'RemoveTag', 'AddOrRemoveTag']],
  ['read', ['HasTag', 'HasTags', 'HasAllTags', 'HasOneOfTags', 'HasAnyTag']],
]) {
  for (const name of names) {
    const ts = 'PrefabInstance.' + ENTITY_METHODS.get(name).name;
    const result = access === 'read' ? { valueType: 'boolean' } : undefined;
    register('EntityScript', name, 'engine-retained', 'Entity.tags', access, ts, result, { adapter: 'entity' });
    register('entity', name, 'engine-retained', 'Entity.tags', access, ts, result, {
      adapter: 'entity',
      target: 'entity',
    });
  }
}
for (const [kind, names] of [
  ['event', ['PushEvent', 'ListenForEvent', 'RemoveEventCallback']],
  ['task', ['DoTaskInTime', 'DoPeriodicTask', 'PushEventInTime', 'CancelAllPendingTasks']],
  ['lifecycle', ['Remove', 'IsValid', 'SetPrefabName']],
]) {
  for (const name of names) {
    const handle = kind === 'task' && name !== 'CancelAllPendingTasks' ? { receiver: 'Task' } : undefined;
    register(
      'EntityScript',
      name,
      kind,
      'EntityScript.' + name,
      'call',
      'PrefabInstance.' + ENTITY_METHODS.get(name).name,
      name === 'IsValid' ? { valueType: 'boolean' } : handle,
      { adapter: 'entity' },
    );
  }
}
register('EntityScript', 'AddChild', 'lifecycle', 'Entity.parent', 'call', 'PrefabInstance.AddChild');
register('entity', 'SetParent', 'engine-retained', 'Entity.parent', 'write', 'PrefabInstance.entityParent');
register(
  'entity',
  'GetParent',
  'engine-retained',
  'Entity.parent',
  'read',
  'PrefabInstance.entityParent',
  { receiver: 'EntityScript' },
  { template: 'entityParent', adapter: 'parent', arity: 0 },
);
register('Task', 'Cancel', 'task', 'Task.Cancel', 'call', 'EntityTask.Cancel', undefined, {
  template: 'Cancel()',
  arity: 0,
});
register('EntityScript', 'AddComponent', 'lifecycle', 'EntityScript.components', 'call', 'addComponent');
register('EntityScript', 'RemoveComponent', 'lifecycle', 'EntityScript.components', 'call', 'removeComponent');

// EntityScript spatial queries operate on existing vectors and world-unit distances in TS.
for (const [method, result, draft] of [
  ['IsAsleep', { valueType: 'boolean' }, { template: 'IsAsleep()', arity: 0 }],
  ['IsInLimbo', { valueType: 'boolean' }, { template: 'inlimbo', arity: 0 }],
  ['IsNear', { valueType: 'boolean' }, { template: 'IsNear($args)', arity: 2, worldArg: 1 }],
  [
    'GetDistanceSqToInst',
    { valueType: 'number', unit: 'world²' },
    { template: 'GetDistanceSqToInst($args)', arity: 1 },
  ],
  [
    'GetDistanceSqToPoint',
    { valueType: 'number', unit: 'world²' },
    { template: 'GetDistanceSqToPoint($args)', arity: 1, vectorArg: 0 },
  ],
  [
    'GetPhysicsRadius',
    { valueType: 'number', unit: 'world' },
    { template: 'getPhysicsRadius($args)', maxArgs: 1, worldArg: 0 },
  ],
  ['GetCurrentPlatform', { valueType: 'PlatformEntity | undefined' }, { template: 'GetCurrentPlatform()', arity: 0 }],
]) {
  register(
    'EntityScript',
    method,
    'query',
    'EntityScript.' + method,
    'read',
    'PrefabInstance.' + draft.template.split('(')[0],
    result,
    draft,
  );
}
for (const [method, tsOwner, template] of [
  ['GetSkinName', 'PrefabInstance.skinId', 'skinId'],
  ['GetSkinBuild', 'ItemEntity.GetSkinBuild', 'GetSkinBuild?.()'],
]) {
  register(
    'EntityScript',
    method,
    'presentation',
    'EntityScript.' + method,
    'read',
    tsOwner,
    { valueType: 'string | undefined' },
    { template, arity: 0 },
  );
}
for (const [method, tsOwner, note] of [
  ['SetStateGraph', 'PrefabInstance.SetStateGraph', 'supply a graph factory'],
  ['SetBrain', 'PrefabInstance.SetBrain', 'supply a brain factory'],
  ['StartUpdatingComponent', 'ComponentUpdates.register', 'retain the unregister function'],
  ['StopUpdatingComponent', 'ComponentUpdates.register', 'call the saved unregister function'],
  ['WatchWorldState', 'world.getWatchWorldContent', 'bind the world signal and register cleanup'],
  ['StopWatchingWorldState', 'world.getWatchWorldContent', 'stop the matching subscription'],
]) {
  register('EntityScript', method, 'lifecycle', 'EntityScript.' + method, 'call', tsOwner, undefined, undefined, note);
}
for (const method of ['ClearStateGraph', 'RemoveFromScene', 'ReturnToScene', 'StopBrain', 'RestartBrain']) {
  const maxArgs = method.endsWith('Brain') ? 1 : 0;
  register(
    'EntityScript',
    method,
    'lifecycle',
    'EntityScript.' + method,
    'call',
    'PrefabInstance.' + method,
    undefined,
    { template: method + '($args)', maxArgs },
  );
}

for (const method of ['PerformBufferedAction', 'ClearBufferedAction', 'Show', 'Hide']) {
  register(
    'EntityScript',
    method,
    /^(?:Show|Hide)$/.test(method) ? 'presentation' : 'lifecycle',
    'EntityScript.' + method,
    'call',
    'PrefabInstance.' + method,
    undefined,
    { template: method + '()', arity: 0 },
  );
}

// Explicitly verified, side-effect-free component queries can appear inside expressions. A test checks each against
// the ported TS method's parameters and return type.
export const COMPONENT_QUERIES = Object.freeze([
  ['Propagator', 'GetHeatResistance', 'number'],
  ['Propagator', 'CanSpreadHeat', 'boolean'],
  ['Propagator', 'AcceptsHeat', 'boolean'],
  ['Burnable', 'IsBurning', 'boolean'],
  ['Burnable', 'IsSmoldering', 'boolean'],
  ['Burnable', 'IsControlledBurn', 'boolean'],
  ['Container', 'IsEmpty', 'boolean'],
  ['Container', 'IsFull', 'boolean'],
  ['Container', 'IsOpen', 'boolean'],
  ['Stewer', 'IsCooking', 'boolean'],
  ['Stewer', 'IsDone', 'boolean'],
]);
for (const [component, method, valueType] of COMPONENT_QUERIES) {
  register(
    component,
    method,
    'lua-retained',
    component + '.' + method,
    'read',
    component + '.' + method,
    { valueType },
    { template: method + '()', arity: 0 },
  );
}

export function stateAPI(receiver, method) {
  return methods.get(receiver + ':' + method);
}

/** Iterate the same entries used by the analyzer without exposing a mutable registry. */
export function stateAPIs() {
  return methods.entries();
}

const ENGINE_FIELDS = new Set([
  'Transform',
  'AnimState',
  'Light',
  'Follower',
  'SoundEmitter',
  'MiniMapEntity',
  'DynamicShadow',
  'Physics',
  'entity',
]);
export function isEngineField(name) {
  return ENGINE_FIELDS.has(name);
}
for (const name of ENGINE_FIELDS) {
  if (name === 'SoundEmitter') {
    register(
      'entity',
      'AddSoundEmitter',
      'lifecycle',
      name,
      'call',
      'PrefabInstance.AddSoundEmitter',
      { receiver: name },
      { target: 'entity', template: 'AddSoundEmitter()', arity: 0 },
    );
  } else if (name !== 'entity') {
    register('entity', 'Add' + name, 'lifecycle', name, 'call', undefined, { receiver: name });
  }
}

// Component ports opt in field by field. Omit write for readonly/configuration
// values. The owner includes the class so unrelated fields never share a setter.
const fields = new Map();
function field(owner, valueType, unit, read, write, privateWrite = false, privateRead = false) {
  const [name] = owner.split('.');
  componentNames.set(name.toLowerCase(), name);
  fields.set(owner, Object.freeze({ valueType, unit, read, write, privateWrite, privateRead }));
}
function plain(owner, valueType, unit) {
  const name = owner.split('.')[1];
  field(owner, valueType, unit, name, name + ' = $value');
}
for (const name of ['heatoutput', 'decayrate', 'pvp_damagemod']) {
  plain('Propagator.' + name, 'number');
}
for (const name of ['acceptsheat', 'damages']) {
  plain('Propagator.' + name, 'boolean');
}
for (const name of ['heat_this_update', 'max_heat_this_update']) {
  field('Propagator.' + name, 'number', undefined, name, name + ' = $value', true, true);
}
field('Propagator.flashpoint', 'number', undefined, 'flashpoint');
field('Propagator.propagaterange', 'number', 'dst', 'propagaterange');
plain('Propagator.damagerange', 'number', 'dst');
field('Propagator.currentheat', 'number', undefined, 'currentheat.value', 'currentheat.set($value)');
field('Propagator.spreading', 'boolean', undefined, 'spreading.value', 'spreading.set($value)');
field('Burnable.burning', 'boolean', undefined, 'burning.value', 'SetBurning($value)', true);
field('Burnable.smoldering', 'boolean', undefined, 'smoldering.value', 'SetSmoldering($value)', true);
for (const name of [
  'canlight',
  'ignorefuel',
  'stokeablefire',
  'extinguishimmediately',
  'lightningimmune',
  'fastextinguish',
  'nocharring',
]) {
  plain('Burnable.' + name, 'boolean');
}
plain('Burnable.flammability', 'number');
plain('Burnable.burntime', 'number | undefined', 'seconds');
plain('Burnable.smoldertimeremaining', 'number | undefined', 'seconds');

// inst.prefab is PrefabInstance.prefab, set once by the factory.
field('EntityScript.prefab', 'string', undefined, 'prefab');
plain('Stewer.product', 'string | undefined');

export function stateField(owner) {
  return fields.get(owner);
}

// Lua modules a scaffold reaches through `local name = require("name")`, with the TS export each function maps to.
// A function's `record` names the table it returns, or nil when `optional`; only the record's listed fields draft,
// with their TS value types. Register each function once, with the module that exports it.
const records = new Map();
const modules = new Map();
function record(name, fieldTypes) {
  records.set(name, Object.freeze(fieldTypes));
}
function moduleFunction(module, name, path, result) {
  if (!modules.has(module)) {
    modules.set(module, new Map());
  }
  modules.get(module).set(name, Object.freeze({ tsName: name, path, ...result }));
}
record('PreparedFoodRecipe', {
  cooktime: 'number',
  stacksize: 'number | undefined',
  perishtime: 'number | undefined',
  foodtype: 'string | undefined',
  overridebuild: 'string | undefined',
  overridesymbolname: 'string | undefined',
  potlevel: 'string | undefined',
});
moduleFunction('cooking', 'GetRecipe', 'packages/componets/src/cooking.ts', {
  record: 'PreparedFoodRecipe',
  optional: true,
});

/** The module `require(name)` loads, when a function of it is registered. */
export function luaModule(name) {
  return modules.has(name) ? name : undefined;
}
/** A registered function of a required module: its TS export (`tsName` in `path`) and returned record. */
export function luaModuleFunction(module, name) {
  return modules.get(module)?.get(name);
}
/** The TS value type of a registered record field, such as `number | undefined` for an optional one. */
export function recordField(record, field) {
  return records.get(record)?.[field];
}

// The port already owns this derived value. Match the complete guarded expression,
// including the unshadowed globals, before replacing it with a memo read.
export function derivedRead(node, owner) {
  if (owner !== 'Propagator.propagaterange' || node.operator !== 'or' || node.left.operator !== 'and') {
    return undefined;
  }
  const { left: guard, right: product } = node.left;
  if (
    guard.identifier?.name === 'isspring' &&
    guard.base.identifier?.name === 'state' &&
    guard.base.base.name === 'TheWorld' &&
    !guard.base.base.isLocal &&
    product.operator === '*' &&
    product.right.identifier?.name === 'SPRING_FIRE_RANGE_MOD' &&
    product.right.base.name === 'TUNING' &&
    !product.right.base.isLocal &&
    product.left.base?.name === 'self' &&
    product.left.identifier?.name === 'propagaterange' &&
    node.right.base?.name === 'self' &&
    node.right.identifier?.name === 'propagaterange'
  ) {
    return 'propagationRange.value';
  }
}
