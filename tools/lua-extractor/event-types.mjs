import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

import { eventDataType } from './lua-api-types.mjs';
import { walkLua } from './lua-source.mjs';

const primitives = new Map([
  [ts.SyntaxKind.BooleanKeyword, 'boolean'],
  [ts.SyntaxKind.NumberKeyword, 'number'],
  [ts.SyntaxKind.StringKeyword, 'string'],
]);

const NO_DATA = new Set([ts.SyntaxKind.UndefinedKeyword, ts.SyntaxKind.UnknownKeyword, ts.SyntaxKind.AnyKeyword]);

// Only a literal object (possibly absent) has both known Lua truthiness and known fields.
// Never assume an arbitrary EventData<E> is an object: an unregistered event resolves to unknown.
function objectShape(type) {
  const parts = ts.isUnionTypeNode(type) ? type.types : [type];
  const objects = parts.filter(part => part.kind !== ts.SyntaxKind.UndefinedKeyword);
  if (objects.length !== 1 || !ts.isTypeLiteralNode(objects[0])) {
    return undefined;
  }
  return { optional: parts.length > 1, fields: scalarFields(objects[0].members) };
}

/** Scalar fields and items declared directly on a TS data object. */
export function scalarFields(members) {
  const fields = new Map();
  for (const member of members) {
    // An item inst is the one entity type whose members a scaffold may read whatever pushes the event.
    const kind = member.type?.typeName?.text === 'ItemEntity' ? 'entity' : primitives.get(member.type?.kind);
    if (kind && ts.isPropertySignature(member) && ts.isIdentifier(member.name)) {
      const type = kind === 'entity' ? { type: 'ItemEntity' } : {};
      fields.set(member.name.text, { kind, ...type, optional: !!member.questionToken });
    }
  }
  return fields;
}

let shapes;
/** The events whose data a pusher has to give, and those it may leave out. */
const required = new Map();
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
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
      function visit(node) {
        if (ts.isInterfaceDeclaration(node) && node.name.text === 'EntityEventData') {
          for (const member of node.members) {
            if (ts.isPropertySignature(member) && member.type && !member.questionToken) {
              shapes.set(member.name.text, objectShape(member.type));
            }
            if (ts.isPropertySignature(member) && member.type) {
              const parts = ts.isUnionTypeNode(member.type) ? member.type.types : [member.type];
              const isOptional = parts.some(({ kind }) => NO_DATA.has(kind));
              required.set(member.name.text, !member.questionToken && !isOptional);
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

/** Whether EntityEventData types the data of the event. */
export function isTypedEvent(event) {
  eventShapes();
  return required.has(event);
}

/** A shared listener can only use fields present with the same kind on every event. */
export function eventPayload(events) {
  const types = [...events].map(event => eventShapes().get(event));
  if (!types.length || types.some(type => !type)) {
    return undefined;
  }
  const fields = new Map();
  for (const [name, { kind, type }] of types[0].fields) {
    const members = types.map(type => type.fields.get(name));
    if (members.every(member => member?.kind === kind)) {
      fields.set(name, { kind, ...(type ? { type } : {}), optional: members.some(member => member.optional) });
    }
  }
  return {
    kind: 'event',
    type: [...events].map(eventDataType).join(' | '),
    optional: types.some(type => type.optional),
    fields,
  };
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
