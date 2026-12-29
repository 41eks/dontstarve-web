// What the packages export, by name: where a scaffold imports a type from.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { repositoryRoot } from './construction-check.mjs';

let exportsByName;

/** Whether a list of type parameters has one without a default. */
const needsArguments = parameters =>
  parameters !== undefined &&
  parameters
    .replace(/=>/g, '')
    .replace(/<[^<>]*>/g, '')
    .split(',')
    .some(parameter => parameter.trim() && !parameter.includes('='));

/**
 * The modules of the packages that export `name`, as `{ path, kind, isType, isGeneric }`: `kind` is the keyword of the
 * declaration and `isType` says that it is a type alone, `isGeneric`
 * that it needs type arguments.
 */
export function exportingModules(name) {
  if (!exportsByName) {
    exportsByName = new Map();
    const packages = join(repositoryRoot, 'packages');
    const declaration =
      /^export (?:declare |abstract |async )*(function\*?|const|let|class|enum|type|interface) ([\w$]+)(?:<([^>]*(?:<[^>]*>[^>]*)*)>)?/gm;
    for (const folder of readdirSync(packages).map(name => join(packages, name, 'src'))) {
      const files = existsSync(folder) ? readdirSync(folder, { recursive: true }) : [];
      for (const file of files.filter(file => /(?<!\.d)\.tsx?$/.test(file)).map(file => join(folder, file))) {
        const path = relative(repositoryRoot, file);
        for (const [, kind, exported, parameters] of readFileSync(file, 'utf8').matchAll(declaration)) {
          const isType = kind === 'type' || kind === 'interface';
          const others = (exportsByName.get(exported) ?? []).filter(other => other.path !== path);
          exportsByName.set(exported, [...others, { path, kind, isType, isGeneric: needsArguments(parameters) }]);
        }
      }
    }
  }
  return exportsByName.get(name) ?? [];
}
