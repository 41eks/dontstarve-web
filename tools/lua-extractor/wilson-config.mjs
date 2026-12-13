import { readdirSync } from 'node:fs';
import { args, bankClips, clipSeconds, prefabContract } from './config-helpers.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

/**
 * prefabs/wilson.lua: MakePlayerCharacter("wilson", ...) from prefabs/player_common.lua with the real
 * player_classified.lua, on the MasterSim, which sets SGwilson (a player has no brain). The replays drive SGwilson's
 * idle, run, hit and death states.
 */
const instance = 'PlayerInstance';
/** The wilson bank's clips across the mirrored player_*.zip archives, which split them by kind of action. */
const wilsonClips = new Map(
  readdirSync(new URL('../../public/dst/data/anim/', import.meta.url))
    .filter(name => /^player_.*\.zip$/.test(name))
    .sort()
    .flatMap(name => [...bankClips(`anim/${name}`, 'wilson')]),
);
/** Each clip's frame count, which GetCurrentAnimationNumFrames answers (hit, death). */
const animationFrames = Object.fromEntries([...wilsonClips].map(([name, { entries }]) => [name, entries[0].frames]));
/**
 * The player components and methods player_common.lua fn calls beyond the recorder defaults. Calls are recorded; the
 * components keep no state, as in the other construction profiles.
 */
const componentMethods = {
  acidlevel: [],
  age: ['PauseAging'],
  areaaware: ['SetUpdateDist', 'StartWatchingTile'],
  attuner: [],
  aura: ['Enable'],
  avengingghost: [],
  birdattractor: [],
  boatcannonuser: ['SetClassified'],
  builder: [],
  bundler: [],
  carefulwalker: [],
  catcher: [],
  channelcaster: ['SetOnStartChannelingFn', 'SetOnStopChannelingFn'],
  constructionbuilder: [],
  constructionbuilderuidata: [],
  cookbookupdater: [],
  counter: [],
  cursable: [],
  damagetyperesist: [],
  debuffable: ['SetFollowSymbol'],
  distancetracker: [],
  experiencecollector: [],
  foodaffinity: ['AddPrefabAffinity'],
  freezable: ['SetDefaultWearOffTime'],
  frostybreather: ['SetOffsetFn'],
  ghostlyelixirable: [],
  giftreceiver: [],
  grogginess: ['SetKnockOutTest', 'SetResistance'],
  grue: ['SetSounds'],
  hudindicatable: ['SetShouldTrackFunction'],
  hunger: ['SetKillRate'],
  inkable: [],
  inventory: ['DisableDropOnDeath', 'Close'],
  joustuser: ['SetEdgeDistance', 'SetOnEndJoustFn', 'SetOnStartJoustFn'],
  locomotor: ['EnableHopDelay', 'SetFasterOnCreep', 'SetSlowMultiplier'],
  luckuser: [],
  maprevealable: ['SetIconPriority', 'SetIconTag', 'SetOnIconCreatedFn'],
  miasmawatcher: [],
  moisture: [],
  moonstormwatcher: [],
  petleash: ['SetMaxPets', 'SetMaxPetsForPrefab', 'SetOnDespawnFn', 'SetOnSpawnFn'],
  pinnable: [],
  planardefense: [],
  plantregistryupdater: [],
  playeravatardata: [],
  playerinspectable: [],
  playerlightningtarget: [],
  playerspeedmult: ['SetClassified', 'SetSpeedMultCap'],
  playervision: [],
  rider: [],
  sandstormwatcher: [],
  sanity: ['EnableLunacy', 'SetMax'],
  seamlessplayerswapper: [],
  sheltered: [],
  singingshelltrigger: [],
  skilltreeupdater: [],
  skinner: [],
  sleepingbaguser: [],
  slipperyfeet: [],
  spellbookcooldowns: [],
  steeringwheeluser: [],
  stormwatcher: [],
  talker: ['SetOffsetFn'],
  temperature: [],
  touchstonetracker: [],
  walkableplatformplayer: [],
  walkingplankuser: [],
  wisecracker: [],
  workmultiplier: [],
};
/** The player entity LightWatcher, its Network user flags, and EntityScript:AddInherentAction. */
const engineObjects = {
  LightWatcher: ['SetLightThresh', 'SetMinLightThresh', 'SetDarkThresh'],
  Network: ['RemoveUserFlag'],
  MapExplorer: [],
};
const instanceMethods = ['AddInherentAction', 'DoStaticTaskInTime'];

/** The MasterSim player, with the profile's component, engine and inst calls. */
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  componentMethods,
  engineObjects,
  instanceMethods,
  // wilson.lua's EmptyBeard and player_common.lua's OnPlayerDeath both listen for death.
  allListeners: true,
  ...options,
});
/**
 * A MasterSim replay of SGwilson at tick 90 on open ground, with math.random() fixed at .5. The player is on foot with
 * empty hands, carries nothing heavy and is not falling. It is comfortably warm (30 degrees), full and sane in
 * insanity mode, alive, unfrozen and not pinned, has no skill activated, and no skin item has an idle animation.
 */
const replay = (name, seed, { queries, ...options }) =>
  master(name, seed, {
    queries: {
      rider: { IsRiding: false, GetMount: 'nil' },
      inventory: { IsHeavyLifting: false, GetEquippedItem: 'nil', EquipHasTag: false },
      temperature: { IsOverheating: false, IsFreezing: false, GetCurrent: 30 },
      hunger: { GetPercent: 1 },
      sanity: { IsInsane: false, IsEnlightened: false, IsInsanityMode: true, IsLunacyMode: false, GetPercent: 1 },
      skinner: { GetItemIdleAnimationData: 'nil' },
      drownable: { GetFallingReason: 'nil' },
      health: { IsDead: false },
      pinnable: { IsStuck: false },
      freezable: { IsFrozen: false },
      skilltreeupdater: { IsActivated: false },
      ...queries,
    },
    // Nothing equipped: DoEquipmentFoleySounds iterates inventory.equipslots.
    componentFields: { inventory: { equipslots: {} } },
    animationFrames,
    replay: { world: true, random: 0.5, startTick: 90, entities: [], ...options },
  });

const profile = {
  file: 'prefabs/wilson.lua',
  requires: ['class', 'util', 'worldtiledefs', 'netvars', 'popupmanager'],
  // Modules player_common.lua requires at its top level but the MasterSim construction never reads: the HUD screen
  // (built only for the local client) and the skill tree definitions.
  stubs: {
    'screens/playerhud': 'return {}',
    'prefabs/skilltree_defs': 'return {}',
    // Globals of a running survival server that player_common.lua fn reads: mainfunctions.lua's AllPlayers list,
    // skinsutils.lua IsRestrictedCharacter (wilson_none is not restricted), and gamemodes.lua's survival answers
    // (ghosts enabled), and the numeric net variables it declares, which start at zero like net_tinybyte.
    'wilson/engine': [
      // recipes.lua AllRecipes: player_classified.lua declares a net bool per recipe; no recording crafts, so none.
      'AllPlayers = {} AllRecipes = {}',
      'IsRestrictedCharacter = function() return false end',
      'GetGhostEnabled = function() return true end',
      'GetServerGameMode = function() return "survival" end',
      // The net variable types player_common.lua and player_classified.lua declare beyond the sandbox's: numbers start
      // at zero, entities at nil, strings empty and byte arrays empty.
      'net_float, net_hash, net_ushortint, net_enum = net_tinybyte, net_tinybyte, net_tinybyte, net_tinybyte',
      'net_entity = net_event',
      'net_string = function(...) local v = net_tinybyte(...) v:set_local("") return v end',
      'net_smallbytearray = function(...) local v = net_tinybyte(...) v:set_local({}) return v end',
      // TheSim:HasPlayerSkeletons: the default world setting leaves skeletons on.
      'TheSim.HasPlayerSkeletons = function() return true end',
      // Lua 5.1's table.getn, which util.lua orderedPairs calls when popupmanager.lua builds POPUPS.
      'table.getn = table.getn or function(t) return #t end',
      // networking.lua client RPCs (ShowPopUp on death): symbolic codes, and nothing is sent.
      'CLIENT_RPC = setmetatable({}, { __index = function(_, name) return "CLIENT_RPC." .. name end })',
      'SendRPCToClient = function() end',
      // OnPlayerDeath: no client table for the unconnected test player, and a standalone (unsharded) server.
      'TheNet.GetClientTableForUser = function() return nil end',
      'TheShard = { GetShardId = function() return "0" end }',
    ].join('\n'),
  },
  // player_classified.lua: the network prefab fn spawns and parents, whose net variables SGwilson reads.
  prefabFiles: ['prefabs/player_classified.lua'],
  scenarios: [
    master('master', 42, { declarations: true }),
    // init enters idle, whose 4 s timeout finds no royalty and enters funnyidle: wilson's customidleanim (idle_wilson)
    // or idle_inaction, and animqueueover returns to idle.
    replay('replay-idle', 50, { steps: [{ advance: 125 }, { animationDone: 'animqueueover' }, { advance: 2 }] }),
    // RunInDirection makes the locomotor want to run: locomote enters run_start, whose animover enters run, and run's
    // timeline plays its footsteps while it loops.
    replay('replay-run', 53, {
      steps: [
        { advance: 1 },
        { locomotor: ['RunInDirection', 0] },
        { advance: 4 },
        { animationDone: 'animover' },
        { advance: 30 },
      ],
    }),
    // An attack with no attacker or weapon enters hit, whose .2 s timeout returns to idle.
    replay('replay-hit', 51, { steps: [{ advance: 1 }, { event: 'attacked', data: {} }, { advance: 10 }] }),
    // death: OnPlayerDeath and wilson's EmptyBeard listen first, then the graph enters death, drops everything and runs
    // its timeline (WX-78 and were-form sounds only). animover's makeplayerghost runs player_common_extensions.lua's
    // ghost transformation and SGwilsonghost, which this profile does not record.
    replay('replay-death', 52, { steps: [{ advance: 1 }, { event: 'death', data: {} }, { advance: 60 }] }),
  ],
  typeImports: [[instance, '../player_common']],
  // GetCurrentAnimationLength (the run states' loop timeout).
  replayAnimationSeconds: () => clipSeconds(wilsonClips, 'wilson'),
};

function config(snapshot) {
  const [master] = snapshot.recordings;
  const [stategraph] = args(master, 'inst', 'SetStateGraph');
  return { prefab: snapshot.prefab, stategraph };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    // MakePlayerCharacter(name, prefabs, assets, common_postinit, master_postinit) calls both on the new player.
    localContracts: {
      common_postinit: { parameters: [instance], returnType: 'void' },
      master_postinit: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default { prefab: 'wilson', profile, config, signatures };
