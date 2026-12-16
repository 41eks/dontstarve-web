/**
 * Statements that call a Lua public function which its TS module exports under the same name, `MakeInventoryPhysics(inst)`,
 * as code. `same` in PUBLIC_FUNCTIONS names those functions, and their TS signatures say what each argument takes.
 */
import { PUBLIC_FUNCTIONS } from './lua-api-types.mjs';
import { knownArgument } from './entity-calls.mjs';
import { isInstance, isItem } from './scaffold-types.mjs';
import { componentModule, exportedParameters } from './ts-components.mjs';
import { dstArguments } from './unit-hints.mjs';

/** The parameter types that any PrefabInstance has. */
const ENTITY_TYPES = new Set([
  'PrefabInstance',
  'PhysicsEntity',
  'TaggedPhysicsEntity',
  'FreezableCharacter',
  'PrefabInstance & FloaterInst',
  '{ addTag(tag: string): void }',
  'Launcher',
  'LaunchTarget',
  'FootstepInst',
]);
/** Those that only an ItemEntity has: a launched one needs the item's inventoryphysics. */
const ITEM_TYPES = new Set(['ItemEntity', 'LaunchHauntEntity', 'LaunchedInst']);
const SIMPLE = /^(?:string|number|boolean)$/;
/** The helpers that only declare a collider, a tag or a look, so they need no world. */
const WORLDLESS = /Physics(?:Colliders)?$|Pristine$/;

/** The module of a public function that can be called with an entity alone, `PlayFootstep(inst)`, or undefined. */
export function entityFunction(node, file) {
  const fn = node.type === 'Identifier' && !node.isLocal ? PUBLIC_FUNCTIONS.get(node.name) : undefined;
  const [first, ...others] = (fn?.port === 'same' && exportedParameters(fn.module, node.name)) || [];
  return first?.types.some(type => ENTITY_TYPES.has(type)) && others.every(({ optional }) => optional)
    ? componentModule(fn.module, file)
    : undefined;
}

/** `{ 1.1, 0.9, 1.1 }` for a parameter that takes `readonly [number, number, number]`. */
function tuple(node, types) {
  const type = types.find(name => /^readonly \[number(?:, number)*\]$/.test(name));
  if (
    node.type !== 'TableConstructorExpression' ||
    !type ||
    node.fields.length !== type.split(',').length ||
    node.fields.some(field => field.type !== 'TableValue' || field.value.type !== 'NumericLiteral')
  ) {
    return undefined;
  }
  return `[${node.fields.map(field => field.value.value).join(', ')}]`;
}

/**
 * `{ code, open, name, module, needsWorld }` of a call statement of a public function on known entities, with a typed
 * hole for each other argument that is not known, or undefined for a call that keeps the hole of the whole statement.
 * `needsWorld` says that the function reads the world of an entity that has none yet. `context` is that of entityCall,
 * `file` the Lua file and `taken` the names its scaffold declares.
 */
export function publicCall(node, context, file, taken) {
  const { bindingOf, read, hole } = context;
  const name = node.type === 'CallExpression' && node.base.type === 'Identifier' ? node.base.name : undefined;
  const fn = node.base?.isLocal || taken.has(name) ? undefined : PUBLIC_FUNCTIONS.get(name);
  const parameters = fn?.port === 'same' ? exportedParameters(fn.module, name) : undefined;
  const args = node.arguments;
  if (
    !parameters ||
    args.length > parameters.length ||
    parameters.some(({ optional }, index) => !optional && index >= args.length)
  ) {
    return undefined;
  }
  const entities = parameters.map(({ types }) => types.find(type => ENTITY_TYPES.has(type) || ITEM_TYPES.has(type)));
  const isKnown = args.every((arg, index) => {
    const type = entities[index];
    if (!type || (arg.type === 'NilLiteral' && parameters[index].types.includes('undefined'))) {
      return true;
    }
    const entity = bindingOf(arg);
    return isInstance(entity) && (!ITEM_TYPES.has(type) || isItem(entity));
  });
  // A helper whose entity has to have a certain component, or that works on no entity, is for the port.
  if (!isKnown || !entities[0]) {
    return undefined;
  }
  const inDst = dstArguments(name);
  let open = false;
  const written = args.map((arg, index) => {
    const { types } = parameters[index];
    if (entities[index] && arg.type !== 'NilLiteral') {
      const entity = bindingOf(arg);
      return types.includes('undefined') ? entity.name : read(entity);
    }
    // The scaffold does not know the unit of a named length.
    const known =
      !inDst.includes(index) || /Literal$/.test(arg.type)
        ? (knownArgument(arg, types.join(' | '), context) ?? tuple(arg, types))
        : undefined;
    if (known !== undefined) {
      return known;
    }
    const [wanted, ...others] = types.filter(type => type !== 'undefined');
    const isSimple = !others.length && SIMPLE.test(wanted);
    const value = isSimple && wanted === 'number' && !inDst.includes(index) ? hole.number(arg) : undefined;
    const isWritten = value && (value.named || value.literal);
    open ||= !isWritten || !!value.open;
    return isWritten
      ? value.code
      : hole(arg.loc.start.line, isSimple ? wanted : `Parameters<typeof ${name}>[${index}]`);
  });
  return {
    code: `${name}(${written.join(', ')});`,
    open,
    name,
    module: componentModule(fn.module, file),
    needsWorld: !WORLDLESS.test(name) && args.some(arg => bindingOf(arg)?.unbound),
  };
}
