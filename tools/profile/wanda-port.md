# Wanda Lua recording and port checklist

`prefabs/wanda.lua` returns `MakePlayerCharacter("wanda", prefabs, assets, common_postinit, master_postinit)`, so
`prefabs/player_common.lua` constructs her. It sets `SGwilson` (`SGwilsonghost` as a ghost) and **no brain**, so there are no
brain, behaviour or tree declarations. `player_common.lua` keeps her `OnLoad` and `OnNewSpawn` as `inst._OnLoad` and
`inst._OnNewSpawn`. [The profile](wanda-config.mjs) shares its set-up with Wilson's in [player-profile.mjs](player-profile.mjs).

The first stage recorded her; the second ported her from it. She is a selectable character.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-player-art.py --wanda --check
pnpm extract:lua --prefab wanda
pnpm extract:lua --prefab wanda --unexecuted
pnpm extract:lua --prefab wanda --declarations
pnpm extract:lua --prefab wanda --replay
pnpm extract:lua --prefab wanda --check
node --test tools/profile/wanda.test.mjs
# The whole prefab, one function, one state and one ActionHandler or callback by position.
pnpm extract:lua --scaffold prefabs/wanda.lua --state-drafts
pnpm extract:lua --prefab wanda --scaffold becomeold --state-drafts
pnpm extract:lua --prefab wanda --scaffold 'stategraphs/SGwilson.lua#State:becomeolder_wanda' --state-drafts
pnpm extract:lua --prefab wanda --scaffold 'stategraphs/SGwilson.lua#State:pocketwatch_cast' --state-drafts
# Her components and prefabs.
pnpm extract:lua --scaffold components/positionalwarp.lua --state-drafts
pnpm extract:lua --scaffold components/staffsanity.lua --state-drafts
pnpm extract:lua --scaffold components/pocketwatch.lua --state-drafts
pnpm extract:lua --scaffold components/recallmark.lua --state-drafts
pnpm extract:lua --scaffold prefabs/pocketwatch.lua --state-drafts
pnpm extract:lua --scaffold prefabs/pocketwatch_portal.lua --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | Tags, the three override builds and `CreateHealthBadge` |
| `master` | Components, stats, listeners, starting items and the `SGwilson` declarations |
| `master-dedicated` | A dedicated server has no badge. Also her 15 base skins, each with its build for the young, normal, old and ghost skin mode |
| `master-age-young`, `-normal`, `-old` | `OnLoad` at 80 %, 70 % and 20 % health: skin mode, warp distance, staff sanity, talk sound, heavy lifting, `slowbuilder` and hammer effectiveness |

`WANDA_CONFIG` in `packages/prefab/src/generated/wanda.schema.ts` holds these with her tuning, the damage, dapperness and
hit effects of each age (from the callback replays), her skins and her clips. Lengths such as `warpBackDist` count history
points, not DST units.

## Replays

The replays run the original `health`, `oldager`, `positionalwarp`, `staffsanity`, `pocketwatch`, `rechargeable`, `recallmark`
and `talker` components and the real watches of `prefabs/pocketwatch.lua` and `pocketwatch_portal.lua`. A replay starts at game
tick 90 with `OnLoad` at 42 of 60 health unless stated, on foot, on open ground, with `math.random()` at 0.5. Ticks are 1/30 s
from its start. `animover` and `animqueueover` are inputs, not timings: a replay may end a clip before its real length, which
the clip table gives. "Health 10" sets the health and pushes `healthdelta`, for a change of several years at once.
The last column has her age, skin mode, action commit, spoken line and teleport. Every operation, with its source line, is in
[the snapshot](snapshots/wanda.json).

| Replay | Input | States | Clips | Results |
| --- | --- | --- | --- | --- |
| idle | 125 ticks; `animqueueover` | funnyidle@120, idle@127 | Play idle_wanda@120, Play idle_loop loop@127 | normal@0 |
| hit | `attacked` with no attacker; 10 ticks | hit@2, idle@8 | Play hit@2, Push idle_loop loop@8 | normal@0 |
| death | `health:DoDelta(-200)`; 210 ticks | becomeolder_wanda@60, death@91 | Play wanda_old@60, Play death_wanda@91 | normal@0, old@59, “ANNOUNCE_WANDA_NORMALTOOLD”@60, old_skin@74 |
| age-older | `health:DoDelta(-70)`; 110 ticks; `animover` | becomeolder_wanda@103, idle@112, talk@112 | Play wanda_old@103, Play dial_loop loop@112 | normal@0, old@102, “ANNOUNCE_WANDA_NORMALTOOLD”@103 |
| age-younger | Loaded at 10 health. Heal 20, heal 85, damage 45, each followed by its state's `animover` | becomeyounger_wanda@33, idle@47, talk@47, idle@100, becomeyounger_wanda@136, idle@198, becomeolder_wanda@234, idle@284 | Play wanda_young@33, Play dial_loop loop@47, Play idle_loop loop@100, Play wanda_young@136, Play idle_loop loop@198, Play wanda_old@234, Play idle_loop loop@284 | old@0, normal@32, “ANNOUNCE_WANDA_OLDTONORMAL”@33, normal_skin@47, young@135, “ANNOUNCE_WANDA_NORMALTOYOUNG”@136, young_skin@150, normal@233, “ANNOUNCE_WANDA_YOUNGTONORMAL”@234, normal_skin@248 |
| age-queued | Health 12, then 50 three ticks later; `animover`; 20 ticks | becomeolder_wanda@2, idle@8, talk@8, idle@8, becomeyounger_wanda@8 | Play wanda_old@2, Play dial_loop loop@8, Play idle_loop loop@8, Play wanda_young@8 | normal@0, old@1, “ANNOUNCE_WANDA_NORMALTOOLD”@2, old_skin@8, normal@8, “ANNOUNCE_WANDA_OLDTONORMAL”@9, normal_skin@23 |
| age-silent | `hidden`; health 50, 5, 50, a tick each | — | — | normal@0, young_skin@1, young@1, old_skin@2, old@2, young_skin@3, young@3 |
| age-running | `RunInDirection(0)`; health 10 after 2 ticks; 20 ticks | run_start@2 | Play run_pre@2 | normal@0, old@3, “ANNOUNCE_WANDA_NORMALTOOLD”@4, old_skin@18 |
| age-mounted | Riding; health 10, then 30, each with its `animover` | becomeolder_wanda@2, idle@4, mounted_idle@4, becomeyounger_wanda@5, idle@7, mounted_idle@7 | Play wanda_old@2, Play idle_loop loop@4, Play wanda_young@5, Play idle_loop loop@7 | normal@0, old@1, “ANNOUNCE_WANDA_NORMALTOOLD”@2, old_skin@4, normal@4, “ANNOUNCE_WANDA_OLDTONORMAL”@5 |
| ghost | `ms_becameghost` with `playerghost` and the `ghostbuild` state tag; health 5; `ms_respawnedfromghost`; health 50. A warp watch is carried | becomeyounger_wanda@5 | Play wanda_young@5 | normal@0, old@1, old@3, normal@4, “ANNOUNCE_WANDA_OLDTONORMAL”@5 |
| load-ghost | `OnLoad` with `playerghost` | — | — | old@0 |
| load-corpse | `OnLoad` with `corpse` | — | — | old@0 |
| new-spawn | `OnNewSpawn` | — | — | normal@0 |
| cast-heal | Cast `pocketwatch_heal`; 50 ticks; `animqueueover` | pocketwatch_cast@1, idle@52, talk@52 | Play useitem_pre@1, Push pocketwatch_cast@1, Push useitem_pst@1, Play dial_loop loop@52 | normal@0, commit@27, young@40, “ANNOUNCE_WANDA_NORMALTOYOUNG”@41 |
| cast-heal-mounted | The same, riding | pocketwatch_cast@1, idle@52, mounted_idle@52 | Play useitem_pre@1, Push pocketwatch_cast@1, Push useitem_pst@1, Play idle_loop loop@52 | normal@0, commit@27, young@40, “ANNOUNCE_WANDA_NORMALTOYOUNG”@41 |
| cast-heal-cooling | The watch is discharged; 45 ticks; `animqueueover` | pocketwatch_cast@1, idle@47, talk@47 | Play useitem_pre@1, Push pocketwatch_cast@1, Push useitem_pst@1, Play dial_loop loop@47 | normal@0, commit@27, “ACTIONFAIL.CAST_POCKETWATCH”@28 |
| cast-heal-interrupted | `attacked` after 18 ticks | pocketwatch_cast@1, hit@20, idle@27 | Play useitem_pre@1, Push pocketwatch_cast@1, Push useitem_pst@1, Play hit@20, Push idle_loop loop@27 | normal@0 |
| warp | Marker shown; 6 stops 3 units apart; cast `pocketwatch_warp`; `animover` of each clip | pocketwatch_warpback_pre@1, pocketwatch_warpback@7, pocketwatch_warpback_pst@19, idle@32 | Play pocketwatch_warp_pre@1, Play pocketwatch_warp@7, Play pocketwatch_warp_pst@19, Play idle_loop loop@32 | normal@0, commit@7, Teleport 6@19 |
| warp-far | Young; 10 stops 6 units apart; the same cast | becomeyounger_wanda@2, idle@3, talk@3, pocketwatch_warpback_pre@3, pocketwatch_warpback@9, pocketwatch_warpback_pst@21, idle@34 | Play wanda_young@2, Play dial_loop loop@3, Play pocketwatch_warp_pre@3, Play pocketwatch_warp@9, Play pocketwatch_warp_pst@21, Play idle_loop loop@34 | normal@0, young@1, “ANNOUNCE_WANDA_NORMALTOYOUNG”@2, commit@9, young_skin@16, Teleport 12@21 |
| warp-nowhere | No history; the same cast | pocketwatch_warpback_pre@1, idle@7 | Play pocketwatch_warp_pre@1, Play idle_loop loop@7 | normal@0, commit@7 |
| warp-interrupted | `attacked` after 3 ticks | pocketwatch_warpback_pre@1, hit@5, idle@11 | Play pocketwatch_warp_pre@1, Play hit@5, Push idle_loop loop@11 | normal@0 |
| recall-mark | Cast an unmarked `pocketwatch_recall`; 35 ticks; `animqueueover`; 15 ticks | dolongaction@1, idle@37, talk@44 | Play build_pre@1, Push build_loop loop@1, Play build_pst@32, Play idle_loop loop@37, Play dial_loop loop@44 | normal@0, commit@32, “ANNOUNCE_POCKETWATCH_MARK”@44 |
| recall | Marked at (20, 0, 0) of this shard; `animover` of each clip; 18 ticks | pocketwatch_warpback_pre@1, pocketwatch_warpback@7, pocketwatch_warpback_pst@19, idle@32, talk@34 | Play pocketwatch_warp_pre@1, Play pocketwatch_warp@7, Play pocketwatch_warp_pst@19, Play idle_loop loop@32, Play dial_loop loop@34 | normal@0, commit@7, Teleport 20@19, “ANNOUNCE_POCKETWATCH_RECALL”@34 |
| recall-shard | Marked in shard 1, which is unavailable | pocketwatch_warpback_pre@1, idle@7, talk@8 | Play pocketwatch_warp_pre@1, Play idle_loop loop@7, Play dial_loop loop@8 | normal@0, commit@7, “ACTIONFAIL.CAST_POCKETWATCH”@8 |
| portal | Cast `pocketwatch_portal` marked at (20, 0, 0); 45 ticks; `animqueueover` | pocketwatch_openportal@1, idle@47, talk@47 | Play useitem_pre@1, Push pocketwatch_portal@1, Push useitem_pst@1, Play dial_loop loop@47 | normal@0, commit@20, “ANNOUNCE_POCKETWATCH_OPEN_PORTAL”@40 |
| portal-unavailable | Marked in shard 1; 38 ticks; `animqueueover` | pocketwatch_openportal@1, idle@40, talk@40 | Play useitem_pre@1, Push pocketwatch_portal@1, Push useitem_pst@1, Play dial_loop loop@40 | normal@0, commit@20, “ACTIONFAIL.CAST_POCKETWATCH”@21 |
| portal-land | Enter the state; 32 ticks; `animqueueover` | pocketwatch_portal_land@1, idle@34 | Play jumpportal_out@1, Play idle_loop loop@34 | normal@0 |
| attack | Enter `attack` with a fuelled clock; again after 16 ticks with an empty one; 24 ticks; `animqueueover` | attack@1, attack@17, idle@42 | Play pocketwatch_atk_pre@1, Push pocketwatch_atk@1, Play pocketwatch_atk_pre_2@17, Push pocketwatch_atk@17, Play idle_loop loop@42 | normal@0 |
| rebirth | Enter the state; 80 ticks; `animover` | rewindtime_rebirth@1, idle@82 | Play death_reverse@1, Play idle_loop loop@82 | normal@0 |
| portal-fallout | Enter the state; 66 ticks; `animqueueover` | pocketwatch_portal_fallout@1, idle@68 | Play jumpportal2_out@1, Push jumpportal2_out_pst@1, Play idle_loop loop@68 | normal@0 |

Four more check callbacks and listeners:

| Replay | Result |
| --- | --- |
| callbacks-young, -normal, -old | Dapperness 2 of a shadow item becomes 2, 0.66, 0. Damage multiplier without a shadow weapon: 1, 1, 0.5; with one: 1, 1.2, 1.75; from a mount: 1. `onhitotherfn` spawns no effect when young, and the `normal` or `old` one of the shadow weapon or pocket watch |
| items | `itemget` of a watch sets `keepondeath`, `keepondrown` and `nosteal`, but `keepondeath` false for `pocketwatch_revive`; `itemlose` undoes them |
| warp-marker | `show_warp_marker` and `hide_warp_marker` show and hide `pocketwatch_warp_marker` with `mark1`–`mark4` clips |

What the timings show, for the port:

- `becomeold`, `becomenormal` and `becomeyoung` call `inst.sg:PushEvent` directly. That only buffers the event: unlike
  `EntityScript:PushEvent` it does not call `SGManager:OnPushEvent`. SGwilson handles it when the next real event arrives,
  which is `ontalk` from the thread `Talker:Say` starts, a tick later. **`StateGraphInstance.pushEvent`
  (`packages/stategraphs/src/stategraph.ts`) always registers with the manager**, so a direct port would turn a tick early.
- `redirect_to_oldager` takes all outside damage and healing. `oldager` hands it back a year at a time as `DoDelta(-1)` with
  cause `oldager_component`, so ageing is gradual and only causes added by `AddValidHealingCause` heal.
- The new skin mode waits 15 frames, or until the next change, which applies the queued one first.
- A state with `nomorph` holds the change back; `onnewstate` repeats `onhealthchange` when it ends.
- An unseen (`IsVisible` false), `silentmorph` or loading change is silent, and may go from old to young directly.

## Clips

`WANDA_CONFIG.animations` lists every clip of her own archives, and the shared ones her plays reach, with facings and frame
counts: 4 facings on the `wilson` bank, 6 on `wilsonbeefalo` (`rider.lua` 110). Generation and `--check` fail when a played clip
lacks a facing. `clipsNotInBank` is empty for both. `dynamicClips` are `inst.deathanimoverride or "death"` (SGwilson.lua 3639,
3658, 3779, 3796; `death_wanda`) and `anim` (4357; `idle_wanda`). `pocketwatch_warpmarker`'s `"mark"..anim_id` clips belong to
the marker prefab.

## Coverage

`--unexecuted` counts construction only for `prefabs/wanda.lua` and lists 14 functions and 16 branches. Each except one runs in
a replay (`recordings[].replay.coverage`):

| Lua | Disposition |
| --- | --- |
| `wanda.lua` 381-382 `common_postinit`, quagmire | Not applicable: another game mode. So are the empty lavaarena branches at 380 and 436 |

Of `SGwilson`'s 479 states, 242 ActionHandlers and 62 events, the task's are the states below. The other unexecuted regions are
every character's and stay out of scope. Not run in hers:

| `SGwilson.lua` | Why |
| --- | --- |
| 15252-15253, 20336-20337 | No `playercontroller` in the replay |
| 20244-20250 `pocketwatch_cast` | An action that fails after `CanCast` passed at frame 8 and spawned the effects. The cooling watch fails both |
| 20383-20389 `pocketwatch_warpback` | Migration to another shard: `Shard_IsWorldAvailable("1")` is false and there is no shard transport |
| 20398-20408 `pocketwatch_warpback.onexit` | Leaving the state before the teleport, with the camera or effect pending |
| 20477-20478 `pocketwatch_warpback_pst.onexit` | Leaving while the physics toggle is on |
| 20548-20550 `pocketwatch_portal_land` | A player who is not a `pocketwatchcaster` |
| 20602-20603, 20660-20661 | Leaving a portal state while still teleporting |

Gaps, all outside these states:

- `makeplayerghost` after `death_wanda` (`player_common_extensions.lua` `OnMakePlayerGhost`) and `SGwilsonghost`. `replay-ghost`
  supplies the tag and events instead. `SGwilsonghost.lua` 551 `pocketwatch_portal_land` is not run.
- `pocketwatch_revive`: its haunt, `activateresurrection` and target checks. `rewindtime_rebirth` is entered directly.
- Walking through a portal (`jumpin` and the `teleporter` component): the landing states are entered directly.
- `attack` starts without a target, so `DoAttack` has none; the hit effect is covered by the callback replays. `dojostleaction`
  8507-8509, the same clips for a pickable or searchable that has to be jostled (1068, 1075), is static only.
- `DISMANTLE_POCKETWATCH` (1604) goes to `dolongaction`, which `recall-mark` runs; its item result is not recorded.
- `ms_playerseamlessswaped` calls the same `OnNewSpawn` as `replay-new-spawn`.

## Second stage

Done. The port is in `packages/prefab/src/wanda.ts`, `pocketwatch*.ts` and `staffcastfx.ts`, the components in
`packages/componets/src`, and her states in `SGwilson.ts` and `SGwilsonghost.ts`. `tests/integration/wanda.test.ts` and
`pocketwatch.test.ts` cover it.

- [x] `prefabs/wanda.lua`: tags, override builds, stats, `CreateHealthBadge`, callbacks and listeners.
- [x] `components/positionalwarp.lua`, `staffsanity.lua`, `workmultiplier.lua`, `pocketwatch.lua`,
  `rechargeable.lua` and `recallmark.lua`, and `health.redirect` to `oldager`.
- [x] Skin modes per age in `skinner`, and the builds of her base skins.
- [x] `SGwilson`: `becomeyounger_wanda`, `becomeolder_wanda`, their events with the buffering above, `customidleanim`,
  `deathanimoverride`, the pocket watch branch of `attack`, and the watch states.
- [x] Prefabs: the watches, their markers, the portal, `oldager_become_*` and `wanda_attack_*` effects, and the starting
  `pocketwatch_parts`.
- [x] Sounds under `wanda1/` and `wanda2/`.

Not ported, each marked `Not ported` at its place in the code because what it needs is missing: the riding effects (no
rider), `pocketwatch_revive_reviver`, the recipe a recall watch teaches (the builder learns none), `foodaffinity`, corpses,
the seamless swap, the teleport refusals of the vault and wagpunk arenas, the bloom effect, and the player shadow's own
switch and footstep in the landing states.
