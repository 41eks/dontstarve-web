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
          const entry = { className: statement.name.text, path, methods: classMethods(statement) };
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
