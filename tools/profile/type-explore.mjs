// Exploration plans: for each function no scenario called, the arguments the type run builds to call it once
// (runtime/types.lua `explore`). A plan reads the types the first run merged: a declaration, the runtime samples or
// the static flow. Only values the sandbox can stand in for are built; anything else is passed as nil.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

import { stateAPI } from '../lua-extractor/state-api.mjs';
import { componentMethod, ownerMember, referencedType } from '../lua-extractor/ts-components.mjs';

export const ENTITY = /(?:^EntityScript|Inst|Instance|Entity|^Worker)$/;
const MAX_DEPTH = 3;

/** Split a type text at its top-level `|`. */
export function members(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{<'.includes(c)) {
      depth++;
    } else if (')]}'.includes(c) || (c === '>' && text[i - 1] !== '=')) {
      depth--;
    } else if (c === '|' && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

/** The fields of a `{ a: T; b?: U }` text: the required ones, as [name, type]. */
function fields(text) {
  const body = text.slice(1, -1).trim();
  const out = [];
  let depth = 0;
  let start = 0;
  const add = part => {
    const match = /^("[^"]*"|[\w$]+)(\??):\s*(.*)$/s.exec(part.trim());
    if (match && !match[2]) {
      out.push([match[1].replace(/^"|"$/g, ''), match[3]]);
    }
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if ('([{<'.includes(c)) {
      depth++;
    } else if (')]}'.includes(c) || (c === '>' && body[i - 1] !== '=')) {
      depth--;
    } else if (c === ';' && depth === 0) {
      add(body.slice(start, i));
      start = i + 1;
    }
  }
  add(body.slice(start));
  return out;
}

let eventMembers;
/** EntityEventData's member type nodes by event, from the interface and its module augmentations. */
function eventType(name) {
  if (!eventMembers) {
    eventMembers = new Map();
    for (const pkg of ['componets', 'prefab', 'stategraphs']) {
      const root = new URL(`../../packages/${pkg}/src/`, import.meta.url);
      for (const file of readdirSync(root, { recursive: true })) {
        if (!file.endsWith('.ts')) {
          continue;
        }
        const text = readFileSync(new URL(file, root), 'utf8');
        if (!/interface\s+EntityEventData\b/.test(text)) {
          continue;
        }
        const source = ts.createSourceFile(join('packages', pkg, 'src', file), text, ts.ScriptTarget.Latest, true);
        const visit = node => {
          if (ts.isInterfaceDeclaration(node) && node.name.text === 'EntityEventData') {
            for (const member of node.members) {
              if (ts.isPropertySignature(member) && member.type && !eventMembers.has(member.name.getText())) {
                eventMembers.set(member.name.getText(), member.type);
              }
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(source);
      }
    }
  }
  return eventMembers.get(name);
}

/** A spec from a TS type node. */
function nodeSpec(node, entity, depth) {
  if (!node || depth > MAX_DEPTH) {
    return {};
  }
  if (ts.isParenthesizedTypeNode(node) || ts.isTypeOperatorNode(node)) {
    return nodeSpec(node.type, entity, depth);
  }
  if (ts.isUnionTypeNode(node)) {
    const [first] = node.types.filter(
      part => part.kind !== ts.SyntaxKind.UndefinedKeyword && part.literal?.kind !== ts.SyntaxKind.NullKeyword,
    );
    return nodeSpec(first, entity, depth);
  }
  switch (node.kind) {
    case ts.SyntaxKind.NumberKeyword:
      return { number: 1 };
    case ts.SyntaxKind.StringKeyword:
      return { string: 'auto' };
    case ts.SyntaxKind.BooleanKeyword:
      return { boolean: true };
  }
  if (ts.isLiteralTypeNode(node)) {
    const { literal } = node;
    if (ts.isStringLiteral(literal)) {
      return { string: literal.text };
    }
    if (ts.isNumericLiteral(literal)) {
      return { number: Number(literal.text) };
    }
    if (literal.kind === ts.SyntaxKind.TrueKeyword || literal.kind === ts.SyntaxKind.FalseKeyword) {
      return { boolean: literal.kind === ts.SyntaxKind.TrueKeyword };
    }
    return {};
  }
  if (ts.isArrayTypeNode(node)) {
    return { table: { fields: {}, items: [nodeSpec(node.elementType, 'other', depth + 1)] } };
  }
  if (ts.isTypeLiteralNode(node) || ts.isInterfaceDeclaration(node)) {
    const fieldSpecs = {};
    for (const member of node.members) {
      if (ts.isPropertySignature(member) && member.type && !member.questionToken) {
        fieldSpecs[member.name.getText()] = nodeSpec(member.type, 'other', depth + 1);
      }
    }
    return { table: { fields: fieldSpecs, items: [] } };
  }
  const name = ts.isTypeReferenceNode(node)
    ? node.typeName.getText()
    : ts.isImportTypeNode(node)
      ? node.qualifier?.getText()
      : undefined;
  if (!name) {
    return {};
  }
  if (/^(?:Readonly)?Vector3$/.test(name)) {
    return { point: true };
  }
  if (ENTITY.test(name)) {
    return { entity };
  }
  const declaration = referencedType(node);
  if (declaration && ts.isInterfaceDeclaration(declaration)) {
    return nodeSpec(declaration, entity, depth + 1);
  }
  if (declaration && ts.isTypeAliasDeclaration(declaration) && !declaration.typeParameters) {
    return nodeSpec(declaration.type, entity, depth + 1);
  }
  return {};
}

/** A spec from a merged type text; `entity` is the stand-in an entity takes there ("self" or "other"). */
function typeSpec(text, entity = 'other', depth = 0) {
  if (!text || depth > MAX_DEPTH) {
    return {};
  }
  const [first] = members(text).filter(part => part !== 'undefined' && part !== 'nil');
  if (!first) {
    return {};
  }
  if (first.startsWith('(') && first.endsWith(')[]')) {
    return { table: { fields: {}, items: [typeSpec(first.slice(1, -3), 'other', depth + 1)] } };
  }
  if (first.startsWith('(') && first.endsWith(')')) {
    return typeSpec(first.slice(1, -1), entity, depth);
  }
  if (first.startsWith('{')) {
    const fieldSpecs = Object.fromEntries(
      fields(first).map(([name, type]) => [name, typeSpec(type, 'other', depth + 1)]),
    );
    return { table: { fields: fieldSpecs, items: [] } };
  }
  const event = /^EventData<'([^']+)'>$/.exec(first);
  if (event) {
    return nodeSpec(eventType(event[1]), 'other', depth);
  }
  if (first.startsWith('function@')) {
    return { fn: first.slice('function@'.length) };
  }
  if (first === 'number') {
    return { number: 1 };
  }
  if (first === 'string') {
    return { string: 'auto' };
  }
  if (first === 'boolean' || first === 'true') {
    return { boolean: true };
  }
  if (first === 'false') {
    return { boolean: false };
  }
  if (/^'.*'$|^".*"$/.test(first)) {
    return { string: first.slice(1, -1) };
  }
  if (/^-?\d+(\.\d+)?$/.test(first)) {
    return { number: Number(first) };
  }
  if (/^(?:Readonly)?Vector3$/.test(first)) {
    return { point: true };
  }
  return ENTITY.test(first) ? { entity } : {};
}

/**
 * A parameter named `inst` whose type builds nothing (unknown, or only nil seen) is an entity, the Lua convention the
 * contracts also read.
 */
function parameterSpec({ name, type }, i) {
  const entity = i === 0 ? 'self' : 'other';
  const spec = typeSpec(type, entity);
  return name === 'inst' && !Object.keys(spec).length ? { entity } : spec;
}

/** A `Class(base, function(self, ...))` constructor: an unnamed function whose first parameter is `self`. */
const isConstructor = fn => fn.params[0]?.name === 'self' && fn.name.startsWith('function@');

/**
 * Plans for the functions the first run did not call in the profile's own files: its prefab files first, then
 * stategraphs, then brains and behaviours, then components. Shared library files are left to the calls these make.
 * A colon method (`method`) runs on a fresh instance of its class and a constructor (`construct`) builds one;
 * `args` leave out `self`. `constructors` has every constructor's arguments by `<file>:<line>:<last>`.
 */
export function explorationPlans(functions, prefabFiles) {
  const own = new Set(prefabFiles);
  const rank = ({ file }) =>
    own.has(file)
      ? 0
      : /^stategraphs\//.test(file)
        ? 1
        : /^(brains|behaviours)\//.test(file)
          ? 2
          : /^components\//.test(file)
            ? 3
            : undefined;
  const methodArgs = fn => fn.params.slice(1).map((param, i) => parameterSpec(param, i + 1));
  const plans = functions
    .filter(fn => !fn.calls && rank(fn) !== undefined)
    .sort((a, b) => rank(a) - rank(b))
    .map(fn => {
      const plan = { id: fn.id, file: fn.file, line: fn.line, last: fn.last };
      if (isConstructor(fn)) {
        return { ...plan, construct: true, args: [] };
      }
      return fn.params[0]?.name === 'self'
        ? { ...plan, method: true, args: methodArgs(fn) }
        : { ...plan, args: fn.params.map(parameterSpec) };
    });
  // The first argument after self is the constructed entity when it is one, as in Brain(inst) or Combat(inst).
  const constructors = Object.fromEntries(
    functions
      .filter(isConstructor)
      .map(fn => [`${fn.file}:${fn.line}:${fn.last}`, fn.params.slice(1).map((param, i) => parameterSpec(param, i))]),
  );
  return { plans, constructors };
}

/** The recorder's proxy targets: the state-api.mjs receiver of each and the TS class that declares its methods. */
const RECEIVERS = {
  inst: ['EntityScript', 'PrefabInstance'],
  entity: ['entity'],
  sg: ['sg', 'StateGraphInstance'],
  AnimState: ['AnimState', 'InstanceAnimState'],
  SoundEmitter: ['SoundEmitter', 'SoundEmitter'],
  Physics: ['Physics', 'PhysicsState'],
  Transform: ['Transform'],
  Light: ['Light'],
  Follower: ['Follower'],
  DynamicShadow: ['DynamicShadow'],
  MiniMapEntity: ['MiniMapEntity'],
  Network: ['Network'],
};

/** A method's declared result type: a type text, '' for none, or undefined when nothing declares the method. */
function declaredResult(target, method) {
  const component = /^components\.(\w+)$/.exec(target)?.[1];
  if (component) {
    const member = componentMethod(component, method);
    return member && !member.private ? (member.returnType ?? '') : undefined;
  }
  const [receiver, owner] = RECEIVERS[target] ?? [];
  const api = receiver && stateAPI(receiver, method);
  if (api) {
    const member = api.tsOwner && ownerMember(api.tsOwner);
    return api.result ? (member?.returnType ?? member?.type ?? api.result.valueType ?? '') : '';
  }
  const member = owner && ownerMember(`${owner}.${method}`);
  // A property is a field the sandbox leaves nil, not a method.
  return member && !member.private && member.returnType !== undefined ? member.returnType : undefined;
}

/**
 * The spec of what an exploration stand-in for `target`'s `method` returns (runtime/types.lua `stand_ins`): built
 * from the TS declaration of the method, {} when it returns nothing, or undefined when nothing declares it.
 */
export function stubSpec(target, method) {
  const type = declaredResult(target, method);
  if (type === undefined) {
    return undefined;
  }
  if (type.includes(' is ')) {
    return { boolean: true };
  }
  return ['', 'void', 'undefined'].includes(type) ? {} : typeSpec(type);
}
