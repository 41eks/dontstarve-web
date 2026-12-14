import { ENTITY_METHODS } from './lua-api-types.mjs';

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
  return api?.kind === 'lua-retained' ? api : undefined;
}

function register(receiver, method, kind, owner, access, tsOwner, result, draft) {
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
  const draft = tsOwner ? undefined : { template: method + '($args)' };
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
  ['lifecycle', ['Remove', 'IsValid']],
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
register('Task', 'Cancel', 'task', 'Task.Cancel', 'call');
register('EntityScript', 'AddComponent', 'lifecycle', 'EntityScript.components', 'call', 'addComponent');
register('EntityScript', 'RemoveComponent', 'lifecycle', 'EntityScript.components', 'call', 'removeComponent');

// Explicitly verified, side-effect-free component queries can appear inside expressions.
for (const [component, method, valueType] of [
  ['Propagator', 'GetHeatResistance', 'number'],
  ['Propagator', 'CanSpreadHeat', 'boolean'],
  ['Propagator', 'AcceptsHeat', 'boolean'],
  ['Burnable', 'IsBurning', 'boolean'],
  ['Burnable', 'IsSmoldering', 'boolean'],
  ['Burnable', 'IsControlledBurn', 'boolean'],
]) {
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

const ENGINE_FIELDS = new Set(['Transform', 'AnimState', 'Light', 'Follower', 'entity']);
export function isEngineField(name) {
  return ENGINE_FIELDS.has(name);
}
for (const name of ENGINE_FIELDS) {
  if (name !== 'entity') {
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

export function stateField(owner) {
  return fields.get(owner);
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
