import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  one,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'NightLightInstance';
const section = (now, before) => ({ run: ['fueled', 'SetSectionCallback', now, before, 'self'] });

/** The flame is nightlight_flame.lua, recorded with its SpawnPrefab stubs out of scope: packages/prefab/src/nightlight_flame.ts. */
const profile = {
  file: 'prefabs/nightlight.lua',
  requires: ['prefabutil'],
  scenes: standardScenes('nightlight', {
    chains: ['blast', 'sinking'],
    prefabFiles: [
      'prefabs/nightlight.lua',
      'prefabs/nightlight_flame.lua',
      'prefabs/firefx_light.lua',
      'prefabs/goldnugget.lua',
      'prefabs/nightmarefuel.lua',
      'prefabs/gem.lua',
    ],
    animations: {
      nightmare_torch: ['nightmare_torch.zip'],
      campfire_fire: ['campfire_fire.zip'],
      goldnugget: ['gold_nugget.zip'],
      nightmarefuel: ['nightmarefuel.zip'],
      gems: ['gems.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      spawnStubs: ['collapse_small'],
      tuning: ['NIGHTLIGHT_FUEL_MAX', 'NIGHTLIGHT_FUEL_START', 'HAUNT_CHANCE_HALF', 'HAUNT_SMALL'],
      steps: [{ work: ['SetOnWorkCallback', 1] }, { work: ['SetOnFinishCallback', 0] }],
    },
    {
      name: 'master-fuel',
      master: true,
      seed: 43,
      lightRadius: 4,
      steps: [
        section(2, 0),
        section(3, 2),
        { run: ['fueled', 'SetUpdateFn', 'self'] },
        { run: ['fueled', 'SetTakeFuelFn', 'self'] },
        { event: ['onignite'] },
        { observer: 'near' },
        { observer: 'far' },
        { run: ['hauntable', 'SetOnHauntFn', 'self'], random: 0.75 },
        { run: ['hauntable', 'SetOnHauntFn', 'self'], random: 0.25 },
        { run: ['hauntable', 'SetOnHauntFn', 'self'], random: 0.25 },
        section(0, 3),
        { event: ['onextinguish'] },
        { event: ['onbuilt'] },
      ],
    },
    { name: 'master-unlit', master: true, seed: 44, steps: [{ observer: 'near' }] },
  ],
  typeImports: [
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    [instance, '../nightlight'],
  ],
};

const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));

function config(snapshot) {
  const [client, master, fuel, unlit] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  if (animation !== `anim/${build}.zip` || others.length || facings(client) !== 1 || loop !== false) {
    throw new Error('Unsupported nightlight art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, 1);
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every nightlight clip in its bank');
  }
  const skins = Object.fromEntries(
    master.skins.map(({ name, operations }) => {
      const [setSkin, ...rest] = operations.filter(op => op.name !== 'HasTag');
      if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== build || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  const [prefab, offset, followSymbol, followAsChild, scale] = args(master, 'components.burnable', 'AddBurnFX');
  const write = name => written(master, 'components.fueled', name);
  const { NIGHTLIGHT_FUEL_MAX, NIGHTLIGHT_FUEL_START, HAUNT_CHANCE_HALF, HAUNT_SMALL } = master.tuning;
  if (
    write('maxfuel') !== NIGHTLIGHT_FUEL_MAX ||
    args(master, 'components.fueled', 'InitializeFuelLevel')[0] !== NIGHTLIGHT_FUEL_START
  ) {
    throw new Error('Unexpected nightlight fuel');
  }
  const [near, far] = returned(fuel, 'components.sanityaura', 'aurafn');
  const [range] = firstArgs(ops(fuel, 'observer', 'IsNear'));
  const radiusScale = range / fuel.scenario.lightRadius;
  if (far !== 0 || returned(unlit, 'components.sanityaura', 'aurafn')[0] !== 0 || !(radiusScale > 0)) {
    throw new Error('Unexpected nightlight aura');
  }
  const haunts = returned(fuel, 'components.hauntable', 'SetOnHauntFn');
  if (
    JSON.stringify(haunts) !== '[false,true,false]' ||
    written(fuel, 'components.hauntable', 'hauntvalue') !== HAUNT_SMALL
  ) {
    throw new Error(`Unexpected nightlight haunts ${haunts}`);
  }
  const extinguished = ops(fuel, 'components.fueled', 'InitializeFuelLevel').at(-1).args[0];
  const [addFuelSound, ...sounds] = new Set(firstArgs(ops(fuel, 'SoundEmitter', 'PlaySound')));
  if (extinguished !== 0 || sounds.length || ops(fuel, 'components.burnable', 'Ignite').length !== 1) {
    throw new Error('Unexpected nightlight fuel callbacks');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    initialClip,
    ...catalog,
    skins,
    tags: tags(client),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    workable: hammerWorkable(master, snapshot.prefab),
    collapseMaterial: one(master, 'inst', 'SetMaterial', { entity: null }).args[0],
    burnable: {
      fxPrefab: prefab,
      offset: [offset.x, offset.y, offset.z],
      followSymbol,
      followAsChild,
      ...(scale === undefined ? {} : { scale }),
      canlight: written(master, 'components.burnable', 'canlight'),
    },
    burningTag: ops(fuel, 'inst', 'AddTag')
      .map(op => op.args[0])
      .at(-1),
    sanityAura: { aura: near, radiusScale },
    fueled: {
      maxfuel: NIGHTLIGHT_FUEL_MAX,
      start: NIGHTLIGHT_FUEL_START,
      accepting: write('accepting'),
      fueltype: write('fueltype'),
      sections: args(master, 'components.fueled', 'SetSections')[0],
    },
    haunt: { chance: HAUNT_CHANCE_HALF, value: HAUNT_SMALL },
    addFuelSound,
    worldEvent: one(master, 'TheWorld', 'PushEvent', { entity: 0 }).args[0],
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  const setter = (component, name, parameters, returnType = 'void') => ({
    target: `components.${component}`,
    name,
    kind: 'call',
    parameters,
    returnType,
  });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: { onignite: callback, onextinguish: callback, onbuilt: callback },
    registrations: [
      ...workableRegistrations(instance),
      setter('fueled', 'SetTakeFuelFn', [instance]),
      setter('fueled', 'SetUpdateFn', [instance]),
      setter('fueled', 'SetSectionCallback', ['number', 'number', instance]),
      setter('hauntable', 'SetOnHauntFn', [instance, 'unknown'], 'boolean'),
      {
        target: 'components.sanityaura',
        name: 'aurafn',
        kind: 'write',
        parameters: [instance, '{ IsNear(inst: NightLightInstance, distance: number): boolean }'],
        returnType: 'number',
      },
    ],
  });
}

export default {
  prefab: 'nightlight',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    nightlight: { archive: config.archive, idleAnimation: config.initialClip, skinArchives: config.skins },
  }),
};
