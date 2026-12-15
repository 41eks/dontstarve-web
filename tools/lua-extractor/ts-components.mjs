import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * The ported TS component classes, read from their source. Component ports keep the Lua class and method names and
 * the Lua parameters without `self` (AGENTS.md), so a Lua `inst.components.<id>:Method(...)` call has a TS counterpart
 * when the class named like the component has a method of that name that accepts as many arguments.
 */
export const COMPONENT_DIRECTORIES = ['packages/componets/src', 'packages/prefab/src/components'];

const root = fileURLToPath(new URL('../../', import.meta.url));

/** A declared type on one line, without `import('…').` qualifiers; a signal is the value it holds. */
function typeText(type) {
  const text = type
    .getText()
    .replace(/import\([^)]*\)\./g, '')
    .replace(/\s+/g, ' ')
    .replace(/([<[(]) | ([>\])])/g, '$1$2')
    .replace(/,(?=[>\])])/g, '');
  return /^(?:Readonly)?Signal<(.*)>$/.exec(text)?.[1] ?? text;
}
/** A function type the same file names, such as `LuaFn<[inst: Inst], void>` behind `OnPickupFn`, spelled out. */
function namedType(type) {
  const name = ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) ? type.typeName.text : undefined;
  const alias = name && type.getSourceFile().statements.find(s => ts.isTypeAliasDeclaration(s) && s.name.text === name);
  return alias && alias.type.getText().length <= 160 ? `${typeText(type)} = ${typeText(alias.type)}` : typeText(type);
}
function parameterText(p) {
  const optional = p.questionToken || p.initializer ? '?' : '';
  const type = p.type ? typeText(p.type) : p.initializer ? initializerType(p.initializer) : 'unknown';
  return `${p.dotDotDotToken ? '...' : ''}${p.name.getText().replace(/\s+/g, ' ')}${optional}: ${type}`;
}
function initializerType(node) {
  return ts.isNumericLiteral(node)
    ? 'number'
    : ts.isStringLiteral(node)
      ? 'string'
      : [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(node.kind)
        ? 'boolean'
        : 'unknown';
}
/** The fields a class declares, its getters and its constructor's parameter properties: name → type text. */
function classProperties(node) {
  const properties = new Map();
  const add = (name, type, initializer) => {
    const text = type ? namedType(type) : initializer ? initializerType(initializer) : 'unknown';
    if (ts.isIdentifier(name) && text !== 'unknown') {
      properties.set(name.text, text);
    }
  };
  for (const member of node.members) {
    if (ts.isPropertyDeclaration(member) || ts.isGetAccessorDeclaration(member)) {
      add(member.name, member.type, member.initializer);
    } else if (ts.isConstructorDeclaration(member)) {
      member.parameters.filter(p => p.modifiers?.length).forEach(p => add(p.name, p.type, p.initializer));
    }
  }
  return properties;
}

/**
 * Whether a getter only reads: a call, a construction or an assignment in its body may do more (`get physics()`), and so
 * may another getter of the class it goes through.
 */
function onlyReads(getter, seen = new Set()) {
  seen.add(getter);
  let pure = getter.body !== undefined;
  const visit = node => {
    const unary = ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node);
    if (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isDeleteExpression(node) ||
      (unary && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
    ) {
      pure = false;
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
      const through = getter.parent.members.find(
        member => ts.isGetAccessorDeclaration(member) && member.name.getText() === node.name.text,
      );
      pure &&= !through || seen.has(through) || onlyReads(through, seen);
    }
    ts.forEachChild(node, visit);
  };
  visit(getter);
  return pure;
}

/**
 * How TS reads each field: `signal` fields hold their value in `.value`, and a `private` one is out of reach outside the
 * class. Left out are a field whose declaration names neither a type nor a recognizable initializer, and a getter whose
 * body does more than read, since a draft must not add an effect the Lua read does not have.
 */
function classFields(node) {
  const fields = new Map();
  const add = (member, type, initializer) => {
    const created = initializer && ts.isCallExpression(initializer) && initializer.expression.getText();
    const signal = type
      ? /^(?:(?:Readonly|Writable|Lazy)?Signal|Memo)</.test(type.getText())
      : /^(?:createSignal|createMemo|readonlySignal)$/.test(created || '');
    if (type || signal || (initializer && initializerType(initializer) !== 'unknown')) {
      const hidden = ts.ModifierFlags.Private | ts.ModifierFlags.Protected;
      fields.set(member.name.getText(), { signal, private: (ts.getCombinedModifierFlags(member) & hidden) !== 0 });
    }
  };
  for (const member of node.members) {
    if (ts.isPropertyDeclaration(member) || (ts.isGetAccessorDeclaration(member) && onlyReads(member))) {
      add(member, member.type, member.initializer);
    } else if (ts.isConstructorDeclaration(member)) {
      member.parameters.filter(p => p.modifiers?.length).forEach(p => add(p, p.type, p.initializer));
    }
  }
  return fields;
}

/** The declared fields classFields leaves out. */
function unreadableFields(node) {
  const fields = classFields(node);
  const names = node.members
    .filter(member => ts.isPropertyDeclaration(member) || ts.isGetAccessorDeclaration(member))
    .map(member => member.name.getText());
  return new Set(names.filter(name => !fields.has(name)));
}

/** The fields a class declares with `?`. */
const optionalProperties = node =>
  new Set(node.members.filter(m => ts.isPropertyDeclaration(m) && m.questionToken).map(m => m.name.getText()));

/** Each public, non-static method: the arguments it requires and accepts (Infinity after a rest parameter). */
function classMethods(node) {
  const methods = new Map();
  for (const member of node.members) {
    if (!ts.isMethodDeclaration(member) || !member.body || !ts.isIdentifier(member.name)) {
      continue;
    }
    const modifiers = ts.getCombinedModifierFlags(member);
    if (modifiers & (ts.ModifierFlags.Static | ts.ModifierFlags.Protected)) {
      continue;
    }
    const params = member.parameters;
    const required = params.filter(p => !p.questionToken && !p.initializer && !p.dotDotDotToken).length;
    const accepted = params.some(p => p.dotDotDotToken) ? Infinity : params.length;
    // An overload or a repeated name keeps the widest signature.
    const previous = methods.get(member.name.text);
    methods.set(member.name.text, {
      required: Math.min(required, previous?.required ?? Infinity),
      accepted: Math.max(accepted, previous?.accepted ?? 0),
      private: (modifiers & ts.ModifierFlags.Private) !== 0,
      returnType: member.type?.getText(),
      types: params.map(p => p.type && typeText(p.type) + (p.questionToken ? ' | nil' : '')),
      signature: `(${params.map(parameterText).join(', ')})${member.type ? ': ' + typeText(member.type) : ''}`,
    });
  }
  return methods;
}

let index;
/** Lower-case class name → the classes so named, each with its file and methods. */
function componentIndex() {
  if (index) {
    return index;
  }
  index = new Map();
  for (const directory of COMPONENT_DIRECTORIES) {
    for (const name of readdirSync(join(root, directory))) {
      if (!name.endsWith('.ts') || name.endsWith('.d.ts')) {
        continue;
      }
      const path = directory + '/' + name;
      const source = ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true);
      for (const statement of source.statements) {
        if (
          ts.isClassDeclaration(statement) &&
          statement.name &&
          statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
          const key = statement.name.text.toLowerCase();
          const entry = {
            className: statement.name.text,
            path,
            methods: classMethods(statement),
            properties: classProperties(statement),
            fields: classFields(statement),
            unreadable: unreadableFields(statement),
            optional: optionalProperties(statement),
          };
          index.set(key, [...(index.get(key) ?? []), entry]);
        }
      }
    }
  }
  return index;
}

/**
 * The TS class for a Lua component: its owner name (`Container`, or the id `container` before anything registered the
 * spelling) matched without case. With several such classes, the one in `<id>.ts` wins; otherwise there is none.
 */
export function componentClass(owner) {
  if (owner === undefined) {
    return undefined;
  }
  const key = owner.toLowerCase();
  const classes = componentIndex().get(key) ?? [];
  const chosen = classes.length === 1 ? classes : classes.filter(entry => basename(entry.path, '.ts') === key);
  return chosen.length === 1 ? chosen[0] : undefined;
}

/** The TS method a Lua component method call maps to: `{ className, path, required, accepted, private }`. */
export function componentMethod(owner, method) {
  const entry = componentClass(owner);
  const found = entry?.methods.get(method);
  return found && { className: entry.className, path: entry.path, ...found };
}

/** The project classes state-api.mjs names as a `tsOwner` besides the components, and the bases they inherit from. */
const OWNER_FILES = {
  PrefabInstance: 'packages/prefab/src/prefabInstance.ts',
  ItemEntity: 'packages/inventory/src/entity.ts',
  InstanceAnimState: 'packages/prefab/src/instanceAnimState.ts',
  AnimState: 'packages/animation/src/animState.ts',
  SpriteState: 'packages/display/src/spriteState.ts',
  SoundEmitter: 'packages/prefab/src/soundEmitter.ts',
  MiniMapState: 'packages/map/src/minimapState.ts',
  PhysicsState: 'packages/componets/src/physicsState.ts',
  StateGraphInstance: 'packages/stategraphs/src/stategraph.ts',
};
const owners = new Map();
function ownerClass(name) {
  if (!Object.hasOwn(OWNER_FILES, name)) {
    return undefined;
  }
  if (!owners.has(name)) {
    const path = OWNER_FILES[name];
    const source = ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true);
    const node = source.statements.find(s => ts.isClassDeclaration(s) && s.name?.text === name);
    if (!node) {
      throw new Error(`${path} declares no class ${name}`);
    }
    const base = node.heritageClauses?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
    owners.set(name, {
      methods: classMethods(node),
      properties: classProperties(node),
      fields: classFields(node),
      base: base?.expression.getText(),
    });
  }
  return owners.get(name);
}

/** How PrefabInstance declares a field (see classFields), or undefined when it declares none of that name. */
export function entityField(name) {
  return ownerClass('PrefabInstance').fields.get(name);
}

/** The member a `tsOwner` such as `PrefabInstance.addTag` names: a method's signature and arity, or a field's `type`. */
export function ownerMember(tsOwner) {
  const [, className, name] = /^(\w+)\.(\w+)$/.exec(tsOwner) ?? [];
  for (let entry = className && ownerClass(className); entry; entry = entry.base && ownerClass(entry.base)) {
    const type = entry.properties.get(name);
    const member = entry.methods.get(name) ?? (type && { type });
    if (member) {
      return member;
    }
  }
  return undefined;
}
