import { isBooleanOrNil, isTestable, knownTypes, mayAccept, needsUndefined, typesOfValue } from './field-types.mjs';
import { isBoolean, mayBeNil, nodeKind } from './node-types.mjs';
import { isLocalSelf } from './lua-bindings.mjs';
import { formOfTypes, formOfUses } from './table-forms.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { collisionGroup, receiverAPI, stateField } from './state-api.mjs';
import { dstNumber, namesLength } from './component-calls.mjs';
import { constantValue } from './constant-values.mjs';
import { assignmentCode, assignmentPairs, createJsDrafter, isGlobal, jsName } from './scaffold-js-syntax.mjs';
import {
  angleConstant,
  clockCall,
  isChoice,
  mapQuery,
  childOfGetParent,
  coordinatesOf,
  draftEntityCall,
  draftMathCall,
  draftSpawnAt,
  draftSpriteCall,
  draftTableInsert,
  draftTableRemove,
  DST_API,
  isVector,
} from './scaffold-js-api.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { PUBLIC_FUNCTIONS } from './lua-api-types.mjs';
import { dstArguments, squaredWorldLength } from './unit-hints.mjs';
import { componentClass, componentMethod, entityField, isPortedComponent, ownerMember } from './ts-components.mjs';

// State drafts are comments only. No fallback to a syntactic call or assignment when
// the port needs an owner, a timer, a callback adapter or an unresolved unit conversion.
/**
 * How a retained field with no registered mapping is read. Lua's read runs no code: class.lua's `__index` only looks the
 * value up, and property setters run from `__newindex`. (`inst.replica` loads components, and is no retained field.) The
 * ported class says whether the value is behind a signal. A field of `self` that no port declares yet keeps its Lua name;
 * one of another component or of the entity needs a public TS declaration, for the entity in the class of its prefab.
 */
function retainedRead(node, base, site, fact) {
  const field = node.identifier.name;
  const { receiver, owner } = fact(node.base) ?? {};
  const read = site(node);
  if (read?.kind !== 'lua-retained' || ![undefined, 'EntityScript', 'Task'].includes(fact(node)?.receiver)) {
    return undefined;
  }
  if (receiver === 'EntityScript') {
    const declared = entityField(field) ?? fact(node)?.declared;
    return declared && !declared.private ? `${base}.${field}${declared.signal ? '.value' : ''}` : undefined;
  }
  if (receiver !== 'component') {
    return undefined;
  }
  const own = node.base.type === 'Identifier' && node.base.name === 'self';
  const ported = componentClass(owner);
  const declared = ported?.fields.get(field);
  // A declaration left out of `fields` may be a signal.
  if ((!declared && (!own || ported?.unreadable.has(field))) || (declared?.private && !own)) {
    return undefined;
  }
  const member = node.base.type === 'MemberExpression' ? '!.' : '.';
  return `${base}${member}${field}${declared?.signal ? '.value' : ''}`;
}

/**
 * `omitted` collects the locals whose initializer has no draft; a function inside another shares its set. `isOptional(node)`
 * says whether a name may be undefined here, so that a draft that uses it writes `!`.
 */
export function createStateDrafter(
  { site, fact, binding, types, luaRoot, source },
  fn,
  omitted = new Set(),
  isOptional = () => false,
) {
  const used = new Set();
  walkLua(fn, node => {
    if (node.type === 'Identifier') {
      used.add(jsName(node.name));
    }
  });
  /**
   * Whether a node calls a method of another entity's component that is not ported, and the Lua gives only a boolean:
   * `x.components.rider:IsRiding()`. The port keeps Lua's name, so the call drafts as it will be.
   */
  function isUnportedQuery(node) {
    if (node.type !== 'CallExpression' || node.base.indexer !== ':' || !isBoolean(node)) {
      return false;
    }
    const receiver = node.base.base;
    const { receiver: kind, owner } = fact(receiver) ?? {};
    const isOwn = receiver.type === 'Identifier' && receiver.name === 'self';
    return kind === 'component' && !isOwn && !isPortedComponent(owner);
  }

  /** The draft of an isUnportedQuery. A callback or a length keeps the hole: only the port settles its form. */
  function unportedQuery(node, self) {
    const receiver = node.base.base;
    const base = omitted.has(binding(receiver)) ? undefined : referenceBase(receiver, self);
    const args = node.arguments.map(arg => {
      const { unit, arity, valueType } = fact(arg) ?? {};
      const isOpen = arity || valueType === 'function' || ['dst', 'dst²', 'world', 'world²'].includes(unit);
      return isOpen ? undefined : syntax.draftExpression(arg, self);
    });
    if (!base || args.includes(undefined)) {
      return undefined;
    }
    const suffix = receiver.type === 'MemberExpression' ? '!.' : '.';
    return `${base}${suffix}${node.base.identifier.name}(${args.join(', ')})`;
  }

  /** The kind that the uses of a name settle, for a value that no field declares. */
  function kindTypes(node) {
    if (isUnportedQuery(node)) {
      return mayBeNil(node) ? ['boolean', 'undefined'] : ['boolean'];
    }
    const kind = fact(node)?.typeSource ? undefined : nodeKind(node);
    if (kind !== 'number' && kind !== 'string') {
      return undefined;
    }
    const isMath =
      node.type === 'CallExpression' && node.base.type === 'MemberExpression' && isGlobal(node.base.base, 'math');
    return isMath ? [kind] : [kind, 'undefined'];
  }
  /** The TS types of a value: those it has here, when a local is also given one of unknown type. */
  const valueTypes = node => types(node) ?? typesOfValue(fact(node)) ?? kindTypes(node);

  /** Whether the types of a Lua value say when it is true, so that a draft can test it. */
  function hasTruth(node) {
    switch (node.type) {
      case 'LogicalExpression':
        return hasTruth(node.left) && hasTruth(node.right);
      case 'UnaryExpression':
        return node.operator !== 'not' || hasTruth(node.argument);
      case 'BinaryExpression':
      case 'NilLiteral':
        return true;
      default:
        return isTestable(allTypes(node));
    }
  }

  /** The types of every value that a node may have, or undefined. */
  const allTypes = node => types(node) ?? kindTypes(node);

  /** Whether two values are lengths of one unit. A number of the Lua is a DST length, so only 0 is a world length too. */
  function sameUnit(left, right) {
    const units = [fact(left)?.unit, fact(right)?.unit];
    const isWorld = units.some(unit => unit === 'world' || unit === 'world²');
    return (
      units[0] === units[1] ||
      [left, right].some(side => side.value === 0 || side.type === 'NilLiteral') ||
      (!isWorld && units.includes(undefined))
    );
  }

  /**
   * Whether the types say enough for `and` or `or` as a value. `and` is JS's `&&` (a ternary after a number or string),
   * which keeps the operand that Lua keeps, but for a null or a false beside numbers. The left side of `or` must not be
   * false unseen, nor the `value` of `cond and value or default`.
   */
  function keepsValue({ operator, left, right }) {
    if (operator === 'or') {
      const isOr = left.type === 'LogicalExpression' && left.operator === 'or';
      return sameUnit(left, right) && (!isOr || keepsValue(left)) && keepsDefault(isOr ? left.right : left);
    }
    const kept = allTypes(left);
    const isScalar = kept?.some(type => /^(?:number|string|["'`\d-])/.test(type));
    return (
      hasTruth(left) && !kept?.includes('null') && !(isScalar && kept.some(type => /^(?:boolean|false)$/.test(type)))
    );
  }
  function keepsDefault(side) {
    if (side.type !== 'LogicalExpression' || side.operator !== 'and') {
      return isTestable(allTypes(side));
    }
    const value = allTypes(side.right);
    const mayBeFalse = value?.some(type => type === 'boolean' || type === 'false');
    return hasTruth(side.left) && isTestable(value) && (!mayBeFalse || isBooleanOrNil(value));
  }

  const isOrdered = operator => ['<', '>', '<=', '>='].includes(operator);
  /** The number that a squared distance is compared with, in world units: a calculation of literals and constants. */
  const squaredLimit = (node, distance) =>
    fact(distance)?.unit === 'world²' && node.value !== 0
      ? squaredWorldLength(node, side => dstNumber(side, part => constantValue(part, luaRoot, source, true)))
      : undefined;

  const syntax = createJsDrafter({
    ...DST_API,
    draftLimit: (node, distance, operator) => (isOrdered(operator) ? squaredLimit(node, distance) : undefined),
    isBoolean: node => fact(node)?.valueType === 'boolean',
    isBooleanOrNil: node => isBooleanOrNil(types(node)),
    mayBeNil: node => !!allTypes(node)?.some(type => type === 'undefined' || type === 'null'),
    allowTest: hasTruth,
    valueTypes,
    draftLogical(node, self, drafter) {
      if (fact(node)?.nilDefault) {
        const value = drafter.draftReference(node.left.right, self);
        const fallback = drafter.draftExpression(node.right, self);
        return value !== undefined && fallback !== undefined ? '(' + value + ' ?? ' + fallback + ')' : null;
      }
      const read = fact(node)?.read;
      if (read) {
        const base = drafter.draftReference(node.right.base, self);
        return base ? base + '.' + read : null;
      }
    },
    allowExpression(node) {
      if (angleConstant(node)) {
        return true;
      }
      if (node.type === 'Identifier' && !node.isLocal && node.name !== 'self') {
        return false;
      }
      if (omitted.has(binding(node))) {
        return false;
      }
      if (node.type === 'LogicalExpression') {
        return fact(node)?.read || fact(node)?.nilDefault || keepsValue(node);
      }
      if (node.type === 'UnaryExpression' && node.operator === 'not') {
        return hasTruth(node.argument);
      }
      if (node.type === 'BinaryExpression') {
        // Nil has no unit.
        if (node.right.type === 'NilLiteral') {
          return true;
        }
        // draftLimit converts it.
        if (isOrdered(node.operator) && (squaredLimit(node.right, node.left) ?? squaredLimit(node.left, node.right))) {
          return true;
        }
        const left = fact(node.left)?.unit,
          right = fact(node.right)?.unit;
        if (
          ['+', '-', '==', '~=', '<', '>', '<=', '>='].includes(node.operator) &&
          [left, right].some(unit => unit === 'world' || unit === 'world²') &&
          left !== right &&
          node.left.value !== 0 &&
          node.right.value !== 0
        ) {
          return false;
        }
        if (left && right && left !== right) {
          return false;
        }
      }
      return true;
    },
    draftReference(node, self, drafter) {
      const mapped = DST_API.draftReference(node, self, drafter);
      if (mapped !== undefined) {
        return mapped;
      }
      if (node.type === 'IndexExpression') {
        return keyedRead(node, self) ?? null;
      }
      if (node.type !== 'MemberExpression') {
        return null;
      }
      if (node.base.type === 'Identifier' && node.base.name === 'COLLISION' && !node.base.isLocal) {
        return collisionGroup(node.identifier.name) ?? null;
      }
      const base = referenceBase(node.base, self);
      if (!base) {
        return null;
      }
      const field = node.identifier.name;
      // A registered field of a module function's record; a record that may be nil reads it through `?.`.
      if (fact(node)?.recordField) {
        return base + (fact(node).optionalBase ? '?.' : '.') + field;
      }
      const owner = site(node)?.owner;
      const mapping = stateField(owner);
      if (mapping?.read && (!mapping.privateRead || base === 'this')) {
        const suffix = fact(node.base)?.receiver === 'component' && node.base.type === 'MemberExpression' ? '!.' : '.';
        return base + suffix + mapping.read;
      }
      if (field === 'inst' && fact(node)?.receiver === 'EntityScript') {
        return base + '.inst';
      }
      if (fact(node.base)?.receiver === 'EntityScript') {
        if (['AnimState', 'SoundEmitter', 'sg', 'components'].includes(field)) {
          return base + '.' + field;
        }
      }
      if (fact(node)?.receiver === 'component') {
        return base + '.' + field;
      }
      return retainedRead(node, base, site, fact) ?? null;
    },
    draftCall(node, self) {
      const clock = clockCall(node);
      if (clock !== undefined) {
        return clock;
      }
      const query = mapQuery(
        node,
        (arg, method) => {
          // A position in unknown or DST units is left to the port; GetTile takes cells.
          const isKnown =
            method === 'GetTile' || arg.value === 0 || arg.type === 'BooleanLiteral' || fact(arg)?.unit === 'world';
          return isKnown ? syntax.draftExpression(arg, self) : undefined;
        },
        vector => (isVector(vector) ? syntax.draftExpression(vector, self) : undefined),
      );
      if (query) {
        return query.code;
      }
      const found = findEntities(node, self);
      if (found !== undefined) {
        return found;
      }
      // mainfunctions.lua CreateEntity() is prefabInstance.ts CreateEntity(); its display-name argument is not ported.
      if (
        node.base.type === 'Identifier' &&
        node.base.name === 'CreateEntity' &&
        !node.base.isLocal &&
        node.arguments.length === 0
      ) {
        return 'CreateEntity()';
      }
      // No entity here leads to the world that spawns it (spawn-prefab.mjs writes the others): the port passes it in.
      if (isGlobal(node.base, 'SpawnPrefab') && node.arguments.length === 1) {
        const id = syntax.draftExpression(node.arguments[0], self);
        return id === undefined ? null : `SpawnPrefab(${id})`;
      }
      if (node.base.indexer === '.') {
        if (fact(node.arguments.at(-1))?.arity) {
          return null;
        }
        const units = node.arguments.map(arg => fact(arg)?.unit);
        if (units.includes('world') && node.arguments.some((arg, i) => units[i] !== 'world' && arg.value !== 0)) {
          return null;
        }
        if (new Set(units.filter(Boolean)).size > 1) {
          return null;
        }
        // A registered function of a required Lua module calls its TS export by name; the port imports it.
        const fn = fact(node.base)?.receiver === 'module-function' ? fact(node.base).fn : undefined;
        if (fn) {
          const args = node.arguments.map(arg => syntax.draftExpression(arg, self));
          return args.every(arg => arg !== undefined) ? fn.tsName + '(' + args.join(', ') + ')' : null;
        }
        return draftTableRemove(node, self, syntax) ?? draftMathCall(node, self, syntax) ?? null;
      }
      return mappedCall(node, self, false) ?? (isUnportedQuery(node) ? unportedQuery(node, self) : undefined) ?? null;
    },
  });

  /** What a table is in TS: as the port declares it, else as the uses in the file make it. */
  function tableForm(node) {
    const { typeSource, types: declared } = fact(node) ?? {};
    return typeSource === 'ts' || typeSource === 'mapping' ? formOfTypes(declared) : formOfUses(node);
  }

  const EMPTY = { list: '[]', object: '{}', map: 'new Map()', set: 'new Set()' };
  /** The empty table that `target` is given. */
  const emptyTable = (target, value) =>
    value.type === 'TableConstructorExpression' && !value.fields.length ? EMPTY[tableForm(target)] : undefined;

  /** A value or key by its draft, or by its name where the port declares it. */
  const namedValue = (node, self) =>
    syntax.draftExpression(node, self) ??
    (['Identifier', 'MemberExpression'].includes(node.type) ? namedReference(node, self) : undefined);

  /** The table and the key of `t[k]`, for a table that is no list: those count from 1 in Lua. */
  function keyed(node, self) {
    const form = tableForm(node.base);
    if (!form || form === 'list') {
      return undefined;
    }
    const inner = node.base.type === 'IndexExpression' ? keyedRead(node.base, self) : undefined;
    const base = inner ? (inner.endsWith(')') ? `${inner}!` : inner) : namedReference(node.base, self);
    const key = base && namedValue(node.index, self);
    return key && { form, base, key };
  }

  /** `t[k]` as `t[k]`, `t.get(k)` or `t.has(k)`. */
  function keyedRead(node, self) {
    const { form, base, key } = keyed(node, self) ?? {};
    return form && { object: `${base}[${key}]`, map: `${base}.get(${key})`, set: `${base}.has(${key})` }[form];
  }

  /** `t[k] = v`, and `t[k] = nil`, which removes the key: `pairs` does not find it any more. */
  function keyedWrite(target, rhs, self) {
    const { form, base, key } = keyed(target, self) ?? {};
    if (!form || ['dst', 'dst²', 'world', 'world²'].includes(fact(rhs)?.unit)) {
      return undefined;
    }
    if (rhs.type === 'NilLiteral') {
      return { call: form === 'object' ? `delete ${base}[${key}]` : `${base}.delete(${key})` };
    }
    if (form === 'set') {
      return rhs.type === 'BooleanLiteral' && rhs.value ? { call: `${base}.add(${key})` } : undefined;
    }
    const value = emptyTable(target, rhs) ?? namedValue(rhs, self);
    return (
      value && (form === 'object' ? { place: `${base}[${key}]`, value } : { call: `${base}.set(${key}, ${value})` })
    );
  }

  /** A reference that a field or a method follows. */
  function referenceBase(node, self) {
    if (isChoice(node)) {
      return namedChoice(node, self);
    }
    const base = syntax.draftReference(node, self);
    return base && node.type === 'Identifier' && isOptional(node) ? base + '!' : base;
  }

  // Presence checks cannot use the lazy physics getter or the always-present minimap.
  function callReceiver(receiver, self) {
    if (receiver.type === 'MemberExpression' && fact(receiver.base)?.receiver === 'EntityScript') {
      const field = receiver.identifier.name;
      if (field === 'Physics' || field === 'MiniMapEntity') {
        const base = referenceBase(receiver.base, self);
        return base && base + (field === 'Physics' ? '.physics' : '.minimap');
      }
    }
    return referenceBase(receiver, self);
  }

  /**
   * A call statement of a Lua public function its TS module exports under the same name with Lua's parameters
   * (`same` in PUBLIC_FUNCTIONS), such as MakeCharacterPhysics(inst, 1, .3). Its length arguments that the TS
   * takes in DST units (unit-hints.mjs) stay as they are; a callback argument, or a DST length anywhere else, keeps the
   * hole, since the TS signature decides those.
   */
  function publicFunctionCall(node, self) {
    if (
      node.type !== 'CallExpression' ||
      node.base.type !== 'Identifier' ||
      node.base.isLocal ||
      PUBLIC_FUNCTIONS.get(node.base.name)?.port !== 'same'
    ) {
      return undefined;
    }
    const inDst = dstArguments(node.base.name);
    const args = node.arguments.map((arg, index) => {
      const value = syntax.draftExpression(arg, self);
      const { unit, arity, valueType } = fact(arg) ?? {};
      if (value === undefined || arity || valueType === 'function' || arg.inlined) {
        return undefined;
      }
      const isLength = ['dst', 'dst²', 'world', 'world²'].includes(unit);
      return isLength && !(unit === 'dst' && inDst.includes(index)) ? undefined : value;
    });
    return args.every(arg => arg !== undefined) ? node.base.name + '(' + args.join(', ') + ')' : undefined;
  }

  /** The types of each parameter of the TS method that a template such as `DoDelta($args)` calls, where it names them. */
  function parameterTypes({ receiver, owner }, template) {
    const name = /^(\w+)\(\$args\)$/.exec(template)?.[1];
    const method =
      name &&
      (receiver === 'component'
        ? componentMethod(owner, name)
        : receiver === 'EntityScript' && ownerMember('PrefabInstance.' + name));
    return method ? method.types?.map(type => type && knownTypes(type)) : undefined;
  }

  function mappedCall(node, self, statement, tuple = false) {
    if (node.type !== 'CallExpression' || node.base.indexer !== ':') {
      return undefined;
    }
    let receiver = node.base.base;
    const value = fact(receiver);
    const api = receiverAPI(value, node.base.identifier.name);
    if (omitted.has(binding(receiver))) {
      return undefined;
    }
    // As a value, a call has to give one: a read, a boolean, or the task that DoTaskInTime returns.
    const isValue = api?.access === 'read' || api?.result?.valueType === 'boolean' || api?.result?.receiver === 'Task';
    if (!api?.draft || (!statement && !isValue)) {
      return undefined;
    }
    if (api.draft.adapter === 'parent') {
      return namedParent(node, self);
    }
    const { target, adapter, template, arity, unit, minArgs, maxArgs, literal } = api.draft;
    const args = node.arguments;
    if (literal !== undefined) {
      return args.length === arity ? literal : undefined;
    }
    if (target === 'entity') {
      if (receiver.type !== 'MemberExpression' || fact(receiver.base)?.receiver !== 'EntityScript') {
        return undefined;
      }
      receiver = receiver.base;
    }
    const base = callReceiver(receiver, self);
    if (!base || base === 'TheWorld') {
      return undefined;
    }
    if (api.draft.private && base !== 'this') {
      return undefined;
    }
    const isTask = value.receiver === 'Task';
    const finish = call => (api.draft.after ? call + '; ' + base + '.' + api.draft.after : call);
    if (args.length && fact(args.at(-1))?.arity) {
      if (args.length === 1 && fact(args[0]).arity === 3 && fact(args[0]).unit === 'world') {
        const vector = mappedCall(args[0], self, false, true);
        if (vector && api.owner === 'Transform.position' && api.access === 'write') {
          return finish(base + '.copyPosition(' + vector + ')');
        }
        if (vector && api.draft.vectorArg === 0 && arity === 1) {
          return base + '.' + template.replace('$args', () => vector);
        }
      }
      return undefined;
    }
    if (
      (arity !== undefined && args.length !== arity) ||
      (minArgs !== undefined && args.length < minArgs) ||
      (maxArgs !== undefined && args.length > maxArgs)
    ) {
      return undefined;
    }
    if (adapter === 'sprite') {
      return draftSpriteCall(node, self, syntax, referenceBase) ?? undefined;
    }
    if (adapter === 'entity') {
      const call = target === 'entity' ? { ...node, base: { ...node.base, base: receiver } } : node;
      return draftEntityCall(call, self, syntax, value.receiver === 'EntityScript');
    }
    const wanted = parameterTypes(value, template);
    const parts = args.map((arg, index) => {
      const drafted = syntax.draftExpression(arg, self);
      const given = arg.type === 'NilLiteral' ? ['undefined'] : types(arg);
      if (drafted === undefined || !mayAccept(wanted?.[index], given)) {
        return undefined;
      }
      const value = needsUndefined(wanted?.[index], given) ? `${drafted} ?? undefined` : drafted;
      const { unit: units, valueType, arity } = fact(arg) ?? {};
      if (api.draft.unitless && ['dst', 'dst²', 'world', 'world²'].includes(units)) {
        return undefined;
      }
      if (api.draft.vectorArg === index && (valueType !== 'Vector3' || units !== 'world')) {
        return undefined;
      }
      const expected = api.draft.worldArg === index ? 'world' : unit;
      if (expected && valueType && valueType !== 'number' && !arity) {
        return undefined;
      }
      if (expected !== 'world') {
        return expected && units && expected !== units ? undefined : value;
      }
      if (units === 'world' || value === '0') {
        return value;
      }
      if (units === 'dst' || arg.type === 'NumericLiteral') {
        return 'dstUnitsToWorld(' + value + ')';
      }
      return undefined;
    });
    if (parts.some(part => part === undefined)) {
      return undefined;
    }
    // inst.components.<id> is optional on the entity, as are its sound emitter and stategraph.
    // A task field is too, unless TS declares it otherwise.
    const suffix =
      (isTask && value.field && (!value.tsType || value.tsType.endsWith('undefined'))) ||
      (receiver.type === 'MemberExpression' &&
        ((['SoundEmitter', 'sg'].includes(receiver.identifier.name) && base !== 'sg') ||
          fact(receiver)?.receiver === 'component'))
        ? '!.'
        : '.';
    const call = base + suffix + template.replace('$args', () => parts.join(', '));
    // A single-result Lua context takes only the first coordinate.
    return finish(!tuple && api.result?.arity === 3 ? call + '.x' : call);
  }

  function localDraft(node, self) {
    const vars = node.variables;
    const [init] = node.init;
    if (node.init.length !== 1) {
      return undefined;
    }
    const names = vars.map(v => jsName(v.name));
    if (new Set(names).size !== vars.length) {
      return undefined;
    }
    const mutable = vars.some(v => site(v)?.reassigned);
    const keyword = mutable ? 'let' : 'const';
    if (vars.length === 1) {
      const value = emptyTable(vars[0], init) ?? syntax.draftExpression(init, self);
      if (value === undefined) {
        return undefined;
      }
      const type = !mutable && site(vars[0])?.valueType;
      return keyword + ' ' + names[0] + (type ? ': ' + type : '') + ' = ' + value;
    }
    const result = fact(init);
    if (result?.arity !== 3 || vars.length > 3) {
      return undefined;
    }
    const vector = mappedCall(init, self, false, true);
    if (!vector) {
      return undefined;
    }
    const temp = uniqueIdentifier(result.unit === 'world' ? 'position' : 'scale', used);
    const fields = names.map((name, i) => (name === 'xyz'[i] ? name : 'xyz'[i] + ': ' + name));
    return `const ${temp}: ${result.valueType} = ${vector}; ${keyword} { ${fields.join(', ')} } = ${temp}`;
  }

  /**
   * A write of a retained field with no registered mapping (see retainedRead), as the port's class takes it: assigned, or
   * set on its signal. A Lua property setter has to run with it, as packages/componets/AGENTS.md ports each kind: one for
   * the replica is not ported, tags derive from a signal, and any other is an accessor. Undefined for a field that the
   * class only reads, for a type that it cannot take and for a length, whose unit nothing here says.
   */
  function retainedWrite(target, rhs, value, self) {
    const written = site(target);
    const base = target.type === 'MemberExpression' && target.indexer === '.' && referenceBase(target.base, self);
    if (!base || written?.kind !== 'lua-retained' || written.access !== 'write') {
      return undefined;
    }
    const name = target.identifier.name;
    const { receiver, owner } = fact(target.base) ?? {};
    const isOwn = target.base.type === 'Identifier' && target.base.name === 'self';
    const ported = receiver === 'component' ? componentClass(owner) : undefined;
    const declared =
      receiver === 'component' ? ported?.fields.get(name) : (entityField(name) ?? fact(target)?.declared);
    // The port declares a field of `self` that it does not have yet; a method or an unreadable field is no such field.
    const isNew = !declared && isOwn && receiver === 'component';
    // A task drafts as Lua writes it, whatever type the port keeps it as: the port adapts it.
    const isTask = fact(target)?.receiver === 'Task';
    if (receiver === 'component' && !isOwn && !isPortedComponent(owner)) {
      return unportedWrite(target, rhs, value, base);
    }
    if (
      isNew
        ? ported?.unreadable.has(name) || ported?.methods.has(name)
        : !(declared?.write || (declared && isTask)) || (declared.private && !isOwn)
    ) {
      return undefined;
    }
    const write = declared?.write ?? 'assign';
    const does = written.setter?.does;
    if (does && does !== 'replica' && write !== 'accessor' && !(does === 'tags' && write === 'set')) {
      return undefined;
    }
    const given = rhs.type === 'NilLiteral' ? ['undefined'] : allTypes(rhs);
    const isNumber = !given || given.includes('number');
    const unit = fact(rhs)?.unit;
    if (['dst', 'dst²', 'world', 'world²'].includes(unit) || (namesLength(name) && isNumber && rhs.value !== 0)) {
      return undefined;
    }
    const { types: wanted, typeSource } = fact(target) ?? {};
    const isDeclared = typeSource === 'ts' && !isTask;
    // A Lua function gets DST's arguments, which a declared callback may not.
    if (isDeclared && (!mayAccept(wanted, given) || fact(rhs)?.valueType === 'function')) {
      return undefined;
    }
    const hasNull = isDeclared && !!wanted?.includes('null');
    const hasUndefined = !isDeclared || !!wanted?.includes('undefined');
    if (rhs.type === 'NilLiteral' && !hasNull && !hasUndefined) {
      return undefined;
    }
    const empty = hasNull && !hasUndefined ? 'null' : 'undefined';
    const other = empty === 'null' ? 'undefined' : 'null';
    const code =
      rhs.type === 'NilLiteral'
        ? empty
        : isDeclared && hasNull !== hasUndefined && given?.includes(other)
          ? `${value} ?? ${empty}`
          : value;
    const path = `${base}${receiver === 'component' && target.base.type === 'MemberExpression' ? '!.' : '.'}${name}`;
    return write === 'set' ? { call: `${path}.set(${code})` } : { place: path, value: code };
  }

  /**
   * A write of a field of another component that is not ported, under its Lua name: `x.components.sheltered!.mounted =
   * false`. A value of no known type, a function, a length and a field with a property setter keep the hole.
   */
  function unportedWrite(target, rhs, value, base) {
    const name = target.identifier.name;
    const isNil = rhs.type === 'NilLiteral';
    const given = isNil ? ['undefined'] : allTypes(rhs);
    const { unit, valueType, arity } = fact(rhs) ?? {};
    const isLength =
      ['dst', 'dst²', 'world', 'world²'].includes(unit) ||
      (namesLength(name) && given?.includes('number') && rhs.value !== 0);
    if (!given || isLength || valueType === 'function' || arity || site(target).setter) {
      return undefined;
    }
    const member = target.base.type === 'MemberExpression' ? '!.' : '.';
    return { place: `${base}${member}${name}`, value: isNil ? 'undefined' : value };
  }

  /** An assignment of any number of targets, each written as it is alone. */
  const assignment = (node, self) =>
    assignmentCode(
      assignmentPairs(node)?.map(([target, rhs]) => valueWrite(target, rhs, self) ?? parentWrite(target, rhs, self)),
    );

  /** The write of one value (assignmentCode), or undefined where the types, units or port do not settle it. */
  function valueWrite(target, rhs, self) {
    if (target.type === 'IndexExpression') {
      return keyedWrite(target, rhs, self);
    }
    const table = emptyTable(target, rhs);
    // The name that gets a table needs no value before.
    if (table && target.type === 'Identifier') {
      const name = namedReference(target, self);
      return name && { place: name, value: table };
    }
    const value = table ?? syntax.draftExpression(rhs, self);
    if (value === undefined) {
      return undefined;
    }
    if (target.type === 'Identifier' && site(target)?.access === 'assign' && target.name !== 'self') {
      const name = syntax.draftReference(target, self);
      return name && { place: name, value };
    }
    const field = stateField(site(target)?.owner);
    if (!field?.write) {
      return retainedWrite(target, rhs, value, self);
    }
    const base = referenceBase(target.base, self);
    if (!base) {
      return undefined;
    }
    if (field.privateWrite && base !== 'this') {
      return undefined;
    }
    const source = fact(rhs);
    if (source?.unit && field.unit && source.unit !== field.unit) {
      return undefined;
    }
    if (rhs.type === 'NilLiteral' && !field.valueType.includes('undefined')) {
      return undefined;
    }
    if (
      source?.valueType &&
      source.valueType !== field.valueType &&
      !field.valueType.split(' | ').includes(source.valueType)
    ) {
      return undefined;
    }
    if (rhs.type !== 'NilLiteral' && !mayAccept(knownTypes(field.valueType), types(rhs))) {
      return undefined;
    }
    const place = /^(.*) = \$value$/.exec(field.write)?.[1];
    return place
      ? { place: `${base}.${place}`, value }
      : { call: `${base}.${field.write.replace('$value', () => value)}` };
  }

  /** An entity of this function that leads to its world: its first parameter, or a component's `self.inst`. */
  function worldEntity(self) {
    const [first] = fn.parameters ?? [];
    if (first?.type === 'Identifier' && (fact(first)?.receiver === 'EntityScript' || nodeKind(first) === 'entity')) {
      return syntax.draftReference(first, self);
    }
    return self ? `${self}.inst` : undefined;
  }

  /**
   * `TheSim:FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags)` as the EntityQuery of an entity's world:
   * `inst.TheSim.FindEntities(new Vector3(x, y, z), dstUnitsToWorld(radius), ...)`, the coordinates in world units and
   * nil tag lists undefined. Null when no entity here leads to the world or an argument has no draft; undefined for
   * another call.
   */
  function findEntities(node, self) {
    const { base } = node;
    if (
      base.type !== 'MemberExpression' ||
      base.indexer !== ':' ||
      base.identifier.name !== 'FindEntities' ||
      !isGlobal(base.base, 'TheSim')
    ) {
      return undefined;
    }
    const [x, y, z, radius, ...tags] = node.arguments;
    const entity = worldEntity(self);
    if (!entity || !radius || tags.length > 3) {
      return null;
    }
    const position = vectorOf([x, y, z], self) ?? coordinatesDraft([x, y, z], self);
    const range = syntax.draftExpression(radius, self);
    const lists = tags.map(arg => tagList(arg, self));
    if ([position, range, ...lists].includes(undefined)) {
      return null;
    }
    // A Lua length is in DST units, unless it is a world one the port already reads.
    const worldRange = fact(radius)?.unit === 'world' ? range : `dstUnitsToWorld(${range})`;
    while (lists.at(-1) === 'undefined') {
      lists.pop();
    }
    const args = [position, worldRange, ...lists];
    return `${entity}.TheSim.FindEntities(${args.join(', ')})`;
  }

  /** `pt` for `pt.x, 0, pt.z` or `pt.x, pt.y, pt.z`: a position on the ground is its vector (y is 0 there). */
  function vectorOf([x, y, z], self) {
    const member = (node, axis) =>
      node?.type === 'MemberExpression' && node.indexer === '.' && node.identifier.name === axis;
    const base = member(x, 'x') && member(z, 'z') ? x.base : undefined;
    const same = (a, b) =>
      a?.type === b?.type &&
      (a.type === 'Identifier'
        ? a.name === b.name
        : a.type === 'MemberExpression' && a.identifier.name === b.identifier.name && same(a.base, b.base));
    const sameBase = node => !!base && same(node, base);
    if (!sameBase(z.base) || !(member(y, 'y') ? sameBase(y.base) : y?.value === 0)) {
      return undefined;
    }
    return namedReference(base, self) ?? undefined;
  }

  /** `new Vector3(x, y, z)` of three coordinates in world units, each with a draft. */
  function coordinatesDraft(coordinates, self) {
    if (!inWorldUnits(coordinates)) {
      return undefined;
    }
    const drafts = coordinates.map(arg => syntax.draftExpression(arg, self));
    return drafts.includes(undefined) ? undefined : `new Vector3(${drafts.join(', ')})`;
  }

  /** A tag list: nil, a name, or a table of string literals `{ "INLIMBO", "FX" }` as `['INLIMBO', 'FX']`. */
  function tagList(node, self) {
    if (node.type !== 'TableConstructorExpression') {
      return syntax.draftExpression(node, self);
    }
    const tags = node.fields.map(field =>
      field.type === 'TableValue' && field.value.type === 'StringLiteral' ? stringValue(field.value) : undefined,
    );
    return tags.includes(undefined) ? undefined : `[${tags.map(tag => JSON.stringify(tag)).join(', ')}]`;
  }

  /** Whether three coordinates are in world units; a position that is one call has its own adapter. */
  function inWorldUnits(args) {
    return args?.length !== 3 || args.every(arg => fact(arg)?.unit === 'world' || arg.value === 0);
  }

  /** A name or field by its Lua name, also one whose value has no draft: the port declares it where the Lua does. */
  function namedReference(node, self) {
    const known = referenceBase(node, self);
    if (known) {
      return known;
    }
    const parent = namedParent(node, self);
    if (parent) {
      return `${parent}!`;
    }
    if (node.type === 'Identifier') {
      return node.isLocal && (node.name !== 'self' || isLocalSelf(node)) ? jsName(node.name) : undefined;
    }
    // A component's field may be a signal, unless the component is not ported.
    const { receiver, owner } = fact(node.base) ?? {};
    const isPlain =
      node.type === 'MemberExpression' &&
      node.indexer === '.' &&
      (receiver !== 'component' || (node.base.name !== 'self' && !isPortedComponent(owner)));
    const base = isPlain ? namedReference(node.base, self) : undefined;
    return base && base + '.' + node.identifier.name;
  }

  /** The entity `(x.entity:GetParent() or x)` as `(x.entityParent ?? x)`: a receiver, so both sides are one. */
  function namedChoice({ left, right }, self) {
    const parts = [namedParent(left, self) ?? namedReference(left, self), namedReference(right, self)];
    return parts.every(Boolean) ? `(${parts[0].replace(/!$/, '')} ?? ${parts[1]})` : undefined;
  }

  /** `x.entity:GetParent()` as `x.entityParent`: the call says that `x` is an entity. */
  function namedParent(node, self) {
    const child = childOfGetParent(node);
    const entity = child && namedReference(child, self);
    return entity && `${entity}.entityParent`;
  }

  /** `x.field = y.entity:GetParent()`, or a value read from that parent: the port declares the field. */
  function parentWrite(target, value, self) {
    if (target.type !== 'MemberExpression') {
      return undefined;
    }
    let readsParent = false;
    walkLua(value, part => {
      readsParent ||= childOfGetParent(part) !== undefined;
    });
    const isLength = ['dst', 'dst²', 'world', 'world²'].includes(fact(value)?.unit);
    const parent =
      namedParent(value, self) ?? (readsParent && !isLength ? syntax.draftExpression(value, self) : undefined);
    const field = parent && namedReference(target, self);
    return field && { place: field, value: parent };
  }

  /**
   * A vector by the names in it, `pos.clone().add(offset)` for `pos + offset`. Undefined with DST lengths: those of a
   * module's `OFFSET`, and a number that scales a vector, which may be one.
   */
  function namedVector(node, self) {
    if (['dst', 'dst²'].includes(fact(node)?.unit) || /^[A-Z][A-Z\d_]+$/.test(node.name)) {
      return undefined;
    }
    switch (node.type) {
      case 'Identifier':
      case 'MemberExpression':
        return namedReference(node, self);
      case 'BinaryExpression':
        return ['+', '-'].includes(node.operator)
          ? (DST_API.draftBinary(node, self, { draftExpression: namedVector }) ?? undefined)
          : undefined;
      default: {
        const isPosition = node.base?.indexer === ':' && node.base.identifier.name === 'GetPosition';
        const entity = isPosition && !node.arguments.length ? namedReference(node.base.base, self) : undefined;
        return entity ? `${entity}.getPosition()` : syntax.draftExpression(node, self);
      }
    }
  }

  /**
   * `x.Transform:SetPosition(v:Get())` as `x.copyPosition(v)`. The call says what both are, an entity and a vector, so
   * neither needs a known type.
   */
  function vectorPlacement(node, self) {
    const { base, arguments: args } = node;
    const transform = base?.type === 'MemberExpression' && base.indexer === ':' ? base.base : undefined;
    if (
      base?.identifier?.name !== 'SetPosition' ||
      transform.type !== 'MemberExpression' ||
      transform.identifier.name !== 'Transform' ||
      args.length !== 1
    ) {
      return undefined;
    }
    const got = coordinatesOf(args[0]);
    const vector = got && namedVector(got, self);
    const isSpawn = transform.base.type === 'CallExpression';
    const entity = isSpawn ? syntax.draftExpression(transform.base, self) : namedReference(transform.base, self);
    return vector && entity ? `${entity}.copyPosition(${vector})` : undefined;
  }

  /** `x.AnimState:SetFrame(n)` by the names in it: only an entity has an AnimState, and a frame has no unit. */
  function namedFrame(node, self) {
    const draftExpression = (arg, own) =>
      syntax.draftExpression(arg, own) ??
      (['Identifier', 'MemberExpression'].includes(arg.type) ? namedReference(arg, own) : undefined);
    const isFrame = node.type === 'CallExpression' && node.base.identifier?.name === 'SetFrame';
    return isFrame ? (draftSpriteCall(node, self, { draftExpression }, namedReference) ?? undefined) : undefined;
  }

  /**
   * `x.AnimState:OverrideSymbol(symbol, build, source)` and `OverrideItemSkinSymbol(symbol, skin, source, guid, build)` by
   * the names in them: only an AnimState has these methods, which take builds by their Lua names. TS keeps an entity's
   * GUID as the string `entityId`.
   */
  function symbolOverride(node, self) {
    const method = node.base?.indexer === ':' ? node.base.identifier.name : undefined;
    const args = node.arguments;
    if (
      node.type !== 'CallExpression' ||
      !(method === 'OverrideSymbol' ? args.length === 3 : method === 'OverrideItemSkinSymbol' && args.length === 5)
    ) {
      return undefined;
    }
    const receiver = namedReference(node.base.base, self);
    const wanted = ownerMember(`InstanceAnimState.${method}`)?.types;
    const parts = args.map((arg, index) => {
      if (method === 'OverrideItemSkinSymbol' && index === 3) {
        const isGuid = arg.type === 'MemberExpression' && arg.identifier.name === 'GUID';
        const entity = isGuid ? namedReference(arg.base, self) : undefined;
        const guid = isGuid ? entity && `${entity}.entityId` : namedValue(arg, self);
        return guid && `String(${guid})`;
      }
      const accepts = arg.type !== 'NilLiteral' && mayAccept(wanted?.[index] && knownTypes(wanted[index]), types(arg));
      return accepts ? namedValue(arg, self) : undefined;
    });
    return receiver && parts.every(Boolean) ? `${receiver}.${method}(${parts.join(', ')})` : undefined;
  }

  function renderDraftStatement(node, hole, returnType, self) {
    let draft;
    switch (node.type) {
      case 'LocalStatement':
        draft = localDraft(node, self);
        break;
      case 'ReturnStatement':
        if (fact(node.arguments.at(-1))?.arity) {
          return undefined;
        }
        return syntax.renderDraftStatement(node, hole, returnType, self);
      case 'AssignmentStatement':
        draft = assignment(node, self);
        break;
      case 'CallStatement':
        // SpawnPrefab(id).Transform:SetPosition(x.Transform:GetWorldPosition()) has no receiver mappedCall can
        // reference; the spawn-at adapter matches the whole statement and spawns through x's world services.
        draft =
          mappedCall(node.expression, self, true) ??
          vectorPlacement(node.expression, self) ??
          namedFrame(node.expression, self) ??
          symbolOverride(node.expression, self) ??
          draftTableInsert(node.expression, self, syntax) ??
          draftTableRemove(node.expression, self, syntax, false) ??
          (inWorldUnits(node.expression.arguments)
            ? draftSpawnAt(node.expression, self, syntax, luaRoot)
            : undefined) ??
          publicFunctionCall(node.expression, self);
        break;
      default:
        return syntax.renderDraftStatement(node, hole, returnType, self);
    }
    if (!draft) {
      for (const target of node.variables ?? []) {
        const declaration = node.type === 'LocalStatement' ? site(target) : binding(target);
        if (declaration) {
          omitted.add(declaration);
        }
      }
      return undefined;
    }
    return `// JS draft: ${draft};\n${hole(node.loc.start.line)};`;
  }
  /** Makes the names that a statement written as code declares or assigns available to the drafts after it. */
  function declare(statement) {
    for (const target of statement.variables ?? []) {
      omitted.delete(statement.type === 'LocalStatement' ? site(target) : binding(target));
    }
  }
  return { ...syntax, renderDraftStatement, omitted, declare, unitOf: node => fact(node)?.unit };
}
