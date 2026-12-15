/** The types a prefab scaffold declares for the entities its functions take: an interface per unported prefab. */
import { componentType } from './ts-components.mjs';

/** A union of more prefabs gets a name of its own. */
const MAX_INLINE = 3;

/** Names the long unions of `callbacks`, one name per set of prefabs: `SpiderPrefabs`, `SpiderPrefabs2`. */
export function nameUnions(file, callbacks) {
  const words = /([\w-]+)\.lua$/.exec(file)[1].split(/[_-]/);
  const module = words.map(word => word.slice(0, 1).toUpperCase() + word.slice(1)).join('');
  const names = new Map();
  for (const { instance } of callbacks.values()) {
    if (instance?.members.length > MAX_INLINE) {
      const members = instance.members.map(({ name }) => name).sort();
      const key = members.join(' | ');
      if (!names.has(key)) {
        names.set(key, `${module}Prefabs${names.size ? names.size + 1 : ''}`);
      }
      instance.alias = `type ${names.get(key)} = ${key};`;
      instance.type = names.get(key);
    }
  }
}

/**
 * Sets `types` on each member of the instances: component name → `{ className, path, typeArguments, optional }` as the
 * member's type declares it. `taken` are the names the scaffold declares, which an import cannot have too.
 */
export function typeComponents(callbacks, taken = new Set()) {
  for (const member of [...callbacks].flatMap(({ instance }) => instance?.members ?? [])) {
    member.types ??= new Map(
      [...member.components].flatMap(([name, { type, optional }]) => {
        const found = componentType(name);
        const usable = found && (member.from ? type === found.className : !taken.has(found.className));
        return usable ? [[name, { ...found, optional }]] : [];
      }),
    );
  }
}

/** The declarations and `[name, module]` imports for the instance types of `callbacks`, after typeComponents. */
export function prefabTypes(callbacks) {
  const instances = [...callbacks.values()].flatMap(({ instance }) => instance ?? []);
  const members = new Map(instances.flatMap(instance => instance.members.map(member => [member.name, member])));
  const imports = new Map();
  const interfaces = [];
  for (const member of members.values()) {
    if (member.from) {
      imports.set(member.name, member.from);
    } else {
      interfaces.push(prefabInterface(member, imports));
    }
  }
  const aliases = new Set(instances.flatMap(({ alias }) => alias ?? []));
  return { text: [...interfaces, ...aliases].join('\n\n'), imports: [...imports] };
}

function prefabInterface({ name, id, components, types }, imports) {
  const lines = [...components.keys()].map(component => {
    const known = types.get(component);
    if (!known) {
      const found = componentType(component);
      return `// ${component}: ${found ? `${found.className} in ${found.path}` : 'no TS class of that name'}.`;
    }
    const { className, path, typeArguments, optional } = known;
    const module = path.replace(/\.ts$/, '').replace(/^packages\/prefab\/src\//, './');
    imports.set(className, module.replace(/^packages\//, '../../'));
    const args = typeArguments.length ? `<${typeArguments.join(', ')}>` : '';
    return `${component}${optional ? '?' : ''}: ${className}${args};`;
  });
  return `/** \`Prefab("${id}")\`, which has no TS class yet. Replace it with the class when porting the prefab. */
interface ${name} extends PrefabInstance {
readonly components: PrefabInstance['components'] & {
${lines.join('\n')}
};
}`;
}
