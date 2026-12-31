import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const profile = {
  file: 'prefabs/oar.lua',
  scenes: standardScenes('oar', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/oar.lua', 'prefabs/ash.lua'],
    animations: { oar: ['oar.zip'], ashes: ['ash.zip'] },
  }),
  requires: ['oar-actions'],
  stubs: {
    'oar-actions': `
      for _, name in ipairs({"ROW", "ROW_CONTROLLER", "ROW_FAIL"}) do
        ACTIONS[name] = { kind = "symbol", name = "ACTIONS." .. name }
      end
      return true
    `,
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      equip: {},
      tuning: ['MASTER_CREWMAN_MULT', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
    },
    { name: 'master-skinned-ocean', master: true, seed: 91, equip: { skin: 'oar_swamp' }, floating: true },
  ],
  typeImports: [
    ['OarInstance', '../oar'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentOwner', '@dontstarve-web/signals'],
    ['FiniteUsesDoer', '../../../componets/src/finiteuses'],
    ['FiniteUsesInst', '../../../componets/src/finiteuses'],
  ],
};

function config(snapshot) {
  const [client, master, skinned] = snapshot.recordings;
  const [archive, swapArchive] = animAssets(client).map(archiveName);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idle, loop] = args(client, 'AnimState', 'PlayAnimation');
  const faceCount = facings(client);
  const clips = snapshotClips(snapshot, `anim/${archive}`, bank, faceCount);
  if (!Object.hasOwn(clips.clips, idle) || archive !== `${build}.zip` || !swapArchive) {
    throw new Error('Unexpected oar ground art');
  }
  const [size] = args(client, 'components.floater', 'SetSize');
  const [scale] = args(client, 'components.floater', 'SetScale');
  if (
    ops(client, 'components.floater', 'SetBankSwapOnFloat').length ||
    ops(skinned, 'AnimState', 'SetBankAndPlayAnimation').length
  ) {
    throw new Error('The wooden oar keeps its bank when floating');
  }
  const owner = (recording, target, name) =>
    recording.operations.filter(op => op.entity !== recording.entity && op.target === target && op.name === name);
  const [[symbol, swapBuild, sourceSymbol]] = owner(master, 'AnimState', 'OverrideSymbol').map(op => op.args);
  const [[skinSymbol, , skinSource, , fallback]] = owner(skinned, 'AnimState', 'OverrideItemSkinSymbol').map(
    op => op.args,
  );
  if (
    symbol !== skinSymbol ||
    skinSource !== swapBuild ||
    fallback !== sourceSymbol ||
    swapArchive !== `${swapBuild}.zip`
  ) {
    throw new Error('Unexpected oar equipment art');
  }
  const [showOnEquip, showOnUnequip] = firstArgs(owner(master, 'AnimState', 'Show'));
  const [hideOnEquip, hideOnUnequip] = firstArgs(owner(master, 'AnimState', 'Hide'));
  const [equipEvent] = firstArgs(owner(skinned, 'inst', 'PushEvent'));
  const skins = Object.fromEntries(
    master.skins.map(({ name, spawned, operations }) => {
      const skin = operations.find(op => op.target === 'AnimState' && op.name === 'SetSkin');
      const image = operations.find(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName');
      if (spawned.length || skin?.args[1] !== build || image?.args[0] !== name) {
        throw new Error(`Unexpected ${name} skin declarations`);
      }
      return [name, `dynamic/${skin.args[0]}.zip`];
    }),
  );
  const maxUses = args(master, 'components.finiteuses', 'SetMaxUses')[0];
  const initialUses = args(master, 'components.finiteuses', 'SetUses')[0];
  if (initialUses !== maxUses) {
    throw new Error('Expected a new wooden oar to start at full durability');
  }
  const consumption = Object.fromEntries(
    ops(master, 'components.finiteuses', 'SetConsumption').map(({ args: [action, uses] }) => {
      if (action?.kind !== 'symbol' || !action.name.startsWith('ACTIONS.')) {
        throw new Error('Expected an action in oar finite uses');
      }
      return [action.name.slice('ACTIONS.'.length), uses];
    }),
  );
  const [fire, offset] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    bank,
    build,
    facings: faceCount,
    idle,
    loop: loop ?? false,
    tags: tags(client),
    skins,
    ...clips,
    floater: { size, scale, effects: floatingEffects(skinned) },
    equip: { symbol, swapBuild, sourceSymbol, showOnEquip, showOnUnequip, hideOnEquip, hideOnUnequip, equipEvent },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      group: args(client, 'Physics', 'SetCollisionGroup')[0],
      mask: args(client, 'Physics', 'SetCollisionMask'),
      radius: args(client, 'Physics', 'SetSphere')[0],
    },
    scrapbookSpecialInfo: written(client, 'inst', 'scrapbook_specialinfo'),
    edible: {
      foodType: written(master, 'components.edible', 'foodtype'),
      health: written(master, 'components.edible', 'healthvalue'),
      hunger: written(master, 'components.edible', 'hungervalue'),
    },
    rowing: {
      force: written(master, 'components.oar', 'force'),
      maxVelocity: written(master, 'components.oar', 'max_velocity'),
      masterCrewmanMultiplier: master.tuning.MASTER_CREWMAN_MULT.OAR_CONSUMPTION,
    },
    weapon: {
      damage: args(master, 'components.weapon', 'SetDamage')[0],
      attackWear: written(master, 'components.weapon', 'attackwear'),
    },
    burnable: {
      prefab: fire,
      offset,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: {
      preset: propagator([master, skinned], 'small'),
      damageRange: written(master, 'components.propagator', 'damagerange'),
      damages: written(master, 'components.propagator', 'damages'),
    },
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    finiteUses: { maxUses, initialUses, consumption },
    haunt: launchHaunt(master),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [
      { target: 'components.finiteuses', name: 'SetOnFinished', parameters: ['ItemEntity'], returnType: 'boolean' },
      {
        target: 'components.finiteuses',
        name: 'SetModifyUseConsumption',
        parameters: ['number', 'string', 'FiniteUsesDoer | undefined', 'unknown', 'FiniteUsesInst'],
        returnType: 'number',
      },
    ].map(contract => ({ ...contract, kind: 'call' })),
    staticContracts: prefabContract('OarInstance'),
    typeImports: profile.typeImports,
    localContracts: {
      fn: {
        parameters: ['unknown', 'string', 'string', 'number | undefined', 'boolean | undefined', 'boolean | undefined'],
        returnType: 'OarInstance',
      },
      onequip: {
        parameters: ['ItemEntity', 'EquipmentOwner', 'string', 'string | undefined'],
        returnType: 'void',
      },
      onunequip: { parameters: ['ItemEntity', 'EquipmentOwner'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'oar',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    oar: {
      skinArchives: config.skins,
      maxUses: config.finiteUses.maxUses,
      ground: {
        animationArchive: config.archive,
        buildArchives: [config.archive],
        bank: config.bank,
        animation: config.clips[config.idle].name,
        loop: config.loop,
        tags: config.tags,
        floater: { size: config.floater.size, scale: config.floater.scale },
      },
    },
  }),
};
