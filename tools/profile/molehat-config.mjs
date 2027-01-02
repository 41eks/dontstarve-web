import { isDeepStrictEqual } from 'node:util';

import { animAssets, args, bankClips, ops, tags, written } from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const tuning = [
  'MOLEHAT_PERISHTIME',
  'TURNON_FUELED_CONSUMPTION',
  'TURNON_FULL_FUELED_CONSUMPTION',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

// hats.lua adds snowmandecor to every hat; it draws nothing this profile records. Its equippable also registers the
// equip-to-model callback; the mole hat's fueled sets its depleted callback and first period.
const componentMethods = {
  snowmandecor: [],
  equippable: ['SetOnEquipToModel'],
  fueled: ['SetDepletedFn', 'SetFirstPeriod', 'StartConsuming', 'StopConsuming'],
};

const profile = {
  file: 'prefabs/hats.lua',
  scenes: standardScenes('molehat', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/hats.lua'],
    animations: { molehat: ['hat_mole.zip'] },
  }),
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42, componentMethods },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      componentMethods,
      equip: { hat: 'molehat' },
      tuning,
    },
    {
      name: 'master-skinned',
      master: true,
      seed: 42,
      componentMethods,
      equip: { hat: 'molehat', skin: 'molehat_goggles' },
      tuning,
    },
    {
      name: 'master-skinned-tail',
      master: true,
      seed: 42,
      componentMethods,
      equip: { hat: 'molehat', skin: 'molehat_tail' },
      tuning,
    },
    {
      name: 'master-perish',
      master: true,
      seed: 42,
      componentMethods,
      tuning,
      // The wearer holds the hat: mole_perish turns its vision off through inventoryitem.owner.
      equip: { hat: 'molehat', deferUnequip: true, holdsItem: true },
      queries: { equippable: { IsEquipped: true } },
      steps: [{ run: ['fueled', 'SetDepletedFn', 'self'] }],
    },
    {
      name: 'master-perish-unequipped',
      master: true,
      seed: 42,
      componentMethods,
      tuning,
      queries: { equippable: { IsEquipped: false } },
      steps: [{ run: ['fueled', 'SetDepletedFn', 'self'] }],
    },
  ],
};

const find = (snapshot, name) => {
  const recording = snapshot.recordings.find(recording => recording.scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
};

/** The wearer's sounds and the hat's fuel and removal calls, in order, as `target.name arg`. */
const sequence = recording =>
  recording.operations
    .filter(
      op =>
        op.kind === 'call' &&
        ((op.target === 'SoundEmitter' && op.name === 'PlaySound') ||
          (op.target === 'components.fueled' && /Consuming$/.test(op.name)) ||
          (op.target === 'inst' && op.name === 'Remove')),
    )
    .map(op => [`${op.target}.${op.name}`, ...(op.args ?? [])].join(' '));

function config(snapshot) {
  const client = find(snapshot, 'client');
  const master = find(snapshot, 'master');
  const goggles = find(snapshot, 'master-skinned');
  const tail = find(snapshot, 'master-skinned-tail');
  const perish = find(snapshot, 'master-perish');
  const perishUnequipped = find(snapshot, 'master-perish-unequipped');
  const t = master.tuning;

  // hats.lua simple(): SetBank(name.."hat") / SetBuild("hat_"..name) / PlayAnimation("anim").
  const [bank] = args(master, 'AnimState', 'SetBank');
  const [build] = args(master, 'AnimState', 'SetBuild');
  const [idle, idleLoop] = args(master, 'AnimState', 'PlayAnimation');
  if (
    !isDeepStrictEqual(animAssets(client), ['anim/hat_mole.zip']) ||
    bank !== 'molehat' ||
    build !== 'hat_mole' ||
    idle !== 'anim' ||
    idleLoop !== undefined ||
    !bankClips('anim/hat_mole.zip', bank).has(idle)
  ) {
    throw new Error('Unexpected molehat ground art');
  }

  // simple()'s hat tag, then mole_custom_init's nightvision, which playervision reads from the wearer's equipment.
  const allTags = tags(master);
  if (!isDeepStrictEqual(allTags, ['hat', 'nightvision']) || !isDeepStrictEqual(tags(client), allTags)) {
    throw new Error(`Unexpected molehat tags: ${allTags.join()}`);
  }

  // fns.mole: fueled with wormlight fuel, its full level, the first-period consumption and accepting fuel.
  const fuelType = written(master, 'components.fueled', 'fueltype');
  const [maxFuel] = args(master, 'components.fueled', 'InitializeFuelLevel');
  const [firstPeriod, firstPeriodFull] = args(master, 'components.fueled', 'SetFirstPeriod');
  const accepting = written(master, 'components.fueled', 'accepting');
  if (
    fuelType !== 'WORMLIGHT' ||
    maxFuel !== t.MOLEHAT_PERISHTIME ||
    firstPeriod !== t.TURNON_FUELED_CONSUMPTION ||
    firstPeriodFull !== t.TURNON_FULL_FUELED_CONSUMPTION ||
    accepting !== true
  ) {
    throw new Error('Unexpected molehat fuel');
  }

  // mole_onequip / mole_onunequip: _onequip swaps swap_hat and starts the fuel, then the wearer plays moggles_on;
  // unequipping stops the fuel and plays moggles_off.
  const swap = args(master, 'AnimState', 'OverrideSymbol', { entity: 2 });
  const on = 'SoundEmitter.PlaySound dontstarve_DLC001/common/moggles_on';
  const off = 'SoundEmitter.PlaySound dontstarve_DLC001/common/moggles_off';
  const equipCycle = ['components.fueled.StartConsuming', on, 'components.fueled.StopConsuming', off];
  if (!isDeepStrictEqual(swap, ['swap_hat', build, 'swap_hat']) || !isDeepStrictEqual(sequence(master), equipCycle)) {
    throw new Error(`Unexpected molehat equip: ${sequence(master).join('; ')}`);
  }

  // skinprefabs.lua: molehat_goggles is open-top, so molehat_init_fn replaces the equip callback with
  // opentop_onequip, which starts the fuel but never plays moggles_on; molehat_tail keeps mole_onequip.
  const skins = master.skins.map(skin => {
    const [skinName, skinBuild] = args(skin, 'AnimState', 'SetSkin');
    const openTop = ops(skin, 'inst', 'AddTag').some(op => op.args[0] === 'open_top_hat');
    if (skin.spawned.length || skinName !== skin.name || skinBuild !== build) {
      throw new Error(`Unexpected ${skin.name} skin declaration`);
    }
    return { name: skin.name, openTop };
  });
  if (
    !isDeepStrictEqual(skins, [
      { name: 'molehat_goggles', openTop: true },
      { name: 'molehat_tail', openTop: false },
    ]) ||
    !isDeepStrictEqual(sequence(goggles), [
      'components.fueled.StartConsuming',
      'components.fueled.StopConsuming',
      off,
    ]) ||
    !isDeepStrictEqual(sequence(tail), equipCycle)
  ) {
    throw new Error(`Unexpected molehat skin equip: ${sequence(goggles).join('; ')} / ${sequence(tail).join('; ')}`);
  }

  // mole_perish: worn, the owner plays moggles_off before the hat removes itself; on the ground it only removes.
  // The recorder's unequip after the removal is the deferred unequip, not mole_perish's.
  const removed = 'inst.Remove';
  if (
    !isDeepStrictEqual(sequence(perish).slice(0, 4), ['components.fueled.StartConsuming', on, off, removed]) ||
    !isDeepStrictEqual(sequence(perishUnequipped), [removed])
  ) {
    throw new Error(`Unexpected molehat perish: ${sequence(perish).join('; ')}`);
  }

  return {
    archive: `${build}.zip`,
    bank,
    build,
    clip: idle,
    tags: allTags,
    fueled: { fuelType, maxFuel, firstPeriod: [firstPeriod, firstPeriodFull], accepting },
    sounds: { on: on.split(' ')[1], off: off.split(' ')[1] },
    skins,
    haunt: {
      cooldown: ops(master, 'components.hauntable', 'cooldown', { kind: 'write' }).at(-1).args[0],
      chance: t.HAUNT_CHANCE_ALWAYS,
      speed: t.LAUNCH_SPEED_SMALL,
      value: t.HAUNT_TINY,
    },
  };
}

// Only the mole section of hats.lua is this prefab's: the rest of the file is other hats.
const MOLE_FIRST_LINE = 1785;
const MOLE_LAST_LINE = 1840;

function signatures(snapshot) {
  const localFunctions = snapshot.localFunctions.filter(
    fn => fn.startLine >= MOLE_FIRST_LINE && fn.startLine <= MOLE_LAST_LINE,
  );
  if (localFunctions.length === 0) {
    throw new Error('No mole local functions in the snapshot');
  }
  return (
    emitPrefabSignatures([{ ...snapshot, localFunctions }], {
      registrations: [],
      staticContracts: new Map(),
      typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
      localContracts: {
        mole_turnon: { parameters: ['MoleHatOwner'], returnType: 'void' },
        mole_turnoff: { parameters: ['MoleHatOwner'], returnType: 'void' },
        mole_onequip: { parameters: ['ItemEntity', 'MoleHatOwner'], returnType: 'void' },
        mole_onunequip: { parameters: ['ItemEntity', 'MoleHatOwner'], returnType: 'void' },
        mole_perish: { parameters: ['ItemEntity'], returnType: 'void' },
        mole_custom_init: { parameters: ['ItemEntity'], returnType: 'void' },
      },
    }) +
    `\n/** The wearer, as the mole hat callbacks reach it: it plays the goggle sounds when it has a SoundEmitter. */\n` +
    `export type MoleHatOwner = {\n  readonly SoundEmitter?: { PlaySound(path: string): unknown };\n};\n`
  );
}

export default {
  prefab: 'molehat',
  profile,
  config,
  signatures,
};
