import { readdirSync } from 'node:fs';

import { bankClips } from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * What the profiles of MakePlayerCharacter prefabs share: the wilson bank, and the recorder set-up that
 * prefabs/player_common.lua fn and prefabs/player_classified.lua need.
 */

/** Archives mirrored for one character's profile, which names them itself so the others' frame tables stay the same. */
const CHARACTER_ARCHIVES = [
  'player_idles_wanda.zip',
  'player_pocketwatch_portal.zip',
  'player_actions_useitem.zip',
  'player_actions_reversedeath.zip',
  'player_mount.zip',
  'player_mount_actions_useitem.zip',
  'player_woodie.zip',
  'player_idles_woodie.zip',
  'player_actions_woodcarving.zip',
  'player_mount_woodcarving.zip',
  'player_mount_actions.zip',
  // The were forms' own banks.
  ...['revive_to', 'amulet_resurrect', 'rebirth'].flatMap(action =>
    ['werebeaver', 'weremoose', 'weregoose'].map(form => `player_${action}_${form}.zip`),
  ),
];
/** The clips of a player bank across the mirrored player_*.zip archives, which split them by kind of action, and `extra`. */
export function playerClips(extra = [], bank = 'wilson') {
  const common = readdirSync(new URL('../../public/dst/data/anim/', import.meta.url)).filter(
    name => /^player_.*\.zip$/.test(name) && !CHARACTER_ARCHIVES.includes(name),
  );
  return new Map([...common.sort(), ...extra].flatMap(name => [...bankClips(`anim/${name}`, bank)]));
}
/** Each clip's frame count, which GetCurrentAnimationNumFrames answers (hit, death). */
export const frameCounts = clips =>
  Object.fromEntries([...clips].map(([name, { entries }]) => [name, entries[0].frames]));
/**
 * The player components and methods player_common.lua fn calls beyond the recorder defaults. Calls are recorded; the
 * components keep no state, as in the other construction profiles.
 */
export const componentMethods = {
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
  talker: ['SetOffsetFn', 'Say'],
  temperature: [],
  touchstonetracker: [],
  walkableplatformplayer: [],
  walkingplankuser: [],
  wisecracker: [],
  workmultiplier: [],
};
/** The player entity's LightWatcher, its Network user flags, and EntityScript:AddInherentAction. */
export const engineObjects = {
  LightWatcher: ['SetLightThresh', 'SetMinLightThresh', 'SetDarkThresh'],
  Network: ['RemoveUserFlag'],
  MapExplorer: [],
};
export const instanceMethods = ['AddInherentAction', 'DoStaticTaskInTime'];

/** The MasterSim player, with the shared component, engine and inst calls. */
export const master = (name, seed, options = {}) => ({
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
 * A player on foot with empty hands, carrying nothing heavy and not falling: comfortably warm (30 degrees), full and
 * sane in insanity mode, alive, unfrozen and not pinned, with no skill activated and no skin item's idle animation.
 */
export const onFootQueries = {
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
};

/** The profile's `stubs`. */
export const playerStubs = {
  'screens/playerhud': 'return {}',
  'prefabs/skilltree_defs': 'return {}',
  // Globals of a running survival server that player_common.lua fn reads: mainfunctions.lua's AllPlayers list,
  // skinsutils.lua IsRestrictedCharacter (wilson_none is not restricted), and gamemodes.lua's survival answers
  // (ghosts enabled), and the numeric net variables it declares, which start at zero like net_tinybyte.
  'wilson/engine': [
    // recipes.lua AllRecipes: player_classified.lua declares a net bool per recipe; no recording crafts, so none.
    'AllPlayers = {} AllRecipes = {} CLOTHING_SFX = {}',
    // Localization is outside the replay. The original OnActionFailed still selects and requests this text.
    'GetActionFailString = function(_, action) return "ACTIONFAIL." .. action end',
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
    // util/itemmimic: no recorded item is a mimic in disguise.
    'ShouldItemMimicBeRevealedFor = function() return false end',
    // Lua 5.1's table.getn, which util.lua orderedPairs calls when popupmanager.lua builds POPUPS.
    'table.getn = table.getn or function(t) return #t end',
    // networking.lua client RPCs (ShowPopUp on death): symbolic codes, and nothing is sent.
    'CLIENT_RPC = setmetatable({}, { __index = function(_, name) return "CLIENT_RPC." .. name end })',
    'SendRPCToClient = function() end',
    // OnPlayerDeath: no client table for the unconnected test player, and a standalone (unsharded) server.
    'TheNet.GetClientTableForUser = function() return nil end',
    'TheShard = { GetShardId = function() return "0" end }',
  ].join('\n'),
};

/**
 * The standard scenes of `prefabs/<character>.lua`: a player of its own prefab, whom another strikes dead where they can
 * strike each other, and whose ghost then rises. `archives` are more of the wilson bank, as the character's own idle.
 */
export const playerScenes = (character, { archives = [], prefabFiles = [], animations = {}, extraModules = [] } = {}) =>
  standardScenes(character, {
    chains: ['combat', 'freeze', 'ignite'],
    pvp: true,
    // They change every tick.
    quiet: ['temperaturedelta', 'moisturedelta'],
    prefabFiles: [
      `prefabs/${character}.lua`,
      'prefabs/player_classified.lua',
      'prefabs/skeleton.lua',
      'prefabs/fx.lua',
      ...prefabFiles,
    ],
    animations: {
      wilson: [
        'player_basic.zip',
        'player_actions.zip',
        'player_idles.zip',
        'player_idles_shiver.zip',
        'player_frozen.zip',
        ...archives,
      ],
      ghost: ['player_ghost_withhat.zip'],
      skeleton: ['skeletons.zip'],
      die_fx: ['die.zip'],
      ...animations,
    },
    extraModules: ['components/lootdropper', 'popupmanager', ...extraModules],
  });
