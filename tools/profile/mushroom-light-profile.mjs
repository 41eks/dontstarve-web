import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const file = 'prefabs/mushroom_light.lua';
const instance = 'MushroomLightInstance';

/** The scenarios prefabs/mushroom_light.lua's two lamps share; `prefab` picks the one MakeMushroomLight builds. */
const bulb = { prefab: 'lightbulb', tags: ['lightbattery'] };
const full = { prefab: 'alterguardianhatshard', tags: ['lightcontainer', 'fulllighter'], contents: [] };
const spore = colour => ({ prefab: `spore_${colour}`, tags: ['spore'] });
const [red, green, blue] = ['medium', 'small', 'tall'].map(spore);
const ornament = n => ({ prefab: `winter_ornament_light${n}`, tags: ['lightbattery'] });
const shard = (...contents) => ({ prefab: 'alterguardianhatshard', tags: ['lightcontainer'], contents });

const got = { event: ['itemget'] };
const lost = { event: ['itemlose'] };
const hold = (...contents) => ({ contents });
const status = { field: ['inspectable', 'getstatus', 'self'] };
/** QueueSound's 13 * FRAMES. */
const soundDelay = 13 * (1 / 30);

function mushroomLightScenarios(prefab) {
  const master = (name, options = {}) => ({
    name,
    prefab,
    master: true,
    seed: 42,
    taskHandles: true,
    componentMethods: { preserver: ['SetPerishRateMultiplier'] },
    containerItems: [],
    queries: { burnable: { IsBurning: false } },
    ...options,
  });
  return [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master', { skins: true, tuning: ['PERISH_MUSHROOM_LIGHT_MULT'] }),
    // A second draw of MakeSmallPropagator's random ranges.
    master('master-seed-43', { seed: 43 }),
    // One battery to four, a stronger light each time, then none.
    master('master-batteries', {
      steps: [
        status,
        hold(bulb),
        got,
        status,
        hold(bulb, bulb),
        got,
        hold(bulb, bulb, bulb),
        got,
        hold(bulb, bulb, bulb, bulb),
        got,
        hold(),
        lost,
        status,
        lost,
      ],
    }),
    // A fulllighter gives the strongest light and stops its contents perishing, until it is taken out.
    master('master-fulllight', { steps: [hold(bulb, full), got, hold(bulb), lost] }),
    // Spores and light ornaments, held or inside a lightcontainer, tint the light of mushroom_light2.
    master('master-colours', {
      steps: [
        hold(red),
        got,
        hold(red, green),
        got,
        ...(prefab === 'mushroom_light2' ? [{ taskAt: soundDelay }] : []),
        hold(red, green, blue),
        got,
        hold(red, red, red, red),
        got,
        hold(ornament(5), ornament(2), ornament(7)),
        got,
        hold(shard(green), shard(blue), shard(red), shard(bulb)),
        got,
        hold(),
        lost,
      ],
    }),
    // One to four red spores: each entry of colour_tint and mult_tint, on the green and blue channels.
    ...(prefab === 'mushroom_light2'
      ? [master('master-tints', { steps: [1, 2, 3, 4].flatMap(n => [hold(...Array(n).fill(red)), got]) })]
      : []),
    // POPULATING: a loading container fills without transitions or sounds.
    master('master-populating', {
      populating: true,
      steps: [hold(bulb), got, hold(), lost],
    }),
    master('master-work', {
      spawnStubs: ['collapse_small'],
      steps: [
        { event: ['onbuilt'] },
        { work: ['SetOnWorkCallback', 2] },
        hold(bulb),
        got,
        { work: ['SetOnWorkCallback', 1] },
        { work: ['SetOnWorkCallback', 0] },
        { work: ['SetOnFinishCallback', 0] },
        { save: true },
      ],
    }),
    master('master-burning', { queries: { burnable: { IsBurning: true } }, steps: [{ save: true }] }),
    // The queued colour sound is cancelled as it burns up; a burnt lamp ignores its container and the hammer's hit.
    master('master-burnt', {
      steps: [
        hold(red),
        got,
        hold(red, blue),
        got,
        { event: ['burntup'] },
        { call: ['OnLoad'] },
        { call: ['OnLoad', { burnt: true }] },
        status,
        { save: true },
        got,
        { work: ['SetOnWorkCallback', 1] },
      ],
    }),
  ];
}

const byName = snapshot => Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const last = (recording, target, name) => ops(recording, target, name).at(-1).args;
/** One value over every recording that makes the call. */
function only(values, what) {
  const distinct = [...new Set(values)];
  if (distinct.length !== 1) {
    throw new Error(`Expected one ${what}, found ${distinct}`);
  }
  return distinct[0];
}

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master, 'master-seed-43': seed43 } = recordings;
  const batteries = recordings['master-batteries'];
  const { prefab } = snapshot;
  const onlywhite = written(master, 'inst', 'onlywhite');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, panel, ...others] = animAssets(client);
  if (bank !== prefab || animation !== `anim/${build}.zip` || others.length || facings(client) !== 1) {
    throw new Error(`Unsupported ${prefab} art layout`);
  }
  const catalog = snapshotClips(snapshot, animation, bank, 1);
  // Line 172 plays colour_change only on mushroom_light2: the scan of the shared file also finds it for the white lamp.
  if (!same(Object.keys(catalog.clipsNotInBank), onlywhite ? ['colour_change'] : []) || catalog.dynamicClips.length) {
    throw new Error(`Expected every ${prefab} clip in its bank`);
  }
  const skins = Object.fromEntries(
    master.skins.map(({ name, operations }) => {
      const [setSkin, ...rest] = operations;
      if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== build || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  const light = (recording, name) => ops(recording, 'Light', name).map(op => op.args);
  const { PERISH_MUSHROOM_LIGHT_MULT } = master.tuning;
  const rates = recording => firstArgs(ops(recording, 'components.preserver', 'SetPerishRateMultiplier'));
  // light_str[1..4], then fulllight_light_str.
  const strengths = recording =>
    light(recording, 'SetRadius').map(([radius], i) => ({
      radius,
      falloff: light(recording, 'SetFalloff')[i][0],
      intensity: light(recording, 'SetIntensity')[i][0],
    }));
  const lightStr = strengths(batteries);
  const [fullLight, afterFull] = strengths(recordings['master-fulllight']);
  if (
    lightStr.length !== 4 ||
    !same(afterFull, lightStr[0]) ||
    !same(rates(recordings['master-fulllight']), [PERISH_MUSHROOM_LIGHT_MULT, 0, PERISH_MUSHROOM_LIGHT_MULT])
  ) {
    throw new Error(`Unexpected ${prefab} light strengths`);
  }
  const statuses = recording =>
    firstArgs(ops(recording, 'components.inspectable', 'getstatus', { kind: 'return' })).join();
  const saved = name => ops(recordings[name], 'inst', 'OnSave', { kind: 'return' })[0].args[0];
  if (
    statuses(batteries) !== 'OFF,ON,OFF' ||
    statuses(recordings['master-burnt']) !== 'BURNT' ||
    !same(
      [saved('master-work'), saved('master-burning'), saved('master-burnt')],
      [{}, { burnt: true }, { burnt: true }],
    )
  ) {
    throw new Error(`Unexpected ${prefab} status or save data`);
  }
  const sounds = name => firstArgs(ops(recordings[name], 'SoundEmitter', 'PlaySound'));
  const toggle = only(sounds('master-batteries'), 'toggle sound');
  if (sounds('master-populating').length) {
    throw new Error(`Expected a populating ${prefab} to make no sound`);
  }
  const [colourSound] = sounds('master-colours').filter(sound => sound !== toggle);
  if (onlywhite !== (colourSound === undefined)) {
    throw new Error(`Unexpected ${prefab} colour sound`);
  }
  const [fxPrefab] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    ...catalog,
    skins,
    tags: tags(client, file),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    onlywhite,
    panelArchive: archiveName(panel),
    container: args(master, 'components.container', 'WidgetSetup')[0],
    unlitMultColour: args(client, 'AnimState', 'SetMultColour'),
    light: { colour: args(client, 'Light', 'SetColour'), enabled: args(client, 'Light', 'Enable')[0] },
    lightStr,
    fullLight,
    ...(onlywhite ? {} : { tint: tints(recordings) }),
    bloom: only(firstArgs(ops(batteries, 'AnimState', 'SetBloomEffectHandle')), 'bloom effect'),
    perishRate: PERISH_MUSHROOM_LIGHT_MULT,
    fullLightPerishRate: 0,
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    workable: hammerWorkable(master, prefab),
    collapse: {
      prefab: one(recordings['master-work'], 'global', 'SpawnPrefab', { entity: 0 }).args[0],
      material: one(recordings['master-work'], 'inst', 'SetMaterial', { entity: null }).args[0],
    },
    burnable: {
      fxPrefab,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([master, seed43], 'small'),
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    sounds: { toggle, craft: sounds('master-work')[0], ...(onlywhite ? {} : { colour: colourSound }) },
    ...(onlywhite ? {} : { colourSoundDelay: last(recordings['master-colours'], 'inst', 'DoTaskInTime')[0] }),
    events: firstArgs(ops(master, 'inst', 'ListenForEvent').filter(op => op.source.file === file)),
  };
}

/**
 * colour_tint and mult_tint by the number of other-coloured spores, read from a bulb and one to four red spores, and
 * COLOURED_LIGHTS' items, whose effect master-colours records.
 */
function tints(recordings) {
  const calls = (name, target, method) => ops(recordings[name], target, method).map(op => op.args);
  const green = (target, method) => [
    calls('master-batteries', target, method)[1][1],
    ...calls('master-tints', target, method)
      .slice(1)
      .map(([, g]) => g),
  ];
  const [, , balancedSpores, , ornaments, nested] = calls('master-colours', 'Light', 'SetColour').slice(1);
  const rounded = colour => colour.map(c => Math.round(c * 1e9) / 1e9);
  if (!same(rounded(balancedSpores), rounded(ornaments)) || !same(rounded(balancedSpores), rounded(nested))) {
    throw new Error('Expected ornaments and nested spores to tint as loose spores do');
  }
  const colour = green('Light', 'SetColour');
  const oneRed = calls('master-tints', 'Light', 'SetColour')[1][0];
  return { colour, mult: green('AnimState', 'SetMultColour'), share: Math.round(1 / (oneRed - colour[0])) };
}

const self = { parameters: [instance], returnType: 'void' };
const predicate = { parameters: ['ItemEntity'], returnType: 'boolean' };
const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: [
      ['EntityPersistData', '../saveRecord'],
      ['ItemEntity', '@dontstarve-web/inventory'],
      ['SoundEventPath', '../sound'],
      ['WorkableOnFinishFn', '../../../componets/src/workable'],
      ['WorkableOnWorkFn', '../../../componets/src/workable'],
      [instance, '../mushroom_light'],
    ],
    staticContracts: prefabContract(instance),
    localContracts: {
      IsLightOn: { parameters: [instance], returnType: 'boolean' },
      ClearSoundQueue: self,
      OnQueuedSound: { parameters: [instance, 'SoundEventPath'], returnType: 'void' },
      QueueSound: { parameters: [instance, 'number', 'SoundEventPath'], returnType: 'void' },
      IsRedSpore: predicate,
      IsGreenSpore: predicate,
      IsBlueSpore: predicate,
      is_battery_type: predicate,
      is_fulllighter: predicate,
      UpdateLightState: self,
      onbuilt: self,
    },
    registrations: [
      ...workableRegistrations(instance),
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string',
      },
      ...persistRegistrations(instance),
    ],
  });

export const mushroomLightProfile = prefab => ({
  prefab,
  profile: {
    file,
    requires: ['prefabutil'],
    scenes: standardScenes(prefab, {
      chains: ['blast', 'fire', 'sinking'],
      prefabFiles: [
        'prefabs/mushroom_light.lua',
        'prefabs/shroom_skin.lua',
        'prefabs/fertilizer.lua',
        'prefabs/ash.lua',
        'prefabs/poop.lua',
        'prefabs/flies.lua',
        'prefabs/boneshard.lua',
        'prefabs/log.lua',
        'prefabs/veggies.lua',
      ],
      animations: {
        [prefab]: [`${prefab}.zip`],
        shroom_skin: ['shroom_skin.zip'],
        fertilizer: ['fertilizer.zip'],
        ashes: ['ash.zip'],
        poop: ['poop.zip'],
        flies: ['flies.zip'],
        bone_shards: ['bone_shards.zip'],
        log: ['log.zip'],
        farm_plant_seeds: ['farm_plant_seeds.zip'],
      },
    }),
    scenarios: mushroomLightScenarios(prefab),
  },
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    [prefab]: { archive: config.archive, idleAnimation: config.initialClip, skinArchives: config.skins },
  }),
});
