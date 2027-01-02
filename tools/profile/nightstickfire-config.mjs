import { args, tags, written } from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/** prefabs/nightstickfire.lua: the light a held morning star puts on its wearer. It draws nothing. */
const profile = {
  file: 'prefabs/nightstickfire.lua',
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42 },
  ],
  typeImports: [['NightstickFireInstance', '../nightstickfire']],
};

function config({ prefab, recordings: [client, master] }) {
  const light = name => args(client, 'Light', name);
  assertChecks(prefab, {
    'it is lit and not saved': [light('Enable')[0] === true, written(master, 'inst', 'persists') === false],
  });
  return {
    prefab,
    tags: tags(client),
    light: {
      radius: light('SetRadius')[0],
      falloff: light('SetFalloff')[0],
      intensity: light('SetIntensity')[0],
      colour: light('SetColour'),
    },
  };
}

const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: { fn: { parameters: [], returnType: 'NightstickFireInstance' } },
  });

export default { prefab: 'nightstickfire', profile, config, signatures };
