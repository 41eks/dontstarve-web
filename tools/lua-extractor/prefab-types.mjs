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

/** The declarations and `[name, module]` imports for the instance types of `callbacks`. `taken` are the names in use. */
export function prefabTypes(file, callbacks, taken) {
  const instances = [...callbacks.values()].flatMap(({ instance }) => instance ?? []);
  const members = new Map(instances.flatMap(instance => instance.members.map(member => [member.name, member])));
  const imports = new Map();
  const interfaces = [];
  for (const member of members.values()) {
    if (member.from) {
      imports.set(member.name, member.from);
    } else {
      interfaces.push(prefabInterface(member, taken, imports));
    }
  }
  const aliases = new Set(instances.flatMap(({ alias }) => alias ?? []));
  return { text: [...interfaces, ...aliases].join('\n\n'), imports: [...imports] };
}

function prefabInterface({ name, id, components }, taken, imports) {
  const lines = [...components].map(([component, certainty]) => {
    const found = componentType(component);
    if (!found || taken.has(found.className)) {
      return `// ${component}: ${found ? `${found.className} in ${found.path}` : 'no TS class of that name'}.`;
    }
    const { className, path, typeArguments } = found;
    const module = path.replace(/\.ts$/, '').replace(/^packages\/prefab\/src\//, './');
    imports.set(className, module.replace(/^packages\//, '../../'));
    const args = typeArguments.length ? `<${typeArguments.join(', ')}>` : '';
    return `${component}${certainty === 'maybe' ? '?' : ''}: ${className}${args};`;
  });
  return `/** \`Prefab("${id}")\`, which has no TS class yet. Replace it with the class when porting the prefab. */
interface ${name} extends PrefabInstance {
readonly components: PrefabInstance['components'] & {
${lines.join('\n')}
};
}`;
}
