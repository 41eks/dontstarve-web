import { readdirSync } from 'node:fs';
import { clipCatalog } from './clip-scan.mjs';
import { args, bankClips, clipSeconds, prefabContract } from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/**
 * prefabs/wilson.lua: MakePlayerCharacter("wilson", ...) from prefabs/player_common.lua with the real
 * player_classified.lua, on the MasterSim, which sets SGwilson (a player has no brain). The replays drive SGwilson's
 * idle, run, hit, death and chair states.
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
const frameCounts = clips => Object.fromEntries([...clips].map(([name, { entries }]) => [name, entries[0].frames]));
const animationFrames = frameCounts(wilsonClips);
const chairBanks = {
  wilson: { archive: 'player_sit_transition.zip' },
  wilson_sit: { archive: 'player_sit.zip' },
  wilson_sit_nofaced: { archive: 'player_sit_nofaced.zip' },
};
for (const [bank, config] of Object.entries(chairBanks)) {
  config.clips = bankClips(`anim/${config.archive}`, bank);
}
const chairAnimationFrames = Object.fromEntries(
  Object.entries(chairBanks).map(([bank, { clips }]) => [bank, frameCounts(clips)]),
);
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
  talker: ['SetOffsetFn', 'Say'],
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

const chairId = 'chair';
const finishAnimation = [{ animationDone: 'animover' }, { advance: 1 }];
const finishJumpOff = [{ advance: 13 }, ...finishAnimation, { advance: 4 }];
const sitOnChair = [{ advance: 1 }, { bufferedAction: { name: 'SITON', target: chairId } }, { advance: 9 }];
const landOnChair = [...finishAnimation, { advance: 13 }, ...finishAnimation];
const standFromChair = [{ locomotor: ['WalkInDirection', 0] }, { advance: 10 }, ...finishAnimation, ...finishJumpOff];

const chairReplay = (name, seed, steps, chair = {}) => {
  const scenario = replay(name, seed, {
    actions: ['SITON'],
    sources: ['actions.lua', 'components/sittable.lua', 'componentutil.lua', 'worldtiledefs.lua'],
    requires: ['componentutil'],
    trackTeleport: true,
    entities: [{ id: chairId, sittable: true, position: [1, 0, 0], rotation: 0, physicsRadius: 0.875, ...chair }],
    animationBanks: chairAnimationFrames,
    steps: [...sitOnChair, ...steps],
  });
  scenario.engineObjects = {
    ...engineObjects,
    AnimState: ['GetSymbolOverride'],
    Transform: ['SetPredictedNoFaced', 'ClearPredictedFacingModel', 'ClearTransformationHistory'],
  };
  scenario.componentMethods = { ...componentMethods, locomotor: [...componentMethods.locomotor, 'TempGroundTile'] };
  scenario.instanceMethods = [...instanceMethods, 'GetCurrentTileType'];
  return scenario;
};

/**
 * ACTIONS.TOSS of a held projectile to a point, which SGwilson's throw state commits seven frames in. An item mimic
 * is never revealed, and the combat component is out of its cooldown.
 */
const throwReplay = (name, seed, steps, { item = {}, inCooldown = false } = {}) => {
  const scenario = replay(name, seed, {
    queries: { combat: { InCooldown: inCooldown } },
    actions: ['TOSS'],
    steps: [
      { advance: 1 },
      {
        bufferedAction: {
          name: 'TOSS',
          pos: [6, 0, 0],
          tossed: { id: 'bomb', tags: ['projectile', 'complexprojectile'], ...item },
        },
      },
      ...steps,
    ],
  });
  scenario.componentMethods = { ...componentMethods, combat: ['CancelAttack'] };
  scenario.componentFields = { ...scenario.componentFields, combat: { min_attack_period: 0.4 } };
  return scenario;
};

/** ACTIONS.USEITEMON of a held bell on a beefalo in reach, or ACTIONS.STOPUSINGITEM of the bell alone. */
const bellReplay = (name, seed, steps, used = {}, action = 'USEITEMON') =>
  replay(name, seed, {
    actions: ['USEITEMON', 'STOPUSINGITEM'],
    entities: [{ id: 'beefalo', prefab: 'beefalo', position: [1, 0, 0] }],
    steps: [
      { advance: 1 },
      {
        bufferedAction: {
          name: action,
          target: action === 'USEITEMON' ? 'beefalo' : undefined,
          used: {
            id: 'bell',
            prefab: 'beef_bell',
            tags: ['bell'],
            build: 'cowbell',
            sound: 'yotb_2021/common/cow_bell',
            ...used,
          },
        },
      },
      ...steps,
    ],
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
    // throw: the timeline's seventh frame drops and launches the bomb, the last of a stack leaving the hand slot;
    // the timeout ends the attack tag, and animqueueover the state.
    throwReplay('replay-throw', 55, [{ advance: 14 }, { animationDone: 'animqueueover' }, { advance: 1 }]),
    throwReplay('replay-throw-last', 55, [{ advance: 14 }, { animationDone: 'animqueueover' }, { advance: 1 }], {
      item: { equipped: true },
    }),
    // An unequip before the seventh frame leaves the state with the bomb still held and the attack cancelled.
    throwReplay('replay-throw-interrupted', 55, [
      { advance: 3 },
      { event: 'unequip', data: { eslot: 'hands' } },
      { advance: 8 },
    ]),
    throwReplay('replay-throw-cooldown', 55, [{ advance: 8 }], { inCooldown: true }),
    // use_beef_bell: frame 15 performs USEITEMON between the rings, frame 30 ends busy, and the last clip's end the
    // state. A refused bond keeps ringing; a run at frame 5 leaves before the bond; STOPUSINGITEM takes dolongaction.
    bellReplay('replay-bell', 57, [{ advance: 70 }, { animationDone: 'animover' }, { advance: 1 }]),
    bellReplay('replay-bell-skinned', 57, [{ advance: 12 }], { skinBuild: 'cowbell_round' }),
    bellReplay('replay-bell-refused', 57, [{ advance: 32 }], { fails: 'BEEF_BELL_ALREADY_USED' }),
    bellReplay('replay-bell-interrupted', 57, [{ advance: 5 }, { event: 'attacked', data: {} }, { advance: 20 }]),
    bellReplay('replay-bell-stop', 57, [{ advance: 40 }], {}, 'STOPUSINGITEM'),
    chairReplay('replay-chair', 54, [...landOnChair, ...standFromChair]),
    chairReplay('replay-chair-occupied', 54, finishAnimation, { occupier: 'other-player' }),
    chairReplay('replay-chair-ejected', 53, [...landOnChair, { ejectOccupier: chairId }, ...finishJumpOff]),
    chairReplay('replay-rocking-chair', 54, [...landOnChair, ...standFromChair], {
      tags: ['limited_chair', 'rocking_chair'],
    }),
  ],
  typeImports: [[instance, '../player_common']],
  // GetCurrentAnimationLength (the run states' loop timeout).
  replayAnimationSeconds: () => clipSeconds(wilsonClips, 'wilson'),
};

function config(snapshot) {
  const [master] = snapshot.recordings;
  const [stategraph] = args(master, 'inst', 'SetStateGraph');
  return { prefab: snapshot.prefab, stategraph, chairAnimations: chairAnimations(snapshot) };
}

function chairAnimations(snapshot) {
  const [graph] = snapshot.declarations.stategraphs[0].graphs;
  const lineOf = name =>
    Number(
      graph.states
        .find(state => state.name === name)
        .declaration.split(':')
        .at(-1),
    );
  const start = lineOf('start_sitting');
  const end = lineOf('slip');
  const chairSource = ({ file, line }) => file === graph.file && line >= start && line < end;
  const plays = Object.fromEntries(Object.keys(chairBanks).map(bank => [bank, []]));
  for (const recording of snapshot.recordings.filter(({ scenario }) => scenario.replay?.animationBanks)) {
    let bank = 'wilson';
    let facings = 4;
    for (const { target, name, kind, args, source } of recording.replay.operations) {
      if (kind !== 'call' || !chairSource(source)) {
        continue;
      }
      if (target === 'Transform') {
        if (name === 'SetPredictedNoFaced' || name === 'SetNoFaced') {
          facings = 1;
        } else if (name === 'ClearPredictedFacingModel' || name === 'SetFourFaced') {
          facings = 4;
        }
      } else if (target === 'AnimState') {
        if (name === 'SetBank' || name === 'SetBankAndPlayAnimation') {
          bank = args[0];
        }
        if (name === 'PlayAnimation' || name === 'SetBankAndPlayAnimation' || name === 'PushAnimation') {
          const clip = args[name === 'SetBankAndPlayAnimation' ? 1 : 0];
          const play = { ...source, clip, within: recording.scenario.name, facings };
          plays[bank].push(play);
        }
      }
    }
  }
  const banks = Object.fromEntries(
    Object.entries(chairBanks).map(([bank, { archive, clips: bankClips }]) => {
      const four = clipCatalog({ plays: plays[bank].filter(play => play.facings === 4), bankClips, facings: 4 });
      const one = clipCatalog({ plays: plays[bank].filter(play => play.facings === 1), bankClips, facings: 1 });
      const clipsNotInBank = { ...four.clipsNotInBank, ...one.clipsNotInBank };
      if (Object.keys(clipsNotInBank).length) {
        throw new Error(`Chair replays use missing clips in ${bank}: ${JSON.stringify(clipsNotInBank)}`);
      }
      return [bank, { archive, clips: four.clips, clipsNotInBank }];
    }),
  );
  const dynamicClips = snapshot.clipPlays
    .filter(play => chairSource(play) && play.dynamic !== undefined)
    .map(({ dynamic, file, line, within }) => ({ expression: dynamic, at: `${file}:${line} ${within}` }));
  return { banks, dynamicClips };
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
