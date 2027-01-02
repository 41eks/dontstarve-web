import { clipCatalog } from './clip-scan.mjs';
import { animAssets, args, bankClips, clipSeconds, firstArgs, ops, prefabContract, tags } from './config-helpers.mjs';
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
 * prefabs/wanda.lua: MakePlayerCharacter("wanda", ...) from prefabs/player_common.lua, which sets SGwilson on the
 * MasterSim (a player has no brain). The replays run the original health, oldager, positionalwarp and staffsanity
 * components and the real pocket watches of prefabs/pocketwatch.lua, and drive the SGwilson states Wanda adds: ageing,
 * her idle and death, and the watches.
 */
const instance = 'PlayerInstance';
/** wanda.lua's own archives of each player bank. */
const wandaArchives = {
  wilson: [
    'wanda_basics',
    'wanda_attack',
    'wanda_casting',
    'wanda_casting2',
    'player_idles_wanda',
    'player_pocketwatch_portal',
  ],
  wilsonbeefalo: ['wanda_mount_basics', 'wanda_mount_casting2'],
};
/** The archives of player_common.lua mirrored for the clips SGwilson plays with them. */
const sharedArchives = {
  wilson: ['player_actions_useitem', 'player_actions_reversedeath'],
  wilsonbeefalo: ['player_mount', 'player_mount_actions_useitem'],
};
const clipsOf = (archives, bank) => new Map(archives.flatMap(name => [...bankClips(`anim/${name}.zip`, bank)]));
const wandaClips = Object.fromEntries(
  Object.entries(wandaArchives).map(([bank, archives]) => [bank, clipsOf(archives, bank)]),
);
/** TUNING values the constructor passes on or her own callbacks compare with. */
const tuning = [
  'WANDA_MIN_YEARS_OLD',
  'WANDA_MAX_YEARS_OLD',
  'WANDA_AGE_THRESHOLD_OLD',
  'WANDA_AGE_THRESHOLD_YOUNG',
  'OLDAGE_HEALTH_SCALE',
  'POCKETWATCH_HEAL_HEALING',
  'POCKETWATCH_HEAL_COOLDOWN',
  'POCKETWATCH_REVIVE_COOLDOWN',
  'POCKETWATCH_WARP_COOLDOWN',
  'POCKETWATCH_RECALL_COOLDOWN',
  'POCKETWATCH_SHADOW_DAMAGE',
  'POCKETWATCH_DEPLETED_DAMAGE',
];
const wilsonClips = playerClips([...wandaArchives.wilson, ...sharedArchives.wilson].map(name => `${name}.zip`));
const beefaloClips = clipsOf([...wandaArchives.wilsonbeefalo, ...sharedArchives.wilsonbeefalo], 'wilsonbeefalo');
const animationFrames = frameCounts(wilsonClips);

const wandaComponentMethods = {
  ...componentMethods,
  grue: [...componentMethods.grue, 'RemoveImmunity'],
  health: ['DoDelta', 'ForceUpdateHUD'],
  // Answers nil, a watch no one holds; `cast` gives the held one its owner.
  inventoryitem: ['GetGrandOwner'],
  inventory: [...(componentMethods.inventory ?? []), 'Show'],
  oldager: ['AddValidHealingCause', 'OnTakeDamage'],
  positionalwarp: ['SetMarker', 'SetWarpBackDist', 'EnableMarker', 'Reset', 'GetHistoryPosition'],
  skinner: ['SetSkinMode'],
  staffsanity: ['SetMultiplier'],
  workmultiplier: ['AddMultiplier', 'RemoveMultiplier'],
};
/** The pocket watches' warp marker is shown to its owner alone. */
const wandaEngineObjects = {
  ...engineObjects,
  AnimState: ['OverrideMultColour'],
  Network: [...engineObjects.Network, 'SetClassifiedTarget'],
};
const wanda = (name, seed, options = {}) =>
  master(name, seed, {
    componentMethods: wandaComponentMethods,
    engineObjects: wandaEngineObjects,
    tuning,
    ...options,
  });

/** A chunk of the replay: `inst` is the player, `targets` the replay entities by id and `answer` sets a query. */
const lua = code => ({ fixture: `local inst, targets, answer = ... ${code}` });
/** wanda.lua's own OnLoad, which player_common.lua keeps as _OnLoad and calls when the save is loaded. */
const load = [lua('inst:_OnLoad()'), { advance: 1 }];
/** Damage from outside, which wanda.lua redirects to oldager: .4 years for each health point, spread over time. */
const hurt = health => lua(`inst.components.health:DoDelta(-${health}, false, "hound")`);
const heal = health => lua(`inst.components.health:DoDelta(${health}, true, "pocketwatch_heal")`);
/** Sets the health directly, as a save would. */
const setHealth = health => lua(`inst.components.health:SetCurrentHealth(${health})`);
/** A change of several years at once, which healthdelta reports as oldager's own does. */
const jumpHealth = health =>
  lua(
    `inst.components.health:SetCurrentHealth(${health}) inst:PushEvent("healthdelta", { cause = "oldager_component" })`,
  );
const finish = (event = 'animover') => [{ animationDone: event }, { advance: 1 }];
/** Walks `step` units along x at a time, recording each stop as positionalwarp's periodic task does. */
const walk = (stops, step = 3) =>
  lua(
    `for i = 1, ${stops} do inst.Physics:Teleport(i * ${step}, 0, 0) inst.components.positionalwarp:CachePosition() end`,
  );

/**
 * A replay of Wanda at tick 90 on open ground, on foot and empty-handed as Wilson's are. Its construction runs the task
 * that spawns her warp markers.
 */
const replay = (name, seed, steps, { queries, start = load, entities = [], random = 0.5, ...options } = {}) =>
  wanda(name, seed, {
    sourceComponents: [
      'health',
      'oldager',
      'positionalwarp',
      'staffsanity',
      'pocketwatch',
      'rechargeable',
      'recallmark',
      // Its ontalk event is what makes SGwilson handle the ageing event wanda.lua buffers with sg:PushEvent.
      'talker',
    ],
    componentUpdates: true,
    // OnPlayerJoined, positionalwarp's own and wanda.lua's are the constructor's tasks at delay 0.
    steps: [{ taskAt: [0, 3] }],
    queries: {
      ...onFootQueries,
      ...queries,
      inventory: { ...onFootQueries.inventory, HasItemWithTag: false, ...queries?.inventory },
    },
    componentFields: { inventory: { equipslots: {} } },
    animationFrames,
    spawnStubs: [
      'oldager_become',
      'wanda_attack',
      'pocketwatch_cast_fx',
      'pocketwatch_heal_fx',
      'pocketwatch_warpback',
      'pocketwatch_portal_e',
      'staff_castinglight',
    ],
    spawnStubMethods: ['SetUp', 'SpawnExit'],
    ...options,
    replay: {
      world: true,
      looper: true,
      scheduler: true,
      trackTeleport: true,
      random,
      startTick: 90,
      actions: ['CAST_POCKETWATCH'],
      sources: ['prefabs/pocketwatch.lua', 'prefabs/pocketwatch_common.lua', 'prefabs/pocketwatch_portal.lua'],
      entities,
      steps: [...start, ...steps],
    },
  });

/** ACTIONS.CAST_POCKETWATCH of a held watch the replay spawns. */
const cast = (prefab, { setup = '' } = {}) =>
  lua(`local watch = SpawnPrefab("${prefab}")
    watch.prefab = "${prefab}"
    watch.replica.inventoryitem = { IsHeldBy = function(_, doer) return doer == inst end, SetChargeTime = function() end }
    watch.OnUsedAsItem = function() end
    answer(watch.components.inventoryitem, { GetGrandOwner = function() return inst end })
    targets.watch = watch
    ${setup}
    local action = ACTIONS.CAST_POCKETWATCH
    action.id = "CAST_POCKETWATCH"
    inst.components.locomotor:PushAction(BufferedAction(inst, nil, action, watch))`);

/** The three clips of a warp: pre performs the action, warp leaves and pst arrives. */
const warp = (prefab, options) => [
  cast(prefab, options),
  { advance: 5 },
  ...finish(),
  { advance: 11 },
  ...finish(),
  { advance: 12 },
  ...finish(),
];
const markAt = (x, shard) => `watch.components.recallmark:MarkPosition(${x}, 0, 0, "${shard}")`;
const showMarker = lua('inst:PushEvent("show_warp_marker")');

const callbackEntities = [
  { id: 'foe', position: [2, 0, 0], physicsRadius: 0.5 },
  { id: 'spear', position: [0, 0, 0] },
  { id: 'nightsword', tags: ['shadow_item'], position: [0, 0, 0] },
  { id: 'emptyclock', tags: ['pocketwatch'], position: [0, 0, 0] },
  { id: 'alarmingclock', tags: ['shadow_item', 'pocketwatch'], position: [0, 0, 0] },
];
const callbackSteps = [
  // An equippable worth 2 dapperness, ordinary and shadow.
  lua(`local function equippable(shadow)
      return { replayId = shadow and "shadow-hat" or "hat", GetDapperness = function() return 2 end,
        inst = { HasTag = function(_, tag) return shadow and tag == "shadow_item" end } }
    end
    targets.hat, targets.shadowhat = equippable(false), equippable(true)`),
  ...['hat', 'shadowhat'].map(item => ({
    callback: 'sanity.get_equippable_dappernessfn',
    args: [item],
    capture: true,
  })),
  ...['spear', 'nightsword'].map(weapon => ({
    callback: 'combat.customdamagemultfn',
    args: ['foe', weapon],
    capture: true,
  })),
  { callback: 'combat.customdamagemultfn', args: ['foe', 'spear', 1, 'foe'], capture: true },
  ...['spear', 'nightsword', 'alarmingclock'].map(weapon => ({
    callback: 'combat.onhitotherfn',
    args: ['foe', 34, 'normal', weapon],
  })),
];
/** pocketwatch_weapon in hand, with fuel (it has the shadow_item tag) or without. */
const equipClock = state =>
  lua(`answer(inst.components.inventory, { GetEquippedItem = function()
      return targets.${state === 'fuelled' ? 'alarmingclock' : 'emptyclock'}
    end })`);
const attack = { goToState: 'attack' };
/** Her watches cannot be stolen and stay on death, except the revive watch; losing one undoes it. */
const itemSteps = [
  lua('targets.heal = SpawnPrefab("pocketwatch_heal") targets.heal.prefab = "pocketwatch_heal"'),
  lua('targets.revive = SpawnPrefab("pocketwatch_revive") targets.revive.prefab = "pocketwatch_revive"'),
  lua('inst:PushEvent("itemget", { item = targets.heal, slot = 1 })'),
  lua('inst:PushEvent("itemget", { item = targets.revive, slot = 2 })'),
  { advance: 1 },
  lua('inst:PushEvent("itemlose", { prev_item = targets.heal, slot = 1 })'),
  { advance: 1 },
];

const profile = {
  file: 'prefabs/wanda.lua',
  scenes: playerScenes('wanda', {
    archives: ['player_idles_wanda.zip', 'wanda_basics.zip'],
    prefabFiles: ['prefabs/pocketwatch.lua'],
    animations: { pocketwatch_warp_marker: ['pocketwatch_warp_marker.zip'] },
  }),
  requires: ['class', 'util', 'vecutil', 'vec3util', 'worldtiledefs', 'netvars', 'popupmanager'],
  stubs: {
    ...playerStubs,
    // The local client's HUD badge (packages/ui's WandaAgeBadge); the constructor only stores the class.
    'widgets/wandaagebadge': 'return { widget = "WandaAgeBadge" }',
    // talker.lua requires the client's speech bubble; there is no HUD here.
    'widgets/followtext': 'return {}',
    'wanda/engine': [
      'GetSpecialCharacterPostProcess = function(_, message) return message end',
      // Localization is outside the recording: the requested string is kept by name.
      'GetString = function(_, name) return "STRINGS." .. name end',
      // componentutil.lua: a player leaves no creature corpse. mainfunctions.lua: console achievements only.
      'CanEntityBecomeCorpse = function() return false end',
      'NotifyPlayerProgress = function() end',
      // mainfunctions.lua: rewindtime_rebirth saves the player's session.
      'SerializeUserSession = function() end',
      // The replay ground permits teleports, and the only shard is this one.
      'IsTeleportingPermittedFromPointToPoint = function() return true end',
      'Shard_IsWorldAvailable = function(id) return id == "0" end',
    ].join('\n'),
  },
  prefabFiles: ['prefabs/player_classified.lua', 'prefabs/pocketwatch.lua', 'prefabs/pocketwatch_portal.lua'],
  scenarios: [
    { ...wanda('client', 42), master: false },
    wanda('master', 42, { declarations: true }),
    wanda('master-dedicated', 42, { dedicated: true, skins: true }),
    // Loaded at each age: wanda.lua's OnLoad with everything becomeyoung / becomenormal / becomeold sets recorded.
    ...Object.entries({ young: 0.8, normal: 0.7, old: 0.2 }).map(([age, percent]) =>
      wanda(`master-age-${age}`, 42, {
        sourceComponents: ['talker'],
        componentUpdates: true,
        queries: {
          health: { GetPercent: percent, IsDead: false },
          inventory: { ...onFootQueries.inventory, HasItemWithTag: false },
        },
        steps: [{ call: ['_OnLoad'] }],
      }),
    ),
    // ---- her idle, being hit and death
    replay('replay-idle', 50, [{ advance: 125 }, ...finish('animqueueover')]),
    replay('replay-hit', 51, [{ event: 'attacked', data: {} }, { advance: 10 }]),
    replay('replay-death', 52, [hurt(200), { advance: 210 }]),
    // ---- ageing: damage makes her older, the heal watch's cause younger, through oldager and healthdelta
    replay('replay-age-older', 53, [hurt(70), { advance: 110 }, ...finish()]),
    // Loaded old, healed to normal and to young, then hurt back to normal. Each change waits for the last one's state.
    replay(
      'replay-age-younger',
      54,
      [
        heal(20),
        { advance: 45 },
        ...finish(),
        heal(85),
        { advance: 150 },
        ...finish(),
        hurt(45),
        { advance: 85 },
        ...finish(),
      ],
      { start: [setHealth(10), ...load] },
    ),
    // A second change while the first one's skin is still queued, held back by the state's nomorph tag.
    replay('replay-age-queued', 55, [
      jumpHealth(12),
      { advance: 3 },
      jumpHealth(50),
      { advance: 3 },
      ...finish(),
      { advance: 20 },
    ]),
    // Out of sight the changes are silent, and may skip normal.
    replay(
      'replay-age-silent',
      56,
      [jumpHealth(50), { advance: 1 }, jumpHealth(5), { advance: 1 }, jumpHealth(50), { advance: 1 }],
      {
        hidden: true,
      },
    ),
    // Not idle: SGwilson ignores the ageing event, and only the skin, effect, sound and line change.
    replay('replay-age-running', 57, [
      { locomotor: ['RunInDirection', 0] },
      { advance: 2 },
      jumpHealth(10),
      { advance: 20 },
    ]),
    replay(
      'replay-age-mounted',
      58,
      [jumpHealth(10), { advance: 2 }, ...finish(), jumpHealth(30), { advance: 2 }, ...finish()],
      {
        queries: { rider: { IsRiding: true, GetMount: 'tagged:beefalo' } },
      },
    ),
    // ---- ghosts: what wanda.lua does on ms_becameghost and ms_respawnedfromghost
    replay(
      'replay-ghost',
      59,
      [
        lua('inst:AddTag("playerghost") inst.sg:AddStateTag("ghostbuild") inst:PushEvent("ms_becameghost")'),
        { advance: 1 },
        jumpHealth(5),
        { advance: 1 },
        lua('inst:RemoveTag("playerghost") inst:PushEvent("ms_respawnedfromghost")'),
        { advance: 1 },
        lua('inst.sg:RemoveStateTag("ghostbuild")'),
        jumpHealth(50),
        { advance: 1 },
      ],
      { queries: { inventory: { HasItemWithTag: true } } },
    ),
    replay('replay-load-ghost', 60, [], { start: [lua('inst:AddTag("playerghost")'), ...load] }),
    replay('replay-load-corpse', 61, [], { start: [lua('inst:AddTag("corpse")'), ...load] }),
    replay('replay-new-spawn', 62, [], { start: [lua('inst:_OnNewSpawn()'), { advance: 1 }] }),
    // ---- the watches
    replay('replay-cast-heal', 63, [cast('pocketwatch_heal'), { advance: 50 }, ...finish('animqueueover')], {
      currentBuild: 'pocketwatch_marble',
    }),
    replay('replay-cast-heal-mounted', 63, [cast('pocketwatch_heal'), { advance: 50 }, ...finish('animqueueover')], {
      currentBuild: 'pocketwatch_marble',
      queries: { rider: { IsRiding: true, GetMount: 'tagged:beefalo' } },
    }),
    replay(
      'replay-cast-heal-cooling',
      63,
      [
        cast('pocketwatch_heal', {
          setup: 'watch.components.rechargeable:Discharge(TUNING.POCKETWATCH_HEAL_COOLDOWN)',
        }),
        { advance: 45 },
        ...finish('animqueueover'),
      ],
      { currentBuild: 'pocketwatch_marble' },
    ),
    replay(
      'replay-cast-heal-interrupted',
      63,
      [cast('pocketwatch_heal'), { advance: 18 }, { event: 'attacked', data: {} }, { advance: 12 }],
      { currentBuild: 'pocketwatch_marble' },
    ),
    replay('replay-warp', 64, [showMarker, walk(6), ...warp('pocketwatch_warp')], { currentBuild: 'pocketwatch_warp' }),
    // Young, eight points back, more than 30 units: the screen fades and the camera snaps.
    replay(
      'replay-warp-far',
      64,
      [jumpHealth(50), { advance: 1 }, ...finish(), walk(10, 6), ...warp('pocketwatch_warp')],
      {
        currentBuild: 'pocketwatch_warp',
      },
    ),
    replay('replay-warp-nowhere', 64, [cast('pocketwatch_warp'), { advance: 5 }, ...finish()], {
      currentBuild: 'pocketwatch_warp',
    }),
    replay(
      'replay-warp-interrupted',
      64,
      [walk(6), cast('pocketwatch_warp'), { advance: 3 }, { event: 'attacked', data: {} }, { advance: 8 }],
      {
        currentBuild: 'pocketwatch_warp',
      },
    ),
    replay(
      'replay-recall-mark',
      65,
      [cast('pocketwatch_recall'), { advance: 35 }, ...finish('animqueueover'), { advance: 15 }],
      {
        currentBuild: 'pocketwatch_recall',
      },
    ),
    replay('replay-recall', 65, [...warp('pocketwatch_recall', { setup: markAt(20, '0') }), { advance: 18 }], {
      currentBuild: 'pocketwatch_recall',
    }),
    replay('replay-recall-shard', 65, [...warp('pocketwatch_recall', { setup: markAt(20, '1') })], {
      currentBuild: 'pocketwatch_recall',
    }),
    replay(
      'replay-portal',
      66,
      [cast('pocketwatch_portal', { setup: markAt(20, '0') }), { advance: 45 }, ...finish('animqueueover')],
      {
        currentBuild: 'pocketwatch_portal',
        walkableOffset: [3, 0, 0],
      },
    ),
    replay(
      'replay-portal-unavailable',
      66,
      [cast('pocketwatch_portal', { setup: markAt(20, '1') }), { advance: 38 }, ...finish('animqueueover')],
      {
        currentBuild: 'pocketwatch_portal',
        walkableOffset: [3, 0, 0],
      },
    ),
    replay('replay-portal-land', 67, [
      { goToState: 'pocketwatch_portal_land' },
      { advance: 32 },
      ...finish('animqueueover'),
    ]),
    // Her alarming clock, whose attack states SGwilson plays with their own clips: fuelled, then chained into an unfuelled one.
    replay(
      'replay-attack',
      71,
      [
        equipClock('fuelled'),
        attack,
        { advance: 16 },

        equipClock('empty'),
        attack,
        { advance: 24 },
        ...finish('animqueueover'),
      ],
      {
        entities: callbackEntities,
        queries: { combat: { ...onFootQueries.combat, InCooldown: false } },
        // combat.lua:28: player_common.lua's SetAttackPeriod(TUNING.WILSON_ATTACK_PERIOD).
        componentFields: { inventory: { equipslots: {} }, combat: { min_attack_period: 0.4 } },
      },
    ),
    // Two more states of her animations: the revive watch's rebirth and a portal whose other end is over a hole.
    replay('replay-rebirth', 72, [{ goToState: 'rewindtime_rebirth' }, { advance: 80 }, ...finish()]),
    replay('replay-portal-fallout', 73, [
      { goToState: 'pocketwatch_portal_fallout' },
      { advance: 66 },
      ...finish('animqueueover'),
    ]),
    // ---- callbacks other components call: dapperness, damage, the shadow weapon effects and her watches' tags
    ...[
      ['young', 50],
      ['normal', 40],
      ['old', 10],
    ].map(([age, health]) =>
      replay(`replay-callbacks-${age}`, 68, callbackSteps, {
        start: [setHealth(health), ...load],
        entities: callbackEntities,
      }),
    ),
    replay('replay-items', 69, itemSteps),
    replay('replay-warp-marker', 70, [
      walk(3),
      { event: 'show_warp_marker' },
      { advance: 1 },
      walk(5),
      { event: 'hide_warp_marker' },
      { advance: 1 },
    ]),
  ],
  typeImports: [[instance, '../player_common']],
  replayAnimationSeconds: () => ({
    ...clipSeconds(wilsonClips, 'wanda'),
    ...clipSeconds(bankClips('anim/pocketwatch.zip', 'pocketwatch'), 'pocketwatch'),
  }),
};

/** The SGwilson states only Wanda, her watches and their portal enter. */
const wandaStates = /^(become(younger|older)_wanda|rewindtime_rebirth|pocketwatch_\w+)\./;
const ridden = ({ scenario }) => scenario.queries?.rider?.IsRiding === true;

/** What the player plays: her states' static plays and every clip the replays played, on foot or riding. */
function playerPlays(snapshot, riding) {
  const replayed = snapshot.recordings
    .filter(recording => recording.replay && ridden(recording) === riding)
    .flatMap(recording =>
      recording.replay.operations
        .filter(
          op =>
            op.entity === recording.entity &&
            op.target === 'AnimState' &&
            (op.name === 'PlayAnimation' || op.name === 'PushAnimation'),
        )
        .map(op => ({ clip: op.args[0], file: op.source.file, line: op.source.line, within: recording.scenario.name })),
    );
  const own = snapshot.clipPlays.filter(
    play =>
      play.file === 'stategraphs/SGwilson.lua' && (wandaStates.test(play.within) || /^pocketwatch_/.test(play.clip)),
  );
  return riding ? replayed : [...own, ...replayed];
}

/** Her own archives' clips in full, with the clips of the shared player archives that her plays reach. */
function playerAnimations(snapshot, bank, { clips, facings, riding }) {
  const plays = playerPlays(snapshot, riding);
  const catalog = clipCatalog({ plays, bankClips: clips, facings });
  const played = new Set(plays.map(({ clip }) => clip));
  return {
    archives: [...wandaArchives[bank], ...sharedArchives[bank]].map(name => `${name}.zip`),
    clips: Object.fromEntries(
      Object.entries(catalog.clips).filter(([name]) => wandaClips[bank].has(name) || played.has(name)),
    ),
    clipsNotInBank: catalog.clipsNotInBank,
  };
}

/** The last value written to a field, after player_common.lua's own. */
const lastWritten = (recording, target, name) => ops(recording, target, name, { kind: 'write' }).at(-1)?.args[0];

/** What each age changes: the three loads' calls and the callbacks' answers at that age. */
function ages(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  return Object.fromEntries(
    ['young', 'normal', 'old'].map(age => {
      const loaded = recording(`master-age-${age}`);
      const callbacks = recording(`replay-callbacks-${age}`);
      const [, shadowDapperness, regularDamage, shadowDamage] = callbacks.replay.operations
        .filter(op => op.kind === 'return')
        .map(op => op.args[0]);
      const [hammer] = ops(loaded, 'components.workmultiplier', 'AddMultiplier');
      const talkSound = lastWritten(loaded, 'inst', 'talksoundoverride');
      return [
        age,
        {
          skinMode: args(loaded, 'components.skinner', 'SetSkinMode', { line: 64 })[0],
          warpBackDist: args(loaded, 'components.positionalwarp', 'SetWarpBackDist')[0],
          staffSanity: args(loaded, 'components.staffsanity', 'SetMultiplier')[0],
          noHeavyLifting: lastWritten(loaded, 'components.inventory', 'noheavylifting'),
          slowBuilder: ops(loaded, 'inst', 'AddTag').some(op => op.args[0] === 'slowbuilder'),
          hammerEffectiveness: hammer?.args[1] ?? 1,
          talkSound: typeof talkSound === 'string' ? talkSound : undefined,
          regularDamage,
          shadowDamage,
          // GetEquippableDapperness of a shadow item worth 2.
          shadowDapperness: shadowDapperness / 2,
          attackFx: firstArgs(
            callbacks.replay.operations.filter(op => op.name === 'SpawnPrefab' && /^wanda_attack/.test(op.args[0])),
          ),
        },
      ];
    }),
  );
}

function config(snapshot) {
  const master = snapshot.recordings.find(({ scenario }) => scenario.name === 'master');
  const { skins } = snapshot.recordings.find(({ scenario }) => scenario.name === 'master-dedicated');
  const wandaFile = 'prefabs/wanda.lua';
  const inWanda = operations => operations.filter(op => op.source.file === wandaFile);
  const last = (target, name) => ops(master, target, name).at(-1).args;
  return {
    prefab: snapshot.prefab,
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    bank: args(master, 'AnimState', 'SetBank')[0],
    build: args(master, 'AnimState', 'SetBuild')[0],
    overrideBuilds: firstArgs(inWanda(ops(master, 'AnimState', 'AddOverrideBuild'))),
    tags: tags(master, wandaFile),
    startingInventory: lastWritten(master, 'inst', 'starting_inventory'),
    idleAnimation: lastWritten(master, 'inst', 'customidleanim'),
    deathAnimation: lastWritten(master, 'inst', 'deathanimoverride'),
    health: {
      max: last('components.health', 'SetMaxHealth')[0],
      startPercent: last('components.health', 'SetPercent')[0],
    },
    hunger: last('components.hunger', 'SetMax')[0],
    sanity: last('components.sanity', 'SetMax')[0],
    foodAffinity: args(master, 'components.foodaffinity', 'AddPrefabAffinity'),
    healingCauses: firstArgs(ops(master, 'components.oldager', 'AddValidHealingCause')),
    tuning: master.tuning,
    ages: ages(snapshot),
    // wanda.lua's own archives, after those of every player.
    assets: animAssets(master).filter(path => /wanda|oldage/.test(path)),
    // The skin of each skin mode, per base skin.
    skins: Object.fromEntries(skins.map(({ name, base }) => [name, base])),
    animations: {
      wilson: playerAnimations(snapshot, 'wilson', { clips: wilsonClips, facings: 4, riding: false }),
      // rider.lua Mount: SetSixFaced.
      wilsonbeefalo: playerAnimations(snapshot, 'wilsonbeefalo', {
        clips: beefaloClips,
        facings: 6,
        riding: true,
      }),
    },
    // SGwilson picks these clips from the player's fields: death's deathanimoverride and funnyidle's customidleanim.
    dynamicClips: snapshot.clipPlays
      .filter(
        play =>
          play.dynamic?.includes('deathanimoverride') ||
          (play.dynamic === 'anim' && play.within === 'funnyidle.onenter'),
      )
      .map(({ dynamic, file, line, within }) => ({ expression: dynamic, at: `${file}:${line} ${within}` })),
  };
}

const FLAG = 'boolean | undefined';
const SKIN_MODE = "'young_skin' | 'normal_skin' | 'old_skin'";

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      common_postinit: { parameters: [instance], returnType: 'void' },
      master_postinit: { parameters: [instance], returnType: 'void' },
      PlayAgingFx: { parameters: [instance, 'string'], returnType: 'void' },
      UpdateSkinMode: { parameters: [instance, SKIN_MODE, FLAG], returnType: 'void' },
      becomeold: { parameters: [instance, FLAG], returnType: 'void' },
      becomenormal: { parameters: [instance, FLAG], returnType: 'void' },
      becomeyoung: { parameters: [instance, FLAG], returnType: 'void' },
      GetEquippableDapperness: { parameters: [instance, 'unknown'], returnType: 'number' },
      // health.redirect: true when oldager took the change over.
      redirect_to_oldager: {
        parameters: [instance, 'number', FLAG, 'string | undefined', FLAG, 'unknown', FLAG],
        returnType: 'boolean',
      },
      CustomCombatDamage: { parameters: [instance, 'unknown', 'unknown', 'unknown', 'unknown'], returnType: 'number' },
      DelayedWarpBackTalker: { parameters: [instance], returnType: 'void' },
      onload: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default { prefab: 'wanda', profile, config, signatures };
