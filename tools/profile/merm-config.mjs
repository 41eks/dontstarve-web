import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { byName, entered, player, plays } from './spider-profile.mjs';
import { pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'MermInstance';
/** merm.lua's assets that hold clips of the pigman bank. */
const archives = [
  'merm_actions',
  'merm_actions_skills',
  'merm_guard_transformation',
  'ds_pig_boat_jump',
  'pigman_yotb',
  'ds_pig_basic',
  'ds_pig_actions',
  'ds_pig_attacks',
  'ds_pig_elite',
  'ds_pig_parasite_death',
  'ds_pig_halloween',
  'werepig_actions',
  // Not among merm.lua's assets: hn_run plays were_run_loop, which pigman.lua loads into the same bank.
  'werepig_basic',
];
/** The builds `merm` wears outside the skill tree. */
const builds = ['merm_build', 'merm_mummy_build'];
const mermClips = () => new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'pigman')]));
const animationFrames = Object.fromEntries([...mermClips()].map(([clip, { entries }]) => [clip, entries[0].frames]));
const animationLengths = clipSeconds(mermClips(), 'pigman');

const componentMethods = {
  childspawner: ['GoHome', 'ReleaseAllChildren', 'TakeEmergencyOwnership', 'TakeOwnership'],
  combat: ['SetRange'],
  drownable: [],
  eater: ['SetDiet'],
  embarker: [],
  entitytracker: ['TrackEntity', 'ForgetEntity'],
  follower: ['AddLoyaltyTime', 'SetLeader', 'SetCanBeRollCalledFn'],
  foodaffinity: ['AddFoodtypeAffinity', 'AddPrefabAffinity'],
  health: ['AddRegenSource', 'StartRegen', 'StopRegen'],
  inventory: ['DropEquipped', 'DropItem', 'Unequip'],
  leader: ['AddFollower'],
  locomotor: ['SetAllowPlatformHopping'],
  mermcandidate: ['AddCalories'],
  named: ['PickNewName', 'SetName'],
  sleeper: ['SetNocturnal', 'WakeUp'],
  talker: ['Chatter', 'IgnoreAll', 'MakeChatter', 'ShutUp'],
  trader: ['Disable'],
};

/** What merm.lua and its brain ask of components/mermkingmanager.lua. */
const manager = {
  mermkingmanager: ['HasKingAnywhere', 'IsCandidate', 'ShouldTransform', 'GetThrone', 'ShouldGoToThrone'],
};
const noKing = {
  HasKingAnywhere: false,
  IsCandidate: false,
  ShouldTransform: false,
  ShouldGoToThrone: false,
};

const master = (name, seed, { king = {}, queries, ...options } = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  componentMethods,
  stringTable: 'MERMNAMES',
  // The runhometask handle CancelRunHomeTask cancels.
  taskHandles: true,
  // Several listeners share stopfollowing's and the graph's events.
  allListeners: true,
  traceVoidReturns: true,
  instanceMethods: ['ClearBufferedAction'],
  players: [],
  state: { isday: true, isnight: false, iscaveday: true, isspring: false },
  worldComponents: manager,
  worldReturns: { ...noKing, ...king },
  animationFrames,
  animationLengths,
  ...options,
  queries: {
    drownable: { GetFallingReason: 'nil' },
    freezable: { IsFrozen: false, IsThawing: false },
    sleeper: { IsAsleep: false, IsInDeepSleep: false },
    ...queries,
  },
});

/** A chunk with the merm, `argument` and its component table; its own field writes are not recorded. */
const fixture = lua => ({ fixture: `local inst, argument = ... local c = inst.components ${lua}` });
/** Names for entities a chunk builds: tags, then components. */
const wurt = 'entity:player,character,merm,playermerm:leader,follower';
const friend = name => `entity:merm,_health,_combat,${name}:follower,health,combat,sleeper`;
const attacker = 'entity:character,_combat,_health:health,combat';
const homeEntity = 'entity:structure:childspawner,burnable';
/** The questions a callback asks of the merm's follower, combat, eater and inventory. */
const answers = `
  c.follower.GetLeader = function() return inst.testleader end
  c.follower.GetLoyaltyPercent = function() return 0.5 end
  c.combat.CanTarget = function() return true end
  c.combat.HasTarget = function() return c.combat.target ~= nil end
  c.combat.TargetIs = function(_, target) return c.combat.target == target end
  if c.eater then c.eater.CanEat = function(_, item) return item.components.edible ~= nil end end
`;
const leader = lua => fixture(`local wurt = argument('${wurt}') wurt.isplayer = true ${lua}`);

/** The string tables battlecry and mermbrain's ChattyNodes draw from. */
const chatter = [
  'MERM_BATTLECRY',
  'MERM_TALK_CONTEST_OOOH',
  'MERM_TALK_CONTEST_PANIC',
  'MERM_TALK_FIND_FOOD',
  'MERM_TALK_FOLLOWWILSON',
  'MERM_TALK_GET_HEALED',
  'MERM_TALK_HELP_CHOP_WOOD',
  'MERM_TALK_HELP_MINE_ROCK',
  'MERM_TALK_HELP_TILL',
  'MERM_TALK_PANICBOSS',
  'MERM_TALK_PANICBOSS_KING',
  'MERM_TALK_PANICELECTRICITY',
];

/** A MasterSim replay of SGmerm and mermbrain on open ground, math.random() fixed at .5 unless given. */
const replay = (
  name,
  seed,
  { declarations, king, state, setup, specialEvent, spawn = [], loyalty = 0, asleep = false, queries, ...options } = {},
) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(king ? { king } : {}),
    ...(setup ? { steps: setup } : {}),
    ...(specialEvent ? { specialEvent } : {}),
    state: { isday: true, isnight: false, iscaveday: true, isspring: false, ...state },
    spawnStubs: ['electrocute_fx', 'merm_splash', 'slide_puff', ...spawn],
    queries: {
      sleeper: { IsAsleep: asleep, IsInDeepSleep: false },
      follower: { GetLoyaltyPercent: loyalty },
      inventory: { GetEquippedItem: 'nil', FindItem: 'nil', IsInsulated: false, EquipHasTag: false },
      trader: { IsTryingToTradeWithMe: false },
      ...queries,
    },
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 3,
      oldTarget: true,
      locomotorUpdates: true,
      targetDistance: true,
      actionResults: true,
      entityIds: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      actions: ['PICKUP', 'EAT', 'GOHOME'],
      entities: [],
      ...options,
    },
  });

/** A chunk with the merm, the replay entities by ID and `answer(object, methods)`. */
const onReplay = lua => ({ fixture: `local inst, targets, answer = ... local c = inst.components ${lua}` });
const done = event => ({ animationDone: event });
const idle = { advance: 2 };
/** Someone the merm fights: _combat, _health and character. */
const enemy = { ...player, id: 'enemy', position: [2, 0, 0], tags: ['_combat', '_health', 'character', 'player'] };
/** AllPlayers is these replay entities. */
const allPlayers = (...ids) =>
  onReplay(`AllPlayers = { ${ids.map(id => `targets.${id}`).join(', ')} }
    for _, v in ipairs(AllPlayers) do v.isplayer = true v.replica = v.replica or {}
      v.GetBufferedAction = v.GetBufferedAction or function() end end`);
const wurtPlayer = {
  id: 'wurt',
  tags: ['player', 'character', 'merm', 'playermerm'],
  health: { dead: false },
  position: [3, 0, 0],
};
const kelp = {
  id: 'kelp',
  prefab: 'kelp',
  position: [1, 0, 0],
  tags: ['edible_VEGGIE', '_inventoryitem'],
  food: true,
  pickableItem: true,
  noncombat: true,
  timeAlive: 10,
};
const house = {
  id: 'house',
  prefab: 'mermhouse',
  position: [10, 0, 0],
  tags: ['structure'],
  childspawner: { inside: 1 },
  burning: false,
};
/** childspawner:CountChildrenOutside, which leaves one merm outside. */
const outside = count =>
  onReplay(`targets.house.components.childspawner.CountChildrenOutside = function() return ${count} end`);
/**
 * MakeMummyMerm runs on a merm already standing in idle, so the replay's graph enters idle before the merm is a mummy.
 * The constructor's sg.mem writes reach the graph after that.
 */
const becomeMummy = onReplay('inst.mummy = true');
const mummy = {
  specialEvent: 'hallowed_nights',
  setup: [{ call: ['OnPreLoad', { mummy: true }] }, fixture('inst.mummy = nil')],
};

const tuning = [
  'MERM_DAMAGE',
  'MERM_DAMAGE_KINGBONUS',
  'MERM_HEALTH',
  'MERM_HEALTH_KINGBONUS',
  'MERM_HEALTH_REGEN_AMOUNT',
  'MERM_HEALTH_REGEN_PERIOD',
  'MERM_ATTACK_PERIOD',
  'MERM_RUN_SPEED',
  'MERM_WALK_SPEED',
  'MERM_TARGET_DIST',
  'MERM_DEFEND_DIST',
  'MERM_SHARE_TARGET_DIST',
  'MERM_MAX_TARGET_SHARES',
  'MERM_MAX_STUN_LOCKS',
  'MERM_LOYALTY_MAXTIME',
  'MERM_LOYALTY_PER_HUNGER',
  'MERM_LOYALTY_MAXTIME_KINGBONUS',
  'MERM_LOYALTY_PER_HUNGER_KINGBONUS',
  'MERM_FOLLOWER_COUNT',
  'MERM_FOLLOWER_RADIUS',
  'MERM_LOW_LOYALTY_WARNING_PERCENT',
  'HN_MONSTER_TARGET_DISTSQ',
  'HN_MONSTER_WALKSPEED',
  'HN_MONSTER_RUNSPEED',
];

const profile = {
  file: 'prefabs/merm.lua',
  scenes: standardScenes('merm', {
    chains: ['combat', 'freeze', 'hiredCombat', 'hiredWork', 'ignite'],
    // Wurt's tags (prefabs/wurt.lua). Her gift wins over the merms around as well.
    gift: 'carrot',
    leaderTags: ['playermerm', 'merm', 'mermguard', 'mermfluent', 'merm_builder', 'wet'],
    nearAt: [-20, 0, 0],
    prefabFiles: ['prefabs/merm.lua', 'prefabs/froglegs.lua', 'prefabs/pondfish.lua', 'prefabs/veggies.lua'],
    animations: {
      pigman: [...pigmanAnimations.pigman, 'merm_actions.zip'],
      carrot: ['carrot.zip'],
      frog_legs: ['frog_legs.zip'],
      fish: ['fish.zip'],
    },
    worldComponents: ['mermkingmanager'],
    extraModules: [
      'behaviours/chattynode',
      'behaviours/faceentity',
      'behaviours/leash',
      'behaviours/chaseandattack',
      'components/lootdropper',
    ],
  }),
  requires: [
    'class',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'components/sleeper',
    'behaviours/follow',
    'behaviours/faceentity',
    // mermbrain.lua uses these without requiring them; other brains have by then.
    'behaviours/chattynode',
    'behaviours/chaseandattack',
    'behaviours/leash',
  ],
  // battlecry and ChattyNode draw a line of these tables; componentutil.lua reads UI labels.
  stubs: {
    'merm-strings': `STRINGS.UI = { OPTIONS = {} }
      for _, name in ipairs({ ${chatter.map(name => `'${name}'`).join(', ')} }) do STRINGS[name] = { {}, {}, {} } end
      return true`,
  },
  brainConstants: {
    'brains/mermbrain.lua': [
      'SEE_PLAYER_DIST',
      'SEE_FOOD_DIST',
      'MAX_WANDER_DIST',
      'MAX_CHASE_TIME',
      'MAX_CHASE_DIST',
      'RUN_AWAY_DIST',
      'STOP_RUN_AWAY_DIST',
      'MIN_FOLLOW_DIST',
      'MAX_FOLLOW_DIST',
      'SEE_THRONE_DISTANCE',
      'FACETIME_BASE',
      'FACETIME_RAND',
      'FIND_SHED_RANGE',
      'TRADE_DIST',
    ],
    'brains/mummymermbrain.lua': ['MAX_WANDER_DIST', 'MAX_CHASE_TIME', 'MAX_CHASE_DIST', 'WANDER_TIMES'],
  },
  prefabConstants: ['SLIGHTDELAY', 'LOW_HEALTH_PERCENT'],
  stringTables: chatter,
  typeImports: [
    [instance, '../merm'],
    ['PrefabInstance', '../prefabInstance'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['CombatInst', '../../../componets/src/combat'],
    ['EntityPersistData', '../saveRecord'],
  ],
  replayAnimationSeconds: () => animationLengths,
  scenarios: [
    {
      name: 'client',
      master: false,
      seed: 42,
      componentMethods,
      stringTable: 'MERMNAMES',
      steps: [
        // The chatter a client shows: the translated line only to a fluent player. Then a mummy's name.
        fixture(`
          STRINGS.MERM_TALK_FIND_FOOD = { { 'translated', 'original' } }
          local function value(of) return { value = function() return of end } end
          c.talker.resolvechatterfn(inst, value(1), value('MERM_TALK_FIND_FOOD'))
          c.talker.resolvechatterfn(inst, value(2), value('MERM_TALK_FIND_FOOD'))
          inst:OnEntityReplicated() inst:AddTag('monster') inst:OnEntityReplicated()`),
      ],
    },
    master('master', 42, {
      declarations: true,
      tuning,
      steps: [
        { save: true },
        // displaynamefn: a candidate is the Merm Prince.
        fixture(`STRINGS.NAMES = { MERM_PRINCE = 'MERM_PRINCE' } inst.displaynamefn(inst) inst:AddTag('mermprince')
          inst.displaynamefn(inst) c.combat.GetBattleCryString(c.combat)`),
        { event: ['timerdone', { name: 'facetime' }] },
        { event: ['timerdone', { name: 'contest_panic' }] },
        { call: ['DoCheer'], random: 0.5 },
        { task: true },
        { call: ['DoDisapproval'], random: 0.5 },
        { task: true },
        // The merm keeps no OnLoad: OnPreLoad reads wantstoteleport, OnLoadPostPass only concerns a mummy.
        { call: ['OnPreLoad', { wantstoteleport: true }] },
        { call: ['OnLoadPostPass'] },
        { save: true },
        // Skill tree callbacks a plain merm still runs: no old leader, no moon glass, no leader.
        fixture(`inst:TestForShadowDeath() argument('item:kelp:VEGGIE').HasTag = function() return false end
          inst:TestForLunarMutation(argument('item:kelp:VEGGIE')) c.follower.GetLeader = function() end`),
        { event: ['onattackother', { target: attacker }] },
        // OnEat: only a throne's candidate counts calories.
        { event: ['oneat', { food: 'item:kelp:VEGGIE' }] },
      ],
    }),
    // pigman_yotb over the build in the Year of the Beefalo.
    master('yotb', 43, { specialEvent: 'year_of_the_beefalo' }),
    // A king on the throne: the constructor's RoyalUpgrade.
    master('king', 44, { king: { HasKingAnywhere: true } }),
    // The world's king event, a random part of a second later: RoyalUpgrade, then RoyalDowngrade.
    master('king-events', 45, {
      steps: [
        { event: ['onmermkingcreated_anywhere'], world: true, worldReturns: { HasKingAnywhere: true }, random: 0.5 },
        { task: true },
        { event: ['onmermkingdestroyed_anywhere'], world: true, worldReturns: { HasKingAnywhere: false }, random: 0.5 },
        { task: true },
        // The dead one stays as it is.
        { component: ['health', 'SetCurrentHealth', 0] },
        { event: ['onmermkingcreated_anywhere'], world: true, random: 0.5 },
        { task: true },
        { event: ['onmermkingdestroyed_anywhere'], world: true, random: 0.5 },
        { task: true },
      ],
    }),
    master('candidate', 46, {
      king: { IsCandidate: true },
      steps: [{ event: ['oneat', { food: 'item:kelp:VEGGIE' }] }, { run: ['sleeper', 'SetWakeTest', 'self'] }],
    }),
    // ShouldSleep and ShouldWakeUp at night: `not mermkingmanager and mermkingmanager:IsCandidate` is never true.
    master('night', 47, {
      state: { isday: false, isnight: true, iscaveday: false, isspring: false },
      queries: { sleeper: { IsAsleep: true, IsInDeepSleep: false, GetTimeAwake: 100, GetTimeAsleep: 0 } },
      steps: [
        fixture(answers),
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { run: ['sleeper', 'SetWakeTest', 'self'] },
        // OnRefuseItem wakes it.
        { field: ['trader', 'onrefuse', 'self', 'item:log:'] },
      ],
    }),
    // Hallowed Nights: a saved mummy becomes one again, and drops what it wore after the load.
    master('mummy', 48, {
      specialEvent: 'hallowed_nights',
      currentAnimationTime: 0.2,
      steps: [
        { currentAnimation: 'idle_loop' },
        { call: ['OnPreLoad', { mummy: true }] },
        { call: ['OnLoadPostPass'] },
        { save: true },
        fixture(`
          inst.GetNearestPlayer = function() return argument('${attacker}'), 4 end
          c.combat.CanTarget = function() return true end
          c.combat.targetfn(inst) c.combat.keeptargetfn(inst, argument('${attacker}'))`),
      ],
    }),
    // Outside the event it is an ordinary merm that remembers.
    master('was-mummy', 49, { steps: [{ call: ['OnPreLoad', { mummy: true }] }, { save: true }] }),
    // OnAttacked: the target and the merms that share it; home releases its children, and a deciduous root is a tree.
    master('attacked', 50, {
      findEntitiesCalls: [],
      steps: [
        fixture(answers),
        { event: ['attacked', { attacker }] },
        fixture(`
          local home = argument('${homeEntity}') c.homeseeker = { home = home, GetHome = function() return home end }
          inst.GetDistanceSqToInst = function() return 4 end`),
        { event: ['attacked', { attacker }] },
        { event: ['attacked', {}] },
        fixture(`inst:AddTag('shadowthrall_parasite_hosted')`),
        { event: ['attacked', { attacker }] },
        fixture(`inst:RemoveTag('shadowthrall_parasite_hosted') c.combat.CanTarget = function() return false end`),
        { event: ['attacked', { attacker }] },
        fixture(`
          local root, tree, helper = argument('entity:root:'), argument('entity:tree:'), argument('${friend('helper')}')
          root.prefab, root.owner = 'deciduous_root', tree
          TheSim.FindEntities = function() return { inst, helper } end`),
        { event: ['attacked', { attacker: 'entity:root:' }] },
        fixture(`inst.GetBufferedAction = function() return nil end`),
        { event: ['suggest_tree_target', { tree: 'entity:tree:' }] },
        // No more than MERM_MAX_TARGET_SHARES helpers, and none for a mummy.
        fixture(`local helper = argument('${friend('helper')}')
          TheSim.FindEntities = function() return { helper, helper, helper, helper, helper, helper } end`),
        { event: ['attacked', { attacker: 'entity:root:' }] },
        fixture(`inst.mummy = true`),
        { event: ['attacked', { attacker: 'entity:root:' }] },
        { event: ['attacked', { attacker }] },
      ],
    }),
    // KeepTargetFn and RetargetFn at home, with a leader and with a king.
    master('retarget', 51, {
      steps: [
        fixture(`${answers}
          SpringCombatMod = function(value) return value end
          local target, home = argument('${attacker}'), argument('${homeEntity}')
          target.components.follower = { GetLeader = function() end }
          TheSim.FindEntities = function() return { target } end
          target.entity.IsVisible = function() return true end
          c.combat.targetfn(inst) c.combat.keeptargetfn(inst, target)
          -- A follower of an item a merm carries is no invader.
          local bell = argument('item:beef_bell:') bell.components.inventoryitem = {
            GetGrandOwner = function() return argument('${wurt}') end }
          target.components.follower.GetLeader = function() return bell end
          c.combat.targetfn(inst) target.components.follower.GetLeader = function() end
          c.homeseeker = { home = home }
          home.GetDistanceSqToInst = function() return 4 end inst.GetDistanceSqToInst = function() return 4 end
          c.combat.targetfn(inst) c.combat.keeptargetfn(inst, target)
          local wurt = argument('${wurt}') wurt.isplayer = true inst.testleader = wurt
          c.combat.targetfn(inst) c.combat.keeptargetfn(inst, target)`),
        fixture(`inst.testleader = nil inst:AddTag('NPC_contestant') c.combat.targetfn(inst)`),
      ],
    }),
    // A gift of food hires the merm and those around it; a fish makes it cheer, and a hat is worn.
    master('trade', 52, {
      itemHunger: 25,
      steps: [
        leader(`${answers}
          local a, b, d = argument('${friend('a')}'), argument('${friend('b')}'), argument('${friend('c')}')
          for i, merm in ipairs({ a, b, d }) do
            local loyalty = ({ 0.05, 0.5, 0.02 })[i]
            merm.components.follower.GetLoyaltyPercent = function() return loyalty end
            merm.components.follower.GetLeader = function() return i ~= 1 and wurt or nil end
            merm.DoCheer = inst.DoCheer
          end
          d.components.combat:SetTarget(wurt)
          TheSim.FindEntities = function() return { inst, a, b, d } end
          local kelp = argument('item:kelp:VEGGIE')
          kelp.components.edible.GetHunger = function() return 25 end
          kelp.HasTag = function() return false end
          c.trader.onaccept(inst, wurt, kelp)
          c.combat:SetTarget(wurt) c.trader.onaccept(inst, wurt, kelp)`),
        { run: ['trader', 'SetAcceptTest', 'self', 'item:kelp:VEGGIE', wurt] },
        { run: ['trader', 'SetAcceptTest', 'self', 'item:kelp:VEGGIE', attacker] },
        { run: ['trader', 'SetAcceptTest', 'self', 'equip:strawhat:head', wurt] },
        fixture(`
          local wurt, hat = argument('${wurt}'), argument('equip:strawhat:head')
          c.trader.onaccept(inst, wurt, hat) c.trader.onaccept(inst, wurt, hat)`),
        // A fish makes it cheer.
        leader(`
          c.combat:SetTarget(nil) TheSim.FindEntities = function() return {} end
          local fish = argument('item:pondfish:MEAT')
          fish.components.edible.GetHunger = function() return 12.5 end
          fish.HasTag = function(_, tag) return tag == 'fish' end
          c.trader.onaccept(inst, wurt, fish)`),
        { run: ['trader', 'SetAcceptTest', 'self', 'item:pondfish:MEAT', wurt] },
        // IsAbleToAccept, alive and dead.
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'item:kelp:VEGGIE'] },
        { component: ['health', 'SetCurrentHealth', 0] },
        { run: ['trader', 'SetAbleToAcceptTest', 'self', 'item:kelp:VEGGIE'] },
      ],
    }),
    // With a king the food counts for more. Loyal merms come after those about to leave, at most
    // MERM_FOLLOWER_COUNT of them, and a sleeper wakes instead of cheering.
    master('trade-king', 56, {
      itemHunger: 25,
      king: { HasKingAnywhere: true },
      steps: [
        leader(`${answers}
          local found = {}
          for i, loyalty in ipairs({ 0.05, 0.05, 0.5, 0.6, 0.7 }) do
            local merm = argument('entity:merm,_health,_combat,' .. i .. ':follower,health,combat,sleeper')
            merm.components.follower.GetLoyaltyPercent = function() return loyalty end
            merm.components.follower.GetLeader = function() return wurt end
            merm.DoCheer = inst.DoCheer
            found[i] = merm
          end
          TheSim.FindEntities = function() return found end
          local kelp = argument('item:kelp:VEGGIE')
          kelp.components.edible.GetHunger = function() return 25 end
          kelp.HasTag = function() return false end
          c.trader.onaccept(inst, wurt, kelp)
          TheSim.FindEntities = function() return { found[1], found[2], found[3], found[4], found[5] } end
          TUNING.MERM_FOLLOWER_COUNT = 1 c.trader.onaccept(inst, wurt, kelp)
          TUNING.MERM_FOLLOWER_COUNT = 4 c.trader.onaccept(inst, wurt, kelp)`),
      ],
    }),
    master('trade-asleep', 57, {
      queries: { sleeper: { IsAsleep: true, IsInDeepSleep: false } },
      steps: [
        leader(`${answers}
          local merm = argument('${friend('a')}')
          merm.components.follower.GetLoyaltyPercent = function() return 0 end
          merm.components.follower.GetLeader = function() end
          TheSim.FindEntities = function() return { merm } end
          local kelp = argument('item:kelp:VEGGIE')
          kelp.components.edible.GetHunger = function() return 25 end
          kelp.HasTag = function() return false end`),
        { run: ['trader', 'SetAcceptTest', 'self', 'item:kelp:VEGGIE', wurt] },
        leader(`c.trader.onaccept(inst, wurt, argument('item:kelp:VEGGIE'))`),
      ],
    }),
    // It lost its leader: off screen it is home after the walk it would take, without its equipment.
    master('run-home', 53, {
      steps: [
        fixture(answers),
        { event: ['entitysleep'] },
        { event: ['stopfollowing', { leader: wurt }] },
        { event: ['entitysleep'] },
        fixture(`
          local home, hat = argument('${homeEntity}'), argument('equip:strawhat:head')
          home.GetPhysicsRadius = function() return 1 end
          c.inventory.equipslots = { head = hat }
          c.homeseeker = { home = home, GetHome = function() return home end, GetHomeDirectTravelTime = function() return 7 end }`),
        { event: ['entitysleep'] },
        { event: ['entitywake'] },
        { event: ['entitysleep'] },
        { task: true, random: 0.25 },
        { event: ['loseloyalty', { leader: wurt }] },
        { event: ['startfollowing', { leader: wurt }] },
        { event: ['loseloyalty', { leader: wurt }] },
        { event: ['gainloyalty', { leader: wurt }] },
        { event: ['stopfollowing', {}] },
        { event: ['stopfollowing', { leader: wurt }] },
        leader(`inst.testleader = wurt`),
        { event: ['entitysleep'] },
        { save: true },
      ],
    }),
    // A tool in hand is put away to fight and taken out again; the arm symbols follow it.
    master('equip', 54, {
      steps: [
        fixture(`${answers}
          c.inventory.FindItem = function(_, fn)
            for _, item in ipairs({ argument('item:log:'), argument('equip:merm_tool:hands') }) do
              if fn(item) then return item end
            end
          end
          for _, name in ipairs({ 'merm_tool' }) do
            argument('equip:merm_tool:hands').HasTag = function(_, tag) return tag == name end
          end`),
        { event: ['itemget', { item: 'equip:merm_tool:hands' }] },
        { event: ['equip', { item: 'equip:merm_tool:hands' }] },
        { event: ['newcombattarget', {}] },
        { event: ['droppedtarget', {}] },
        { event: ['droppedtarget', {}] },
        { event: ['unequip', { item: 'equip:merm_tool:hands' }] },
      ],
    }),
    // CanBeRollCalledFn, and what a corpse keeps of its merm.
    master('leader', 55, {
      steps: [
        { run: ['follower', 'SetCanBeRollCalledFn', 'self', wurt] },
        { run: ['follower', 'SetCanBeRollCalledFn', 'self', attacker] },
        leader(`${answers} c.follower.OnChangedLeader(inst, nil, wurt)
          local home, corpse = argument('${homeEntity}'), argument('entity:creaturecorpse:entitytracker')
          c.homeseeker = { home = home, GetHome = function() return home end }
          home.components.childspawner.emergencychildrenoutside = { [inst] = inst }
          c.named.name = 'Merm' corpse.corpsedata = inst:SaveCorpseData(corpse)
          corpse.components.entitytracker.GetEntity = function(_, name)
            return name == 'remember_home' and home or name == 'remember_leader' and wurt or nil
          end
          inst:LoadCorpseData(corpse)
          corpse.corpsedata = { name = 'Merm' } inst:LoadCorpseData(corpse)`),
      ],
    }),
    // The idle merm wanders; funnyidle one time in ten, which a merm without a target or a hungry leader leaves at once.
    replay('replay-idle', 60, { declarations: true, steps: [{ advance: 120 }] }),
    replay('replay-funnyidle', 61, {
      stategraphOnly: true,
      random: 0.05,
      entities: [enemy],
      steps: [{ advance: 20 }, { target: 'enemy' }, { advance: 20 }, done('animover'), idle],
    }),
    replay('replay-not-funny', 98, { stategraphOnly: true, random: 0.05, steps: [{ advance: 20 }] }),
    replay('replay-hungry', 62, {
      stategraphOnly: true,
      random: 0.05,
      leader: 'wurt',
      entities: [wurtPlayer],
      steps: [{ advance: 20 }, done('animover'), idle],
    }),
    replay('replay-walk', 63, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { locomotor: ['WalkInDirection', 0] },
        { advance: 2 },
        done('animover'),
        { advance: 24 },
        { locomotor: ['Stop'] },
        { advance: 4 },
        done('animqueueover'),
        idle,
      ],
    }),
    replay('replay-run', 64, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { locomotor: ['RunInDirection', 0] },
        { advance: 2 },
        done('animover'),
        { advance: 18 },
        { locomotor: ['Stop'] },
        { advance: 4 },
        done('animqueueover'),
        idle,
      ],
    }),
    // RetargetFn finds an invader, ChaseAndAttack swings, and the cooldown is spent running from it.
    replay('replay-combat', 65, {
      entities: [enemy],
      steps: [{ advance: 50 }, done('animover'), { advance: 60 }],
    }),
    // A king, or a player to follow: no one is an invader.
    replay('replay-king-peace', 66, {
      king: { HasKingAnywhere: true },
      entities: [enemy],
      steps: [{ advance: 40 }],
    }),
    // Hit, two hits at most in a row (HitRecoveryDelay), and the merms that share the target.
    replay('replay-attacked', 67, {
      stategraphOnly: true,
      entities: [enemy, { ...enemy, id: 'friend', tags: ['_combat', '_health', 'merm'], position: [4, 0, 0] }],
      steps: [
        { advance: 1 },
        // combat.lua ShareTarget asks each merm in range.
        onReplay(`local share = c.combat.ShareTarget
          answer(c.combat, { ShareTarget = function(self, target, range, fn, maxnum, musttags)
            fn(targets.friend) fn(targets.enemy) share(self, target, range, fn, maxnum, musttags) end })`),
        { event: 'attacked', data: { attacker: 'enemy', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 4 },
        { event: 'attacked', data: { attacker: 'enemy', damage: 10 }, dataTargets: ['attacker'] },
        { advance: 10 },
        done('animover'),
        idle,
        { event: 'attacked', data: { attacker: 'enemy', damage: 10 }, dataTargets: ['attacker'] },
        idle,
      ],
    }),
    // KeepTargetFn with and without a home.
    replay('replay-keep-target', 68, {
      stategraphOnly: true,
      home: 'house',
      entities: [enemy, house],
      steps: [
        { advance: 1 },
        { target: 'enemy' },
        { callback: 'combat.keeptargetfn', args: ['enemy'] },
        { moveTarget: ['enemy', 60, 0, 0] },
        { callback: 'combat.keeptargetfn', args: ['enemy'] },
      ],
    }),
    // Food on the ground, and food with something scary beside it.
    replay('replay-eat', 69, {
      entities: [kelp],
      steps: [{ advance: 20 }, { advance: 27 }, done('animover'), idle],
    }),
    replay('replay-eat-scary', 70, {
      entities: [kelp, { id: 'spider', position: [3, 0, 0], tags: ['scarytoprey'] }],
      steps: [{ advance: 12 }],
    }),
    replay('replay-eat-gone', 71, {
      stategraphOnly: true,
      entities: [kelp],
      steps: [
        { advance: 1 },
        { bufferedAction: { name: 'EAT', target: 'kelp' } },
        { advance: 5 },
        { removeTarget: 'kelp' },
        { advance: 20 },
        done('animover'),
        idle,
      ],
    }),
    replay('replay-pickup', 72, {
      stategraphOnly: true,
      entities: [kelp],
      steps: [
        { advance: 1 },
        { bufferedAction: { name: 'PICKUP', target: 'kelp' } },
        { advance: 12 },
        done('animover'),
        idle,
      ],
    }),
    // The food it was given is eaten from its inventory.
    replay('replay-eat-held', 99, {
      entities: [{ ...kelp, pickableItem: false, position: [0, 0, 0] }],
      steps: [
        onReplay(
          `answer(c.inventory, { FindItem = function(_, fn) return fn(targets.kelp) and targets.kelp or nil end })`,
        ),
        { advance: 20 },
      ],
    }),
    replay('replay-hammer', 100, {
      stategraphOnly: true,
      actions: ['PICKUP', 'EAT', 'GOHOME', 'DoToolWork', 'HAMMER'],
      entities: [
        {
          id: 'work',
          prefab: 'wall_hay',
          position: [1, 0, 0],
          tags: ['HAMMER_workable'],
          workable: 'HAMMER',
          toolWork: true,
          noncombat: true,
        },
      ],
      steps: [
        { advance: 1 },
        onReplay(`ACTIONS.HAMMER.id = 'HAMMER'`),
        { bufferedAction: { name: 'HAMMER', target: 'work' } },
        { advance: 16 },
        done('animover'),
        idle,
      ],
    }),
    // By day a merm goes home while another stays outside. At night it does not.
    replay('replay-gohome', 73, {
      home: 'house',
      entities: [house],
      steps: [outside(2), { advance: 14 }, done('animover'), idle],
    }),
    replay('replay-gohome-last', 74, { home: 'house', entities: [house], steps: [outside(1), { advance: 14 }] }),
    replay('replay-gohome-night', 75, {
      home: 'house',
      state: { isday: false, isnight: true, iscaveday: false },
      entities: [house],
      steps: [outside(2), { advance: 14 }],
    }),
    // The home burns: Panic.
    replay('replay-home-fire', 76, {
      home: 'house',
      entities: [{ ...house, burning: true }],
      steps: [outside(1), { advance: 14 }],
    }),
    // A candidate at its throne sits, stands up for the transformation, and tells the world.
    replay('replay-throne', 77, {
      king: { IsCandidate: true, ShouldGoToThrone: true },
      entities: [{ id: 'throne', prefab: 'mermthrone', position: [0, 0, 0], tags: ['mermthrone'], noncombat: true }],
      steps: [
        onReplay(`TheWorld.components.mermkingmanager.GetThrone = function() return targets.throne end`),
        { advance: 10 },
        done('animover'),
        { advance: 4 },
        done('animover'),
        { advance: 4 },
        onReplay(`TheWorld.components.mermkingmanager.ShouldTransform = function() return true end`),
        { advance: 10 },
        done('animover'),
        { advance: 32 },
        done('animover'),
        idle,
      ],
    }),
    // A player close by gets a sitting merm up; `getup` does when the throne goes.
    replay('replay-throne-player', 78, {
      stategraphOnly: true,
      king: { IsCandidate: true },
      entities: [enemy],
      steps: [
        { advance: 1 },
        { event: 'onarrivedatthrone' },
        idle,
        done('animover'),
        idle,
        allPlayers('enemy'),
        { event: 'onarrivedatthrone' },
        idle,
        done('animover'),
        idle,
        { event: 'getup' },
        idle,
        done('animover'),
        idle,
      ],
    }),
    // On its way to a throne further off.
    replay('replay-to-throne', 79, {
      king: { IsCandidate: true, ShouldGoToThrone: true },
      entities: [{ id: 'throne', prefab: 'mermthrone', position: [20, 0, 0], tags: ['mermthrone'], noncombat: true }],
      steps: [
        onReplay(`TheWorld.components.mermkingmanager.GetThrone = function() return targets.throne end`),
        { advance: 10 },
      ],
    }),
    replay('replay-king-events', 80, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { event: 'onmermkingcreated_anywhere' },
        { advance: 12 },
        done('animover'),
        idle,
        { event: 'onmermkingdestroyed_anywhere' },
        idle,
        done('animover'),
        idle,
      ],
    }),
    replay('replay-cheer', 81, {
      stategraphOnly: true,
      steps: [
        { advance: 1 },
        { instanceCall: 'DoCheer' },
        { advance: 17 },
        done('animover'),
        idle,
        { instanceCall: 'DoDisapproval' },
        { advance: 17 },
        done('animover'),
        idle,
        { event: 'win_yotb' },
        idle,
        done('animover'),
        idle,
        { goToState: 'refuse' },
        idle,
        done('animover'),
        idle,
      ],
    }),
    replay('replay-sleep', 82, {
      stategraphOnly: true,
      asleep: true,
      steps: [
        { advance: 1 },
        { event: 'gotosleep' },
        idle,
        done('animover'),
        { advance: 40 },
        { event: 'onwakeup' },
        idle,
        done('animover'),
        idle,
      ],
    }),
    replay('replay-death', 83, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 32 }, done('animover'), idle],
    }),
    replay('replay-freeze', 84, {
      stategraphOnly: true,
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
      steps: [
        { advance: 1 },
        { event: 'freeze' },
        { advance: 4 },
        { event: 'onthaw' },
        { advance: 4 },
        { event: 'unfreeze' },
        { advance: 4 },
        done('animover'),
        idle,
      ],
    }),
    replay('replay-electrocute', 85, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'electrocute', data: {} }, { advance: 40 }, done('animover'), { advance: 10 }],
    }),
    replay('replay-knockback', 86, {
      stategraphOnly: true,
      entities: [enemy],
      steps: [
        onReplay(`TheWorld.Map.GetVirtualRoomSetNameAtPoint = function() end`),
        { advance: 1 },
        { event: 'knockback', data: { knocker: 'enemy', radius: 3 }, dataTargets: ['knocker'] },
        { advance: 40 },
        done('animover'),
        idle,
      ],
    }),
    // Following: too far behind, then facing the leader until facetime ends.
    replay('replay-follow', 87, {
      leader: 'wurt',
      loyalty: 0.5,
      entities: [{ ...wurtPlayer, position: [18, 0, 0] }],
      steps: [{ advance: 20 }],
    }),
    replay('replay-face-leader', 88, {
      leader: 'wurt',
      loyalty: 0.5,
      entities: [wurtPlayer],
      steps: [allPlayers('wurt'), { advance: 20 }, { event: 'timerdone', data: { name: 'facetime' } }, { advance: 20 }],
    }),
    replay('replay-backoff', 101, {
      leader: 'wurt',
      loyalty: 0.5,
      entities: [{ ...wurtPlayer, position: [1, 0, 0] }],
      steps: [{ advance: 20 }],
    }),
    // A player nearby without being its leader is faced until it leaves.
    replay('replay-face-player', 102, {
      entities: [wurtPlayer],
      steps: [allPlayers('wurt'), { advance: 20 }, { moveTarget: ['wurt', 30, 0, 0] }, { advance: 20 }],
    }),
    // A merm player nearby: traded with, then healing it.
    replay('replay-trader', 89, {
      queries: { trader: { IsTryingToTradeWithMe: true } },
      entities: [wurtPlayer],
      steps: [allPlayers('wurt'), { advance: 24 }],
    }),
    replay('replay-healer', 90, {
      entities: [wurtPlayer],
      steps: [
        allPlayers('wurt'),
        onReplay(`ACTIONS.HEAL = { id = 'HEAL', name = 'HEAL' } targets.wurt.GetBufferedAction = function()
          return { target = inst, action = ACTIONS.HEAL } end`),
        { advance: 24 },
        onReplay(`targets.wurt.GetBufferedAction = function() end`),
        { advance: 20 },
      ],
    }),
    // The leader chops, so the merm does: atk, whose frame 13 works the tree. The same for a rock.
    ...[
      ['chop', 91, 'CHOP', 'chopping', 'evergreen'],
      ['mine', 92, 'MINE', 'mining', 'rock1'],
    ].map(([name, seed, action, tag, prefab]) =>
      replay(`replay-${name}`, seed, {
        leader: 'wurt',
        loyalty: 0.5,
        actions: ['PICKUP', 'EAT', 'GOHOME', 'DoToolWork', action],
        entities: [
          wurtPlayer,
          {
            id: 'work',
            prefab,
            position: [1, 0, 0],
            tags: [`${action}_workable`],
            workable: action,
            toolWork: true,
            noncombat: true,
          },
        ],
        steps: [
          onReplay(`targets.wurt.sg = {
              HasStateTag = function(_, tag) return tag == '${tag}' end,
              HasAnyStateTag = function(_, ...) for _, tag in ipairs({ ... }) do if tag == '${tag}' then return true end end return false end,
            }
            ACTIONS.${action}.id = '${action}'
            PlayMiningFX = function() end`),
          { advance: 30 },
          done('animover'),
          { advance: 5 },
        ],
      }),
    ),
    // epicscare: Panic, and a follower may lose its loyalty every three seconds.
    replay('replay-scared', 93, {
      leader: 'wurt',
      loyalty: 0.5,
      random: 0.1,
      entities: [wurtPlayer],
      steps: [{ advance: 2 }, { event: 'epicscare', data: { duration: 4 } }, { advance: 110 }],
    }),
    // On fire: PanicTrigger.
    replay('replay-fire', 94, {
      steps: [{ advance: 2 }, { componentField: ['health', 'takingfiredamage', true] }, { advance: 20 }],
    }),
    // The Year of the Beefalo's contest: the prize, the post, panic, and watching the stage.
    replay('replay-contest', 95, {
      specialEvent: 'year_of_the_beefalo',
      actions: ['PICKUP', 'EAT', 'GOHOME', 'MARK'],
      entities: [
        { ...kelp, id: 'prize', prefab: 'yotb_prize', tags: ['_inventoryitem'], food: false },
        { id: 'post', prefab: 'yotb_post', position: [1, 0, 1], tags: ['yotb_post'], noncombat: true },
        { id: 'stage', prefab: 'yotb_stage', position: [4, 0, 0], tags: ['yotb_stage'], noncombat: true },
      ],
      steps: [
        onReplay(`inst:AddTag('NPC_contestant') inst.npc_stage = targets.stage
          targets.post.components.markable = { Mark = function() return true end }`),
        { advance: 16 },
        onReplay(`inst.yotb_prize_to_collect = targets.prize`),
        { advance: 16 },
        done('animover'),
        onReplay(`inst.yotb_prize_to_collect = nil inst.yotb_post_to_mark = targets.post`),
        { advance: 24 },
        done('animover'),
        onReplay(`inst.yotb_post_to_mark = nil c.timer:StartTimer('contest_panic', 5)`),
        { advance: 12 },
      ],
    }),
    // A mummy: the halloween idle, the slow walk that turns into a run, and the lunging attack.
    replay('replay-mummy', 96, {
      ...mummy,
      nearestPlayer: 'enemy',
      entities: [{ ...enemy, position: [7, 0, 0] }],
      steps: [becomeMummy, { advance: 110 }, done('animover'), { advance: 30 }, done('animover'), { advance: 60 }],
    }),
    replay('replay-mummy-attack', 97, {
      ...mummy,
      stategraphOnly: true,
      entities: [enemy],
      steps: [
        becomeMummy,
        { advance: 1 },
        { target: 'enemy' },
        { event: 'doattack' },
        { advance: 28 },
        done('animqueueover'),
        idle,
        { locomotor: ['WalkInDirection', 0] },
        { advance: 8 },
        done('animover'),
        { advance: 60 },
        { locomotor: ['Stop'] },
        { advance: 4 },
        done('animover'),
        idle,
        { locomotor: ['RunInDirection', 0] },
        { advance: 14 },
        done('animover'),
        { advance: 50 },
      ],
    }),
    // The lunge without a target, cut short while it still moves; a run that starts from the walk.
    replay('replay-mummy-lunge', 103, {
      ...mummy,
      stategraphOnly: true,
      steps: [
        becomeMummy,
        { advance: 1 },
        { goToState: 'hn_attack' },
        { advance: 13 },
        { goToState: 'idle' },
        idle,
        { locomotor: ['WalkInDirection', 0] },
        { advance: 8 },
        { locomotor: ['RunInDirection', 0] },
        { advance: 4 },
      ],
    }),
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master, king, mummy, yotb } = recordings;
  const { tuning: values } = master;
  const replay = name => recordings[`replay-${name}`];
  const states = name => entered(replay(name)).join();
  const last = (recording, target, name, kind = 'call') => ops(recording, target, name, { kind }).at(-1).args;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const clips = mermClips();
  const files = animAssets(client).map(archiveName);
  const saved = recording =>
    recording.operations.filter(op => op.kind === 'return' && op.name === 'OnSave').at(-1).args[0];
  const damage = recording => last(recording, 'components.combat', 'SetDefaultDamage')[0];
  const health = recording => last(recording, 'components.health', 'SetMaxHealth')[0];
  const [royalScale] = args(king, 'Transform', 'SetScale');
  const events = recordings['king-events'];
  const checks = {
    'pigman bank, merm_build, four-faced': [
      bank === 'pigman' && builds[0] === build && facings(client) === 4,
      [...archives.slice(0, -1), ...builds].every(archive => files.includes(`${archive}.zip`)),
      !files.includes(`${archives.at(-1)}.zip`),
      ops(client, 'AnimState', 'PlayAnimation').length === 0,
    ],
    'SGmerm and mermbrain': [
      args(master, 'inst', 'SetStateGraph')[0] === 'SGmerm',
      args(master, 'inst', 'SetBrain')[0] === 'brains/mermbrain.lua',
    ],
    'the royal upgrade and downgrade': [
      damage(king) === values.MERM_DAMAGE_KINGBONUS && health(king) === values.MERM_HEALTH_KINGBONUS,
      damage(events) === values.MERM_DAMAGE && health(events) === values.MERM_HEALTH,
      ops(events, 'Transform', 'SetScale')
        .map(op => op.args[0])
        .join() === `${royalScale},1`,
    ],
    'pigman_yotb in the Year of the Beefalo': [
      args(yotb, 'AnimState', 'AddOverrideBuild')[0] === 'pigman_yotb',
      ops(master, 'AnimState', 'AddOverrideBuild').length === 0,
    ],
    'the mummy': [
      last(mummy, 'AnimState', 'SetBuild')[0] === builds[1],
      last(mummy, 'inst', 'SetBrain')[0] === 'brains/mummymermbrain.lua',
      plays(replay('mummy')).includes('Play halloween_walk_pre'),
      states('mummy').includes('hn_walk'),
      states('mummy-attack').includes('hn_attack') && states('mummy-attack').includes('hn_run'),
    ],
    'the save fields': [
      JSON.stringify(saved(master)) === '{"wantstoteleport":true}',
      JSON.stringify(saved(mummy)) === '{"mummy":true}',
      JSON.stringify(saved(recordings['was-mummy'])) === '{"mummy":true}',
    ],
    'eats, goes home, works': [
      states('eat').includes('eat'),
      states('gohome').includes('gohome'),
      !states('gohome-last').includes('gohome') && !states('gohome-night').includes('gohome'),
      states('chop').includes('chop') && states('mine').includes('mine') && states('hammer').includes('hammer'),
    ],
    'the throne': [
      states('throne').includes('sitdown,idle_sit') && states('throne').includes('getup,transform_to_king'),
      replay('throne').replay.operations.some(
        op => op.target === 'TheWorld' && op.args[0] === 'oncandidatekingarrived',
      ),
    ],
    'fights, sleeps, dies': [
      states('combat').includes('attack') && states('combat').includes('run_start'),
      states('attacked') === 'idle,hit,idle',
      states('sleep').startsWith('idle,sleep,sleeping'),
      states('death') === 'idle,death,corpse',
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported merm configuration: ${failed.join('; ')}`);
  }
  const clientTags = tags(client, profile.file);
  return {
    prefab: snapshot.prefab,
    animationArchives: archives.map(archive => `${archive}.zip`),
    buildArchives: builds.map(name => `${name}.zip`),
    bank,
    build,
    yotbBuild: args(yotb, 'AnimState', 'AddOverrideBuild')[0],
    facings: facings(client),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) }),
    clipSeconds: animationLengths,
    tags: clientTags.filter(tag => tag !== '_named' && tag !== 'monster'),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    hidden: firstArgs(ops(client, 'AnimState', 'Hide')),
    sounds: written(client, 'inst', 'sounds'),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    royalScale,
    foodAffinity: {
      foodtype: args(master, 'components.foodaffinity', 'AddFoodtypeAffinity'),
      prefabs: ops(master, 'components.foodaffinity', 'AddPrefabAffinity').map(op => op.args),
    },
    propagator: propagator([master, king, yotb], 'small'),
    names: written(master, 'components.named', 'possiblenames'),
    diet: args(master, 'components.eater', 'SetDiet'),
    hitArc: args(master, 'components.combat', 'SetHitArc')[0],
    hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    retargetPeriod: args(master, 'components.combat', 'SetRetargetFunction')[0],
    maxfollowtime: written(master, 'components.follower', 'maxfollowtime'),
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    mummy: {
      build: last(mummy, 'AnimState', 'SetBuild')[0],
      tags: tags(mummy, profile.file).filter(tag => !clientTags.includes(tag)),
      health: health(mummy),
      regen: args(mummy, 'components.health', 'AddRegenSource').slice(1),
      damage: damage(mummy),
      attackPeriod: last(mummy, 'components.combat', 'SetAttackPeriod')[0],
      range: last(mummy, 'components.combat', 'SetRange'),
      retargetPeriod: last(mummy, 'components.combat', 'SetRetargetFunction')[0],
      sanityaura: written(mummy, 'components.sanityaura', 'aura'),
      loot: last(mummy, 'components.lootdropper', 'SetLoot')[0],
      // The candies are drawn from halloweencandy_1..NUM_HALLOWEENCANDY; the rest are fixed.
      candies: ops(mummy, 'components.lootdropper', 'AddChanceLoot').filter(op =>
        op.args[0].startsWith('halloweencandy_'),
      ).length,
      chanceLoot: ops(mummy, 'components.lootdropper', 'AddChanceLoot')
        .map(op => op.args)
        .filter(([item]) => !item.startsWith('halloweencandy_')),
    },
    constants: snapshot.prefabConstants,
    strings: snapshot.stringTables,
    tuning: values,
    brain: snapshot.declarations.brainConstants['brains/mermbrain.lua'],
    mummybrain: snapshot.declarations.brainConstants['brains/mummymermbrain.lua'],
  };
}

function signatures(snapshot) {
  const inst = instance;
  const other = 'PrefabInstance | undefined';
  const own = (parameters, returnType) => ({ parameters: [inst, ...parameters], returnType });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnPreLoad', 'OnLoadPostPass']),
    localContracts: {
      FindInvaderFn: { parameters: ['PrefabInstance', 'PrefabInstance'], returnType: 'boolean' },
      RetargetFn: own([], other),
      KeepTargetFn: own(['CombatInst'], 'boolean'),
      OnAttackedByDecidRoot: own(['PrefabInstance'], 'void'),
      IsNonPlayerMerm: { parameters: ['CombatInst'], returnType: 'boolean' },
      IsHost: { parameters: ['CombatInst'], returnType: 'boolean' },
      resolve_on_attacked: own(['CombatInst'], 'void'),
      MermSort: { parameters: [inst, inst], returnType: 'boolean' },
      GetOtherMerms: own(['number', 'number', 'PrefabInstance'], `${instance}[]`),
      dohiremerms: own(['PrefabInstance', 'ItemEntity'], 'void'),
      IsAbleToAccept: own(['ItemEntity', 'PrefabInstance'], 'readonly [boolean, string?]'),
      ShouldAcceptItem: own(['ItemEntity', 'PrefabInstance'], 'boolean'),
      DoCheer: own([], 'void'),
      DoDisapproval: own([], 'void'),
      OnGetItemFromPlayer: own(['PrefabInstance', 'ItemEntity'], 'void'),
      OnRefuseItem: own(['ItemEntity'], 'void'),
      UpdateDamageAndHealth: own([], 'void'),
      UpdateRoyalStatus: own(['number'], 'void'),
      RoyalUpgrade: own([], 'void'),
      RoyalDowngrade: own([], 'void'),
      ShouldSleep: own([], 'boolean'),
      ShouldWakeUp: own([], 'boolean'),
      living_merm_common_master: own([], 'void'),
      CanBeRollCalledFn: own(['PrefabInstance'], 'boolean'),
      OnChangedLeader: own([other, other], 'void'),
      MummyRetargetFn: own([], other),
      MummyKeepTargetFn: own(['CombatInst'], 'boolean'),
      MakeMummyMerm: own([], 'void'),
      common_displaynamefn: own([], 'string | undefined'),
      common_common: own([], 'void'),
      common_master: own([], 'void'),
      on_mermking_created_anywhere: own([], 'void'),
      on_mermking_destroyed_anywhere: own([], 'void'),
    },
  });
}

export default { prefab: 'merm', profile, config, signatures };
