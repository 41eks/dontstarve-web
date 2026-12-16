/**
 * Statements that call a method of a component of a known entity, `inst.components.health:SetMaxHealth(100)`, or assign
 * one of its fields, `inst.components.edible.hungervalue = 10`, as code. The component's TS class has to declare the
 * member; an argument or value that is not known is a hole of its declared type.
 */
import { knownArgument } from './entity-calls.mjs';
import { stringValue } from './lua-eval.mjs';
import { componentAccess, isInstance, isItem } from './scaffold-types.mjs';
import { componentClass, componentMember, entityComponents } from './ts-components.mjs';

/** The types of the components' parameters that any PrefabInstance has: each names what the component needs of it. */
const ENTITY_TYPES = new Set([
  'PrefabInstance',
  'BurnableInst',
  'Child',
  'ChildSpawnerTarget',
  'CombatActor',
  'CombatInst',
  'CombatWeapon',
  'ContainerOpener',
  'Deployer',
  'Doer',
  'E',
  'EaterFood',
  'EquipmentOwner',
  'EquippableOwner',
  'FireDamageDoer',
  'Giver',
  'Haunter',
  'HealthAfflicter',
  'HerdMemberEntity',
  'IgniteSource',
  'InventoryActor',
  'LocoMotorTarget',
  'Master',
  'Member',
  'Owner',
  'PlacerLinked',
  'ProjectileTarget',
  'PrototyperDoer',
  'SpellTarget',
  'TeleporterInst',
  'TeleporterTraveller',
  'TradeActor',
  'User',
  'Worker',
  'object',
]);
/** Those that only an ItemEntity has. */
const ITEM_TYPES = new Set([
  'ItemEntity',
  'FuelItem',
  'RepairItem',
  'LootEntity',
  'ForgeRepairTarget',
  'ProjectileOwner',
]);
/** Members and parameters that hold a length or a speed, whose unit the port checks. */
const LENGTH = /range|radius|dist|speed|offset|height|spacing|(?:^|_)rad(?:$|_)/i;
/** Speeds that multiply another one. */
const FACTOR = /mult|factor|scale|modifier/i;
/** The classes whose callbacks get an entity with members that only an ItemEntity has. */
const ITEM_CLASSES = new Set(['Equippable']);
/** The types of callback parameters that declare members a PrefabInstance lacks. */
const UNLIKE_ENTITY = new Set(['SleepingBagSleeper', 'UseableItemInst']);
const SIMPLE = /^(?:string|number|boolean)$/;

/**
 * `{ code, type, className }` of `x.components.name`: `inst.components.name`, with `!` when the entity may lack it, and
 * the TS type of it. Undefined unless every type `x` may have declares the component as its class.
 */
function componentOf(node, { bindingOf, read, isMissing }) {
  const access = componentAccess(node);
  const entity = access && bindingOf(access.holder);
  const found = access && componentClass(access.component);
  if (!found || !isInstance(entity)) {
    return undefined;
  }
  const { component } = access;
  const base = isItem(entity) ? 'ItemEntity' : 'PrefabInstance';
  if (isMissing(`${entity.name}.components.${component}`)) {
    return undefined;
  }
  const declared = (entity.members ?? [undefined]).map(member => {
    const inherited = entityComponents(
      member ? (member.from ? member.base : member.item && 'ItemEntity') || 'PrefabInstance' : base,
    ).get(component);
    if (!member) {
      return inherited;
    }
    if (member.from) {
      return member.components.get(component) ?? (member.base ? inherited : undefined);
    }
    // The interface of an item takes the type that PrefabInstance declares (prefab-types.mjs).
    const own = member.types?.get(component);
    const taken = member.item ? (inherited ?? entityComponents('PrefabInstance').get(component)) : undefined;
    return own ? { type: taken ? taken.type : own.className, optional: own.optional } : inherited;
  });
  if (declared.some(entry => entry?.type !== found.className)) {
    return undefined;
  }
  // Its own list fields (list-fields.mjs) say nothing of its components.
  const type = entity.type.replace(/ & \{[^}]*\}/, '').replace(/ \| undefined$/, '');
  if (!/^\w+(?: \| \w+)*$/.test(type)) {
    return undefined;
  }
  const optional = declared.some(entry => entry.optional);
  const indexed = `${type.includes(' ') ? `(${type})` : type}['components']['${component}']`;
  return {
    code: `${read(entity)}.components.${component}${optional ? '!' : ''}`,
    type: optional ? `NonNullable<${indexed}>` : indexed,
    className: found.className,
    entity,
  };
}

/** `["log", "log"]` for a parameter that takes an array of strings. */
function strings(node, types) {
  const values =
    node.type === 'TableConstructorExpression' && types.some(type => /^(?:readonly )?string\[\]$/.test(type))
      ? node.fields.map(field => (field.type === 'TableValue' ? stringValue(field.value) : undefined))
      : [undefined];
  return values.includes(undefined) ? undefined : `[${values.map(value => JSON.stringify(value)).join(', ')}]`;
}

/**
 * A value for a member or parameter that `declared` describes (componentMember): `{ code, open }`, with a hole of type
 * `type` when it is not known; `component` is that of componentOf. `callbackName(node, callback)` gives the TS name of a function that fits the callback.
 */
function valueOf(node, declared, type, component, context, callbackName) {
  const { bindingOf, read, hole } = context;
  const { types, callback, name, generic } = declared;
  // A ported class may have given the component's type parameters.
  const isPorted = component.entity.members?.some(({ from }) => from);
  const wanted = types.filter(part => part !== 'undefined');
  const isSimple = wanted.length === 1 && SIMPLE.test(wanted[0]);
  const unknown = () => ({ code: hole(node.loc.start.line, isSimple ? wanted[0] : type), open: true });
  if (callback && node.type !== 'NilLiteral') {
    const strict =
      callback.strict ||
      (ITEM_CLASSES.has(component.className) && !isItem(component.entity)) ||
      callback.types.some(type => UNLIKE_ENTITY.has(type));
    const fn = callbackName(node, { ...callback, strict });
    return fn === undefined ? unknown() : { code: fn };
  }
  const isZero = node.type === 'NumericLiteral' && node.value === 0;
  if (types.includes('number') && LENGTH.test(name) && !FACTOR.test(name) && !isZero && node.type !== 'NilLiteral') {
    return unknown();
  }
  const entity = bindingOf(node);
  if (
    isInstance(entity) &&
    !(isPorted && types.some(part => generic.has(part))) &&
    types.some(part => ENTITY_TYPES.has(part) || (ITEM_TYPES.has(part) && isItem(entity)))
  ) {
    return { code: types.includes('undefined') ? entity.name : read(entity) };
  }
  const known = knownArgument(node, types.join(' | '), context) ?? strings(node, types);
  if (known !== undefined) {
    return { code: known };
  }
  const number = isSimple && wanted[0] === 'number' ? hole.number(node) : undefined;
  return number?.named || number?.literal ? { code: number.code, open: !!number.open } : unknown();
}

/** `{ code, open }` of the call statement, or undefined for one that keeps its hole. `context` is that of entityCall. */
export function componentCall(node, context, callbackName) {
  if (node.type !== 'CallExpression' || node.base.type !== 'MemberExpression' || node.base.indexer !== ':') {
    return undefined;
  }
  const component = componentOf(node.base.base, context);
  const method = node.base.identifier.name;
  const member = component && componentMember(component.className, method);
  const args = node.arguments;
  if (
    !member?.parameters ||
    args.length > member.parameters.length ||
    member.parameters.some(
      ({ optional, types }, index) => index >= args.length && !optional && !types.includes('undefined'),
    ) ||
    member.parameters.some(({ rest }) => rest)
  ) {
    return undefined;
  }
  const written = args.map((arg, index) => {
    const parameter = member.parameters[index];
    // A setter's name says more than `value`: SetRange(attack).
    const declared = { ...parameter, name: `${args.length === 1 ? `${method}_` : ''}${parameter.name}` };
    return valueOf(
      arg,
      declared,
      `Parameters<${component.type}['${method}']>[${index}]`,
      component,
      context,
      callbackName,
    );
  });
  // An argument that Lua leaves out is nil, which TS wants to see for a parameter without a default.
  const last = member.parameters.findLastIndex(({ optional }) => !optional);
  while (written.length <= last) {
    written.push({ code: 'undefined' });
  }
  return {
    code: `${component.code}.${method}(${written.map(({ code }) => code).join(', ')});`,
    open: written.some(({ open }) => open),
  };
}

/** `{ code, open }` of `inst.components.x.field = value`, or undefined for one that keeps its hole. */
export function componentAssignment(target, value, context, callbackName) {
  if (target.type !== 'MemberExpression' || target.indexer !== '.') {
    return undefined;
  }
  const component = componentOf(target.base, context);
  const field = target.identifier.name;
  const member = component && componentMember(component.className, field);
  if (!member?.types || member.readonly || (value.type === 'NilLiteral' && !member.types.includes('undefined'))) {
    return undefined;
  }
  const written = valueOf(value, member, `${component.type}['${field}']`, component, context, callbackName);
  return { code: `${component.code}.${field} = ${written.code};`, open: !!written.open };
}
