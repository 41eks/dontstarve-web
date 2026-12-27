import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

import { eventDataType } from './lua-api-types.mjs';
import { walkLua } from './lua-source.mjs';
import { entityMemberNames, referencedType, typeDeclaration } from './ts-components.mjs';

const primitives = new Map([
  [ts.SyntaxKind.BooleanKeyword, 'boolean'],
  [ts.SyntaxKind.NumberKeyword, 'number'],
  [ts.SyntaxKind.StringKeyword, 'string'],
]);

const NO_DATA = new Set([ts.SyntaxKind.UndefinedKeyword, ts.SyntaxKind.UnknownKeyword, ts.SyntaxKind.AnyKeyword]);

/** A union, including a shared event listener, can read only members common to all alternatives. */
function commonShape(parts) {
  if (!parts.length || parts.some(part => !part)) {
    return undefined;
  }
  const values = parts.filter(part => part.kind !== 'undefined');
  if (!values.length) {
    return { kind: 'undefined' };
  }
  const [first] = values;
  if (values.some(value => value.kind !== first.kind)) {
    return undefined;
  }
  const shape = { ...first, optional: parts.length !== values.length || values.some(value => value.optional) };
  if (values.length > 1 && first.kind === 'record') {
    shape.fields = new Map();
    for (const name of first.fields.keys()) {
      const field = commonShape(values.map(value => value.fields.get(name)));
      if (field) {
        shape.fields.set(name, field);
      }
    }
  }
  if (first.literals) {
    shape.literals = values.every(value => value.literals) ? values.flatMap(value => value.literals) : undefined;
  }
  if (first.kind === 'boolean') {
    shape.saveFlag = values.every(value => value.saveFlag);
  }
  return shape;
}

function schemaShape(type, seen = new Set()) {
  if (ts.isParenthesizedTypeNode(type)) {
    return schemaShape(type.type, seen);
  }
  if (ts.isUnionTypeNode(type)) {
    return commonShape(type.types.map(part => schemaShape(part, seen)));
  }
  if (type.kind === ts.SyntaxKind.UndefinedKeyword) {
    return { kind: 'undefined' };
  }
  if (primitives.has(type.kind)) {
    return { kind: primitives.get(type.kind) };
  }
  if (ts.isLiteralTypeNode(type)) {
    const value = type.literal;
    if (value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword) {
      return { kind: 'boolean', literals: [value.kind === ts.SyntaxKind.TrueKeyword] };
    }
    if (ts.isStringLiteral(value)) {
      return { kind: 'string', literals: [value.text] };
    }
    if (ts.isNumericLiteral(value)) {
      return { kind: 'number', literals: [Number(value.text)] };
    }
    if (ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand)) {
      return { kind: 'number', literals: [-Number(value.operand.text)] };
    }
  }
  if (ts.isTypeLiteralNode(type)) {
    return { kind: 'record', fields: schemaFields(type.members, seen) };
  }
  // Only ItemEntity is known to support the scaffold's entity operations.
  if (type.typeName?.text === 'ItemEntity') {
    return { kind: 'entity', type: 'ItemEntity' };
  }
  const node = referencedType(type);
  // A narrower view of an entity (`attacker?: CombatInst`) is an entity whatever its type parameters.
  if (node && ts.isInterfaceDeclaration(node) && isEntityView(node)) {
    return { kind: 'entity', type: node.name.text };
  }
  if (!node || node.typeParameters || seen.has(node)) {
    return undefined;
  }
  const next = new Set(seen).add(node);
  return ts.isInterfaceDeclaration(node)
    ? { kind: 'record', fields: schemaFields(node.members, next) }
    : schemaShape(node.type, next);
}

/**
 * Whether an interface is a view of an entity (PrefabInstance or ItemEntity), with the interfaces it extends: it names
 * members of one, and every member it requires is one, as CombatInst does; an optional member may be a prefab's own
 * field. What the project declares for the entity a component or event hands over.
 */
function isEntityView(node, seen = new Set()) {
  if (seen.has(node)) {
    return true;
  }
  seen.add(node);
  const named = node.members.map(member => ({
    name: member.name && ts.isIdentifier(member.name) && member.name.text,
    optional: !!member.questionToken,
  }));
  // Optional members may be a prefab's own fields (`nameoverride?`); what the view requires, an entity has.
  const isEntityMember = ({ name }) => name && entityMemberNames().has(name);
  if (!named.some(isEntityMember) || !named.every(member => member.optional || isEntityMember(member))) {
    return false;
  }
  const path = node.getSourceFile().fileName;
  return (node.heritageClauses ?? []).every(clause =>
    clause.types.every(base => {
      const declaration = ts.isIdentifier(base.expression) && typeDeclaration(path, base.expression.text)?.node;
      return declaration && ts.isInterfaceDeclaration(declaration) && isEntityView(declaration, seen);
    }),
  );
}

/** Reading an optional value and deleting an optional property require different evidence. */
export function schemaFields(members, seen = new Set()) {
  const fields = new Map();
  for (const member of members) {
    if (!ts.isPropertySignature(member) || !member.type || !ts.isIdentifier(member.name)) {
      continue;
    }
    const shape = schemaShape(member.type, seen);
    if (!shape || shape.kind === 'undefined') {
      continue;
    }
    const optional = !!member.questionToken;
    if (shape.kind === 'boolean') {
      const readonly = member.modifiers?.some(m => m.kind === ts.SyntaxKind.ReadonlyKeyword);
      shape.saveFlag = optional && !readonly && (!shape.literals || shape.literals.includes(true));
    }
    fields.set(member.name.text, { ...shape, optional: optional || !!shape.optional });
  }
  return fields;
}

let shapes;
/** The events whose data a pusher has to give, and those it may leave out. */
const required = new Map();
/** Each event's declaration as written: whether the data may be left out, and each field's name and optionality. */
const declarations = new Map();

/** The members of a declared data type: a type literal, or an interface it names. */
function declaredMembers(type) {
  if (ts.isParenthesizedTypeNode(type)) {
    return declaredMembers(type.type);
  }
  if (ts.isTypeLiteralNode(type)) {
    return type.members;
  }
  if (ts.isTypeReferenceNode(type) || ts.isImportTypeNode(type)) {
    const node = referencedType(type);
    return node && ts.isInterfaceDeclaration(node) ? node.members : undefined;
  }
  return undefined;
}

function declaration(member) {
  const parts = ts.isUnionTypeNode(member.type) ? member.type.types : [member.type];
  const values = parts.filter(({ kind }) => !NO_DATA.has(kind));
  const members = values.length === 1 ? declaredMembers(values[0]) : undefined;
  const fields =
    members &&
    new Map(
      members
        .filter(field => ts.isPropertySignature(field) && ts.isIdentifier(field.name))
        .map(field => {
          const types = field.type && ts.isUnionTypeNode(field.type) ? field.type.types : [field.type];
          const optional = !!field.questionToken || types.some(type => type?.kind === ts.SyntaxKind.UndefinedKeyword);
          return [field.name.text, { optional, type: field.type?.getText() ?? 'unknown' }];
        }),
    );
  return { optional: !!member.questionToken || values.length !== parts.length, fields };
}
// Read the pusher's interface and its module augmentations once per extractor run.
function eventShapes() {
  if (shapes) {
    return shapes;
  }
  shapes = new Map();
  const module = new URL('../../packages/componets/src/entityEvents.ts', import.meta.url);
  for (const pkg of ['componets', 'prefab', 'stategraphs']) {
    const root = new URL(`../../packages/${pkg}/src/`, import.meta.url);
    for (const file of readdirSync(root, { recursive: true })) {
      if (!file.endsWith('.ts')) {
        continue;
      }
      const path = new URL(file, root);
      const text = readFileSync(path, 'utf8');
      if (!/interface\s+EntityEventData\b/.test(text)) {
        continue;
      }
      const source = ts.createSourceFile(join('packages', pkg, 'src', file), text, ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isInterfaceDeclaration(node) && node.name.text === 'EntityEventData') {
          for (const member of node.members) {
            if (ts.isPropertySignature(member) && member.type) {
              const shape = schemaShape(member.type);
              if (shape?.kind === 'record') {
                shapes.set(member.name.text, { ...shape, optional: !!member.questionToken || !!shape.optional });
              }
              const parts = ts.isUnionTypeNode(member.type) ? member.type.types : [member.type];
              const isOptional =
                shape?.optional || shape?.kind === 'undefined' || parts.some(({ kind }) => NO_DATA.has(kind));
              required.set(member.name.text, !member.questionToken && !isOptional);
              declarations.set(member.name.text, { ...declaration(member), file: source.fileName });
            }
          }
        }
      }
      if (path.href === module.href) {
        ts.forEachChild(source, visit);
      } else {
        for (const node of source.statements) {
          if (ts.isModuleDeclaration(node) && node.body && new URL(node.name.text + '.ts', path).href === module.href) {
            ts.forEachChild(node.body, visit);
          }
        }
      }
    }
  }
  return shapes;
}

/** Whether PushEvent takes the event without data. One that EntityEventData does not have takes any. */
export function eventNeedsData(event) {
  eventShapes();
  return required.get(event) ?? false;
}

/**
 * The EntityEventData entry of the event as written: `optional` when its data may be left out, `fields` each field's
 * optionality and TS type text (undefined when the entry names no record), `file` the module that declares it.
 * Undefined for an event the interface does not list.
 */
export function eventDeclaration(event) {
  eventShapes();
  return declarations.get(event);
}

/** Whether EntityEventData types the data of the event. */
export function isTypedEvent(event) {
  eventShapes();
  return required.has(event);
}

/** A shared listener can only use fields present with the same kind on every event. */
export function eventPayload(events) {
  const shape = commonShape([...events].map(event => eventShapes().get(event)));
  return (
    shape && {
      ...shape,
      kind: 'event',
      type: [...events].map(eventDataType).join(' | '),
    }
  );
}

/** Profile overrides win. Inspect the same signature the function scaffold imports as LuaSignature. */
export function profileCallback(signatures, name, fn) {
  const source = ts.createSourceFile('schema.ts', signatures, ts.ScriptTarget.Latest);
  const signature = source.statements.find(node => ts.isTypeAliasDeclaration(node) && node.name.text === name)?.type;
  if (!signature || !ts.isFunctionTypeNode(signature)) {
    return {};
  }
  return {
    instance: signature.parameters[0]?.type?.typeName?.text,
    payload: fn.parameters[1] && profilePayload(signature.parameters[1]?.type, fn),
  };
}

function profilePayload(type, fn) {
  if (!type) {
    return undefined;
  }
  if (ts.isTypeReferenceNode(type) && type.typeName.text === 'EntityPersistData') {
    return { kind: 'persist' };
  }
  const events = new Set();
  for (const part of ts.isUnionTypeNode(type) ? type.types : [type]) {
    const key =
      ts.isTypeReferenceNode(part) && part.typeName.text === 'EventData'
        ? part.typeArguments?.[0]
        : ts.isIndexedAccessTypeNode(part) && part.objectType.typeName?.text === 'EntityEventData'
          ? part.indexType
          : undefined;
    if (!key || !ts.isLiteralTypeNode(key) || !ts.isStringLiteral(key.literal)) {
      return undefined;
    }
    events.add(key.literal.text);
  }
  // The signature describes the entry value only. A later Lua assignment may still be a hole.
  const parameter = fn.parameters[1].name;
  let reassigned = false;
  walkLua(fn, node => {
    if (node.type === 'AssignmentStatement' && node.variables.some(target => target.name === parameter)) {
      reassigned = true;
    }
  });
  return reassigned ? undefined : eventPayload(events);
}
