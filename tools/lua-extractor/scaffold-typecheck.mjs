/**
 * `--typecheck`: type-checks a formatted scaffold in the package its port lives in, then each `// JS draft:` note in
 * place of the code it drafts. Nothing is written to disk: the module exists only in the language service of
 * construction-check.mjs.
 *
 * The drafts go in together. Those with an error in their code come out again and are tried one by one in source order,
 * among the drafts that have none, so that each sees the locals that the others declare.
 *
 * What the scaffold leaves the port to declare is no fault of a draft, and is declared for it and listed:
 * - a name nothing declares is imported when one module of the packages exports it, and is otherwise `any`;
 * - a field of the scaffold's class or of an entity is `any`, unless the draft calls it on the entity;
 * - a component whose type on the entity lacks a member has its class;
 * - a parameter or local of a placeholder type is a PrefabInstance when a draft reads it as an entity, else `any`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import ts from 'typescript';

import { checkModule, forgetModule, portDirectory, repositoryRoot } from './construction-check.mjs';
import { componentClass } from './ts-components.mjs';

const DRAFT = /^\/\/ JS draft: (.*)$/;
/** "Cannot find name X", also with a suggestion or as a shorthand property. */
const MISSING_NAME = new Set([2304, 2552, 18004]);
/** "Property X does not exist on type Y", also with a suggestion. */
const MISSING_PROPERTY = new Set([2339, 2551]);
/** Exports of the libraries that the packages use, which exportingModules does not read. */
const LIBRARY_EXPORTS = { Vector3: 'three' };
/** The types besides the scaffold's class whose fields a port declares, on the class of its prefab. */
const ENTITY_TYPES = new Set(['PrefabInstance', 'PrefabComponents', 'ItemEntity']);
/** Members that tell an entity, among those the drafts read. */
const ENTITY_MEMBERS = '(?:components|hasTag|addTag|removeTag|isValid|getPosition|AnimState|sg|prefab|GUID)';
const PREFAB_INSTANCE = `import('${join(repositoryRoot, 'packages/prefab/src/prefabInstance')}').PrefabInstance`;
const COMPARISONS = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

const parse = text => ts.createSourceFile('scaffold.ts', text, ts.ScriptTarget.Latest, true);
const isComparison = node => ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind);
const message = diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');

/** The scaffold's hole function: `TODO`, unless the Lua uses that name. */
function holeName(source) {
  return source.statements.find(
    node => ts.isFunctionDeclaration(node) && /^\{\s*throw new Error\(.Fill /.test(node.body?.getText(source) ?? ''),
  )?.name.text;
}

function holesIn(node, todo) {
  const holes = [];
  const visit = child => {
    if (ts.isCallExpression(child) && ts.isIdentifier(child.expression) && child.expression.text === todo) {
      holes.push(child);
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return holes;
}

/**
 * The drafts of a scaffold: each with its `line`, `code` and the `targets` it may replace, as `{ start, end, code }`.
 * A draft has two targets when it covers one operand of a comparison between two holes, as the note does not say which.
 */
export function scaffoldDrafts(text) {
  const source = parse(text);
  const todo = holeName(source);
  // The nodes by the position of their first token, outermost first, and the tokens in order.
  const nodes = new Map();
  const tokens = [];
  const visit = node => {
    const start = node.getStart(source);
    if (node.kind >= ts.SyntaxKind.FirstNode || ts.isIdentifier(node)) {
      nodes.set(start, [...(nodes.get(start) ?? []), node]);
    }
    const children = node.getChildren(source);
    if (children.length) {
      children.forEach(visit);
    } else if (node.getEnd() > start) {
      tokens.push(node);
    }
  };
  source.statements.forEach(visit);

  return tokens.flatMap((token, index) => {
    const from = token.getFullStart();
    const comments = [
      ...(ts.getTrailingCommentRanges(text, from) ?? []),
      ...(ts.getLeadingCommentRanges(text, from) ?? []),
    ];
    const block = comments.flatMap(({ pos, end }) => {
      const code = DRAFT.exec(text.slice(pos, end))?.[1];
      return code ? [{ line: source.getLineAndCharacterOfPosition(pos).line + 1, code }] : [];
    });
    return block.map((draft, position) => {
      // Prettier leaves a note before the parenthesis that opens the condition it drafts the first test of.
      for (let next = index; ; next++) {
        const at = nodes.get(tokens[next].getStart(source)) ?? [];
        const targets = targetsOf(draft.code, at, { source, todo, position, count: block.length });
        if (targets.length || !['(', '!'].includes(tokens[next].getText(source))) {
          return { ...draft, targets };
        }
      }
    });
  });
}

function targetsOf(code, at, { source, todo, position, count }) {
  const span = (node, replacement = code) => ({ start: node.getStart(source), end: node.getEnd(), code: replacement });
  const statement = at.find(ts.isStatement);
  if (/^(for|while) \(.*\{$/.test(code)) {
    // The opening of a loop, whose body stays.
    return statement && ts.isIterationStatement(statement, false) && ts.isBlock(statement.statement)
      ? [{ start: statement.getStart(source), end: statement.statement.getStart(source) + 1, code }]
      : [];
  }
  if (/[;}]$/.test(code)) {
    return statement ? [span(statement)] : [];
  }
  const expressions = at.filter(ts.isExpression);
  const drafted = parse(`(${code});`).statements[0]?.expression;
  const comparison = expressions.find(isComparison);
  if (comparison && drafted && isComparison(ts.skipParentheses(drafted))) {
    return [span(comparison, `(${code})`)];
  }
  const holes = comparison
    ? [comparison.left, comparison.right].flatMap(side => holesIn(side, todo).slice(0, 1))
    : expressions.filter(node => holesIn(node, todo)[0] === node);
  // One note per operand, in order; a single note for two holes may be of either.
  const chosen = count > 1 && holes.length === count ? [holes[position]] : holes;
  return chosen.map(hole => span(hole, `(${code})`));
}

let exportsByName;
/** The modules under `packages/*\/src` that export this name, as `{ path, isType }` with repository paths. */
function exportingModules(name) {
  if (!exportsByName) {
    exportsByName = new Map();
    const packages = join(repositoryRoot, 'packages');
    const declaration =
      /^export (?:declare |abstract |async )*(function\*?|const|let|class|enum|type|interface) ([\w$]+)/gm;
    for (const folder of readdirSync(packages).map(name => join(packages, name, 'src'))) {
      const files = existsSync(folder) ? readdirSync(folder, { recursive: true }) : [];
      for (const path of files.filter(file => /(?<!\.d)\.tsx?$/.test(file)).map(file => join(folder, file))) {
        for (const [, kind, exported] of readFileSync(path, 'utf8').matchAll(declaration)) {
          const isType = kind === 'type' || kind === 'interface';
          const others = (exportsByName.get(exported) ?? []).filter(
            other => other.path !== relative(repositoryRoot, path),
          );
          exportsByName.set(exported, [...others, { path: relative(repositoryRoot, path), isType }]);
        }
      }
    }
  }
  return exportsByName.get(name) ?? [];
}

/** The repository directory whose relative imports a scaffold of the Lua `file` writes. */
function scaffoldDirectory(text, file) {
  // The schema of a profile, which is generated into packages/prefab/src/generated.
  return /from ['"]\.\/[\w-]+\.schema['"]/.test(text) ? 'packages/prefab/src/generated' : portDirectory(file);
}

/**
 * The edits that make the scaffold what the drafts read: the parameters and locals of a placeholder type (`fn:
 * FnTypeUnknown`, `self: unknown`) become `any` or an entity, `_type`, whose `_` marks it as unread, becomes `type`, and
 * a class imported as a type (`new Vector3(...)`) becomes a value.
 */
function scaffoldEdits(text, drafts) {
  const source = parse(text);
  const todo = holeName(source);
  const drafted = drafts.map(({ code }) => code).join('\n');
  const typeOf = name =>
    name === 'inst' || new RegExp(`(?<![\\w$.])${name.replaceAll('$', '\\$')}!?\\.${ENTITY_MEMBERS}\\b`).test(drafted)
      ? PREFAB_INSTANCE
      : 'any';
  const edits = [];
  const edit = (node, code) => edits.push({ start: node.getStart(source), end: node.getEnd(), code });
  const retype = (type, name) => {
    const placeholder =
      type.kind === ts.SyntaxKind.UnknownKeyword ||
      (ts.isTypeReferenceNode(type) && /TypeUnknown$/.test(type.typeName.getText(source)));
    if (placeholder) {
      edit(type, typeOf(name));
    } else if (ts.isUnionTypeNode(type)) {
      type.types.forEach(member => retype(member, name));
    }
  };
  const uses = (node, name) => {
    const found = [];
    const visit = child => {
      if (ts.isIdentifier(child) && child.text === name) {
        found.push(child);
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    return found;
  };
  const visit = node => {
    if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      const printed = node.name.text;
      const name = printed.replace(/^_(?=[A-Za-z])/, '');
      const { body, parameters } = node.parent;
      const unread = name === printed || !body ? [] : uses(body, printed);
      const isTaken = parameters.some(other => other.name.getText(source) === name);
      // `void [_type];` is how the scaffold marks it.
      if (name !== printed && !isTaken && unread.every(use => ts.findAncestor(use, ts.isVoidExpression))) {
        [node.name, ...unread].forEach(use => edit(use, name));
      }
      if (node.type) {
        retype(node.type, name);
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer && holesIn(node.initializer, todo)[0] === node.initializer) {
      node.initializer.typeArguments?.forEach(type => retype(type, node.name.getText(source)));
    }
    if (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) {
      const names = node.importClause.namedBindings?.elements?.map(({ name }) => name.text) ?? [];
      const isValue = name => new RegExp(`\\bnew ${name}\\(`).test(drafted);
      if (names.some(isValue)) {
        const specifiers = names.map(name => (isValue(name) ? name : `type ${name}`)).join(', ');
        edit(node, `import { ${specifiers} } from ${node.moduleSpecifier.getText(source)};`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edits;
}

/** The class or interface of `type`, or one it extends, whose fields the port declares: `own` or an ENTITY_TYPES. */
function declaringSymbol(type, own) {
  const { symbol } = type;
  if (symbol && (symbol.name === own || ENTITY_TYPES.has(symbol.name))) {
    return symbol;
  }
  const generic = type.target && type.target !== type ? [type.target] : [];
  const parents = type.isUnionOrIntersection() ? type.types : (type.getBaseTypes?.() ?? []);
  for (const parent of [...parents, ...generic]) {
    const found = declaringSymbol(parent, own);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * What the port declares for the missing property of a diagnostic: `{ field, start, end, type }`, the receiver to read as
 * `type`, with the `field` or `component` that it stands for. Undefined when the draft reads what does not exist.
 */
function missingMember(diagnostic, program, own) {
  const source = diagnostic.file;
  const node = source && ts.getTokenAtPosition(source, diagnostic.start).parent;
  if (!node || !ts.isPropertyAccessExpression(node)) {
    return undefined;
  }
  const receiver = node.expression;
  const span = { start: receiver.getStart(source), end: receiver.getEnd() };
  const checker = program.getTypeChecker();
  const type = checker.getNonNullableType(checker.getTypeAtLocation(receiver));
  const owner = declaringSymbol(type, own)?.name;
  if (owner) {
    let used = node;
    while (ts.isNonNullExpression(used.parent) || ts.isParenthesizedExpression(used.parent)) {
      used = used.parent;
    }
    // The scaffold's class calls the callbacks it keeps in fields; what a draft calls on an entity has to exist.
    const isCalled = ts.isCallExpression(used.parent) && used.parent.expression === used;
    return isCalled && owner !== own ? undefined : { ...span, type: 'any', field: `${owner}.${node.name.text}` };
  }
  const access = ts.skipOuterExpressions(receiver);
  const component =
    ts.isPropertyAccessExpression(access) && /(^|\.)components$/.test(access.expression.getText(source))
      ? access.name.text
      : undefined;
  const found = component && componentClass(component);
  if (!found || type.symbol?.name === found.className) {
    return undefined;
  }
  const module = join(repositoryRoot, found.path).replace(/\.ts$/, '');
  return {
    ...span,
    type: `unknown as InstanceType<typeof import('${module}').${found.className}>`,
    component: `${component}: ${found.className}`,
  };
}

/** `text` with the `edits` in it, except those inside another, and the `spans` that each takes in the result. */
function render(text, edits) {
  const outer = edits.filter(
    edit => !edits.some(other => other !== edit && other.start <= edit.start && edit.end <= other.end && other.draft),
  );
  const spans = [];
  let result = '';
  let from = 0;
  for (const edit of outer.sort((a, b) => a.start - b.start)) {
    result += text.slice(from, edit.start);
    spans.push({ edit, start: result.length, end: result.length + edit.code.length });
    result += edit.code;
    from = edit.end;
  }
  return { body: result + text.slice(from), spans };
}

/**
 * Checks the scaffold `text` of the Lua `file`. `errors` are those of the scaffold as printed, with their `line`;
 * `drafts` has each draft's `line`, `code`, `status` and `errors`. The status is `ok`, `error` or `unplaced` (no code
 * after the note that it could replace). `imports` maps each name taken from a module to it; `undeclared` lists the
 * names and `fields` the `Class.field` read as `any`, and `components` the `name: Class` read by their class. `holes`
 * counts the TODOs, and `left` those that remain once the drafts without error are in.
 */
export function typecheckScaffold(text, file) {
  const directory = scaffoldDirectory(text, file);
  const path = join(repositoryRoot, directory, '__scaffold_check__.ts');
  const scaffold = parse(text);
  const own = scaffold.statements.find(ts.isClassDeclaration)?.name?.text;
  const todo = holeName(scaffold);

  /** The declaration of a name the scaffold does not declare: `{ name, module, code }`, without `module` for `any`. */
  const declareName = name => {
    const modules = exportingModules(name);
    if (modules.length !== 1 && !LIBRARY_EXPORTS[name]) {
      return { name, code: `declare let ${name}: any;\ntype ${name} = any;` };
    }
    const module = LIBRARY_EXPORTS[name] ?? modules[0].path;
    const from = posix.relative(directory, module).replace(/\.tsx?$/, '');
    const specifier = LIBRARY_EXPORTS[name] ? module : from.startsWith('.') ? from : `./${from}`;
    return { name, module, code: `import ${modules[0]?.isType ? 'type ' : ''}{ ${name} } from '${specifier}';` };
  };
  /** The errors of `body` with `declarations` appended, so that `body` keeps its positions. */
  const errorsOf = (body, declarations = new Map()) => {
    const code = [body, ...[...declarations.values()].map(declaration => declaration.code)].join('\n');
    const { diagnostics, program } = checkModule(path, code);
    return diagnostics
      .filter(({ category }) => category === ts.DiagnosticCategory.Error)
      .map(diagnostic => ({
        code: diagnostic.code,
        start: diagnostic.start,
        message: message(diagnostic),
        name: MISSING_NAME.has(diagnostic.code) ? /['"]([\w$]+)['"]/.exec(message(diagnostic))?.[1] : undefined,
        member: MISSING_PROPERTY.has(diagnostic.code) ? missingMember(diagnostic, program, own) : undefined,
      }));
  };
  const key = error => `${error.code} ${error.message}`;

  try {
    const errors = errorsOf(text).map(({ code, start, message }) => ({
      code,
      line: scaffold.getLineAndCharacterOfPosition(start).line + 1,
      message,
    }));
    const drafts = scaffoldDrafts(text);
    const edits = scaffoldEdits(text, drafts);
    const applied = [];
    const declared = new Map();
    let known = errorsOf(render(text, edits).body).map(key);

    /**
     * Applies `targets`, `{ draft, start, end, code, reads }`, when they add no error, once what they miss is declared.
     * Returns the errors they add, each with the `draft` whose code it is in. The declarations and the types written into
     * the code stay for the next attempt.
     */
    const attempt = targets => {
      for (;;) {
        const { body, spans } = render(text, [...edits, ...applied, ...targets]);
        const all = errorsOf(body, declared);
        const rest = [...known];
        const added = all
          .filter(error => {
            const index = rest.indexOf(key(error));
            if (index >= 0) {
              rest.splice(index, 1);
            }
            return index < 0;
          })
          .map(error => ({
            ...error,
            span: spans.find(({ start, end }) => start <= error.start && error.start < end),
          }));
        const names = added.flatMap(({ name }) => (name && !declared.has(name) ? [name] : []));
        names.forEach(name => declared.set(name, declareName(name)));
        const members = added
          .filter(({ member, span }) => member && targets.includes(span?.edit) && member.start >= span.start)
          .sort((a, b) => b.member.start - a.member.start || b.member.end - a.member.end);
        // One receiver of a chain at a time: the outer one contains the inner.
        const separate = members.filter(({ member }, index) => !index || member.end <= members[index - 1].member.start);
        for (const { member, span } of separate) {
          const { edit, start } = span;
          const at = [member.start - start, member.end - start];
          edit.code = `${edit.code.slice(0, at[0])}(${edit.code.slice(...at)} as ${member.type})${edit.code.slice(at[1])}`;
          edit.reads.push(member);
        }
        if (names.length || separate.length) {
          continue;
        }
        if (!added.length) {
          applied.push(...targets);
          known = all.map(key);
        }
        return added.map(({ code, message, span }) => ({ code, message, draft: span?.edit.draft }));
      }
    };

    const outcomes = new Map(drafts.map(draft => [draft, { status: 'unplaced', errors: [] }]));
    const targets = new Map(
      drafts.map(draft => [draft, draft.targets.map(target => ({ ...target, draft, reads: [] }))]),
    );
    const single = drafts.filter(({ targets }) => targets.length === 1);
    const suspects = new Set(drafts.filter(({ targets }) => targets.length > 1));
    for (let some = single; some.length; some = some.filter(draft => !suspects.has(draft))) {
      const added = attempt(some.flatMap(draft => targets.get(draft)));
      if (!added.length) {
        some.forEach(draft => outcomes.set(draft, { status: 'ok', errors: [] }));
        break;
      }
      const blamed = added.flatMap(({ draft }) => (some.includes(draft) ? [draft] : []));
      // An error in the scaffold's own code does not tell which draft causes it.
      (blamed.length ? blamed : some).forEach(draft => suspects.add(draft));
    }
    for (const draft of drafts.filter(draft => suspects.has(draft))) {
      const attempts = [];
      const fits = targets.get(draft).some(target => {
        attempts.push(attempt([target]));
        return !attempts.at(-1).length;
      });
      const errors = fits ? [] : attempts[0].map(({ code, message }) => ({ code, message }));
      outcomes.set(draft, { status: fits ? 'ok' : 'error', errors });
    }

    const { body } = render(text, [...edits, ...applied]);
    // A name declared for a draft may have come from another since.
    const missing = new Set(errorsOf(body).map(({ name }) => name));
    const names = [...declared.values()].filter(({ name }) => missing.has(name));
    const reads = applied.flatMap(target => target.reads);
    const holes = code => (todo ? holesIn(parse(code), todo).length : 0);
    return {
      errors,
      drafts: drafts.map(draft => ({ line: draft.line, code: draft.code, ...outcomes.get(draft) })),
      imports: new Map(names.filter(({ module }) => module).map(({ name, module }) => [name, module])),
      undeclared: names.filter(({ module }) => !module).map(({ name }) => name),
      fields: [...new Set(reads.flatMap(({ field }) => field ?? []))],
      components: [...new Set(reads.flatMap(({ component }) => component ?? []))],
      holes: holes(text),
      left: holes(body),
    };
  } finally {
    forgetModule(path);
  }
}

/** An error as printed: the messages of a large type run to thousands of characters. */
const reported = ({ code, message }) => `TS${code} ${message.length > 300 ? `${message.slice(0, 300)}…` : message}`;

/**
 * The scaffold `text` with the errors of each draft in a comment below it, and the `result` of typecheckScaffold with
 * the lines that its errors and drafts then have.
 */
export function annotateScaffold(text, result) {
  const notes = new Map(
    result.drafts.map(({ line, errors }) => [
      line,
      [...new Set(errors.map(error => `// Type error: ${reported(error)}`))],
    ]),
  );
  const lines = [];
  const moved = new Map();
  text.split('\n').forEach((content, index, all) => {
    lines.push(content);
    moved.set(index + 1, lines.length);
    // A note may follow a parenthesis on its line; the code it drafts starts the next one.
    const indent = /^\s*/.exec(/^\s*\/\//.test(content) ? content : (all[index + 1] ?? ''))[0];
    lines.push(...(notes.get(index + 1) ?? []).map(note => indent + note));
  });
  const move = item => ({ ...item, line: moved.get(item.line) });
  return {
    text: lines.join('\n'),
    result: { ...result, errors: result.errors.map(move), drafts: result.drafts.map(move) },
  };
}

/** The report that `--typecheck` prints, and whether the scaffold and the drafts are free of errors. */
export function typecheckReport({ errors, drafts, imports, undeclared, fields, components, holes, left }) {
  const failed = drafts.filter(({ status }) => status === 'error');
  const unplaced = drafts.filter(({ status }) => status === 'unplaced');
  const lines = [
    `Scaffold: ${errors.length} type errors, ${holes} TODO`,
    ...errors.map(error => `  line ${error.line}: ${reported(error)}`),
    `JS drafts: ${drafts.length - failed.length - unplaced.length} of ${drafts.length} type-check, leaving ${left} TODO`,
    ...failed.flatMap(draft => [
      `  line ${draft.line}: ${draft.code}`,
      ...draft.errors.map(error => `    ${reported(error)}`),
    ]),
    ...unplaced.map(draft => `  line ${draft.line}: not checked, no code to replace: ${draft.code}`),
  ];
  if (imports.size) {
    lines.push('Imports the drafts need:', ...[...imports].map(([name, module]) => `  ${name}: ${module}`));
  }
  if (components.length) {
    lines.push(`Components for the port to declare by their class: ${components.join(', ')}`);
  }
  if (fields.length) {
    lines.push(`Fields for the port to declare, checked as any: ${fields.join(', ')}`);
  }
  if (undeclared.length) {
    lines.push(`Names for the port to declare, checked as any: ${undeclared.join(', ')}`);
  }
  return { text: `${lines.join('\n')}\n`, ok: !errors.length && !failed.length };
}
