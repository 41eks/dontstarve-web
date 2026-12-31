import { isDeepStrictEqual } from 'node:util';

import { args, animAssets, bankClips, firstArgs, ops, tags } from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const tuning = [
  'ARMOR_RUINSHAT',
  'ARMOR_RUINSHAT_ABSORPTION',
  'ARMOR_RUINSHAT_PROC_CHANCE',
  'ARMOR_RUINSHAT_COOLDOWN',
  'ARMOR_RUINSHAT_DURATION',
  'ARMOR_RUINSHAT_DMG_AS_SANITY',
  'FULL_ABSORPTION',
  'RUINSHAT_SHADOW_LEVEL',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

// hats.lua adds snowmandecor to every hat; it draws nothing this profile records. Its equippable also registers the
// equip-to-model callback, and the ruins hat's armor is configured by field writes the recorder does not know.
const componentMethods = {
  snowmandecor: [],
  equippable: ['SetOnEquipToModel'],
  armor: ['InitCondition', 'SetAbsorption'],
};

const profile = {
  file: 'prefabs/hats.lua',
  scenes: standardScenes('ruinshat', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/hats.lua'],
    animations: { ruinshat: ['hat_ruins.zip'] },
  }),
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil'],
  prefabFiles: ['prefabs/forcefieldfx.lua'],
  scenarios: [
    { name: 'client', master: false, seed: 42, componentMethods },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      componentMethods,
      // The redirected attack does not roll for the forcefield.
      equip: { hat: 'ruinshat', ownerEvents: [['attacked', { redirected: true }]] },
      tuning,
    },
    {
      name: 'master-skinned',
      master: true,
      seed: 42,
      componentMethods,
      equip: { hat: 'ruinshat', skin: 'ruinshat_an' },
      tuning,
    },
    {
      name: 'master-proc',
      master: true,
      seed: 42,
      taskHandles: true,
      componentMethods,
      tuning,
      // A guaranteed roll; the checked-in chance comes from the master recording.
      tuningOverrides: { ARMOR_RUINSHAT_PROC_CHANCE: 1 },
      equip: {
        hat: 'ruinshat',
        // componentutil.lua ShouldProcOnAttackedOrBlocked: only another attacker's hit rolls the proc.
        ownerEvents: [['attacked', { attacker: { components: {} } }]],
        // Run the steps while the hat is still on: the proc, its damage, its duration and the cooldown.
        deferUnequip: true,
      },
      steps: [
        { field: ['armor', 'ontakedamage', 10] },
        { event: ['armordamaged', 10] },
        ...Array.from({ length: 6 }, () => ({ spawnedPeriodic: 'forcefieldfx' })),
        { taskAt: 4 },
        { spawnedTask: 'forcefieldfx' },
        { taskAt: 5 },
      ],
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

function config(snapshot) {
  const client = find(snapshot, 'client');
  const master = find(snapshot, 'master');
  const skinned = find(snapshot, 'master-skinned');
  const proc = find(snapshot, 'master-proc');
  const t = master.tuning;

  // hats.lua simple(): SetBank(name.."hat") / SetBuild("hat_"..name) / PlayAnimation("anim").
  const [bank] = args(master, 'AnimState', 'SetBank');
  const [build] = args(master, 'AnimState', 'SetBuild');
  const [idle, idleLoop] = args(master, 'AnimState', 'PlayAnimation');
  if (
    !isDeepStrictEqual(animAssets(client), ['anim/hat_ruins.zip']) ||
    bank !== 'ruinshat' ||
    build !== 'hat_ruins' ||
    idle !== 'anim' ||
    idleLoop !== undefined ||
    !bankClips('anim/hat_ruins.zip', bank).has(idle)
  ) {
    throw new Error('Unexpected ruinshat ground art');
  }

  // ruins_custom_init: the tags simple() already added, then the ruins ones.
  const allTags = tags(master);
  if (!isDeepStrictEqual(allTags, ['hat', 'open_top_hat', 'metal', 'hardarmor', 'shadowlevel'])) {
    throw new Error(`Unexpected ruinshat tags: ${allTags.join()}`);
  }

  const [condition, absorption] = args(master, 'components.armor', 'InitCondition');
  if (condition !== t.ARMOR_RUINSHAT || absorption !== t.ARMOR_RUINSHAT_ABSORPTION) {
    throw new Error('The armor condition does not match tuning');
  }
  const [shadowLevel] = args(master, 'components.shadowlevel', 'SetDefaultLevel');
  if (shadowLevel !== t.RUINSHAT_SHADOW_LEVEL) {
    throw new Error('The shadow level does not match tuning');
  }

  // skinprefabs.lua: the skins re-skin the hat build, and hats.json owns the table the equipped hat reads.
  const skins = master.skins.map(skin => {
    const [skinName, skinBuild] = args(skin, 'AnimState', 'SetSkin');
    if (skin.spawned.length || skinName !== skin.name || skinBuild !== build) {
      throw new Error(`Unexpected ${skin.name} skin declaration`);
    }
    return skin.name;
  });
  if (!isDeepStrictEqual(skins, ['ruinshat_an', 'ruinshat_arcane', 'ruinshat_chess'])) {
    throw new Error(`Unexpected ruinshat skins: ${skins.join()}`);
  }
  const skinnedEquip = ops(skinned, 'inst', 'PushEvent', { entity: null })
    .map(({ args: [name, skin] }) => [name, skin])
    .filter(([name]) => name === 'equipskinneditem');
  if (skinnedEquip.length !== 1 || skinnedEquip[0][1] !== 'ruinshat_an') {
    throw new Error('The skinned equip does not push its skin');
  }

  // ruinshat_proc: the forcefield, its full absorption and the duration task; ruinshat_unproc restores the armor.
  const procTags = firstArgs(ops(proc, 'inst', 'AddTag'));
  const absorptions = firstArgs(ops(proc, 'components.armor', 'SetAbsorption'));
  const itemTasks = firstArgs(ops(proc, 'inst', 'DoTaskInTime'));
  const [spawned] = args(proc, 'global', 'SpawnPrefab', { entity: 0 });
  if (
    !procTags.includes('forcefield') ||
    !isDeepStrictEqual(absorptions, [t.FULL_ABSORPTION, t.ARMOR_RUINSHAT_ABSORPTION]) ||
    !isDeepStrictEqual(itemTasks.slice(0, 2), [t.ARMOR_RUINSHAT_DURATION, t.ARMOR_RUINSHAT_COOLDOWN]) ||
    spawned !== 'forcefieldfx' ||
    proc.tuning.ARMOR_RUINSHAT_PROC_CHANCE !== 1
  ) {
    throw new Error('Unexpected ruinshat forcefield cycle');
  }
  if (ops(proc, 'components.armor', 'ontakedamage', { kind: 'write' }).length !== 2) {
    throw new Error('Expected the damage callback to be set and cleared');
  }

  // forcefieldfx.lua fn: the child's art, light, loop and teardown, on the entity SpawnPrefab returned.
  const fx = ops(proc, 'global', 'SpawnPrefab', { entity: 0 })[0].args[1].entity;
  const fxArgs = (target, name) => args(proc, target, name, { entity: fx });
  const [fxBank] = fxArgs('AnimState', 'SetBank');
  const [fxBuild] = fxArgs('AnimState', 'SetBuild');
  if (fxBank !== fxBuild || fxBank !== 'forcefield') {
    throw new Error('Unexpected forcefield bank');
  }
  const plays = ops(proc, 'AnimState', 'PlayAnimation', { entity: fx }).map(({ args: [name] }) => name);
  const pushes = ops(proc, 'AnimState', 'PushAnimation', { entity: fx }).map(({ args: [name, loop] }) => [name, loop]);
  if (
    !isDeepStrictEqual(plays, ['open', 'hit', 'close']) ||
    pushes[0]?.[0] !== 'idle_loop' ||
    pushes[0][1] !== true ||
    pushes.some(([name]) => name !== 'idle_loop')
  ) {
    throw new Error(`Unexpected forcefield clips: ${plays.join()}, ${pushes.join()}`);
  }
  const clips = {
    open: plays[0],
    idle: pushes[0][0],
    hit: plays[1],
    close: plays[2],
  };
  const forcefieldClips = bankClips(`anim/${fxBank}.zip`, fxBank);
  if (Object.values(clips).some(clip => !forcefieldClips.has(clip))) {
    throw new Error('The forcefield plays a clip outside its bank');
  }
  const [sound, soundName] = fxArgs('SoundEmitter', 'PlaySound');
  const radii = ops(proc, 'Light', 'SetRadius', { entity: fx }).map(({ args: [value] }) => value);
  const [radius] = radii;
  const [intensity] = fxArgs('Light', 'SetIntensity');
  const [falloff] = fxArgs('Light', 'SetFalloff');
  const colour = fxArgs('Light', 'SetColour');
  const [enabled] = fxArgs('Light', 'Enable');
  const [clientModulation] = fxArgs('Light', 'EnableClientModulation');
  const maxRadius = Math.max(...radii);
  const [period] = ops(proc, 'inst', 'DoPeriodicTask', { entity: fx })[0].args;
  const [removeDelay, removeCallback] = args(proc, 'inst', 'DoTaskInTime', { entity: fx });
  const offset = fxArgs('Transform', 'SetPosition');
  if (
    radius !== 0 ||
    maxRadius !== 3 ||
    enabled !== true ||
    clientModulation !== true ||
    sound !== 'dontstarve/wilson/forcefield_LP' ||
    soundName !== 'loop' ||
    removeCallback.name !== 'inst.Remove'
  ) {
    throw new Error('Unexpected forcefield light');
  }

  return {
    tags: allTags,
    armor: { condition, absorption },
    shadowLevel,
    proc: {
      chance: t.ARMOR_RUINSHAT_PROC_CHANCE,
      duration: t.ARMOR_RUINSHAT_DURATION,
      cooldown: t.ARMOR_RUINSHAT_COOLDOWN,
      sanityPerDamage: t.ARMOR_RUINSHAT_DMG_AS_SANITY,
      absorption: t.FULL_ABSORPTION,
    },
    forcefield: {
      archive: `${fxBuild}.zip`,
      bank: fxBank,
      build: fxBuild,
      clips,
      offset,
      light: { maxRadius, intensity, falloff, colour },
      updatePeriod: period,
      removeDelay,
    },
    haunt: {
      // MakeHauntableLaunch runs in both simple() and fns.ruins: the last write is its cooldown.
      cooldown: ops(master, 'components.hauntable', 'cooldown', { kind: 'write' }).at(-1).args[0],
      chance: t.HAUNT_CHANCE_ALWAYS,
      speed: t.LAUNCH_SPEED_SMALL,
      value: t.HAUNT_TINY,
    },
  };
}

// Only the ruins section of hats.lua (Lua 426-554) is this prefab's: the rest of the file is other hats.
const RUINS_FIRST_LINE = 420;
const RUINS_LAST_LINE = 555;

function signatures(snapshot) {
  const localFunctions = snapshot.localFunctions.filter(
    fn => fn.startLine >= RUINS_FIRST_LINE && fn.startLine <= RUINS_LAST_LINE,
  );
  if (localFunctions.length === 0) {
    throw new Error('No ruins local functions in the snapshot');
  }
  return (
    emitPrefabSignatures([{ ...snapshot, localFunctions }], {
      registrations: [],
      staticContracts: new Map(),
      typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
      localContracts: {
        ruinshat_fxanim: { parameters: ['ItemEntity'], returnType: 'void' },
        ruinshat_oncooldown: { parameters: ['ItemEntity'], returnType: 'void' },
        ruinshat_unproc: { parameters: ['ItemEntity'], returnType: 'void' },
        ruinshat_proc: { parameters: ['ItemEntity', 'RuinsHatOwner'], returnType: 'void' },
        tryproc: { parameters: ['ItemEntity', 'RuinsHatOwner', 'RuinsHatAttackedData'], returnType: 'void' },
        ruins_onunequip: { parameters: ['ItemEntity', 'RuinsHatOwner'], returnType: 'void' },
        ruins_onequip: { parameters: ['ItemEntity', 'RuinsHatOwner'], returnType: 'void' },
        ruins_custom_init: { parameters: ['ItemEntity'], returnType: 'void' },
        ruins_onremove: { parameters: ['ItemEntity'], returnType: 'void' },
      },
    }) +
    `\n/** The wearer, as the ruins hat callbacks reach it: its sanity takes the forcefield damage. */\n` +
    `export type RuinsHatOwner = {\n  readonly components?: {\n    readonly sanity?: { DoDelta(amount: number, overtime?: boolean): unknown };\n  };\n};\n\n` +
    `/** The data of the "attacked" event the wearer pushes: a redirected hit does not roll for the forcefield. */\n` +
    `export interface RuinsHatAttackedData {\n  readonly redirected?: unknown;\n}\n`
  );
}

export default {
  prefab: 'ruinshat',
  profile,
  config,
  signatures,
};
