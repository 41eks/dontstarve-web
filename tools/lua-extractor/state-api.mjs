import { ENTITY_METHODS } from './lua-api-types.mjs';

// Receiver + method, never the method name alone. Owners describe observable Lua state,
// not the internal layout of the engine. tsOwner names the project API, not a call template.
const methods = new Map();
function register(receiver, method, kind, owner, access, tsOwner, result) {
  const key = receiver + ':' + method;
  if (methods.has(key)) {
    throw new Error('Duplicate state API ' + key);
  }
  methods.set(key, Object.freeze({ kind, owner, access, tsOwner, result: result && Object.freeze(result) }));
}

function retained(receiver, method, field, access, tsOwner, result) {
  register(receiver, method, 'engine-retained', receiver + '.' + field, access, tsOwner, result);
}

for (const [field, setter, getter, read] of [
  ['position', 'SetPosition', 'GetWorldPosition', 'getPosition'],
  ['rotation', 'SetRotation', 'GetRotation', 'rotation'],
  ['scale', 'SetScale', 'GetScale', 'scale'],
]) {
  retained('Transform', setter, field, 'write', 'PrefabInstance.set' + setter.slice(3));
  retained(
    'Transform',
    getter,
    field,
    'read',
    'PrefabInstance.' + read,
    field === 'rotation' ? undefined : { arity: 3 },
  );
}
register('EntityScript', 'GetPosition', 'engine-retained', 'Transform.position', 'read', 'PrefabInstance.getPosition');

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
  ['SetLightOverride', 'lightOverride', 'SpriteState.setLightOverride'],
  ['OverrideSymbol', 'symbolOverrides', 'SpriteState.setSymbolOverride'],
  ['ClearOverrideSymbol', 'symbolOverrides', 'SpriteState.setSymbolOverride'],
  ['Hide', 'layers', 'SpriteState.hideLayer'],
  ['Show', 'layers', 'SpriteState.showLayer'],
  ['HideSymbol', 'symbols', 'SpriteState.setSymbolHidden'],
  ['ShowSymbol', 'symbols', 'SpriteState.setSymbolHidden'],
]) {
  retained('AnimState', method, field, 'write', tsOwner ?? 'InstanceAnimState.' + method);
}
for (const [method, field] of [
  ['IsCurrentAnimation', 'animation'],
  ['GetCurrentAnimationFrame', 'frame'],
  ['GetCurrentAnimationLength', 'length'],
  ['GetCurrentAnimationTime', 'time'],
]) {
  retained('AnimState', method, field, 'read', 'InstanceAnimState.' + method);
}
for (const method of ['SetRadius', 'SetIntensity', 'SetFalloff', 'SetColour', 'Enable']) {
  const field = method === 'Enable' ? 'enabled' : method.slice(3).toLowerCase();
  retained('Light', method, field, 'write', 'PrefabInstance.light.set');
}
retained('Light', 'GetCalculatedRadius', 'calculatedRadius', 'read');
retained('Light', 'IsEnabled', 'enabled', 'read');
retained('Follower', 'FollowSymbol', 'attachment', 'write', 'SpriteState.attachFx');

// entityscript.lua forwards tag operations to self.entity. Other methods can produce
// events, handles or lifecycle changes without being retained engine properties.
for (const [access, names] of [
  ['write', ['AddTag', 'RemoveTag', 'AddOrRemoveTag']],
  ['read', ['HasTag', 'HasTags', 'HasAllTags', 'HasOneOfTags', 'HasAnyTag']],
]) {
  for (const name of names) {
    const ts = 'PrefabInstance.' + ENTITY_METHODS.get(name).name;
    register('EntityScript', name, 'engine-retained', 'Entity.tags', access, ts);
    register('entity', name, 'engine-retained', 'Entity.tags', access, ts);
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
      handle,
    );
  }
}
register('EntityScript', 'AddChild', 'lifecycle', 'Entity.parent', 'call', 'PrefabInstance.AddChild');
register('entity', 'SetParent', 'engine-retained', 'Entity.parent', 'write', 'PrefabInstance.entityParent');
register('Task', 'Cancel', 'task', 'Task.Cancel', 'call');
register('EntityScript', 'AddComponent', 'lifecycle', 'EntityScript.components', 'call', 'addComponent');
register('EntityScript', 'RemoveComponent', 'lifecycle', 'EntityScript.components', 'call', 'removeComponent');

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
