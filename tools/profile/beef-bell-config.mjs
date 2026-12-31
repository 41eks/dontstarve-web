import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'BeefBellInstance';
const COMPONENTS = ['leader', 'useabletargeteditem', 'migrationpetowner'];
const BEEFALO = 'entity:beefalo:follower,health';
const PLAYER = 'entity:player:inventory';
/** The beefalo's side of the bond (beefalo.lua SetBeefBellOwner), which the leader component then keeps. */
const beefalo = (body = 'bell.components.leader:AddFollower(inst) return true') => ({
  fixture:
    `local bell, argument = ... local target = argument('${BEEFALO}') target.prefab = 'beefalo' ` +
    `target.SetBeefBellOwner = function(inst, bell) ${body} end ` +
    `argument('${PLAYER}').components.inventory.FindItem = function() end`,
});
/** The owner carries another bell; `linked` says whether it has a beefalo. */
const otherBell = linked => ({
  fixture:
    `local bell, argument = ... local other = argument('entity:bell') other.HasBeefalo = function() return ${linked} end ` +
    `argument('${PLAYER}').components.inventory.FindItem = function(_, test) return test(other) and other or nil end`,
});
const use = (target = BEEFALO, user = PLAYER) => ({
  component: ['useabletargeteditem', 'StartUsingItem', target, ...(user ? [user] : [])],
  capture: true,
});
const stop = { component: ['useabletargeteditem', 'StopUsingItem'] };
const putInInventory = { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self', PLAYER] };
const pet = { component: ['migrationpetowner', 'GetPet'], capture: true };
const dead = { queries: { health: { IsDead: true } } };
const BACKPACK = 'entity:backpack:container,inventoryitem';
const putInBackpack = { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self', BACKPACK] };
const onTarget = lua => ({ fixture: `local bell, argument = ... local target = argument('${BEEFALO}') ${lua}` });
const backpackBell = {
  fixture:
    `local bell, argument = ... local other = argument('entity:bell') other.HasBeefalo = function() return true end ` +
    `local pack = argument('${BACKPACK}') pack.components.container.FindItem = function(_, test) return test(other) and other or nil end ` +
    'pack.components.inventoryitem.GetGrandOwner = function() return pack end',
};
const CLOTHING = { beef_body: 'beefalo_body_ice' };
/** GetSaveRecord and SpawnSaveRecord of the beefalo the bell keeps, and its clothing. */
const saved = onTarget(
  "target.components.skinner_beefalo = { clothing = { beef_body = 'beefalo_body_ice' }, " +
    "reloadclothing = function(_, clothing) target:PushEvent('reloadclothing', clothing) end } " +
    "target.GetSaveRecord = function() return { prefab = 'beefalo' } end SpawnSaveRecord = function() return target end",
);
/** The bell's player rides the beefalo; the bell then waits for `dismounted` on them. */
const ridden = onTarget(
  `local rider = argument('${PLAYER}') target.components.rideable = { canride = true, rider = rider } ` +
    "rider.components.rider = { Dismount = function() rider:PushEvent('Dismount') end }",
);
const dismounted = onTarget(`bell._OnPlayerDesmounted(argument('${PLAYER}'), { target = target })`);
const master = (name, steps = [], options = {}) => ({
  name,
  prefab: 'beef_bell',
  master: true,
  seed: 42,
  sourceComponents: COMPONENTS,
  queries: { health: { IsDead: false } },
  instanceMethods: ['UnSkin', 'PushEvent', 'AddOrRemoveTag'],
  steps,
  ...options,
});

const profile = {
  file: 'prefabs/beef_bell.lua',
  scenes: standardScenes('beef_bell', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/beef_bell.lua'],
    animations: { cowbell: ['cowbell.zip'] },
  }),
  stubs: {
    // leader.lua reports a player's followers to the achievements.
    beef_bell_globals:
      'NotifyPlayerProgress = function() end ' +
      // migrationpetowner.lua tells one entity from a list of them.
      'EntityScript = { is_instance = function(value) return value ~= nil and value.Transform ~= nil end }',
  },
  scenarios: [
    { name: 'client', prefab: 'beef_bell', master: false, seed: 42 },
    master('master', [], { skins: true, skinNames: true }),
    master('master-floating', [], { sourceComponents: [...COMPONENTS, 'floater'] }),
    // USEITEMON on a beefalo, the pet the bell migrates with, then STOPUSINGITEM.
    master('bond', [beefalo(), use(), pet, putInInventory, stop, pet]),
    // OnLoad's use has no user: neither a dead beefalo nor another bell refuses it.
    master('bond-load', [beefalo(), otherBell(true), use(BEEFALO, null)], dead),
    master('use-already-used', [beefalo("return false, 'ALREADY_USED'"), use()]),
    master('use-other-target', [use('entity:pig:health')]),
    master('use-dead', [beefalo(), use()], dead),
    master('use-other-bell', [beefalo(), otherBell(true), use()]),
    master('use-other-bell-unlinked', [beefalo(), otherBell(false), use()]),
    // OnPutInInventory drops the owner's other linked bell, from a player or from a backpack.
    master('carry', [beefalo(), use(), otherBell(true), putInInventory]),
    master('carry-unlinked', [beefalo(), use(), otherBell(false), putInInventory]),
    master('carry-backpack', [beefalo(), use(), backpackBell, putInBackpack]),
    // The beefalo leaves: leader's onremovefollower.
    master('beefalo-gone', [beefalo(), use(), { field: ['leader', 'onremovefollower', 'self', BEEFALO] }]),
    master('save', [{ save: true }, beefalo(), saved, use(), { save: true }]),
    master('load', [
      beefalo(),
      saved,
      { call: ['OnLoad', { beef_record: { prefab: 'beefalo' }, clothing: CLOTHING }] },
    ]),
    master('load-empty', [{ call: ['OnLoad', {}] }]),
    // player_despawn: the beefalo goes with its player, after its rider has dismounted.
    master('despawn', [{ event: ['player_despawn'] }, beefalo(), use(), { event: ['player_despawn'] }]),
    master('despawn-ridden', [beefalo(), use(), ridden, { event: ['player_despawn'] }, dismounted]),
    master('despawn-dead', [beefalo(), use(BEEFALO, null), { event: ['player_despawn'] }, pet], dead),
  ],
  typeImports: [
    [instance, '../beef_bell'],
    ['BellBeefalo', '../beef_bell'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected beef_bell ${what}: ${JSON.stringify(actual)}`);
  }
};
const images = operations =>
  firstArgs(operations.filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName'));

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No beef_bell scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const server = find('master');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idleClip, idleLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation, ...otherArt] = animAssets(client);
  same([animation, build, otherArt], [`anim/${bank}.zip`, bank, []], 'art layout');
  same([facings(client), ops(client, 'AnimState', 'SetFinalOffset').length], [1, 0], 'face mode or final offset');

  const result = name =>
    ops(find(name), 'components.useabletargeteditem', 'StartUsingItem', { kind: 'return' })[0].args;
  const NIL = { kind: 'nil' };
  same(result('bond'), [true, NIL], 'bond');
  same(result('bond-load'), [true, NIL], 'bond of a loaded beefalo');
  same(result('use-other-bell-unlinked'), [true, NIL], 'bond beside an unlinked bell');
  same(result('use-dead'), [false, NIL], 'dead target');
  const failures = {
    alreadyUsed: result('use-already-used')[1],
    invalidTarget: result('use-other-target')[1],
    hasBeefAlready: result('use-other-bell')[1],
  };

  // OnUsedOnBeefalo, then CleanUpBell.
  const bond = find('bond');
  const plays = ops(bond, 'AnimState', 'PlayAnimation').map(op => op.args);
  const [, [linkedClip, linkedLoop], ...cleaned] = plays;
  same(
    cleaned.every(play => JSON.stringify(play) === JSON.stringify([idleClip, idleLoop])),
    true,
    'clean up clip',
  );
  const [linkedImage, clearedImage] = images(bond.operations);
  same([linkedImage, clearedImage], [`${snapshot.prefab}_linked`, NIL], 'images');
  const addedTags = firstArgs(ops(bond, 'inst', 'AddTag'));
  const linkedTag = 'nobundling';
  same(addedTags.includes(linkedTag), true, 'linked tag');

  // The other linked bell leaves a player at random and dropped as a whole stack, and a container without either.
  same(
    [
      ops(find('carry'), 'components.inventory', 'DropItem', { entity: null }).map(op => op.args.slice(1)),
      ops(find('carry-backpack'), 'components.container', 'DropItem', { entity: null }).map(op => op.args.slice(1)),
      ops(find('carry-unlinked'), 'components.inventory', 'DropItem', { entity: null }).length,
    ],
    [[[true, true]], [[]], 0],
    'dropped bells',
  );

  const skins = Object.fromEntries(
    (server.skins ?? []).map(({ name, operations }) => {
      const skin = operations.find(op => op.name === 'SetSkin');
      same([skin?.args[1], images(operations)], [build, [name, name]], `${name} skin`);
      return [name, { build: skin.args[0], linkedImage: `${name}_linked` }];
    }),
  );
  same(Object.keys(skins).length > 0, true, 'skins');

  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  // The original component turns SetTargetPrefab and SetInventoryDisable into tags.
  const [targeter] = firstArgs(ops(server, 'inst', 'AddTag')).filter(tag => tag.endsWith('_targeter'));
  const targetPrefab = targeter.slice(0, -'_targeter'.length);
  same(
    firstArgs(ops(server, 'inst', 'AddTag')).includes('useabletargeteditem_inventorydisable'),
    true,
    'inventory disable',
  );
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    idle: { clip: idleClip, loop: idleLoop },
    linked: { clip: linkedClip, loop: linkedLoop, tag: linkedTag, image: linkedImage },
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    sound: written(client, 'inst', '_sound'),
    floater: {
      size: args(client, 'components.floater', 'SetSize')[0],
      verticalOffset: args(client, 'components.floater', 'SetVerticalOffset')[0],
      scale: args(client, 'components.floater', 'SetScale')[0],
    },
    targetPrefab,
    failures,
    skins,
  };
}

function signatures(snapshot) {
  const beefalo = 'BellBeefalo';
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: {
      OnPlayerDespawned: { parameters: [instance], returnType: 'void' },
      CleanUpBell: { parameters: [instance], returnType: 'void' },
      OnRemoveFollower: { parameters: [instance, `${beefalo} | undefined`], returnType: 'void' },
      HasBeefalo: { parameters: [instance], returnType: 'boolean' },
      GetBeefalo: { parameters: [instance], returnType: `${beefalo} | undefined` },
      GetAliveBeefalo: { parameters: [instance], returnType: `${beefalo} | undefined` },
      OnStopUsing: { parameters: [instance, `${beefalo} | undefined`], returnType: 'void' },
    },
  });
}

export default { prefab: 'beef_bell', profile, config, signatures };
