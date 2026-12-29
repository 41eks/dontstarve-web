/**
 * Statements that call an entity or its engine parts, `inst:AddTag("x")` and `inst.AnimState:SetBank("x")`, as code with
 * the method that state-api.mjs maps them to. An argument that is not known is a hole of the parameter's TS type.
 */
import { readFileSync } from 'node:fs';

import { eventPort } from './event-ports.mjs';
import { eventNeedsData, isTypedEvent } from './event-types.mjs';
import { ENTITY_METHODS } from './lua-api-types.mjs';
import { stringValue } from './lua-eval.mjs';
import { isRandomFrame } from './scaffold-js-api.mjs';
import { isInstance } from './scaffold-types.mjs';
import { stateAPI } from './state-api.mjs';
import { ownerMember } from './ts-components.mjs';

/** The Lua field of an engine part → its TS path. The sound emitter and the stategraph are optional. */
const PARTS = new Map([
  ['AnimState', '.AnimState'],
  ['SoundEmitter', '.SoundEmitter!'],
  ['MiniMapEntity', '.minimap'],
  ['Physics', '.physics'],
  ['Transform', ''],
]);
/** Lengths keep the hole of the whole statement: the port converts them. Those of a collider stay in DST units. */
const UNITS = new Set([undefined, 'degrees', 'ratio']);
const hasKnownUnit = (part, { unit }) => UNITS.has(unit) || (part === 'Physics' && unit === 'dst');
/** The `inst.entity:Add<Part>()` calls that PrefabInstance has under the same name, called without arguments. */
const ENTITY_PARTS = new Set(['AddTransform', 'AddAnimState', 'AddSoundEmitter']);
/** Entity methods without a callback or event data, whose TS types depend on the event. */
const OWN_METHODS = new Set([
  'AddTag',
  'RemoveTag',
  'AddOrRemoveTag',
  'Remove',
  'CancelAllPendingTasks',
  'SetPrefabName',
  ...ENTITY_PARTS,
  'PerformBufferedAction',
  'ClearBufferedAction',
  'Show',
  'Hide',
]);
/** The TS types of arguments a hole can name without an import, and the one that has one. */
const SIMPLE = /^(?:(?:string|number|boolean|null|undefined)(?: \| |$))+$/;

let sounds;
/** Whether packages/prefab/src/sound.ts has the event. */
export function isPortedSound(path) {
  if (!sounds) {
    const text = readFileSync(new URL('../../packages/prefab/src/sound.ts', import.meta.url), 'utf8');
    sounds = new Set([...text.matchAll(/^ {2}'([^']+)': \{/gm)].map(([, name]) => name));
  }
  return sounds.has(path);
}

/**
 * An argument as code for a parameter of type `type`, undefined for any type: a literal or a name whose type fits, or
 * undefined when only a hole can say it.
 */
export function knownArgument(node, type, { bindingOf, read, constantOf }) {
  const types = type?.split(' | ');
  const takes = name => !types || types.includes('unknown') || types.includes(name);
  const number = node.type === 'UnaryExpression' && node.operator === '-' ? node.argument : node;
  if (node.type === 'StringLiteral') {
    const value = stringValue(node);
    return value !== undefined &&
      (takes('string') || takes(`'${value}'`) || (takes('SoundEventPath') && isPortedSound(value)))
      ? JSON.stringify(value)
      : undefined;
  }
  if (number.type === 'NumericLiteral') {
    return takes('number') ? `${number === node ? '' : '-'}${number.value}` : undefined;
  }
  if (node.type === 'BooleanLiteral') {
    return takes('boolean') ? String(node.value) : undefined;
  }
  if (node.type === 'NilLiteral') {
    return takes('undefined') ? 'undefined' : undefined;
  }
  const constant = constantOf?.(node);
  if (constant) {
    const isString = constant.name.startsWith('"');
    const value = isString ? JSON.parse(constant.name) : undefined;
    const isTaken =
      (constant.kind && takes(constant.kind)) ||
      (isString && (takes(`'${value}'`) || (takes('SoundEventPath') && isPortedSound(value))));
    return isTaken ? constant.name : undefined;
  }
  const binding = bindingOf(node);
  const declared =
    binding?.type ?? (['string', 'number', 'boolean'].includes(binding?.kind) ? binding.kind : undefined);
  const fits =
    binding &&
    (takes(undefined) ||
      (type === 'PrefabInstance' && isInstance(binding)) ||
      declared?.split(' | ').every(name => takes(name) || name === 'undefined'));
  // `read` marks an optional value that nothing proved to be there with `!`.
  return fits && (takes('undefined') || !read(binding).endsWith('!')) ? binding.name : undefined;
}

/** `(name: string, loop?: boolean): void` as `[{ type, optional }]`, or undefined for a signature with nested ones. */
function parametersOf(signature) {
  const [, list] = /^\(([^()<>{}[\]]*)\)(?:: |$)/.exec(signature ?? '') ?? [];
  return list === undefined
    ? undefined
    : list
        .split(', ')
        .filter(Boolean)
        .reduce((found, text) => {
          const [, name, optional, declared] = /^([\w.]+)(\??): (.+)$/.exec(text);
          // `y = x` defaults to the parameter before it, and has its type.
          const type = optional && declared === 'unknown' ? found.at(-1)?.type.replace(/ \| undefined$/, '') : declared;
          const parameter = { type: optional ? `${type} | undefined` : type, optional: !!optional };
          return [...found, name.startsWith('...') ? undefined : parameter];
        }, []);
}

/** `{ path, method, parameters, entity }` of the TS call for a Lua one, or undefined when no such method is mapped. */
function mapped(node) {
  const name = node.base.identifier.name;
  const receiver = node.base.base;
  const part = receiver.type === 'MemberExpression' && receiver.indexer === '.' ? receiver.identifier.name : undefined;
  if (part === 'sg' && name === 'GoToState' && node.arguments.length === 1) {
    return { entity: receiver.base, part, path: '.sg!', method: 'goToState', parameters: [{ type: 'string' }] };
  }
  if (PARTS.has(part)) {
    const { draft, tsOwner } = stateAPI(part, name) ?? {};
    const [, sprite, method] = /^(sprite\.)?(\w+)\(\$args\)$/.exec(draft?.template) ?? [];
    if (!method || draft.private || !hasKnownUnit(part, draft)) {
      return undefined;
    }
    const { arity, minArgs = arity ?? 0, maxArgs = arity ?? Infinity } = draft;
    const count = node.arguments.length;
    const parameters = count >= minArgs && count <= maxArgs ? parametersOf(ownerMember(tsOwner)?.signature) : undefined;
    const inDst = draft.unit === 'dst';
    return (
      parameters && {
        entity: receiver.base,
        part,
        path: sprite ? '.sprite' : PARTS.get(part),
        method,
        parameters,
        inDst,
      }
    );
  }
  if (!OWN_METHODS.has(name)) {
    return undefined;
  }
  const entity = part === 'entity' ? receiver.base : receiver;
  const method = ENTITY_METHODS.get(name)?.name ?? name;
  const parameters = ENTITY_PARTS.has(name)
    ? part === 'entity' && []
    : parametersOf(ownerMember(`PrefabInstance.${method}`)?.signature);
  return parameters ? { entity, path: '', method, parameters } : undefined;
}

/**
 * `{ code, open }` of a call statement on a known entity. `bindingOf`, `read` and `hole` are those of
 * scaffoldFunctionBody. Undefined for a call that keeps the hole of the whole statement.
 */
export function entityCall(node, context) {
  const { bindingOf, read, hole } = context;
  if (node.type !== 'CallExpression' || node.base.type !== 'MemberExpression' || node.base.indexer !== ':') {
    return undefined;
  }
  const call = mapped(node);
  const entity = call && bindingOf(call.entity);
  const { arguments: args } = node;
  // Another entity's AnimState is written through a slot of its sprite (packages/prefab/docs/display-declarations.md).
  if (!isInstance(entity) || (call.part === 'AnimState' && entity.guest)) {
    return undefined;
  }
  // The class of a ported prefab may type its sg by the names of its states.
  if (call.part === 'sg' && entity.members?.some(({ from }) => from)) {
    return undefined;
  }
  if (isRandomFrame(node)) {
    return { code: `${read(entity)}.sprite.setFrameAt(Math.random());`, open: false };
  }
  const { parameters } = call;
  if (args.length > parameters.length || parameters.includes(undefined)) {
    return undefined;
  }
  const line = node.loc.start.line;
  const required = parameters.filter(({ optional }) => !optional).length;
  if (args.length < required || parameters.some(({ type }) => !SIMPLE.test(type) && type !== 'SoundEventPath')) {
    return undefined;
  }
  let open = false;
  const written = args.map((arg, index) => {
    const { type } = parameters[index];
    // The scaffold does not know the unit of a named length.
    if (call.inDst && arg.type !== 'NumericLiteral') {
      open = true;
      return hole(arg.loc.start.line, 'number');
    }
    const known = knownArgument(arg, type, context);
    if (known !== undefined) {
      return known;
    }
    const wanted = type.replace(/ \| undefined$/, '');
    const value = wanted === 'number' ? hole.number(arg) : undefined;
    const isWritten = value && (value.named || value.literal);
    open ||= !isWritten || !!value.open;
    return isWritten ? value.code : hole(arg.loc.start.line, wanted);
  });
  // Whether the engine loops a clip pushed without `loop` is not known (lua-api-map.md): the port says it.
  if (call.method === 'PushAnimation' && args.length === 1) {
    written.push(hole(line, 'boolean'));
    open = true;
  }
  return { code: `${read(entity)}${call.path}.${call.method}(${written.join(', ')});`, open };
}

/**
 * `inst:PushEvent("ms_closepopups")` on a known entity as code. The type of its data follows the event's name, so only an
 * event that EntityEventData does not have takes a known value. Undefined for a name that is no literal, and for an
 * event that the port reports in another way (event-ports.mjs).
 */
export function pushCall(node, context) {
  const { bindingOf, read, hole } = context;
  if (node.type !== 'CallExpression' || node.base.indexer !== ':' || node.base.identifier.name !== 'PushEvent') {
    return undefined;
  }
  const entity = bindingOf(node.base.base);
  const [name, data, ...others] = node.arguments;
  const event = name && stringValue(name);
  if (!isInstance(entity) || event === undefined || others.length || eventPort(event)) {
    return undefined;
  }
  const isAbsent = !data || data.type === 'NilLiteral';
  const call = `${read(entity)}.PushEvent(${JSON.stringify(event)}`;
  if (isAbsent && !eventNeedsData(event)) {
    return { code: `${call});`, open: false };
  }
  const known = isAbsent || isTypedEvent(event) ? undefined : knownArgument(data, undefined, context);
  const type = isTypedEvent(event) ? `EventData<${JSON.stringify(event)}>` : 'unknown';
  return { code: `${call}, ${known ?? hole(node.loc.start.line, type)});`, open: known === undefined };
}

/** `inst.persists = false` on a known entity as code, or undefined for any other statement. */
export function persistsAssignment({ type, variables = [], init = [] }, context) {
  const [target] = variables;
  if (
    type !== 'AssignmentStatement' ||
    variables.length !== 1 ||
    init.length !== 1 ||
    target.type !== 'MemberExpression' ||
    target.indexer !== '.' ||
    target.identifier.name !== 'persists'
  ) {
    return undefined;
  }
  const entity = context.bindingOf(target.base);
  const value = isInstance(entity) ? knownArgument(init[0], 'boolean', context) : undefined;
  return value && { code: `${context.read(entity)}.persists = ${value};` };
}
