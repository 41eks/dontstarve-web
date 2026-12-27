// Whether a line the scaffold would write for `inst:AddComponent("x")` type-checks, with the entity as a port declares
// it: its base type, whose components also declare those that the Lua gives it. The TS compiler answers from the classes
// as the port declares them, in place of lists of the classes that need an item, a choice or the entity's type arguments.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { parseLua, stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export { root as repositoryRoot };
/** The package a port of a Lua file of each folder lives in: componentModule (ts-components.mjs) imports from there. */
const PORT_DIRECTORIES = {
  components: 'packages/componets/src',
  prefabs: 'packages/prefab/src',
  behaviours: 'packages/behaviours/src',
  stategraphs: 'packages/stategraphs/src',
  brains: 'packages/brains/src',
};
/** The repository directory of the port of a Lua `file`; packages/prefab for one of no listed folder. */
export const portDirectory = file => PORT_DIRECTORIES[/^\w+/.exec(file)?.[0]] ?? PORT_DIRECTORIES.prefabs;
const ENTITY_MODULES = {
  PrefabInstance: 'packages/prefab/src/prefabInstance.ts',
  ItemEntity: 'packages/inventory/src/entity.ts',
};

let service;
const texts = new Map();
const versions = new Map();
const snapshots = new Map();
const results = new Map();

function languageService() {
  if (!service) {
    const config = ts.getParsedCommandLineOfConfigFile(
      join(root, 'packages/prefab/tsconfig.json'),
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: () => {},
      },
    );
    const host = {
      getCompilationSettings: () => ({ ...config.options, noUnusedLocals: false, noUnusedParameters: false }),
      getScriptFileNames: () => [...texts.keys()],
      getScriptVersion: file => String(versions.get(file) ?? 0),
      getScriptSnapshot: file => {
        // Every check asks for each file of the program again, and those on disk do not change meanwhile.
        if (!texts.has(file) && !snapshots.has(file)) {
          snapshots.set(file, existsSync(file) ? ts.ScriptSnapshot.fromString(readFileSync(file, 'utf8')) : undefined);
        }
        return texts.has(file) ? ts.ScriptSnapshot.fromString(texts.get(file)) : snapshots.get(file);
      },
      getCurrentDirectory: () => root,
      getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
      fileExists: file => texts.has(file) || ts.sys.fileExists(file),
      readFile: file => texts.get(file) ?? ts.sys.readFile(file),
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
      // pnpm links the workspace packages: without it a module would load twice, as two types of each class.
      realpath: ts.sys.realpath,
    };
    service = ts.createLanguageService(host, ts.createDocumentRegistry());
  }
  return service;
}

/** The diagnostics of a module with this `text` at `path`, which need not exist on disk, and the program they are of. */
export function checkModule(path, text) {
  texts.set(path, text);
  versions.set(path, (versions.get(path) ?? 0) + 1);
  const service = languageService();
  const diagnostics = [...service.getSyntacticDiagnostics(path), ...service.getSemanticDiagnostics(path)];
  return { diagnostics, program: service.getProgram() };
}

/** Takes a module of checkModule out of the program, with what it declares for other modules. */
export const forgetModule = path => texts.delete(path);

const relative = (from, path) =>
  `${from
    .split('/')
    .map(() => '..')
    .join('/')}/${path.replace(/\.ts$/, '')}`;

const added = new Map();
/** The components a Lua source adds with a literal name, and those the standardcomponents.lua helpers it calls add. */
export function luaComponents(source, sourceRoot) {
  const key = `${sourceRoot}\0${source}`;
  if (!added.has(key)) {
    const names = new Set();
    const helpers = sourceRoot ? helperComponents(sourceRoot) : new Map();
    walkLua(parseLua(source), node => {
      if (!/CallExpression$/.test(node.type)) {
        return;
      }
      const method =
        node.base.type === 'MemberExpression' && node.base.indexer === ':' ? node.base.identifier.name : '';
      const first = stringValue((node.arguments ?? [node.argument])[0]);
      if (method === 'AddComponent' && first) {
        names.add(first);
      }
      if (node.base.type === 'Identifier' && helpers.has(node.base.name)) {
        helpers.get(node.base.name).forEach(name => names.add(name));
      }
    });
    added.set(key, names);
  }
  return added.get(key);
}

const helpersByRoot = new Map();
/** Each global function of standardcomponents.lua with the components it adds. */
function helperComponents(sourceRoot) {
  if (!helpersByRoot.has(sourceRoot)) {
    const helpers = new Map();
    helpersByRoot.set(sourceRoot, helpers);
    const path = join(sourceRoot, 'standardcomponents.lua');
    if (existsSync(path)) {
      walkLua(parseLua(readFileSync(path, 'utf8')), node => {
        if (node.type === 'FunctionDeclaration' && node.identifier?.type === 'Identifier' && !node.isLocal) {
          const names = new Set();
          walkLua(node, inner => {
            const first = stringValue(inner.arguments?.[0]);
            if (inner.type === 'CallExpression' && inner.base.identifier?.name === 'AddComponent' && first) {
              names.add(first);
            }
          });
          helpers.set(node.identifier.name, names);
        }
      });
    }
  }
  return helpersByRoot.get(sourceRoot);
}

/** The code without its type arguments `<...>`, to tell the names a line reads as values from those it reads as types. */
const withoutTypeArguments = code => {
  let depth = 0;
  return [...code]
    .filter(char => ((depth += char === '<' ? 1 : char === '>' ? -1 : 0), depth === 0 && char !== '>'))
    .join('');
};

/**
 * Whether `addComponent(<entity>, <component>, <classCode>, ...args)` type-checks in the port of the Lua `file`. The
 * entity named `entityName` is as a port declares it: the base (ItemEntity, PrefabInstance) whose `components` also
 * declare, as the classes `[{ name, className, module }]` that `components` gives, those the Lua adds. `todo` names the
 * scaffold's holes, `world` the world the entity is made in, `imports` the `[name, module]` pairs of the line.
 */
export function constructionTypeChecks({
  file,
  base,
  components,
  entityName,
  component,
  classCode,
  args,
  imports,
  todo,
  world,
}) {
  const directory = portDirectory(file);
  const call = `addComponent(${[entityName, JSON.stringify(component), classCode, ...args].join(', ')});`;
  const values = withoutTypeArguments(call);
  const imported = new Map(imports.filter(([name]) => name !== base));
  components.forEach(({ className, module }) => imported.has(className) || imported.set(className, module));
  const lines = [
    `import type { ${base} } from '${relative(directory, ENTITY_MODULES[base])}';`,
    ...[...imported].map(([name, module]) =>
      new RegExp(`\\b${name}\\b`).test(values)
        ? `import { ${name} } from '${module}';`
        : `import type { ${name} } from '${module}';`,
    ),
    components.length
      ? [
          // As a port declares its instance (`declare readonly components: PrefabInstance['components'] & { ... }`).
          `declare const ${entityName}: ${base} & { readonly components: ${base}['components'] & {`,
          ...components.map(({ name, className }) => `  ${JSON.stringify(name)}: InstanceType<typeof ${className}>;`),
          `} };`,
        ].join('\n')
      : `declare const ${entityName}: ${base};`,
    todo && `declare function ${todo}<T>(line: number): T;`,
    world && `declare const ${world}: any;`,
    call,
  ].filter(Boolean);
  const text = lines.join('\n');
  if (!results.has(text)) {
    const path = join(root, directory, '__construction_check__.ts');
    results.set(
      text,
      !checkModule(path, text).diagnostics.some(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error),
    );
  }
  return results.get(text);
}
