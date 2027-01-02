import { clipCatalog } from './clip-scan.mjs';
import { animAssets, args, bankClips, firstArgs, ops, prefabContract, tags } from './config-helpers.mjs';
import {
  componentMethods,
  engineObjects,
  frameCounts,
  instanceMethods,
  master,
  onFootQueries,
  playerClips,
  playerScenes,
  playerStubs,
} from './player-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

/**
 * prefabs/woodie.lua: MakePlayerCharacter("woodie", ...) from prefabs/player_common.lua, which sets SGwilson on the
 * MasterSim (a player has no brain). His beaver, moose and goose are modes of this one entity. The replays run the
 * original wereness, wereeater, worker, tackler and health components with the real totems of prefabs/wereitems.lua,
 * and drive the SGwilson states that turn him, turn him back and serve each form.
 */
const instance = 'PlayerInstance';
const forms = {
  beaver: { bank: 'werebeaver', facings: 4 },
  moose: { bank: 'weremoose', facings: 4 },
  // CustomSetSkinMode: the goose alone is SetEightFaced.
  goose: { bank: 'weregoose', facings: 8 },
};
const kinds = ['groggy', 'dance', 'boat_jump', 'boat_plank', 'boat_sink'];
/** woodie.lua's own archives of each bank, with the *_basic ones it leaves to global.lua. */
const woodieArchives = {
  wilson: ['player_woodie', 'player_idles_woodie', 'player_actions_woodcarving', 'weremoose_transform'],
  wilsonbeefalo: ['player_mount_woodcarving'],
  ...Object.fromEntries(
    Object.values(forms).map(({ bank }) => [
      bank,
      [
        `${bank}_basic`,
        ...(bank === 'weremoose' ? ['weremoose_attacks'] : []),
        ...kinds.map(kind => `${bank}_${kind}`),
        ...(bank === 'weregoose' ? [] : [`${bank}_abyss_fall`]),
        ...['revive_to', 'amulet_resurrect', 'rebirth'].map(action => `player_${action}_${bank}`),
      ],
    ]),
  ),
};
const clipsOf = (archives, bank) => new Map(archives.flatMap(name => [...bankClips(`anim/${name}.zip`, bank)]));
const woodieClips = Object.fromEntries(
  Object.entries(woodieArchives).map(([bank, archives]) => [bank, clipsOf(archives, bank)]),
);
const banks = {
  ...woodieClips,
  wilson: playerClips(woodieArchives.wilson.map(name => `${name}.zip`)),
  // The shared riding clips: idle_loop and fall_off.
  wilsonbeefalo: clipsOf([...woodieArchives.wilsonbeefalo, 'player_mount', 'player_mount_actions'], 'wilsonbeefalo'),
};
const frames = Object.fromEntries(Object.entries(banks).map(([bank, clips]) => [bank, frameCounts(clips)]));

/** TUNING values the constructor, his own callbacks and his states read. */
const tuning = [
  'WOODIE_HEALTH',
  'WOODIE_HUNGER',
  'WOODIE_SANITY',
  'WILSON_RUN_SPEED',
  'WERE_SANITY_PENALTY',
  'WERE_FULLMOON_DRAIN_TIME_MULTIPLIER',
  'BEAVER_DRAIN_TIME',
  'BEAVER_WORKING_DRAIN_TIME_MULTIPLIER2',
  'BEAVER_WORKING_DRAIN_TIME_MULTIPLIER1',
  'BEAVER_WORKING_DRAIN_TIME_DURATION',
  'BEAVER_RUN_SPEED',
  'BEAVER_ABSORPTION',
  'BEAVER_DAMAGE',
  'BEAVER_WOOD_DAMAGE',
  'WEREMOOSE_DRAIN_TIME',
  'WEREMOOSE_FIGHTING_DRAIN_TIME_MULTIPLIER2',
  'WEREMOOSE_FIGHTING_DRAIN_TIME_MULTIPLIER1',
  'WEREMOOSE_FIGHTING_DRAIN_TIME_DURATION',
  'WEREMOOSE_RUN_SPEED',
  'WEREMOOSE_TACKLE_SPEED',
  'WEREMOOSE_ABSORPTION',
  'WEREMOOSE_DAMAGE',
  'WEREGOOSE_DRAIN_TIME',
  'WEREGOOSE_RUN_DRAIN_TIME_MULTIPLIER2',
  'WEREGOOSE_RUN_DRAIN_TIME_MULTIPLIER1',
  'WEREGOOSE_RUN_DRAIN_TIME_DURATION',
  'WEREGOOSE_RUN_SPEED',
  'INSULATION_LARGE',
  'WATERPROOFNESS_LARGE',
];

const woodieComponentMethods = {
  ...componentMethods,
  carefulwalker: ['SetCarefulWalkingSpeedMultiplier'],
  catcher: ['SetEnabled'],
  debuffable: [...componentMethods.debuffable],
  grogginess: [...componentMethods.grogginess, 'SetPercent', 'ResetGrogginess'],
  groundpounder: ['UseRingMode', 'GroundPound'],
  hunger: [...componentMethods.hunger, 'Resume'],
  inventory: [...componentMethods.inventory, 'Open', 'DropEquipped'],
  locomotor: [...componentMethods.locomotor, 'RemoveExternalSpeedMultiplier', 'TempGroundTile'],
  miasmawatcher: ['SetMiasmaSpeedMultiplier'],
  moisture: ['SetInherentWaterproofness'],
  moonstormwatcher: ['SetMoonstormSpeedMultiplier'],
  planardefense: ['AddBonus', 'RemoveBonus'],
  playervision: ['PushForcedNightVision', 'PopForcedNightVision'],
  rider: ['ActualDismount'],
  sandstormwatcher: ['SetSandstormSpeedMultiplier'],
  skinner: ['HideAllClothing', 'SetSkinMode'],
  talker: [...componentMethods.talker, 'IgnoreAll', 'StopIgnoringAll'],
  drownable: ['SetOnTakeDrowningDamageFn', 'SetCustomTuningsFn'],
  edible: ['SetGetHealthFn', 'SetGetSanityFn'],
  bait: [],
  bloomer: ['PushBloom', 'PopBloom'],
  combat: ['BattleCry', 'CancelAttack'],
  planardamage: ['AddBonus', 'RemoveBonus'],
  possessedaxe: [],
  health: ['SetAbsorptionAmount', 'RemoveRegenSource'],
  // The construction scenarios record these calls; the replays run the source components instead.
  wereness: ['StopDraining'],
  wereeater: ['ResetFoodMemory', 'SetForceTransformFn'],
  tackler: [
    'SetOnStartTackleFn',
    'SetDistance',
    'SetRadius',
    'SetStructureDamageMultiplier',
    'AddWorkAction',
    'SetOnCollideFn',
    'SetOnTrampleFn',
    'SetEdgeDistance',
  ],
};
const woodieEngineObjects = {
  ...engineObjects,
  AnimState: ['GetSymbolOverride'],
  Network: [...engineObjects.Network, 'AddUserFlag'],
};
/** No skill is activated: the project has no skill tree. */
const noSkills = { IsActivated: false, HasSkillTag: false, CountSkillTag: 0 };
const woodie = (name, seed, options = {}) =>
  master(name, seed, {
    // FlattenTree walks the starting items with pairs, whose order changes from run to run.
    sortDependencies: true,
    componentMethods: woodieComponentMethods,
    engineObjects: woodieEngineObjects,
    instanceMethods: [...instanceMethods, 'GetCurrentTileType'],
    tuning,
    ...options,
    queries: { ...onFootQueries, skilltreeupdater: noSkills, ...options.queries },
  });

/** A chunk of the replay: `inst` is the player, `targets` the replay entities by id and `answer` sets a query. */
const lua = code => ({ fixture: `local inst, targets, answer = ... ${code}` });
/** Runs until the clip's last frame, then completes it. */
const play = (bank, clip, already = 0) => {
  const count = frames[bank][clip];
  if (!count) {
    throw new Error(`No ${clip} in ${bank}`);
  }
  return [...(count > already ? [{ advance: count - already }] : []), { animationDone: 'animover' }, { advance: 1 }];
};
const eat = item => lua(`inst:PushEvent("oneat", { food = SpawnPrefab("${item}") })`);
const eatMonsterMeat = () => ({ event: 'oneat', data: { food: 'monstermeat' }, dataTargets: ['food'] });
const monsterMeat = { entities: [{ id: 'monstermeat', tags: ['monstermeat'], position: [0, 0, 0] }] };
const setWereness = percent => lua(`inst.components.wereness:SetPercent(${percent}, true)`);
const attacked = { event: 'attacked', data: {} };

/** How each form's totem turns him: the clips of its transform state, up to idle. */
const turn = {
  beaver: [eat('wereitem_beaver'), { advance: 1 }, ...play('wilson', 'transform_pre'), { advance: 13 }],
  moose: [eat('wereitem_moose'), { advance: 1 }, { advance: 50 }],
  goose: [
    eat('wereitem_goose'),
    { advance: 1 },
    ...play('wilson', 'transform_weregoose_pre'),
    ...play('weregoose', 'transform_weregoose_pst'),
  ],
};
/** Out of wereness: each form's way back, up to idle. */
const revert = {
  beaver: [setWereness(0), { advance: 1 }, ...play('werebeaver', 'transform_pre'), { advance: 24 }],
  moose: [setWereness(0), { advance: 1 }, ...play('wilson', 'weremoose_revert')],
  goose: [setWereness(0), { advance: 1 }, ...play('weregoose', 'revert_weregoose_pre'), { advance: 19 }],
};
/** woodie.lua's OnPreLoad, which player_common.lua keeps as _OnPreLoad, then its OnLoad. */
const loadForm = form => [
  lua(`inst:_OnPreLoad({ is${form} = true }) inst.components.wereness:SetPercent(1, true)
  inst:_OnLoad()`),
  { advance: 1 },
];

/** A replay of Woodie at tick 90 on open ground, on foot and empty-handed as Wilson's are. */
const replay = (name, seed, steps, { queries = {}, entities = [], random = 0.5, start = [], ...options } = {}) =>
  woodie(name, seed, {
    sourceComponents: ['health', 'wereness', 'wereeater', 'worker', 'tackler', 'workmultiplier'],
    componentUpdates: true,
    animationFrames: frames.wilson,
    spawnStubs: [
      'werebeaver_',
      'weremoose_transform',
      'weremoose_revert',
      'weremoose_shock',
      'weregoose_',
      'round_puff_fx_',
      'shovel_dirt',
      'plant_dug_small_fx',
      'mining_',
      'shock_',
      'lucy',
    ],
    spawnStubAnimState: true,
    ...options,
    queries: {
      ...queries,
      rider: { ...onFootQueries.rider, ...queries.rider },
      inventory: { ...onFootQueries.inventory, FindItem: 'nil', ...queries.inventory },
      hunger: { ...onFootQueries.hunger, IsStarving: false, ...queries.hunger },
      drownable: { ...onFootQueries.drownable, IsOverWater: false, ...queries.drownable },
      combat: { InCooldown: false, CanTarget: true, IsAlly: false, GetWeapon: 'nil', ...queries.combat },
      moisture: { GetSegs: 0 },
    },
    componentFields: { inventory: { equipslots: {} }, combat: { min_attack_period: 0.4 }, ...options.componentFields },
    replay: {
      world: true,
      looper: true,
      scheduler: true,
      trackTeleport: true,
      locomotorUpdates: true,
      animationBanks: frames,
      random,
      startTick: 90,
      requires: ['componentutil'],
      actions: ['DoToolWork', 'CHOP', 'MINE', 'DIG', 'HAMMER', 'ATTACK', 'TACKLE', 'USE_WEREFORM_SKILL'],
      sources: [
        'components/wereness.lua',
        'components/wereeater.lua',
        'components/tackler.lua',
        'components/worker.lua',
      ],
      entities,
      steps: [land, { advance: 1 }, ...start, ...steps],
    },
  });
const names = Object.keys(forms);
const finish = (event = 'animover') => [{ animationDone: event }, { advance: 1 }];
const fullMoon = on => ({ worldState: ['isfullmoon', on] });
const save = [
  lua('inst.SaveData = function(self) local data = {} self:_OnSave(data) return data end'),
  { instanceCall: 'SaveData', capture: true },
];

/** Something to work: `WorkedBy` is recorded. */
const workable = (id, action, position = [1.5, 0, 0], tags_ = []) => ({
  id,
  position,
  physicsRadius: 0.5,
  tags: [`${action}_workable`, ...tags_],
  workable: action,
  worked: true,
  // DoToolWork asks ShouldRecoil, then calls WorkedBy_Internal; the tackler calls WorkedBy.
  toolWork: true,
  methods: ['HasAnyTag'],
});
const workTargets = [
  workable('tree', 'CHOP', [1.5, 0, 0], ['tree']),
  workable('rock', 'MINE'),
  workable('stump', 'DIG'),
  workable('wall', 'HAMMER'),
];
/** Gives a replay entity the workable queries, and performs the action on it. */
const work = (action, target) => ({ bufferedAction: { name: action, target } });
const possess = [
  lua(`local axe = { prefab = "axe", HasTag = function(_, tag) return tag == "possessable_axe" end,
      components = { finiteuses = { GetUses = function() return 40 end } }, Remove = function() end }
    answer(inst.components.inventory, { GetEquippedItem = function() return axe end })
    inst:PushEvent("working", { target = { components = { workable = { action = ACTIONS.CHOP } } } })`),
  { advance: 1 },
];
const dance = form => ({ anim: ['emoteXL_pre_dance0', 'emoteXL_loop_dance0'], loop: true, fx: false, [form]: true });
const fight = {
  entities: [{ id: 'foe', tags: ['_combat', 'hostile'], position: [1.5, 0, 0], physicsRadius: 0.5 }],
};
const attack = ticks => [{ bufferedAction: { name: 'ATTACK', target: 'foe' } }, { advance: ticks }];
/** TACKLE to a point, up to the charge's run-up. */
const tackle = [{ bufferedAction: { name: 'TACKLE', pos: [10, 0, 0] } }, { advance: 8 }];
/** Open ground around him, and somewhere to fly to. */
const land = lua(`CanEntityBecomeCorpse = function() return false end
  TheWorld.Map.IsGroundTargetBlocked = function() return false end
  TheWorld.Map.FindRandomPointWithFilter = function() return Vector3(40, 0, 0) end`);
const cliff = lua('TheWorld.Map.IsAboveGroundAtPoint = function() return false end');
const tackleTargets = {
  tree: workable('tree', 'CHOP', [1, 0, 0], ['tree']),
  house: { id: 'house', tags: ['_combat', 'structure'], position: [1, 0, 0], physicsRadius: 1 },
  spider: { id: 'spider', tags: ['_combat'], position: [1, 0, 0], physicsRadius: 0.5 },
};
/** The damage multiplier a charge puts on a structure. */
const tackled = {
  start: [
    ...loadForm('moose'),
    lua(`inst.components.combat.externaldamagemultipliers = {
      SetModifier = function() end, RemoveModifier = function() end }
    for _, target in pairs(targets) do
      target.components.combat = {}
      target.components.health = { IsDead = function() return false end }
    end`),
  ],
};
const callbackEntities = [
  { id: 'tree', tags: ['tree'], position: [1, 0, 0] },
  { id: 'foe', tags: ['_combat'], position: [1, 0, 0] },
];
const captured = (callback, ...values) => ({ callback, args: values, capture: true });
const callbackSteps = form => [
  lua('inst.replica = inst.replica or {}'),
  { run: ['frostybreather', 'SetOffsetFn', 'self'], capture: true },
  { run: ['drownable', 'SetCustomTuningsFn', 'self'], capture: true },
  { run: ['drownable', 'SetOnTakeDrowningDamageFn', 'self', { WERENESS: 100 }] },
  { advance: 1 },
  lua('targets.self = inst'),
  ...['GetWereness', 'GetWerenessDrainRate', 'IsWerebeaver', 'IsWeremoose', 'IsWeregoose'].map(instanceCall => ({
    instanceCall,
    capture: true,
  })),
  captured('beard.canshavetest', 'self'),
  captured('beard.canshavetest', 'foe'),
  ...(form === 'human'
    ? []
    : [
        captured('sanity.custom_rate_fn'),
        captured('inspectable.getstatus'),
        lua('inst:AddTag("playerghost")'),
        captured('inspectable.getstatus'),
        lua('inst:RemoveTag("playerghost")'),
      ]),
  ...(form === 'beaver' ? ['tree', 'foe'].map(target => captured('combat.bonusdamagefn', target, 27.2)) : []),
];
/** The local player's controller and picker, which SetWereActions overrides; SortActionList answers the names. */
const pickers = lua(`local quiet = { __index = function() return function() end end }
  local function id(action) for name, value in pairs(ACTIONS) do if value == action then return name end end end
  inst.components.playercontroller = setmetatable({
    actionbuttonoverride = false, isclientcontrollerattached = false,
    IsEnabled = function() return true end, IsDoingOrWorking = function() return false end,
    IsControlPressed = function() return targets.force == true end,
    button = function(player, target)
      local button = player.components.playercontroller.actionbuttonoverride
      local action = button and button(player, target)
      return action and { id(action.action), action.target.replayId } or nil
    end }, quiet)
  inst.components.playeractionpicker = {
    SortActionList = function(_, actions) local ids = {} for i, v in ipairs(actions) do ids[i] = id(v) end return ids end,
    left = function(player, target)
      local pick = player.components.playeractionpicker.leftclickoverride return pick and pick(player, target) end,
    right = function(player, target, pos)
      local pick = player.components.playeractionpicker.rightclickoverride return pick and pick(player, target, pos) end,
    point = function(player, right)
      local pick, ids = player.components.playeractionpicker.pointspecialactionsfn, {}
      for i, v in ipairs(pick and pick(player, nil, nil, right) or {}) do ids[i] = id(v) end return ids end }
  inst.replica = inst.replica or {}
  inst.replica.combat = { CanTarget = function(_, target) return target:HasTag("_combat") end }
  CanEntitySeeTarget = function() return true end`);
const pickerTargets = [
  { id: 'foe', tags: ['_combat'], position: [2, 0, 0] },
  { id: 'friend', tags: ['_combat', 'player'], position: [2.1, 0, 0] },
  { id: 'tree', tags: ['CHOP_workable'], position: [2.2, 0, 0] },
  { id: 'rock', tags: ['MINE_workable'], position: [2.3, 0, 0] },
  { id: 'stump', tags: ['DIG_workable'], position: [2.4, 0, 0] },
  { id: 'wall', tags: ['HAMMER_workable'], position: [2.5, 0, 0] },
  { id: 'sign', tags: ['DIG_workable', 'sign'], position: [2.6, 0, 0] },
  { id: 'moonglass', tags: ['LunarBuildup', 'MINE_workable'], position: [2.7, 0, 0] },
  { id: 'plank', tags: ['walkingplank', 'interactable', 'plank_extended'], position: [2.8, 0, 0] },
];
const pickerSteps = [
  captured('playercontroller.button'),
  ...pickerTargets.flatMap(({ id }) => [
    captured('playeractionpicker.left', id),
    captured('playeractionpicker.right', id),
    captured('playercontroller.button', id),
  ]),
  captured('playeractionpicker.point', true),
  lua('targets.force = true'),
  captured('playeractionpicker.left', 'friend'),
];
const skill = { bufferedAction: { name: 'USE_WEREFORM_SKILL', pos: [1, 0, 0] } };
const perForm = (name, seed, steps, options) =>
  names.map(form => replay(`replay-${name}-${form}`, seed, steps(form), options?.(form)));

const profile = {
  file: 'prefabs/woodie.lua',
  scenes: playerScenes('woodie', { archives: ['player_idles_woodie.zip'] }),
  requires: ['class', 'util', 'vecutil', 'vec3util', 'worldtiledefs', 'netvars', 'popupmanager'],
  stubs: {
    ...playerStubs,
    'woodie/engine': [
      // actions.lua gives each action its id; tackler:AddWorkAction and the pickers read it.
      'for name, action in pairs(ACTIONS) do action.id = name end',
      'NotifyPlayerProgress = function() end',
      'SerializeUserSession = function() end',
    ].join('\n'),
  },
  prefabFiles: ['prefabs/player_classified.lua', 'prefabs/wereitems.lua', 'prefabs/weremoose_smash_fx.lua'],
  scenarios: [
    { ...woodie('client', 42), master: false },
    woodie('master', 42, { declarations: true }),
    woodie('master-dedicated', 42, { dedicated: true, skins: true }),
    // ---- in human form: his idle with Lucy in hand, and his own chop
    replay('replay-idle-lucy', 50, [{ advance: 125 }, { animationDone: 'animqueueover' }, { advance: 1 }], {
      start: [
        lua(
          'answer(inst.components.inventory, { GetEquippedItem = function() return { prefab = "lucy", HasTag = function() return false end } end })',
        ),
      ],
    }),
    replay('replay-chop', 51, [work('CHOP', 'tree'), { advance: 6 }, ...finish(), { advance: 22 }, ...finish()], {
      entities: workTargets,
    }),
    // Chopping with a possessable axe makes it Lucy, unless he has her already.
    replay('replay-lucy', 52, possess, {
      spawnComponents: { lucy: ['possessedaxe', 'equippable'] },
      componentFields: { possessedaxe: { transform_fx: 'lucy_transform_fx' } },
    }),
    replay('replay-lucy-held', 52, possess, { queries: { inventory: { FindItem: 'tagged:lucy' } } }),
    // ---- a totem turns him, and running out of wereness turns him back
    ...perForm('turn', 60, form => [...turn[form], { advance: 2 }, ...revert[form], { advance: 2 }]),
    // Left alone, each form drains slowly for its two levels, then in 15 s, and he turns back.
    ...[
      ['beaver', 680],
      ['moose', 900],
      ['goose', 620],
    ].map(([form, ticks]) => replay(`replay-drain-${form}`, 61, [...turn[form], { advance: ticks }])),
    // A fight or a missed blow starts the slower drain again.
    ...['beaver', 'moose'].map(form =>
      replay(
        `replay-fight-${form}`,
        61,
        [
          { advance: 200 },
          { event: 'onattackother', data: { target: 'foe' }, dataTargets: ['target'] },
          { advance: 200 },
          { event: 'onmissother', data: { target: 'foe' }, dataTargets: ['target'] },
          { advance: 2 },
        ],
        { start: loadForm(form), ...fight },
      ),
    ),
    // Monster meat: the second piece turns him into a random form, and half a day forgets a piece.
    replay('replay-monstermeat', 62, [eatMonsterMeat(), { advance: 2 }, eatMonsterMeat(), { advance: 3 }], monsterMeat),
    replay(
      'replay-monstermeat-forgotten',
      62,
      [eatMonsterMeat(), { advance: 7202 }, eatMonsterMeat(), { advance: 3 }],
      monsterMeat,
    ),
    // A form ignores more food.
    replay('replay-eat-turned', 62, [...turn.beaver, eat('wereitem_goose'), { advance: 3 }]),
    // The full moon turns him into a random form, one seed each; the new day lets the wereness run out.
    ...[
      ['a', 1],
      ['b', 4],
      ['c', 7],
    ].map(([id, seed]) => replay(`replay-fullmoon-${id}`, seed, [fullMoon(true), { advance: 3 }])),
    replay('replay-fullmoon-turned', 63, [
      ...turn.beaver,
      fullMoon(true),
      { advance: 2 },
      fullMoon(false),
      { advance: 2 },
    ]),
    // Held back by a nomorph state until after the full moon, it is dropped.
    replay('replay-fullmoon-missed', 63, [
      lua('inst.sg:AddStateTag("nomorph") inst._wasnomorph = true'),
      fullMoon(true),
      { advance: 2 },
      fullMoon(false),
      { advance: 2 },
    ]),
    replay('replay-turn-held', 64, [
      { goToState: 'repelled' },
      { advance: 1 },
      eat('wereitem_beaver'),
      { advance: 30 },
    ]),
    // Riding, he falls off first.
    replay('replay-turn-mounted', 65, [eat('wereitem_goose'), { advance: 23 }, ...finish(), { advance: 2 }], {
      queries: { rider: { IsRiding: true, GetMount: 'tagged:beefalo' } },
    }),
    // ---- interrupted: each part of a transformation left early
    ...[
      ['beaver', 5],
      ['moose', 5],
      ['moose', 15],
      ['moose', 30],
      ['goose', 5],
    ].map(([form, at]) =>
      replay(`replay-turn-${form}-interrupted-${at}`, 66, [
        eat(`wereitem_${form}`),
        { advance: 1 + at },
        { goToState: 'hit' },
        { advance: 8 },
      ]),
    ),
    ...[
      ['beaver', 5],
      ['moose', 5],
      ['moose', 15],
      ['goose', 5],
    ].map(([form, at]) =>
      replay(
        `replay-revert-${form}-interrupted-${at}`,
        66,
        [setWereness(0), { advance: 1 + at }, { goToState: 'hit' }, { advance: 8 }],
        { start: loadForm(form) },
      ),
    ),
    // ---- what each form does in the states every player has
    ...perForm(
      'idle',
      67,
      () => [{ advance: 2 }, lua('inst:AddTag("groggy")'), { goToState: 'idle' }, { advance: 2 }],
      form => ({ start: loadForm(form) }),
    ),
    ...perForm(
      'run',
      68,
      form => [
        { locomotor: ['RunInDirection', 0] },
        { advance: 1 },
        ...play(forms[form].bank, 'run_pre'),
        { advance: 45 },
        { locomotor: ['Stop'] },
        { advance: 1 },
        ...play(forms[form].bank, 'run_pst'),
      ],
      form => ({ start: loadForm(form) }),
    ),
    replay(
      'replay-run-goose-water',
      68,
      [
        { locomotor: ['RunInDirection', 0] },
        { advance: 1 },
        ...play('weregoose', 'run_pre'),
        { advance: 20 },
        { locomotor: ['Stop'] },
        { advance: 30 },
      ],
      { start: loadForm('goose'), queries: { drownable: { IsOverWater: true } } },
    ),
    ...perForm(
      'groggy-walk',
      69,
      form => [
        lua('inst:AddTag("groggy")'),
        { locomotor: ['RunInDirection', 0] },
        { advance: 1 },
        ...play(forms[form].bank, 'idle_walk_pre'),
        { advance: 45 },
        { locomotor: ['Stop'] },
        { advance: 2 },
      ],
      form => ({ start: loadForm(form) }),
    ),
    ...perForm(
      'hit',
      70,
      () => [attacked, { advance: 12 }],
      form => ({ start: loadForm(form) }),
    ),
    ...perForm(
      'knockback',
      71,
      () => [{ event: 'knockback' }, { advance: 12 }],
      form => ({ start: loadForm(form) }),
    ),
    ...perForm(
      'electrocute',
      72,
      () => [{ goToState: 'electrocute' }, { advance: 45 }],
      form => ({
        start: loadForm(form),
      }),
    ),
    ...perForm(
      'yawn',
      73,
      () => [{ goToState: 'yawn' }, { advance: 20 }],
      form => ({ start: loadForm(form) }),
    ),
    ...perForm(
      'death',
      74,
      () => [lua('inst.components.health:Kill()'), { advance: 45 }],
      form => ({
        start: loadForm(form),
      }),
    ),
    ...perForm(
      'emote',
      75,
      form => [{ event: 'emote', data: dance(form) }, { advance: 12 }],
      form => ({
        start: loadForm(form),
      }),
    ),
    // The goose cannot attack: its pickers offer none, and its bank has no punch.
    ...['beaver', 'moose'].map(form =>
      replay(`replay-attack-${form}`, 76, [...attack(20), ...attack(20), ...attack(20)], {
        start: loadForm(form),
        ...fight,
      }),
    ),
    // ---- the beaver at work: each action, the drain it slows, and a sign, which he digs with the other button
    ...[
      ['CHOP', 'tree'],
      ['MINE', 'rock'],
      ['DIG', 'stump'],
      ['HAMMER', 'wall'],
    ].map(([action, target]) =>
      replay(`replay-gnaw-${action.toLowerCase()}`, 77, [work(action, target), { advance: 20 }, ...finish()], {
        start: loadForm('beaver'),
        entities: workTargets,
      }),
    ),
    replay('replay-gnaw-interrupted', 77, [work('CHOP', 'tree'), { advance: 4 }, attacked, { advance: 10 }], {
      start: loadForm('beaver'),
      entities: workTargets,
    }),
    replay(
      'replay-gnaw-invalid',
      77,
      [work('CHOP', 'tree'), { advance: 4 }, { removeTarget: 'tree' }, { advance: 10 }],
      {
        start: loadForm('beaver'),
        entities: workTargets,
      },
    ),
    // ---- the moose's charge: through its length, into a tree, a wall, over a creature, and at a cliff
    replay('replay-tackle', 78, [...tackle, ...play('weremoose', 'charge_pre'), { advance: 75 }], {
      start: loadForm('moose'),
    }),
    ...['tree', 'house', 'spider'].map(target =>
      replay(`replay-tackle-${target}`, 78, [...tackle, { advance: 45 }], {
        entities: [tackleTargets[target]],
        ...tackled,
      }),
    ),
    replay('replay-tackle-edge', 78, [cliff, ...tackle, { advance: 30 }], { start: loadForm('moose') }),
    // ---- callbacks other components call
    ...['human', ...names].map(form =>
      replay(`replay-callbacks-${form}`, 79, callbackSteps(form), {
        start: form === 'human' ? [] : loadForm(form),
        entities: callbackEntities,
      }),
    ),
    ...['human', ...names].map(form =>
      replay(`replay-pickers-${form}`, 80, pickerSteps, {
        start: [pickers, ...(form === 'human' ? [] : loadForm(form))],
        entities: pickerTargets,
      }),
    ),
    // ---- saves and ghosts
    ...['human', ...names].map(form =>
      replay(`replay-save-${form}`, 81, save, { start: form === 'human' ? [] : loadForm(form) }),
    ),
    replay('replay-load-empty', 82, [{ advance: 30 }], {
      start: [lua('inst:_OnPreLoad({ isbeaver = true }) inst:_OnLoad()'), { advance: 1 }],
    }),
    ...perForm(
      'ghost',
      83,
      () => [
        lua('inst:AddTag("playerghost") inst.sg:AddStateTag("ghostbuild") inst:PushEvent("ms_becameghost")'),
        { advance: 2 },
        lua(`inst:RemoveTag("playerghost") inst.sg:RemoveStateTag("ghostbuild")
          inst:PushEvent("ms_respawnedfromghost")`),
        { advance: 2 },
      ],
      form => ({ start: loadForm(form) }),
    ),
    // ---- the skill tree's moves, entered as USE_WEREFORM_SKILL does, and the third punch's slam
    replay(
      'replay-skill-tailslap',
      84,
      [skill, { advance: 1 }, ...play('werebeaver', 'tail_slap_pre'), { advance: 25 }],
      {
        start: loadForm('beaver'),
      },
    ),
    replay(
      'replay-skill-flight',
      84,
      [
        skill,
        { advance: 1 },
        ...play('weregoose', 'takeoff_pre'),
        { advance: 100 },
        ...play('weregoose', 'land'),
        { advance: 16 },
      ],
      { start: loadForm('goose') },
    ),
    replay('replay-skill-slam', 84, [...attack(20), ...attack(20), ...attack(24)], {
      start: [...loadForm('moose'), lua('inst:AddTag("weremoosecombo")')],
      ...fight,
    }),
  ],
  typeImports: [[instance, '../player_common']],
  // `<bank>/<clip>`: the forms' banks reuse clip names with other lengths.
  replayAnimationSeconds: () =>
    Object.fromEntries(
      Object.entries(banks).flatMap(([bank, clips]) =>
        [...clips].flatMap(([clip, { entries }]) => {
          const seconds = entries[0].frames / entries[0].frameRate;
          return [[`${bank}/${clip}`, seconds], ...(bank === 'wilson' ? [[clip, seconds]] : [])];
        }),
      ),
    ),
};

/** The SGwilson plays only he reaches: the forms' states and branches, and his chop. */
const ownStates = /^(transform_|tackle|beaver_|weregoose_|gnaw|woodie_)/;

/** The bank an instance shows at each of its recorded plays; a rider's replay starts on wilsonbeefalo until he dismounts. */
function replayedPlays(snapshot) {
  return snapshot.recordings
    .filter(({ replay }) => replay)
    .flatMap(({ scenario, entity, replay }) => {
      let bank = scenario.queries?.rider?.IsRiding === true ? 'wilsonbeefalo' : 'wilson';
      return replay.operations
        .filter(op => op.entity === entity && (op.target === 'AnimState' || op.name === 'ActualDismount'))
        .flatMap(op => {
          if (op.name === 'SetBank') {
            [bank] = op.args;
          }
          if (op.name === 'ActualDismount') {
            bank = 'wilson';
          }
          return op.name === 'PlayAnimation' || op.name === 'PushAnimation'
            ? [{ bank, clip: op.args[0], file: op.source.file, line: op.source.line, within: scenario.name }]
            : [];
        });
    });
}

/** A form's own archives in full; of the shared player archives, the clips his replays reach. */
function animations(snapshot) {
  const plays = replayedPlays(snapshot);
  return Object.fromEntries(
    Object.entries(woodieArchives).map(([bank, archives]) => {
      const reached = plays.filter(play => play.bank === bank);
      const played = new Set(reached.map(({ clip }) => clip));
      const catalog = clipCatalog({
        plays: reached,
        bankClips: banks[bank],
        facings: bank === 'wilsonbeefalo' ? 6 : (Object.values(forms).find(form => form.bank === bank)?.facings ?? 4),
      });
      return [
        bank,
        {
          archives: archives.map(name => `${name}.zip`),
          clips: Object.fromEntries(
            Object.entries(catalog.clips).filter(([name]) => woodieClips[bank].has(name) || played.has(name)),
          ),
          clipsNotInBank: catalog.clipsNotInBank,
        },
      ];
    }),
  );
}

/** What a loaded save's onbecame* leaves on him; the human values are the constructor's. */
function mode(operations) {
  const last = (target, name) =>
    operations.filter(op => (!target || op.target === target) && op.name === name).at(-1)?.args;
  const called = name => operations.filter(op => op.kind === 'functionCall' && op.name === name).at(-1)?.args;
  const sound = name => {
    const value = last('inst', name)?.[0];
    return typeof value === 'string' ? value : undefined;
  };
  return {
    skinMode: last('components.skinner', 'SetSkinMode')?.[0],
    shadow: last('DynamicShadow', 'SetSize'),
    debuffSymbol: last('components.debuffable', 'SetFollowSymbol'),
    minimapIcon: last('MiniMapEntity', 'SetIcon')[0],
    runSpeed: last('components.locomotor', 'runspeed')[0],
    damage: last('components.combat', 'SetDefaultDamage')[0],
    absorption: (called('SetAbsorptionAmount') ?? [, last('components.health', 'SetAbsorptionAmount')?.[0]])[1],
    insulation: last('components.temperature', 'inherentinsulation')[0],
    summerInsulation: last('components.temperature', 'inherentsummerinsulation')[0],
    waterproofness: last('components.moisture', 'SetInherentWaterproofness')[0],
    canBePinned: last('components.pinnable', 'canbepinned')[0],
    stormSpeedMultiplier: last('components.sandstormwatcher', 'SetSandstormSpeedMultiplier')[0],
    carefulWalkingSpeedMultiplier: last('components.carefulwalker', 'SetCarefulWalkingSpeedMultiplier')[0],
    hurtSound: sound('hurtsoundoverride'),
    deathSound: sound('deathsoundoverride'),
  };
}

function formConfig(snapshot, form) {
  const { replay } = snapshot.recordings.find(({ scenario }) => scenario.name === `replay-idle-${form}`);
  const loading = replay.operations.filter(op => op.tick <= 1);
  const calls = name => loading.filter(op => op.kind === 'functionCall' && op.name === name).map(op => op.args);
  return {
    ...forms[form],
    ...mode(loading),
    tags: firstArgs(loading.filter(op => op.target === 'inst' && op.name === 'AddTag')),
    // worker:SetAction(action, effectiveness); 1 when left out.
    workActions: Object.fromEntries(
      calls('SetAction').map(([, action, effectiveness]) => [
        action.id ?? action.name,
        typeof effectiveness === 'number' ? effectiveness : 1,
      ]),
    ),
    // Per second: the plain rate, then the one its work, fight or run sets.
    drainRates: [...new Set(calls('SetDrainRate').map(([, rate]) => rate))],
  };
}

function config(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const master = recording('master');
  const { skins } = recording('master-dedicated');
  const woodieFile = 'prefabs/woodie.lua';
  const inWoodie = operations => operations.filter(op => op.source.file === woodieFile);
  const tackler = name => args(master, 'components.tackler', name);
  return {
    prefab: snapshot.prefab,
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    bank: args(master, 'AnimState', 'SetBank')[0],
    build: args(master, 'AnimState', 'SetBuild')[0],
    overrideBuilds: firstArgs(inWoodie(ops(master, 'AnimState', 'AddOverrideBuild'))),
    overrideSymbols: inWoodie(ops(master, 'AnimState', 'OverrideSymbol')).map(op => op.args),
    tags: tags(master, woodieFile),
    startingInventory: ops(master, 'inst', 'starting_inventory', { kind: 'write' }).at(-1).args[0],
    health: ops(master, 'components.health', 'SetMaxHealth').at(-1).args[0],
    hunger: ops(master, 'components.hunger', 'SetMax').at(-1).args[0],
    sanity: ops(master, 'components.sanity', 'SetMax').at(-1).args[0],
    foodAffinity: args(master, 'components.foodaffinity', 'AddPrefabAffinity'),
    beardBits: ops(master, 'components.beard', 'bits', { kind: 'write' }).at(-1).args[0],
    tackler: {
      distance: tackler('SetDistance')[0],
      radius: tackler('SetRadius')[0],
      edgeDistance: tackler('SetEdgeDistance')[0],
      structureDamageMultiplier: tackler('SetStructureDamageMultiplier')[0],
      workActions: Object.fromEntries(
        ops(master, 'components.tackler', 'AddWorkAction').map(({ args: [action, amount] }) => [action.id, amount]),
      ),
    },
    tuning: master.tuning,
    human: mode(inWoodie(master.operations)),
    forms: Object.fromEntries(names.map(form => [form, formConfig(snapshot, form)])),
    // woodie.lua's own archives, after those of every player.
    assets: animAssets(master).filter(path => /were|wood|lucy|beaver/.test(path)),
    // The build of each skin mode, per base skin.
    skins: Object.fromEntries(skins.map(({ name, base }) => [name, base])),
    animations: animations(snapshot),
    // Plays whose clip his states or fields choose; the replays list the clips each one took.
    dynamicClips: snapshot.clipPlays
      .filter(
        play =>
          play.dynamic &&
          (ownStates.test(play.within) || (play.dynamic === 'anim' && play.within === 'funnyidle.onenter')),
      )
      .map(({ dynamic, file, line, within }) => ({ expression: dynamic, at: `${file}:${line} ${within}` })),
  };
}

const MODE = 'number';
const MAYBE = 'boolean | undefined';
const TARGET = 'unknown';
/** Local functions of woodie.lua by their parameters after inst, and what they return. */
const contracts = {
  void: {
    '': [
      'common_postinit',
      'master_postinit',
      'OnWereModeDirty',
      'OnGooseFlyingDirty',
      'PushMooseSmashShake_CLIENT',
      'OnWereMooseSmashShake',
      'PushMooseSmashShake_SERVER',
      'OnPlayerDeactivated',
      'OnPlayerActivated',
      'OnResetBeard',
      'OnBeaverWorkingOver',
      'OnBeaverWorking',
      'SetUpGroundPounder',
      'OnMooseFightingOver',
      'ResetMooseFightingLevel',
      'OnDodgeAttack',
      'DoRipple',
      'UpdateShadowDominanceState',
      'RecalculateWereformSpeed',
      'onbecamehuman',
      'onbecamebeaver',
      'onbecamemoose',
      'onbecamegoose',
      'onwerenesschange',
      'onnewstate',
      'onentityreplicated',
      'onload',
    ],
    mode: [
      'SetWereActions',
      'SetWereVision',
      'SetWereDrowning',
      'SetWereRunner',
      'SetWereWorker',
      'SetWereFighter',
      'SetWereSounds',
      'ChangeWereModeValue',
      'OnForceTransform',
    ],
    flag: ['EnableReticule', 'SetGhostMode', 'SetGooseFlying', 'OnIsFullmoon'],
    skinMode: ['CustomSetShadowForSkinMode', 'CustomSetDebuffSymbolForSkinMode', 'CustomSetSkinMode'],
    data: [
      'onworked',
      'OnBeaverFighting',
      'OnBeaverOnMissOther',
      'OnMooseFighting',
      'OnNewGooseState',
      'onbecameghost',
      'onpreload',
      'onsave',
      'OnInventoryStateChanged',
      'OnSkillSelectionChange',
    ],
  },
  boolean: { '': ['IsBeaverStarving', 'IsWerebeaver', 'IsWeremoose', 'IsWeregoose', 'CannotExamine', 'OnTackleStart'] },
  number: { '': ['GetBeaverness', 'GetWereness', 'GetWerenessDrainRate', 'GetGooseWaterproofness'] },
};
const parameterTypes = { '': [], mode: [MODE], flag: [MAYBE], skinMode: ['string'], data: ['unknown'] };

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      ...Object.fromEntries(
        Object.entries(contracts).flatMap(([returnType, groups]) =>
          Object.entries(groups).flatMap(([group, functions]) =>
            functions.map(name => [name, { parameters: [instance, ...parameterTypes[group]], returnType }]),
          ),
        ),
      ),
      IsWereMode: { parameters: [MODE], returnType: 'boolean' },
      WereSanityFn: { parameters: [], returnType: 'number' },
      SetWereMode: { parameters: [instance, MODE, MAYBE], returnType: 'void' },
      onrespawnedfromghost: { parameters: [instance, 'unknown', MAYBE], returnType: 'void' },
      beaverbonusdamagefn: { parameters: [instance, TARGET, 'number', 'unknown'], returnType: 'number' },
      CalculateWerenessDrainRate: { parameters: [instance, MODE, MAYBE], returnType: 'number' },
      CanShaveTest: { parameters: [instance, instance], returnType: '[boolean, string | undefined]' },
      OnTackleCollide: { parameters: [instance, TARGET], returnType: 'void' },
      OnTackleTrample: { parameters: [instance, TARGET], returnType: 'void' },
    },
  });
}

export default { prefab: 'woodie', profile, config, signatures };
