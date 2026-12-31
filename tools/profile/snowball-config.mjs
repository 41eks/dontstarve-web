import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  firstArgs,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'SnowballInstance';
const componentMethods = {
  complexprojectile: ['SetHorizontalSpeed', 'SetGravity', 'SetLaunchOffset', 'SetOnHit'],
  wateryprotection: ['AddIgnoreTag', 'SpreadProtection'],
};

/**
 * prefabs/waterprojectiles.lua's snowball, which the Ice Flingomatic shoots. The other prefabs of the file, the water
 * balloon, ink, bile and waterstreak projectiles, only share common_fn. Its flight and its hit are in firesuppressor's scenes.
 */
const profile = {
  file: 'prefabs/waterprojectiles.lua',
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, componentMethods },
  ],
  typeImports: [[instance, '../waterprojectiles']],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [archive] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [clip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const projectile = name => args(master, 'components.complexprojectile', name)[0];
  const spreads = name => written(master, 'components.wateryprotection', name);
  if (
    archiveName(archive) !== `${bank}.zip` ||
    bank !== build ||
    loop !== true ||
    facings(client) !== 1 ||
    projectile('SetOnHit').name !== 'OnHitSnow'
  ) {
    throw new Error('Unsupported snowball configuration');
  }
  const { clips, clipsNotInBank, dynamicClips } = clipCatalog({
    plays: [{ ...snapshot.clipPlays[0], clip, kind: 'play', loop }],
    bankClips: bankClips(archive, bank),
    facings: 1,
  });
  const { x, y, z } = projectile('SetLaunchOffset');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    bank,
    build,
    initialClip: clip,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    complexprojectile: {
      horizontalSpeed: projectile('SetHorizontalSpeed'),
      gravity: projectile('SetGravity'),
      launchOffset: [x, y, z],
    },
    wateryprotection: {
      extinguishheatpercent: spreads('extinguishheatpercent'),
      temperaturereduction: spreads('temperaturereduction'),
      witherprotectiontime: spreads('witherprotectiontime'),
      addcoldness: spreads('addcoldness'),
      ignoretags: firstArgs(ops(master, 'components.wateryprotection', 'AddIgnoreTag')),
    },
    hitFx: 'splash_snow_fx',
  };
}

const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      OnHitSnow: { parameters: [instance, 'unknown', 'unknown'], returnType: 'void' },
    },
  });

export default { prefab: 'snowball', profile, config, signatures };
