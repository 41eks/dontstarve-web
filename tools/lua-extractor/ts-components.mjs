import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * The ported TS component classes, read from their source. Component ports keep the Lua class and method names and
 * the Lua parameters without `self` (AGENTS.md), so a Lua `inst.components.<id>:Method(...)` call has a TS counterpart
 * when the class named like the component has a method of that name that accepts as many arguments.
 */
const COMPONENT_DIRECTORIES = ['packages/componets/src', 'packages/prefab/src/components'];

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
 * How TS reads each field: `signal` fields hold their value in `.value`, and a `private` one is out of reach outside the
 * class. A field whose declaration names neither a type nor a recognizable initializer is left out. Getters count as
 * reads: those that create something on first use (`physics`, `AnimState`) leave the entity's state as it was. `write` is
 * how the class itself gives it a value: `assign`, also through an `accessor`, or `set` for a signal that has it.
 */
function classFields(node) {
  const fields = new Map();
  const accessors = new Set(node.members.filter(ts.isSetAccessorDeclaration).map(member => member.name.getText()));
  const writeOf = (member, type, signal, created) => {
    if (ts.isGetAccessorDeclaration(member)) {
      return accessors.has(member.name.getText()) ? 'accessor' : undefined;
    }
    if (signal) {
      return (type ? /^Signal</.test(type.getText()) : created === 'createSignal') ? 'set' : undefined;
    }
    return ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Readonly ? undefined : 'assign';
  };
  const add = (member, type, initializer) => {
    const created = initializer && ts.isCallExpression(initializer) && initializer.expression.getText();
    const signal = type
      ? /^(?:(?:Readonly|Writable|Lazy)?Signal|Memo)</.test(type.getText())
      : /^(?:createSignal|createMemo|readonlySignal)$/.test(created || '');
    if (type || signal || (initializer && initializerType(initializer) !== 'unknown')) {
      const hidden = ts.ModifierFlags.Private | ts.ModifierFlags.Protected;
      fields.set(member.name.getText(), {
        signal,
        private: (ts.getCombinedModifierFlags(member) & hidden) !== 0,
        write: writeOf(member, type, signal, created),
      });
    }
  };
  for (const member of node.members) {
    if (ts.isPropertyDeclaration(member) || ts.isGetAccessorDeclaration(member)) {
      add(member, member.type, member.initializer);
    } else if (ts.isConstructorDeclaration(member)) {
      member.parameters.filter(p => p.modifiers?.length).forEach(p => add(p, p.type, p.initializer));
    }
  }
  return fields;
}

/** The fields classFields finds, each with its declared `type` (a signal's is that of its value) and `optional`. */
export function declaredFields(node) {
  const types = classProperties(node);
  const optional = optionalProperties(node);
  return new Map(
    [...classFields(node)].map(([name, field]) => [
      name,
      { ...field, type: types.get(name)?.split(' = ')[0], optional: optional.has(name) },
    ]),
  );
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

/** A type parameter, and what any argument for it is: its default, or else its constraint. */
const boundOf = type => ({
  name: type.name.text,
  bound: type.default?.getText() ?? type.constraint?.getText(),
});

/** Each public, non-static method: the arguments it requires and accepts (Infinity after a rest parameter). */
function classMethods(node, overloads) {
  const methods = new Map();
  for (const member of node.members) {
    if (!ts.isMethodDeclaration(member) || (!member.body && !overloads) || !ts.isIdentifier(member.name)) {
      continue;
    }
    const modifiers = ts.getCombinedModifierFlags(member);
    if (modifiers & (ts.ModifierFlags.Static | ts.ModifierFlags.Protected)) {
      continue;
    }
    const params = member.parameters;
    const required = params.filter(p => !p.questionToken && !p.initializer && !p.dotDotDotToken).length;
    const accepted = params.some(p => p.dotDotDotToken) ? Infinity : params.length;
    const signature = `(${params.map(parameterText).join(', ')})${member.type ? ': ' + typeText(member.type) : ''}`;
    if (!member.body) {
      // A public overload may express the relationship between receiver and callback
      // that the implementation erases (ListenForEvent stores both as one listener).
      const types = member.typeParameters?.map(type => typeText(type));
      const prefix = types ? '<' + types.join(', ') + '>' : '';
      const variants = overloads.get(member.name.text) ?? [];
      variants.push({ required, accepted, signature: prefix + signature });
      overloads.set(member.name.text, variants);
      continue;
    }
    // A repeated implementation keeps the widest arity.
    const previous = methods.get(member.name.text);
    methods.set(member.name.text, {
      required: Math.min(required, previous?.required ?? Infinity),
      accepted: Math.max(accepted, previous?.accepted ?? 0),
      private: (modifiers & ts.ModifierFlags.Private) !== 0,
      returnType: member.type?.getText(),
      // The method's and its class's type parameters: a return type that names one depends on the call.
      typeParameters: [...(node.typeParameters ?? []), ...(member.typeParameters ?? [])].map(boundOf),
      types: params.map(p => p.type && typeText(p.type) + (p.questionToken ? ' | nil' : '')),
      signature,
    });
  }
  return methods;
}

/**
 * The arguments a scaffold has to write for the type parameters without a default: the entity type, or `any` when one
 * of them is constrained to something else, which only the port can name.
 */
function typeArguments(node) {
  const required = (node.typeParameters ?? []).filter(parameter => !parameter.default);
  const open = required.every(({ constraint }) => !constraint || constraint.getText() === 'PrefabInstance');
  return required.map(() => (open ? 'PrefabInstance' : 'any'));
}

let index;
/** Lower-case class name → the classes so named, each with its file and methods. */
/** What componentClass answers for a class declaration of the module `path`. */
function classEntry(statement, path) {
  return {
    className: statement.name.text,
    path,
    typeArguments: typeArguments(statement),
    methods: classMethods(statement),
    properties: classProperties(statement),
    fields: classFields(statement),
    unreadable: unreadableFields(statement),
    optional: optionalProperties(statement),
  };
}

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
          index.set(key, [...(index.get(key) ?? []), classEntry(statement, path)]);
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

/**
 * The type of a Lua component in `inst.components`: `{ className, path, typeArguments }` of its class, or of the one its
 * file exports under the component's name, as inventory.ts does with `export { CreatureInventory as Inventory }`.
 */
export function componentType(component) {
  const found = componentClass(component);
  if (found) {
    return found;
  }
  for (const directory of COMPONENT_DIRECTORIES) {
    const path = `${directory}/${component}.ts`;
    if (existsSync(join(root, path))) {
      const exported = readFileSync(join(root, path), 'utf8').matchAll(/\bexport \{([^}]*)\} from/g);
      const names = [...exported].flatMap(([, list]) => list.split(',').map(name => name.trim().split(' as ').at(-1)));
      const className = names.find(name => name.toLowerCase() === component.toLowerCase());
      if (className) {
        return { className, path, typeArguments: [] };
      }
    }
  }
  return undefined;
}

/** The module `path` (`packages/componets/src/sanity.ts`) as the port of the Lua `file` imports it. */
export function componentModule(path, file) {
  const folder = /^\w+\//.exec(file)?.[0];
  const own = {
    'components/': 'packages/componets/src/',
    'prefabs/': 'packages/prefab/src/',
    'behaviours/': 'packages/behaviours/src/',
  }[folder];
  const module = path.replace(/\.ts$/, '');
  return own && module.startsWith(own) ? `./${module.slice(own.length)}` : module.replace(/^packages\//, '../../');
}

const sources = new Map();
function sourceOf(path) {
  if (!sources.has(path)) {
    const text = readFileSync(join(root, path), 'utf8');
    sources.set(path, ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  }
  return sources.get(path);
}

/** The project module that `path` imports `name` from, or exports it from as `export type { X } from './x'` does. */
function importedFrom(source, path, name) {
  const from = source.statements.find(
    s =>
      (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) &&
      s.moduleSpecifier?.text.startsWith('.') &&
      (s.importClause?.namedBindings ?? s.exportClause)?.elements?.some(element => element.name.text === name),
  );
  const target = from && join(path, '..', `${from.moduleSpecifier.text}.ts`);
  return target && existsSync(join(root, target)) ? target : undefined;
}

/** The members of `type FloaterSize = 'small' | 'med'` that a module declares or imports, or undefined for another type. */
function literalUnion(path, name) {
  const source = sourceOf(path);
  const alias = source.statements.find(s => ts.isTypeAliasDeclaration(s) && s.name.text === name);
  if (alias) {
    const types = ts.isUnionTypeNode(alias.type) ? [...alias.type.types] : [];
    return types.length && types.every(type => ts.isLiteralTypeNode(type)) ? types.map(typeText) : undefined;
  }
  const target = importedFrom(source, path, name);
  return target && literalUnion(target, name);
}

/**
 * The strings of a type that lists them, as `'shatter'` and `` `collapse_${'small' | 'big'}` `` do; undefined for another
 * type.
 */
function stringLiterals(type) {
  if (ts.isParenthesizedTypeNode(type)) {
    return stringLiterals(type.type);
  }
  if (ts.isUnionTypeNode(type)) {
    const members = type.types.map(stringLiterals);
    return members.includes(undefined) ? undefined : members.flat();
  }
  if (ts.isLiteralTypeNode(type)) {
    return ts.isStringLiteralLike(type.literal) ? [type.literal.text] : undefined;
  }
  if (!ts.isTemplateLiteralTypeNode(type)) {
    return undefined;
  }
  let texts = [type.head.text];
  for (const { type: part, literal } of type.templateSpans) {
    const members = stringLiterals(part);
    if (!members) {
      return undefined;
    }
    texts = texts.flatMap(text => members.map(member => text + member + literal.text));
  }
  return texts;
}

/** Whether the string `value`, undefined for one not known, is of the type of a parameter; undefined where that is not known. */
function takesString(type, value) {
  if (type?.kind === ts.SyntaxKind.StringKeyword) {
    return true;
  }
  const literals = type && value !== undefined ? stringLiterals(type) : undefined;
  return literals?.includes(value);
}

/**
 * Only an explicit return annotation on an exported, non-generic function is a contract. Of an overloaded one it is that
 * of the first overload that takes `first`, the string the call passes first. Where that is not known, or an overload
 * before it may take the string too, it is that of the implementation, which covers what each overload returns.
 */
export function exportedReturnType(path, name, first) {
  const declarations = sourceOf(path).statements.filter(
    node =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === name &&
      ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export,
  );
  const implementations = declarations.filter(node => node.body);
  const [fn] = implementations;
  if (implementations.length !== 1 || declarations.some(node => node.typeParameters)) {
    return undefined;
  }
  const taken = declarations
    .filter(node => !node.body)
    .map(node => ({ node, takes: takesString(node.parameters[0]?.type, first) }))
    .find(({ takes }) => takes !== false);
  const { type } = taken?.takes && first !== undefined ? taken.node : fn;
  return type && typeText(type);
}

/**
 * A method that the exported interface `name` of the module `path` declares, as declaredResult reads a class method:
 * its arity and return type. Undefined for an overloaded or generic one.
 */
export function interfaceMethod(path, name, method) {
  const node = sourceOf(path).statements.find(s => ts.isInterfaceDeclaration(s) && s.name.text === name);
  const members = node?.members.filter(m => ts.isMethodSignature(m) && m.name.getText() === method) ?? [];
  const [member] = members.length === 1 ? members : [];
  if (!member || member.typeParameters || !member.type) {
    return undefined;
  }
  const params = member.parameters;
  return {
    required: params.filter(p => !p.questionToken && !p.initializer && !p.dotDotDotToken).length,
    accepted: params.some(p => p.dotDotDotToken) ? Infinity : params.length,
    returnType: typeText(member.type),
    typeParameters: [],
  };
}

/**
 * The parameters of a function that the module `path` exports: the members of each one's type, with `undefined` for an
 * `optional` one. Undefined for a generic function and one with a rest parameter.
 */
export function exportedParameters(path, name) {
  let fn;
  for (const statement of sourceOf(path).statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
      fn = statement;
    } else if (ts.isVariableStatement(statement)) {
      const declaration = statement.declarationList.declarations.find(({ name: id }) => id.getText() === name);
      fn = declaration?.initializer ?? fn;
    }
  }
  if (!fn?.parameters || fn.typeParameters || fn.parameters.some(p => p.dotDotDotToken)) {
    return undefined;
  }
  return fn.parameters.map(p => {
    const optional = !!(p.questionToken || p.initializer);
    const declared = p.type && ts.isUnionTypeNode(p.type) ? [...p.type.types] : p.type ? [p.type] : [];
    const types = declared.flatMap(type => literalUnion(path, type.getText()) ?? [typeText(type)]);
    if (!types.length) {
      types.push(p.initializer ? initializerType(p.initializer) : 'unknown');
    }
    return { optional, types: optional && !types.includes('undefined') ? [...types, 'undefined'] : types };
  });
}

function localDeclaration(source, name) {
  return source.statements.find(
    s => (ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s)) && s.name.text === name,
  );
}

/** The type alias or interface `name` that a module declares or imports: `{ path, node }`. */
export function typeDeclaration(path, name, seen = new Set()) {
  if (seen.has(path)) {
    return undefined;
  }
  seen.add(path);
  const source = sourceOf(path);
  const node = localDeclaration(source, name);
  if (node) {
    return { path, node };
  }
  const target = importedFrom(source, path, name);
  return target && typeDeclaration(target, name, seen);
}

/** Resolve project data types only. Generic arguments would need substitution before reading the members. */
export function referencedType(type) {
  if (type.typeArguments) {
    return undefined;
  }
  const source = type.getSourceFile();
  const path = source?.fileName;
  if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) {
    const name = type.typeName.text;
    const local = source && localDeclaration(source, name);
    if (local || !path?.startsWith('packages/')) {
      return local;
    }
    const target = importedFrom(source, path, name);
    return target && typeDeclaration(target, name)?.node;
  }
  if (
    path?.startsWith('packages/') &&
    ts.isImportTypeNode(type) &&
    !type.isTypeOf &&
    type.qualifier &&
    ts.isIdentifier(type.qualifier)
  ) {
    const specifier = type.argument.literal?.text;
    if (specifier?.startsWith('.')) {
      const target = join(path, '..', specifier + '.ts');
      if (target.startsWith('packages/') && existsSync(join(root, target))) {
        return typeDeclaration(target, type.qualifier.text)?.node;
      }
    }
  }
}

/**
 * `{ parameters, types, returns, strict }` of a function type: how many arguments it gets, their types and the members of
 * its result's type. A LuaFn, which is not `strict`, also takes a function of a narrower entity.
 */
function callbackType(path, type) {
  if (ts.isParenthesizedTypeNode(type)) {
    return callbackType(path, type.type);
  }
  if (ts.isUnionTypeNode(type)) {
    return type.types.map(part => callbackType(path, part)).find(Boolean);
  }
  if (ts.isFunctionTypeNode(type)) {
    return {
      parameters: type.parameters.length,
      returns: typeMembers(path, type.type),
      types: type.parameters.map(p => (p.type ? typeText(p.type) : 'unknown')),
      strict: true,
    };
  }
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) {
    return undefined;
  }
  if (type.typeName.text === 'LuaFn') {
    const [list, result] = type.typeArguments;
    const isList = ts.isTupleTypeNode(list);
    return isList
      ? {
          parameters: list.elements.length,
          types: list.elements.map(element => typeText(ts.isNamedTupleMember(element) ? element.type : element)),
          returns: result ? typeMembers(path, result) : ['void'],
        }
      : undefined;
  }
  const found = typeDeclaration(path, type.typeName.text);
  return found && ts.isTypeAliasDeclaration(found.node) ? callbackType(found.path, found.node.type) : undefined;
}

/**
 * Whether the class's file knows `name` as an alias that does not show what it holds, such as `typeof A | typeof B`,
 * which may be 0.
 */
export function isOpaqueAlias(className, name) {
  const entry = componentClass(className);
  const found = entry && /^\w+$/.test(name) ? typeDeclaration(entry.path, name) : undefined;
  return (
    !!found &&
    ts.isTypeAliasDeclaration(found.node) &&
    /^[(|\s]*(?:typeof|number|string|boolean|bigint)\b/.test(found.node.type.getText())
  );
}

/** The members of a declared type, with those of a union of literals that it names. */
function typeMembers(path, type) {
  const parts = ts.isUnionTypeNode(type) ? [...type.types] : [type];
  return parts.flatMap(part => literalUnion(path, part.getText()) ?? [typeText(part)]);
}

const members = new Map();
/**
 * A public member of a component's class: `{ parameters }` of a method, or `{ types, readonly, typeParameters }` of a
 * field, with the type parameters of the class (see boundOf), and `{ types }` of an accessor.
 * Each parameter and field has its `name`, the members of its declared `types` (`undefined` for an optional one) and, when
 * it takes a function, the `callback` (callbackType). Undefined for a private or overloaded one, and for a signal.
 */
export function componentMember(className, name) {
  const key = `${className}.${name}`;
  if (!members.has(key)) {
    members.set(key, readMember(componentClass(className), name));
  }
  return members.get(key);
}

const classNode = entry =>
  sourceOf(entry.path).statements.find(s => ts.isClassDeclaration(s) && s.name?.text === entry.className);

/**
 * `{ path, parameters }` of a component class's constructor, without the entity it starts with. Each parameter has its
 * `name`, `types`, `optional` and `rest`, as those of componentMember, `named`, the module that exports its type, and
 * `plain` for a string, number or boolean. `defaults` are the defaults of the class's type parameters, as typeArgument.
 */
export function componentConstructor(className) {
  const entry = componentClass(className);
  const node = classNode(entry);
  const generic = new Set(node.typeParameters?.map(parameter => parameter.name.text));
  const constructor = node.members.filter(ts.isConstructorDeclaration).at(-1);
  const parameters = [...(constructor?.parameters ?? [])].slice(1).map(p => {
    const types = p.type
      ? typeMembers(entry.path, p.type)
      : [p.initializer ? initializerType(p.initializer) : 'unknown'];
    const parts = p.type && ts.isUnionTypeNode(p.type) ? [...p.type.types] : [p.type];
    const [reference, ...others] = parts.filter(part => part && part.getText() !== 'undefined');
    const name = !others.length && reference && ts.isTypeReferenceNode(reference) ? reference.getText() : undefined;
    const found = name && !generic.has(name) && /^\w+$/.test(name) ? exportedType(entry.path, name) : undefined;
    return {
      name: p.name.getText(),
      // A union of literals stays the name that the port can import.
      types: found ? [name, ...(parts.length > 1 ? ['undefined'] : [])] : types,
      optional: !!(p.questionToken || p.initializer),
      rest: !!p.dotDotDotToken,
      named: found,
      plain: !others.length && /^(?:string|number|boolean)$/.test(reference?.getText() ?? ''),
    };
  });
  const defaults = (node.typeParameters ?? []).map(p => p.default && typeArgument(p.default, entry.path));
  return { path: entry.path, parameters, defaults };
}

/** `{ name, path }` of a type argument that code can name, with the module to import it from if it needs one. */
function typeArgument(type, path) {
  const name = ts.isImportTypeNode(type) ? type.qualifier?.getText() : type.getText();
  // typeImports imports the two entities.
  if (/^(?:object|unknown|string|number|boolean|ItemEntity|PrefabInstance)$/.test(name)) {
    return { name };
  }
  const found = /^\w+$/.test(name) && !ts.isImportTypeNode(type) ? exportedType(path, name) : undefined;
  return found && { name, path: found };
}

/** The module that declares and exports the type that `path` calls `name`, or undefined. */
function exportedType(path, name) {
  const source = sourceOf(path);
  const isExported = s =>
    (ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isClassDeclaration(s)) &&
    s.name?.text === name &&
    !s.typeParameters?.some(parameter => !parameter.default) &&
    s.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
  if (source.statements.some(isExported)) {
    return path;
  }
  const target = importedFrom(source, path, name);
  return target && exportedType(target, name);
}

function readMember(entry, name) {
  const node = classNode(entry);
  const constructor = node.members.find(ts.isConstructorDeclaration);
  const found = [...node.members, ...(constructor?.parameters.filter(p => p.modifiers?.length) ?? [])].filter(
    member => member.name?.getText() === name,
  );
  const hidden = ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Static;
  if (!found.length || found.some(member => ts.getCombinedModifierFlags(member) & hidden)) {
    return undefined;
  }
  const generic = new Set(node.typeParameters?.map(parameter => parameter.name.text));
  const describe = ({ type, initializer, questionToken }, isOptional) => {
    const types = type ? typeMembers(entry.path, type) : [initializer ? initializerType(initializer) : 'unknown'];
    return {
      name,
      types: isOptional && !types.includes('undefined') ? [...types, 'undefined'] : types,
      callback: type && callbackType(entry.path, type),
      generic,
      optional: isOptional,
    };
  };
  const [member] = found;
  if (ts.isMethodDeclaration(member)) {
    return found.length > 1
      ? undefined
      : {
          parameters: member.parameters.map(p => ({
            ...describe(p, !!(p.questionToken || p.initializer)),
            name: p.name.getText(),
            rest: !!p.dotDotDotToken,
          })),
        };
  }
  const setter = found.find(ts.isSetAccessorDeclaration);
  if (setter) {
    return describe(setter.parameters[0], false);
  }
  if (ts.isGetAccessorDeclaration(member) || entry.fields.get(name)?.signal || entry.unreadable.has(name)) {
    return undefined;
  }
  const isReadonly = (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Readonly) !== 0;
  // One without a bound is the entity type where a scaffold writes that for it (typeArguments), as Follower's leader is.
  const [open] = typeArguments(node);
  const typeParameters = entityBounds(entry.className, (node.typeParameters ?? []).map(boundOf)).map(
    ({ name, bound }) => ({ name, bound: bound ?? (open === 'PrefabInstance' ? open : undefined) }),
  );
  return { ...describe(member, !!member.questionToken), readonly: isReadonly, typeParameters };
}

/**
 * A public field as code reads it: `{ types, signal }`, also for a getter and for a signal, whose `types` are those of its
 * value. Undefined for a method, and when the class names no type.
 */
export function componentRead(className, name) {
  const entry = componentClass(className);
  const isPublic = member =>
    !(
      ts.getCombinedModifierFlags(member) &
      (ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Static)
    );
  const find = field => classNode(entry).members.find(m => m.name?.getText() === field && !ts.isSetAccessor(m));
  const member = find(name);
  if (member && isPublic(member) && ts.isGetAccessorDeclaration(member)) {
    const signal = !!entry.fields.get(name)?.signal;
    const type = signal ? member.type?.typeArguments?.[0] : member.type;
    return type && { types: typeMembers(entry.path, type), signal };
  }
  if (member && isPublic(member) && ts.isPropertyDeclaration(member) && entry.fields.get(name)?.signal) {
    const types = signalTypes(entry.path, member, find);
    return types && { types, signal: true };
  }
  const { types } = componentMember(className, name) ?? {};
  return types && { types, signal: false };
}

/** The types of a signal's value: those it declares, or those of the signal that `readonlySignal(this.state)` wraps. */
function signalTypes(path, { type, initializer }, find) {
  const declared = type ? type.typeArguments?.[0] : initializer?.typeArguments?.[0];
  if (declared) {
    return typeMembers(path, declared);
  }
  const argument = !type && initializer && ts.isCallExpression(initializer) ? initializer.arguments[0] : undefined;
  if (!argument) {
    return undefined;
  }
  if (ts.isPropertyAccessExpression(argument) && argument.expression.kind === ts.SyntaxKind.ThisKeyword) {
    const wrapped = find(argument.name.text);
    return wrapped && ts.isPropertyDeclaration(wrapped) ? signalTypes(path, wrapped, find) : undefined;
  }
  const value = ts.isPrefixUnaryExpression(argument) ? argument.operand : argument;
  const found = initializer.expression.getText() === 'createSignal' ? initializerType(value) : 'unknown';
  return found === 'unknown' ? undefined : [found];
}

/** The interfaces that declare `inst.components` of the entity classes every other one extends. */
const ENTITY_COMPONENTS = {
  PrefabInstance: ['packages/prefab/src/prefabInstance.ts', 'PrefabComponents'],
  ItemEntity: ['packages/inventory/src/entity.ts', 'ItemComponents'],
};
/** PrefabComponents extends ActionComponents, which is `ComponentActionEntity['components']`. */
const ACTION_COMPONENTS = ['packages/stategraphs/src/componentactions.ts', 'ComponentActionEntity'];
const declared = new Map();

function interfaceMembers([path, name]) {
  const source = ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(s => ts.isInterfaceDeclaration(s) && s.name.text === name);
  if (!node) {
    throw new Error(`${path} declares no interface ${name}`);
  }
  return node.members;
}

/**
 * `{ className, members }` of `Pick<Equippable, 'IsRestricted' | 'equipslot'>`, with `extends` when it is intersected with
 * the type that ActionComponents has for the component or with members of its own, which are not picked. Undefined for any other type.
 */
function pickedMembers(type) {
  if (ts.isIntersectionTypeNode(type)) {
    const [base, pick, ...others] = type.types;
    const isPicked = ts.isIndexedAccessTypeNode(base) || ts.isTypeLiteralNode(base);
    const picked = isPicked && !others.length ? pickedMembers(pick) : undefined;
    return picked && { ...picked, extends: true };
  }
  if (!ts.isTypeReferenceNode(type) || type.typeName.getText() !== 'Pick') {
    return undefined;
  }
  const [from, keys] = type.typeArguments;
  const name = ts.isImportTypeNode(from) ? from.qualifier?.getText() : from.typeName?.getText();
  const literals = ts.isUnionTypeNode(keys) ? [...keys.types] : [keys];
  return {
    className: name,
    members: new Set(literals.map(key => key.literal?.text)),
    typeArguments: from.typeArguments,
  };
}

/** The components `inst.components` of a PrefabInstance or ItemEntity declares: name → `{ type, optional }`, with `picked` for a Pick. */
export function entityComponents(className) {
  if (!declared.has(className)) {
    const members = [...interfaceMembers(ENTITY_COMPONENTS[className])];
    if (className === 'PrefabInstance') {
      const actions = interfaceMembers(ACTION_COMPONENTS).find(member => member.name?.getText() === 'components');
      // What PrefabComponents declares itself replaces what it inherits.
      members.unshift(...actions.type.members);
    }
    const entries = members.map(member => {
      const type = member.type && (ts.isImportTypeNode(member.type) ? member.type.qualifier : member.type.typeName);
      const picked = member.type && pickedMembers(member.type);
      const typeArguments = (picked ? picked.typeArguments : member.type?.typeArguments)?.map(argument =>
        typeArgument(argument, argument.getSourceFile().fileName),
      );
      return [
        member.name.getText(),
        { type: type?.getText(), optional: !!member.questionToken, typeArguments, picked },
      ];
    });
    const components = new Map();
    for (const [name, entry] of entries) {
      // `ActionComponents['fueled'] & Pick<…>` also has what the inherited type picks.
      const inherited = components.get(name)?.picked;
      if (entry.picked?.extends && inherited?.className === entry.picked.className) {
        entry.picked.members = new Set([...inherited.members, ...entry.picked.members]);
      }
      components.set(name, entry);
    }
    declared.set(className, components);
  }
  return declared.get(className);
}

/** The TS method a Lua component method call maps to: `{ className, path, required, accepted, private }`. */
const reexports = new Map();
/**
 * The class a component file exports under the component's name from another module, as inventory.ts does with
 * `export { CreatureInventory as Inventory } from '../../inventory/src/creatureInventory'`, or undefined.
 */
function reexportedClass(owner) {
  const key = owner?.toLowerCase();
  if (key === undefined || reexports.has(key)) {
    return reexports.get(key);
  }
  let found;
  for (const directory of COMPONENT_DIRECTORIES) {
    const path = `${directory}/${key}.ts`;
    if (!found && existsSync(join(root, path))) {
      for (const [, list, from] of readFileSync(join(root, path), 'utf8').matchAll(
        /\bexport \{([^}]*)\} from '([^']+)'/g,
      )) {
        const pair = list
          .split(',')
          .map(name => name.trim().split(/\s+as\s+/))
          .find(names => names.at(-1).toLowerCase() === key);
        const target = pair && `${posix.join(posix.dirname(path), from)}.ts`;
        const source = target && existsSync(join(root, target)) && sourceOf(target);
        const statement = source?.statements.find(s => ts.isClassDeclaration(s) && s.name?.text === pair[0]);
        found ??= statement && classEntry(statement, target);
      }
    }
  }
  reexports.set(key, found);
  return found;
}

export function componentMethod(owner, method) {
  const entry = componentClass(owner) ?? reexportedClass(owner);
  const found = entry?.methods.get(method);
  return (
    found && {
      className: entry.className,
      path: entry.path,
      ...found,
      typeParameters: entityBounds(entry.className, found.typeParameters),
    }
  );
}

/**
 * The type parameters of a component's class, or of its method, where `inst.components` of a PrefabInstance declares the
 * component: one it gives PrefabInstance is bound by that instead of the less that the class asks for, as `HomeSeeker<T
 * extends Home>` is by `homeseeker?: Pick<HomeSeeker<PrefabInstance>, …>`.
 */
function entityBounds(className, typeParameters) {
  const id = className.toLowerCase();
  const given = [...entityComponents('PrefabInstance')].find(([name]) => name.toLowerCase() === id)?.[1].typeArguments;
  // The class's own come first.
  return typeParameters.map((parameter, index) =>
    given?.[index]?.name === 'PrefabInstance' ? { ...parameter, bound: 'PrefabInstance' } : parameter,
  );
}

/**
 * Whether a component's field holds an entity by a type parameter of the class, as HomeSeeker's `home?: T` and
 * Follower's `leader?: Target` do: its declared type alone does not say so.
 */
export function holdsEntity(owner, name) {
  const { types, typeParameters } = (componentClass(owner) && componentMember(owner, name)) ?? {};
  const held = types?.filter(type => type !== 'undefined' && type !== 'null') ?? [];
  const parameter = typeParameters?.find(each => each.name === held[0]);
  return held.length === 1 && parameter?.bound === 'PrefabInstance';
}

/**
 * Whether TS has a Lua component: a class of that name, however many, or a type an entity declares it with.
 */
export function isPortedComponent(owner) {
  const key = owner.toLowerCase();
  if (!ported.has(key)) {
    const isDeclared = name => [...entityComponents(name).keys()].some(id => id.toLowerCase() === key);
    ported.set(
      key,
      componentIndex().has(key) ||
        componentType(owner) !== undefined ||
        reexportedClass(owner) !== undefined ||
        Object.keys(ENTITY_COMPONENTS).some(isDeclared),
    );
  }
  return ported.get(key);
}
const ported = new Map();

/**
 * Whether TS surely lacks a component's method: the component is not ported, or its class has no member of that name,
 * in any case (`FiniteUses:Use` is `use`).
 */
export function lacksComponentMethod(owner, method) {
  if (!isPortedComponent(owner)) {
    return true;
  }
  const found = componentClass(owner) ?? reexportedClass(owner);
  const isSame = name => name.toLowerCase() === method.toLowerCase();
  return !!found && ![...found.methods.keys(), ...found.fields.keys(), ...(found.unreadable ?? [])].some(isSame);
}

/** The project classes state-api.mjs names as a `tsOwner` besides the components, and the bases they inherit from. */
const OWNER_FILES = {
  PrefabInstance: 'packages/prefab/src/prefabInstance.ts',
  EntityTask: 'packages/prefab/src/prefabInstance.ts',
  ItemEntity: 'packages/inventory/src/entity.ts',
  InstanceAnimState: 'packages/prefab/src/instanceAnimState.ts',
  AnimState: 'packages/animation/src/animState.ts',
  SpriteState: 'packages/display/src/spriteState.ts',
  SoundEmitter: 'packages/prefab/src/soundEmitter.ts',
  MiniMapState: 'packages/map/src/minimapState.ts',
  PhysicsState: 'packages/componets/src/physicsState.ts',
  StateGraphInstance: 'packages/stategraphs/src/stategraph.ts',
  CollapseFxInstance: 'packages/prefab/src/world_fx.ts',
  ShatterFxInstance: 'packages/prefab/src/world_fx.ts',
  World: 'packages/prefab/src/TheWorld.ts',
  TurfMap: 'packages/prefab/src/turfMap.ts',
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
    const overloads = new Map();
    owners.set(name, {
      methods: classMethods(node, overloads),
      overloads,
      properties: classProperties(node),
      fields: declaredFields(node),
      base: base?.expression.getText(),
    });
  }
  return owners.get(name);
}

/** How PrefabInstance or ItemEntity declares or inherits a field (see declaredFields), or undefined. */
export function entityField(name, className = 'PrefabInstance') {
  for (let entry = ownerClass(className); entry; entry = entry.base && ownerClass(entry.base)) {
    const field = entry.fields.get(name);
    if (field) {
      return field;
    }
  }
  return undefined;
}

/**
 * `{ tsOwner, signature }` of the method, or the field that holds a function, that a subclass of PrefabInstance declares
 * itself; undefined for another class and for what PrefabInstance has too.
 */
export function subclassMethod(className, name) {
  const entry = ownerClass(className);
  if (entry?.base !== 'PrefabInstance') {
    return undefined;
  }
  // `SetMaterial!: (material: X) => void` is called as the method `SetMaterial(material: X): void`.
  const signature =
    entry.methods.get(name)?.signature ?? entry.properties.get(name)?.replace(/^(\([^()]*\)) => /, '$1: ');
  return signature?.startsWith('(') ? { tsOwner: `${className}.${name}`, signature } : undefined;
}

/**
 * The class of what the global `TheWorld` has as `name`, such as TurfMap of `Map` and Pathfinder; undefined for a name in
 * lower case, which is TS's own there or has no Lua type to give (`components`, `state`).
 */
export function worldFieldClass(name) {
  const type = /^[A-Z]/.test(name) ? ownerClass('World').properties.get(name) : undefined;
  return /^\w+$/.test(type ?? '') ? type : undefined;
}

let memberNames;
/** Every member name of PrefabInstance and ItemEntity, private ones too, which an interface that extends them cannot redeclare. */
export function entityMemberNames() {
  if (!memberNames) {
    memberNames = new Set();
    for (const [path, name] of [
      ['packages/prefab/src/prefabInstance.ts', 'PrefabInstance'],
      ['packages/inventory/src/entity.ts', 'ItemEntity'],
    ]) {
      const node = sourceOf(path).statements.find(s => ts.isClassDeclaration(s) && s.name?.text === name);
      for (const member of node.members) {
        const declared = ts.isConstructorDeclaration(member)
          ? member.parameters.filter(p => p.modifiers?.length)
          : [member];
        declared.forEach(({ name: id }) => id && memberNames.add(id.getText()));
      }
    }
  }
  return memberNames;
}

let slots;
/** The callbacks a prefab assigns to its entity, `OnSave?(inst: this, data: EntityPersistData): void`: name → parameter count. */
export function entitySlots() {
  if (!slots) {
    const node = sourceOf('packages/prefab/src/prefabInstance.ts').statements.find(
      s => ts.isClassDeclaration(s) && s.name?.text === 'PrefabInstance',
    );
    // A slot that returns something has a TS result of its own, such as CanMouseThrough's.
    const isSlot = m => ts.isMethodDeclaration(m) && m.questionToken && !m.body && m.type?.getText() === 'void';
    slots = new Map(node.members.filter(isSlot).map(m => [m.name.getText(), m.parameters.length]));
  }
  return slots;
}

/** The member a `tsOwner` such as `PrefabInstance.addTag` names: a method's signature and arity, or a field's `type`. */
export function ownerMember(tsOwner, arity) {
  const [, className, name] = /^(\w+)\.(\w+)$/.exec(tsOwner) ?? [];
  for (let entry = className && ownerClass(className); entry; entry = entry.base && ownerClass(entry.base)) {
    const type = entry.properties.get(name);
    const member = entry.methods.get(name) ?? (type && { type });
    if (member) {
      const matches =
        arity !== undefined && entry.overloads.get(name)?.filter(o => o.required <= arity && arity <= o.accepted);
      return matches?.length === 1 ? { ...member, signature: matches[0].signature } : member;
    }
  }
  return undefined;
}
