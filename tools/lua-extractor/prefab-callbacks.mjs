import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';

import { PREFAB_PERSIST_SLOTS } from './lua-api-types.mjs';
import { schemaFields } from './event-types.mjs';
import { constructPrefabs } from './prefab-construction.mjs';
import { stringValue } from './lua-eval.mjs';
import { entityFlow } from './entity-flow.mjs';
import { walkLua } from './lua-source.mjs';
import { queryCall } from './scaffold-types.mjs';
import { declareSpawnedFields } from './spawn-prefab.mjs';
import { declaredFields, entityField, typeDeclaration } from './ts-components.mjs';
import { variableOf } from './lua-bindings.mjs';
import { saveDataType } from './save-data-types.mjs';

const slots = new Set(PREFAB_PERSIST_SLOTS);
const moduleRoot = new URL('../../packages/prefab/src/', import.meta.url);
function parseModule(path) {
  return ts.createSourceFile(path.href, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
}

let fields;
function persistFields() {
  if (!fields) {
    const data = typeDeclaration('packages/prefab/src/saveRecord.ts', 'EntityPersistData');
    fields = schemaFields(data.node.members);
  }
  return fields;
}

const classKey = name => name.replaceAll('_', '').toLowerCase();

/** The components a class declares in `components: ... & { health: Health }`: name → `{ type, optional }`. */
function declaredComponents(node) {
  const found = new Map();
  const collect = type => {
    if (type && ts.isIntersectionTypeNode(type)) {
      type.types.forEach(collect);
    } else if (type && ts.isTypeLiteralNode(type)) {
      for (const member of type.members.filter(ts.isPropertySignature)) {
        found.set(member.name.text, { type: member.type?.typeName?.text, optional: !!member.questionToken });
      }
    }
  };
  collect(node.members.find(member => ts.isPropertyDeclaration(member) && member.name.text === 'components')?.type);
  return found;
}

/**
 * The entity class whose `components` a prefab class keeps: the one it extends, unless type arguments or a declaration
 * of its own without the inherited ones replace them.
 */
function inheritedComponents(node) {
  const base = node.heritageClauses?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
  const name = base?.expression.text;
  const own = node.members.find(member => ts.isPropertyDeclaration(member) && member.name.text === 'components')?.type;
  const parts = own && (ts.isIntersectionTypeNode(own) ? own.types : [own]);
  const inherits = part =>
    (ts.isIndexedAccessTypeNode(part) && part.objectType.typeName?.text === name) ||
    (name === 'PrefabInstance' && part.typeName?.text === 'PrefabComponents');
  return (base?.typeArguments?.length ?? 0) < 2 && (!parts || parts.some(inherits)) ? name : undefined;
}

let classes;
/** Every class of the prefab modules by its name without case: `{ name, module, entity, components, fields, base, item }`. */
function prefabClasses() {
  if (classes) {
    return classes;
  }
  classes = new Map();
  for (const file of readdirSync(moduleRoot)) {
    if (!file.endsWith('.ts')) {
      continue;
    }
    for (const node of parseModule(new URL(file, moduleRoot)).statements) {
      if (!ts.isClassDeclaration(node) || !node.name) {
        continue;
      }
      const entity =
        !node.typeParameters &&
        node.modifiers?.some(token => token.kind === ts.SyntaxKind.ExportKeyword) &&
        !node.modifiers.some(token => token.kind === ts.SyntaxKind.DefaultKeyword) &&
        node.heritageClauses?.some(
          clause =>
            clause.token === ts.SyntaxKind.ExtendsKeyword &&
            ['PrefabInstance', 'ItemEntity'].includes(clause.types[0].expression.text),
        );
      const key = classKey(node.name.text);
      const found = {
        name: node.name.text,
        module: file.slice(0, -3),
        entity,
        components: declaredComponents(node),
        fields: declaredFields(node),
        base: inheritedComponents(node),
        item: node.heritageClauses?.some(clause => clause.types[0].expression.text === 'ItemEntity') ?? false,
      };
      classes.set(key, [...(classes.get(key) ?? []), found]);
    }
  }
  return classes;
}

const asMember = ({ name, module, components, fields, base, item }) => ({
  name,
  from: './' + module,
  components,
  fields,
  base,
  item,
});

/** The members of a type that names one exported entity class, such as a profile's `MonkeyInstance`. */
export function instanceMembers(type) {
  const found = prefabClasses()
    .get(classKey(type))
    ?.filter(({ name, entity }) => entity && name === type);
  return found?.length === 1 ? found.map(asMember) : undefined;
}

/** The one declaration that all of `fields` agree on. */
function sameField(fields) {
  const [first] = fields;
  const isSame = field =>
    field && ['type', 'signal', 'private', 'optional'].every(property => field[property] === first[property]);
  return first && fields.every(isSame) ? first : undefined;
}

/** How the TS classes of an entity declare a field; undefined when one has no class or the classes differ. */
export function instanceField(members, name) {
  return sameField(
    members.map(({ from, fields, item }) =>
      from ? (fields.get(name) ?? entityField(name, item ? 'ItemEntity' : 'PrefabInstance')) : undefined,
    ),
  );
}

const PLAIN_TYPES = new Set(['number', 'string', 'boolean']);

/**
 * The plain value fields that the TS classes of a ported prefab declare alike: a number, string or boolean the class
 * assigns as it is (not readonly, private or a signal), such as RockyInstance's `colour_idx!: number`. A callback writes
 * them as unported prefabs' value fields (declareValueFields): `inst.colour_idx = data.colour`.
 */
export function portedValueFields(members) {
  if (!members?.length || members.some(({ from }) => !from)) {
    return undefined;
  }
  const names = new Set(members.flatMap(({ fields }) => [...(fields?.keys() ?? [])]));
  const fields = new Map();
  for (const name of names) {
    const field = instanceField(members, name);
    const parts = field?.type?.split(' | ') ?? [];
    const values = parts.filter(part => part !== 'undefined');
    if (
      field &&
      !field.signal &&
      !field.private &&
      field.write === 'assign' &&
      values.length === 1 &&
      PLAIN_TYPES.has(values[0])
    ) {
      const optional = field.optional || values.length !== parts.length;
      fields.set(name, { kind: values[0], type: values[0], optional, writable: true });
    }
  }
  return fields.size ? fields : undefined;
}

/** How the entity classes that have a field declare it, when they agree: for an entity of an unknown prefab. */
export function commonField(name) {
  const classes = [...prefabClasses().values()].flat().filter(({ entity }) => entity);
  return sameField(classes.map(({ fields }) => fields.get(name)).filter(Boolean));
}

/**
 * The TS type of a prefab: `{ name, from }` of its class, or `{ name, id }` for an interface the scaffold declares when
 * no class has the prefab's name. Undefined when a class of that name is not a plain entity class.
 */
function instanceOf(file, id) {
  const module = /^prefabs\/([\w-]+)\.lua$/.exec(file)?.[1];
  if (!module || !id) {
    return undefined;
  }
  const named = [id, id + 'Instance', id + 'Entity'].flatMap(name => prefabClasses().get(classKey(name)) ?? []);
  if (!named.length) {
    const words = id.split(/[^A-Za-z0-9]+/).map(word => word.slice(0, 1).toUpperCase() + word.slice(1));
    return /^[A-Za-z]/.test(id) ? { name: words.join('') + 'Instance', id } : undefined;
  }
  // The module of the same name wins; preserve the actual TS capitalization.
  const own = named.filter(entry => entry.module === module);
  const [match, ...others] = own.length ? own : named;
  return match.entity && !others.length ? asMember(match) : undefined;
}

/**
 * The member that an entity of a prefab of any file is. Where its class is not known, by a computed ID or two classes of
 * the name, it is one of no known field, so that no field of the others is taken to be its own.
 */
export const prefabMember = (file, id) => instanceOf(file, id) ?? { from: 'unknown', fields: new Map() };

function globalCall(node, name) {
  return (
    node?.type === 'CallExpression' && node.base.type === 'Identifier' && !node.base.isLocal && node.base.name === name
  );
}

/**
 * Whether a prefab without a class is an item inst, which an ItemEntity subclass ports (packages/prefab/AGENTS.md): its
 * construction always adds inventoryitem, and it is no heavy object, whose inventoryitem is only carried.
 */
const isItemPrefab = components =>
  components.get('inventoryitem') === 'always' && !components.has('heavyobstaclephysics');

const withOptional = components =>
  new Map([...components].map(([name, certainty]) => [name, { optional: certainty === 'maybe' }]));

/** A function that more prefabs share takes any PrefabInstance. */
const MAX_MEMBERS = 10;

/** A callback may add a component later, or remove one: it is optional then. */
function changeComponents(chunk, flow, prefabs) {
  walkLua(chunk, (node, within) => {
    const method = node.type === 'CallExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
    const name = stringValue(node.arguments?.[0]);
    if (!['AddComponent', 'RemoveComponent'].includes(method) || !name) {
      return;
    }
    for (const id of flow.prefabsOf(variableOf(node.base.base)) ?? []) {
      const { components, walked } = prefabs.get(id) ?? {};
      if (components && !walked.has(within) && (method === 'AddComponent') !== components.has(name)) {
        components.set(name, 'maybe');
      }
    }
  });
}

/**
 * What is known of the first parameter of each local or anonymous function: the `instance` type, a union of the types of all prefabs
 * whose entities its callers pass (entity-flow.mjs), and the `slot` that calls it, for an entity field such as OnSave or a listener.
 * The local of each `local inst = CreateEntity()` or `local inst = common()` is a key too, with the `instance` type of the prefabs it becomes.
 */
export function prefabCallbacks(chunk, file, listenerSources, luaRoot) {
  const functions = new Map();
  const created = new Map();
  const shared = new Map();
  const registrations = new Map();
  const reassigned = new Set();
  const otherUses = new Set();
  walkLua(chunk, (node, within, parent) => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      if (node.isLocal) {
        functions.set(variableOf(node.identifier), node);
      } else {
        reassigned.add(variableOf(node.identifier));
      }
    }
    if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, index) => {
        const init = node.init[index];
        if (globalCall(init, 'CreateEntity')) {
          created.set(variableOf(variable), variable);
        } else if (init?.type === 'CallExpression' && functions.has(variableOf(init.base))) {
          shared.set(variableOf(variable), variable);
        } else if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(variable), init);
        }
      });
    }
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => reassigned.add(variableOf(target)));
    }
    const anonymous = node.type === 'FunctionDeclaration' && !node.identifier && parent?.type !== 'LocalStatement';
    if (anonymous) {
      functions.set(node, node);
    }
    const id = anonymous ? node : variableOf(node);
    if (id === undefined || !functions.has(id)) {
      return;
    }
    const target = parent.type === 'AssignmentStatement' ? parent.variables[parent.init.indexOf(node)] : undefined;
    if (target?.type === 'MemberExpression' && slots.has(target.identifier.name)) {
      const uses = registrations.get(id) ?? [];
      uses.push({ receiver: variableOf(target.base), slot: target.identifier.name });
      registrations.set(id, uses);
    } else if (parent.identifier !== node && !parent.variables?.includes(node)) {
      otherUses.add(id);
    }
  });

  const prefabs = constructPrefabs(chunk, luaRoot);
  const flow = entityFlow(chunk, { slots, luaRoot, prefabs });
  changeComponents(chunk, flow, prefabs);
  const types = new Map();
  const typeOf = id => {
    if (!types.has(id)) {
      const type = instanceOf(file, id);
      const components = prefabs.get(id)?.components;
      // Without components an interface is PrefabInstance by another name.
      types.set(
        id,
        type?.from
          ? type
          : components?.size
            ? type && { ...type, item: isItemPrefab(components), components: withOptional(components) }
            : undefined,
      );
    }
    return types.get(id);
  };
  /** The union of the types of all prefabs whose entities the variable may hold, if all are known. */
  const instanceFor = variable => {
    const members = new Map((flow.prefabsOf(variable) ?? []).map(typeOf).map(type => [type?.name, type]));
    const known = members.size > 0 && !members.has(undefined) && members.size <= MAX_MEMBERS;
    return known ? { type: [...members.keys()].join(' | '), members: [...members.values()] } : undefined;
  };
  const callbacks = new Map();
  for (const [id, fn] of functions) {
    const [first] = fn.parameters;
    if (reassigned.has(id) || first?.type !== 'Identifier' || reassigned.has(variableOf(first))) {
      continue;
    }
    const instance = instanceFor(variableOf(first));
    const uses = registrations.get(id);
    const data = fn.parameters[1];
    const saved =
      uses &&
      !otherUses.has(id) &&
      uses.every(({ receiver, slot }) => created.has(receiver) && !reassigned.has(receiver) && slot === uses[0].slot) &&
      (!data || (data.type === 'Identifier' && !reassigned.has(variableOf(data))));
    const slot = saved ? uses[0].slot : listenerSources.has(fn) ? 'ListenForEvent' : undefined;
    // The save data of the prefabs that run a save callback (save-data-types.mjs).
    const save = slots.has(slot) ? saveDataType(flow.prefabsOf(variableOf(first)), persistFields()) : undefined;
    if (instance || slot) {
      callbacks.set(fn, { instance, slot, ...(save ? { save } : {}) });
    }
  }
  for (const [variable, node] of [...created, ...shared]) {
    const instance = reassigned.has(variable) ? undefined : instanceFor(variable);
    if (instance) {
      callbacks.set(node, { instance });
    }
  }
  declareSpawnedFields(chunk, callbacks, luaRoot);
  return callbacks;
}

export function bindPrefabCallback(scope, parameters, callback) {
  const [inst, data] = parameters;
  const owner = scope.get(inst?.name);
  if (owner) {
    owner.kind = 'entity';
    owner.type = callback.instance?.type ?? 'PrefabInstance';
    owner.members = callback.instance?.members;
    // Those of the type it had: parameterList declares the ones this type lacks.
    owner.ported = undefined;
    owner.fields = callback.instance?.fields ?? portedValueFields(callback.instance?.members);
    owner.optional = false;
    if (callback.graph) {
      owner.graph = `${owner.name}.sg`;
    }
  }
  const record = scope.get(data?.name);
  if (record && slots.has(callback.slot)) {
    scope.set(data.name, {
      name: record.name,
      kind: 'persist',
      type: callback.save?.type ?? 'EntityPersistData',
      fields: callback.save?.fields ?? persistFields(),
      slot: callback.slot,
    });
  }
}

/** Optional booleans saved as true or nil must disappear from the record when false. */
export function saveFlag(field, value, bindingOf, read) {
  if (field?.slot !== 'OnSave' || !field.saveFlag) {
    return undefined;
  }
  const key = field.name;
  if (value.type === 'NilLiteral') {
    return `delete ${key};`;
  }
  if (value.type === 'BooleanLiteral' && value.value) {
    return `${key} = true;`;
  }
  if (value.type !== 'LogicalExpression' || value.operator !== 'or' || value.right.type !== 'NilLiteral') {
    return undefined;
  }
  const query = queryCall(value.left, bindingOf, read);
  return query && `if (${query}) { ${key} = true; } else { delete ${key}; }`;
}
