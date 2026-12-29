/**
 * Statements that call a method of a component of a known entity, `inst.components.health:SetMaxHealth(100)`, or assign
 * one of its fields, `inst.components.edible.hungervalue = 10`, as code. The component's TS class has to declare the
 * member; an argument or value that is not known is a hole of its declared type.
 */
import { knownArgument } from './entity-calls.mjs';
import { constructionTypeChecks } from './construction-check.mjs';
import { stringValue } from './lua-eval.mjs';
import { isRandom, randomNumber } from './scaffold-js-api.mjs';
import { componentAccess, isInstance, isItem } from './scaffold-types.mjs';
import { SPEED_FIELDS } from './unit-hints.mjs';
import {
  componentClass,
  componentType,
  componentConstructor,
  componentMember,
  componentMethod,
  componentRead,
  componentModule,
  entityComponents,
} from './ts-components.mjs';

const COMPONENTS_MODULE = 'packages/prefab/src/components.ts';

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
/** Whether a name is that of a length or a speed, whose unit its type does not show. */
export const namesLength = name => LENGTH.test(name) && !FACTOR.test(name);
/** The classes whose callbacks get an entity with members that only an ItemEntity has. */
const ITEM_CLASSES = new Set(['Equippable']);
/** The types of callback parameters that declare members a PrefabInstance lacks. */
const UNLIKE_ENTITY = new Set(['SleepingBagSleeper', 'UseableItemInst']);
/** The types of constructor parameters that PrefabWorldContext has a service for. */
const WORLD_SERVICES = {
  GetWatchWorldContent: 'getWatchWorldContent',
};
/** Parameters that take the world units of a DST unit. Most default to 1, which is not the project's scale. */
const LENGTH_UNITS = new Set(['unitsPerMeter', 'unitScale', 'worldScale']);
export const UNITS_MODULE = '@dontstarve-web/animation/units';
/** What the Lua constructor starts with, for a parameter that TS requires: equippable.lua 29, EQUIPSLOTS.HANDS. */
const LUA_DEFAULTS = { EquipmentKind: '"hand"' };
const LOOT_MODULE = 'packages/prefab/src/groundPrefab.ts';
/** The methods of ItemEntity that add a component, which the item also follows. */
const ITEM_METHODS = { fueled: 'AddFueled', temperature: 'AddTemperature' };
const SIMPLE = /^(?:string|number|boolean)$/;

/**
 * `{ code, type, className }` of `x.components.name`: `inst.components.name`, with `!` when the entity may lack it, and
 * the TS type of it. Undefined unless every type `x` may have declares the component as its class, or as a Pick of it that
 * has `member`.
 */
function componentOf(node, { bindingOf, read, isMissing }, member) {
  const access = componentAccess(node);
  // `local health = inst.components.health` is the component by another name.
  const local = node.type === 'Identifier' ? bindingOf(node) : undefined;
  const entity = access ? bindingOf(access.holder) : local?.holder;
  const component = access?.component ?? local?.component;
  const found = entity && declaredComponent(entity, component, member);
  if (!found || (access && isMissing(`${entity.name}.components.${component}`))) {
    return undefined;
  }
  const name = access ? `${read(entity)}.components.${component}${found.optional ? '!' : ''}` : read(local);
  return { ...found, code: name };
}

/**
 * `{ type, className, optional, entity }` of a component as every type that an entity binding may have declares it: `type`
 * is the TS type of it. Undefined when one of them does not declare it as the class named like the component.
 */
function declaredComponent(entity, component, member) {
  const found = componentClass(component);
  if (!found || !isInstance(entity)) {
    return undefined;
  }
  const own = entity.ported?.get(component);
  if (own) {
    return { optional: true, type: own.type, className: own.className, entity };
  }
  const base = isItem(entity) ? 'ItemEntity' : 'PrefabInstance';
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
    return own ? { ...(taken ?? { type: own.className }), optional: own.optional } : inherited;
  });
  const isDeclared = entry =>
    entry?.type === found.className ||
    (entry?.picked?.className === found.className && entry.picked.members.has(member));
  if (!declared.every(isDeclared)) {
    return undefined;
  }
  // Its own list fields (list-fields.mjs) and ported components say nothing of this one.
  const type = entity.type.replace(/ & \{.*\}/, '').replace(/ \| undefined$/, '');
  if (!/^\w+(?: \| \w+)*$/.test(type)) {
    return undefined;
  }
  const optional = declared.some(entry => entry.optional);
  const indexed = `${type.includes(' ') ? `(${type})` : type}['components']['${component}']`;
  return {
    optional,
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
  const method = node.base.identifier.name;
  const component = componentOf(node.base.base, context, method);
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

const NO_HOLE = Object.assign(() => '', { number: () => ({ code: '', open: true }) });
/** `inst.components.health!.IsDead()` as code: a method that returns a boolean, when all of its arguments are known. */
export function componentQuery(node, context) {
  const method = node.type === 'CallExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
  const access = method && componentAccess(node.base.base);
  const declared = access && componentMethod(access.component, method);
  if (declared?.returnType !== 'boolean' || declared.private) {
    return undefined;
  }
  const call = componentCall(node, { ...context, hole: NO_HOLE }, () => undefined);
  return call && !call.open ? call.code.replace(/;$/, '') : undefined;
}

const PLAIN_RETURNS = new Set(['number', 'string', 'boolean']);

/**
 * `{ code, kind, type, optional }` of a component method that returns a number, a string or a boolean, possibly
 * undefined, called with known arguments: `local left = inst.components.workable:GetWorkLeft()` binds `left` to
 * `inst.components.workable!.GetWorkLeft()`, a number.
 */
export function componentValue(node, context) {
  const method = node.type === 'CallExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
  const access = method && componentAccess(node.base.base);
  const declared = access && componentMethod(access.component, method);
  const parts = declared?.returnType?.split(' | ') ?? [];
  const values = parts.filter(part => part !== 'undefined');
  if (declared?.private || values.length !== 1 || !PLAIN_RETURNS.has(values[0])) {
    return undefined;
  }
  const call = componentCall(node, { ...context, hole: NO_HOLE }, () => undefined);
  return call && !call.open
    ? {
        code: call.code.replace(/;$/, ''),
        kind: values[0],
        type: declared.returnType,
        optional: values.length !== parts.length,
      }
    : undefined;
}

/**
 * `{ code, open }` of `inst.components.stackable:Get():Remove()`, which uses up items of a stack: `Consume()` for one, the
 * project's way to do it without spawning the item first, and `Get(n).remove()` for more.
 */
export function stackRemoval(node, context, callbackName) {
  if (
    node.type !== 'CallExpression' ||
    node.arguments.length ||
    node.base.type !== 'MemberExpression' ||
    node.base.indexer !== ':' ||
    node.base.identifier.name !== 'Remove'
  ) {
    return undefined;
  }
  const got = node.base.base;
  if (got.type !== 'CallExpression' || got.base.identifier?.name !== 'Get' || got.base.indexer !== ':') {
    return undefined;
  }
  const component = componentOf(got.base.base, context, 'Get');
  if (component?.className !== 'Stackable') {
    return undefined;
  }
  const [count] = got.arguments;
  if (!count || (got.arguments.length === 1 && count.type === 'NumericLiteral' && count.value === 1)) {
    return { code: `${component.code}.Consume();` };
  }
  const call = componentCall(got, context, callbackName);
  return call && { ...call, code: call.code.replace(/;$/, '.remove();') };
}

/**
 * `{ code, open, binding }` of the value `inst.components.stackable:Get(n)`: the item it gives, which is of the prefab of
 * `inst`. TS knows it as an ItemEntity, so that a type of its own needs a cast.
 */
export function stackSplit(node, context, callbackName) {
  if (node.type !== 'CallExpression' || node.base.type !== 'MemberExpression' || node.base.identifier.name !== 'Get') {
    return undefined;
  }
  const component = componentOf(node.base.base, context, 'Get');
  const call = component?.className === 'Stackable' ? componentCall(node, context, callbackName) : undefined;
  if (!call) {
    return undefined;
  }
  const { entity } = component;
  const type = isItem(entity) ? entity.type.replace(/ \| undefined$/, '') : 'ItemEntity';
  const code = call.code.replace(/;$/, '');
  return {
    code: type === 'ItemEntity' ? code : `${code} as ${type}`,
    open: call.open,
    binding: { kind: 'entity', type, ...(isItem(entity) && entity.members ? { members: entity.members } : {}) },
  };
}

/** The speeds of LocoMotor, in DST units per second in the Lua and in world units in TS. */

/**
 * A number of literals, constants and `math.random`, as Lua calculates it: `3 * 2.2` for `TUNING.X_WALK_SPEED * 2.2`.
 * Undefined with any name in it, whose unit is not known here.
 */
export function dstNumber(node, constantOf) {
  if (node.type === 'NumericLiteral') {
    return String(node.value);
  }
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const value = dstNumber(node.argument, constantOf);
    return value && (node.argument.type === 'NumericLiteral' ? `-${value}` : `-(${value})`);
  }
  if (node.type === 'BinaryExpression' && /^[-+*/]$/.test(node.operator)) {
    const [left, right] = [node.left, node.right].map(side => {
      const value = dstNumber(side, constantOf);
      return value && side.type === 'BinaryExpression' ? `(${value})` : value;
    });
    return left && right && `${left} ${node.operator} ${right}`;
  }
  if (node.type === 'CallExpression' && isRandom(node)) {
    const operands = node.arguments.map(argument => dstNumber(argument, constantOf));
    return operands.includes(undefined) ? undefined : randomNumber(node, operands)?.code;
  }
  const constant = constantOf(node);
  return constant?.kind === 'number' ? constant.name : undefined;
}

/**
 * `{ code, imports }` of `inst.Physics:SetMotorVel(4, 0, 0)` on a known entity, converted to world units as
 * speedAssignment does. Undefined for a speed with a name in it.
 */
export function motorCall(statement, { bindingOf, read, lengthOf }) {
  const call = statement.type === 'CallStatement' ? statement.expression : undefined;
  const receiver = call?.base?.base;
  if (
    call?.type !== 'CallExpression' ||
    call.base.indexer !== ':' ||
    call.base.identifier.name !== 'SetMotorVel' ||
    receiver.type !== 'MemberExpression' ||
    receiver.identifier.name !== 'Physics' ||
    ![1, 2, 3].includes(call.arguments.length)
  ) {
    return undefined;
  }
  const entity = bindingOf(receiver.base);
  const speeds = call.arguments.map(argument => dstNumber(argument, lengthOf));
  if (!isInstance(entity) || speeds.includes(undefined)) {
    return undefined;
  }
  const written = speeds.map(speed => (speed === '0' ? speed : `dstUnitsToWorld(${speed})`));
  return {
    code: `${read(entity)}.physics.SetMotorVel(${written.join(', ')});`,
    imports: speeds.every(speed => speed === '0') ? [] : [['dstUnitsToWorld', UNITS_MODULE]],
  };
}

/**
 * `{ code, imports }` of `inst.components.locomotor.walkspeed = 3`, converted to world units. Undefined for any other
 * statement, and for a speed that is not a calculation of numbers and constants.
 */
export function speedAssignment(statement, context) {
  const { type, variables, init } = statement;
  const [target] = variables ?? [];
  if (
    type !== 'AssignmentStatement' ||
    variables.length !== 1 ||
    init.length !== 1 ||
    target.type !== 'MemberExpression' ||
    !SPEED_FIELDS.has(target.identifier?.name)
  ) {
    return undefined;
  }
  const field = target.identifier.name;
  const component = componentOf(target.base, context, field);
  const speed = component?.className === 'LocoMotor' ? dstNumber(init[0], context.lengthOf) : undefined;
  if (speed === undefined) {
    return undefined;
  }
  return speed === '0'
    ? { code: `${component.code}.${field} = 0;`, imports: [] }
    : {
        code: `${component.code}.${field} = dstUnitsToWorld(${speed});`,
        imports: [['dstUnitsToWorld', UNITS_MODULE]],
      };
}

/** `{ code, open }` of `inst.components.x.field = value`, or undefined for one that keeps its hole. */
export function componentAssignment(target, value, context, callbackName) {
  if (target.type !== 'MemberExpression' || target.indexer !== '.') {
    return undefined;
  }
  const field = target.identifier.name;
  const component = componentOf(target.base, context, field);
  const member = component && componentMember(component.className, field);
  if (!member?.types || member.readonly || (value.type === 'NilLiteral' && !member.types.includes('undefined'))) {
    return undefined;
  }
  const written = valueOf(value, member, `${component.type}['${field}']`, component, context, callbackName);
  return { code: `${component.code}.${field} = ${written.code};`, open: !!written.open };
}

/**
 * The binding of a read of a component's field, `inst.components.equippable!.equipslot`, as the TS class declares it:
 * with the `kind` of a string, number or boolean, else with its `type` only, which a test for nil needs. Undefined for a
 * member that is no public field and for a length, whose unit the port checks. A signal is its `.value`. `nullable` is a
 * field that TS empties with null, which code in scope must not take for Lua's nil.
 */
export function componentField(node, context) {
  if (node.type !== 'MemberExpression' || node.indexer !== '.') {
    return undefined;
  }
  const field = node.identifier.name;
  const component = componentOf(node.base, context, field);
  const member = component && componentRead(component.className, field);
  if (!member) {
    return undefined;
  }
  const { types, signal } = member;
  const name = `${component.code}.${field}${signal ? '.value' : ''}`;
  const optional = types.includes('undefined');
  if (types.includes('null')) {
    return optional ? undefined : { name, nullable: true };
  }
  const kinds = new Set(types.filter(type => type !== 'undefined').map(scalarKind));
  const [kind] = kinds.size === 1 ? kinds : [];
  if (kind === 'number' && LENGTH.test(field) && !FACTOR.test(field)) {
    return undefined;
  }
  return kind
    ? { name, kind, type: kind, optional }
    : { name, type: `${component.type}['${field}']${signal ? "['value']" : ''}`, optional: true };
}

const scalarKind = type =>
  SIMPLE.test(type)
    ? type
    : /^['"]/.test(type)
      ? 'string'
      : /^-?\d/.test(type)
        ? 'number'
        : /^(?:true|false)$/.test(type)
          ? 'boolean'
          : undefined;

/**
 * `inst:AddComponent("health")` and `inst:RemoveComponent("health")` as calls of components.ts: `{ code, open, note,
 * imports, binding }`, with a hole for each constructor argument that the TS class needs and the Lua does not have.
 * `imports` are the `[name, module]` the code reads, and `binding` is the component for a local that holds the result.
 * What the world gives (`WORLD_SERVICES`) comes from the `world` of the function that makes the entity, whose `services` it
 * then uses, else from the entity's own world: `needsWorld`. `statement` replaces the code of a call without a result.
 * Undefined when the entity's type does not declare the component as its class, or the scaffold of `file` has a name of
 * its own (`taken`) that the call reads.
 */
export function componentLifecycle(node, { bindingOf, read, hole, world, addedComponents = new Set() }, file, taken) {
  const method = node.type === 'CallExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
  if (!['AddComponent', 'RemoveComponent'].includes(method) || node.arguments.length !== 1) {
    return undefined;
  }
  const entity = bindingOf(node.base.base);
  const component = stringValue(node.arguments[0]);
  const found = component && entity && declaredComponent(entity, component);
  const fn = method === 'AddComponent' ? 'addComponent' : 'removeComponent';
  if (!found || taken.has(fn)) {
    return undefined;
  }
  const imports = [[fn, componentModule(COMPONENTS_MODULE, file)]];
  if (fn === 'removeComponent') {
    return { code: `${fn}(${read(entity)}, ${JSON.stringify(component)})`, open: false, imports };
  }
  const { className } = found;
  const binding = { component, holder: entity, optional: false };
  const name = read(entity);
  if (isItem(entity) && component === 'perishable') {
    const statement = '// Ported: the constructor of ItemEntity adds perishable, with the wetness of the item.';
    return { code: `${name}.components.perishable`, statement, open: false, imports: [], binding };
  }
  if (isItem(entity) && ITEM_METHODS[component]) {
    return { code: `${name}.${ITEM_METHODS[component]}()`, open: false, imports: [], binding };
  }
  const { path, parameters, defaults } = componentConstructor(className);
  if (taken.has(className) || parameters.some(({ rest }) => rest)) {
    return undefined;
  }
  imports.push([className, componentModule(path, file)]);
  // An interface of the scaffold that declares `WaterSource<HotspringInstance>` has what TS infers.
  const own = (entity.members ?? []).map(member => (member?.item ? undefined : member?.types?.get(component)));
  const ownArguments = own.some(type => type?.typeArguments.length);
  /** `WaterSource<FueledInst>`: the type arguments the entity's type declares for the component, else the defaults. */
  const declaredClass = () => {
    const inherited = entityComponents(isItem(entity) ? 'ItemEntity' : 'PrefabInstance').get(component);
    const typeArguments = defaults.map((type, index) => inherited?.typeArguments?.[index] ?? type);
    if (
      !typeArguments.length ||
      typeArguments.some(type => !type || taken.has(type.name) || (type.name === 'ItemEntity' && !isItem(entity)))
    ) {
      return undefined;
    }
    return {
      code: `${className}<${typeArguments.map(type => type.name).join(', ')}>`,
      imports: typeArguments.filter(type => type.path).map(type => [type.name, componentModule(type.path, file)]),
    };
  };
  /** The constructor arguments after the entity, written for `classCode`, with what they import and use. */
  const construct = (classCode, extraImports) => {
    const built = { classCode, imports: [...imports, ...extraImports], needsWorld: false, open: false, services: [] };
    /** What the port gives from the entity's world, also for a parameter that its class leaves optional. */
    const worldArgument = ({ name, optional, types }) => {
      if (LENGTH_UNITS.has(name) && !taken.has('WORLD_SCALE')) {
        built.imports.push(['WORLD_SCALE', UNITS_MODULE]);
        return 'WORLD_SCALE';
      }
      if (types.includes('LootSpawn') && file.startsWith('prefabs/') && !taken.has('instLootSpawner')) {
        built.imports.push(['instLootSpawner', componentModule(LOOT_MODULE, file)]);
        built.services.push('spawnGroundItem');
        return `instLootSpawner(${read(entity)})`;
      }
      const service = types.map(type => WORLD_SERVICES[type]).find(Boolean);
      if (!service) {
        return undefined;
      }
      if (entity.unbound) {
        const own = world();
        if (own) {
          built.services.push(service);
          built.world = own;
        }
        return own && `${own}.${service}`;
      }
      built.needsWorld = true;
      const isOptional = optional || types.includes('undefined');
      return `${read(entity)}.${isOptional ? `worldServices?.${service}` : `worldServices!.${service}!`}`;
    };
    const isWorldArgument = ({ name, types }) =>
      LENGTH_UNITS.has(name) || types.some(type => type === 'LootSpawn' || WORLD_SERVICES[type]);
    const last = parameters.findLastIndex(parameter => !parameter.optional || isWorldArgument(parameter));
    built.args = parameters.slice(0, last + 1).map((parameter, index) => {
      const { optional, types, named, plain } = parameter;
      const given = LUA_DEFAULTS[types[0]] ?? worldArgument(parameter);
      if (given) {
        return given;
      }
      if (optional || types.includes('undefined')) {
        return 'undefined';
      }
      built.open = true;
      const [wanted, ...others] = types.filter(type => type !== 'undefined');
      const isNamed = !others.length && named && !taken.has(wanted);
      if (isNamed) {
        built.imports.push([wanted, componentModule(named, file)]);
      }
      const type = isNamed || plain ? wanted : `ConstructorParameters<typeof ${classCode}>[${index + 1}]`;
      return hole(node.loc.start.line, type);
    });
    return built;
  };
  /** Whether the line type-checks with the entity as a port declares it: its kind, with the components the Lua adds. */
  const typeChecks = built =>
    constructionTypeChecks({
      file,
      base: isItem(entity) ? 'ItemEntity' : 'PrefabInstance',
      // The base keeps what it declares; the port declares the rest as the classes it constructs.
      components: [...addedComponents].flatMap(added => {
        const found =
          !entityComponents(isItem(entity) ? 'ItemEntity' : 'PrefabInstance').has(added) && componentType(added);
        return found && !taken.has(found.className)
          ? [{ name: added, className: found.className, module: componentModule(found.path, file) }]
          : [];
      }),
      entityName: name,
      component,
      classCode: built.classCode,
      args: built.args,
      imports: built.imports,
      todo: built.args.map(arg => /^([A-Za-z_$][\w$]*)<[\s\S]*>\(\d+\)$/.exec(arg)?.[1]).find(Boolean),
      world: built.world,
    });
  const declared = !ownArguments && declaredClass();
  const candidates = [construct(className, []), ...(declared ? [construct(declared.code, declared.imports)] : [])];
  const chosen = ownArguments || !/^[A-Za-z_$][\w$]*$/.test(name) ? candidates[0] : candidates.find(typeChecks);
  if (!chosen) {
    return undefined;
  }
  const { classCode, args, open, needsWorld, services } = chosen;
  imports.splice(0, imports.length, ...chosen.imports);
  const names = parameters.map(({ name, optional }) => `, ${name}${optional ? '?' : ''}`);
  return {
    code: `${fn}(${[read(entity), JSON.stringify(component), classCode, ...args].join(', ')})`,
    open,
    needsWorld,
    services,
    note: parameters.length ? `// API map: TS constructs ${className}(inst${names.join('')}).` : undefined,
    imports,
    binding,
  };
}
