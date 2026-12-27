# Woodie Lua recording and port checklist

`prefabs/woodie.lua` returns `MakePlayerCharacter("woodie", prefabs, assets, common_postinit, master_postinit)`, so
`prefabs/player_common.lua` constructs him. It sets `SGwilson` (`SGwilsonghost` as a ghost) and **no brain**, so there are no
brain, behaviour or tree declarations. The beaver, moose and goose are not prefabs: they are the `weremode` values 1, 2 and 3
of the same entity, and `SetWereMode(NONE)` is the man. [The profile](woodie-config.mjs) shares its set-up with Wilson's in
[player-profile.mjs](player-profile.mjs).

This is the first stage: a recording. No TypeScript behaviour is written yet, and he is not a selectable character.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-player-art.py --woodie --check
pnpm extract:lua --prefab woodie
pnpm extract:lua --prefab woodie --unexecuted
pnpm extract:lua --prefab woodie --declarations
pnpm extract:lua --prefab woodie --replay
pnpm extract:lua --prefab woodie --check
node --test tools/profile/woodie.test.mjs
# The whole prefab, one function, and one state.
pnpm extract:lua --scaffold prefabs/woodie.lua --state-drafts
pnpm extract:lua --prefab woodie --scaffold onbecamebeaver --state-drafts
pnpm extract:lua --prefab woodie --scaffold 'stategraphs/SGwilson.lua#State:transform_wereplayer' --state-drafts
pnpm extract:lua --prefab woodie --scaffold 'stategraphs/SGwilson.lua#State:transform_werebeaver' --state-drafts
pnpm extract:lua --prefab woodie --scaffold 'stategraphs/SGwilson.lua#State:gnaw' --state-drafts
pnpm extract:lua --prefab woodie --scaffold 'stategraphs/SGwilson.lua#State:tackle' --state-drafts
# His components and prefabs that have no TypeScript yet.
pnpm extract:lua --scaffold components/wereeater.lua --state-drafts
pnpm extract:lua --scaffold components/worker.lua --state-drafts
pnpm extract:lua --scaffold components/tackler.lua --state-drafts
pnpm extract:lua --scaffold components/attackdodger.lua --state-drafts
pnpm extract:lua --scaffold prefabs/wereitems.lua --state-drafts
pnpm extract:lua --scaffold prefabs/lucy.lua --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | Tags, the override build and symbol, and the `weremode`, goose flying and moose smash net variables |
| `master` | Components, stats, listeners, `tackler` settings, starting items and the `SGwilson` declarations |
| `master-dedicated` | A dedicated server. Also his 27 base skins, each with its build for the eight skin modes: normal, ghost, and each form alive and as a ghost |

`WOODIE_CONFIG` in `packages/prefab/src/generated/woodie.schema.ts` holds these with his tuning. `human` and `forms` give what
each `onbecame*` sets: bank, facings, skin mode, shadow, debuff symbol, map icon, speed, damage, absorption, insulation, work
effectiveness and sounds. `forms.*.drainRates` are wereness per second: idle, then with the level a new form starts at.

## Replays

The replays run the original `health`, `wereness`, `wereeater`, `worker`, `tackler` and `workmultiplier` components with the
real totems of `prefabs/wereitems.lua`. Ticks are 1/30 s. A replay of one form starts from `OnPreLoad` with that form, on foot,
on open ground, with `math.random()` at 0.5; its `idle` and skin mode at tick 1 are left out below. `animover` and
`animqueueover` are inputs, not timings. The last column has his skin mode, action commits, work and hits. Every operation,
with its source line, is in [the snapshot](snapshots/woodie.json).

| Replay | Input | States | Clips | Results |
| --- | --- | --- | --- | --- |
| idle-lucy | Lucy in hand; 125 ticks; `animqueueover` | funnyidle@120, idle@127 | Play idle_woodie@120, Play idle_loop loop@127 | — |
| chop | `CHOP` a tree with no tool action | chop_start@1, chop@8, idle@31 | Play woodie_chop_pre@1, Play woodie_chop_loop@8, Play idle_loop loop@31 | commit CHOP@11, WorkedBy_Internal@11 |
| lucy | `working` with a possessable axe | — | — | — |
| lucy-held | As `lucy`, with Lucy already carried | — | — | — |
| turn-beaver | Eats the totem; `animover`s; wereness to 0; `animover`s | transform_wereplayer@2, transform_werebeaver@2, idle@38, transform_beaver_person@42, idle@88 | Play transform_pre@2, Play transform_pst@26, Push idle_loop loop@38, Play transform_pre@42, Play transform_pst@65, Push idle_loop loop@88 | werebeaver_skin@26, normal_skin@65 |
| turn-moose | Eats the totem; `animover`s; wereness to 0; `animover`s | transform_wereplayer@2, transform_weremoose@2, idle@51, transform_moose_person@55, idle@94 | Play weremoose_transform@2, Play idle_loop loop@51, Play weremoose_revert@55, Play idle_loop loop@94 | weremoose_skin@51, normal_skin@55, normal_skin@72 |
| turn-goose | Eats the totem; `animover`s; wereness to 0; `animover`s | transform_wereplayer@2, transform_weregoose@2, idle@42, transform_goose_person@45, idle@88 | Play transform_weregoose_pre@2, Play transform_weregoose_pst@26, Play idle_loop loop@42, Play revert_weregoose_pre@45, Play revert_weregoose_pst@70, Push idle_loop loop@88 | weregoose_skin@26, normal_skin@70 |
| drain-beaver | Eats the totem and is left alone | transform_wereplayer@2, transform_werebeaver@2, idle@38, transform_beaver_person@696 | Play transform_pre@2, Play transform_pst@26, Push idle_loop loop@38, Play transform_pre@696 | werebeaver_skin@26 |
| drain-moose | Eats the totem and is left alone | transform_wereplayer@2, transform_weremoose@2, idle@51, transform_moose_person@807 | Play weremoose_transform@2, Play idle_loop loop@51, Play weremoose_revert@807 | weremoose_skin@51, normal_skin@807, normal_skin@824 |
| drain-goose | Eats the totem and is left alone | transform_wereplayer@2, transform_weregoose@2, idle@42, transform_goose_person@586 | Play transform_weregoose_pre@2, Play transform_weregoose_pst@26, Play idle_loop loop@42, Play revert_weregoose_pre@586 | weregoose_skin@26 |
| fight-beaver | `onattackother`, later `onmissother` | — | — | — |
| fight-moose | `onattackother`, later `onmissother` | — | — | — |
| monstermeat | Two pieces of monster meat, 2 ticks apart | transform_wereplayer@4, transform_weremoose@4 | Play weremoose_transform@4 | — |
| monstermeat-forgotten | A second piece 7202 ticks after the first | funnyidle@120 | Play idle_inaction@120 | — |
| eat-turned | A goose totem while a beaver | transform_wereplayer@2, transform_werebeaver@2, idle@38 | Play transform_pre@2, Play transform_pst@26, Push idle_loop loop@38 | werebeaver_skin@26 |
| fullmoon-a | `isfullmoon`, seed 1 | transform_wereplayer@2, transform_werebeaver@2 | Play transform_pre@2 | — |
| fullmoon-b | `isfullmoon`, seed 4 | transform_wereplayer@2, transform_weregoose@2 | Play transform_weregoose_pre@2 | — |
| fullmoon-c | `isfullmoon`, seed 7 | transform_wereplayer@2, transform_weremoose@2 | Play weremoose_transform@2 | — |
| fullmoon-turned | Full moon on and off while a beaver | transform_wereplayer@2, transform_werebeaver@2, idle@38 | Play transform_pre@2, Play transform_pst@26, Push idle_loop loop@38 | werebeaver_skin@26 |
| fullmoon-missed | Full moon while `nomorph`, over before that ends | — | — | — |
| turn-held | Totem in a `nomorph` state | repelled@1, idle@10, transform_wereplayer@10, transform_werebeaver@10 | Play distress_pre@1, Push distress_pst@1, Push idle_loop loop@10, Play transform_pre@10 | — |
| turn-mounted | Goose totem while riding | transform_wereplayer@2, transform_weregoose@25 | Play fall_off@2, Play transform_weregoose_pre@25 | — |
| turn-beaver-interrupted-5 | Enters `hit` after 5 ticks of turning | transform_wereplayer@2, transform_werebeaver@2, hit@7, transform_wereplayer@8, transform_werebeaver@8 | Play transform_pre@2, Play hit@7, Play transform_pre@8 | — |
| turn-moose-interrupted-5 | Enters `hit` after 5 ticks of turning | transform_wereplayer@2, transform_weremoose@2, hit@7, transform_wereplayer@8, transform_weremoose@8 | Play weremoose_transform@2, Play hit@7, Play weremoose_transform@8 | — |
| turn-moose-interrupted-15 | Enters `hit` after 15 ticks of turning | transform_wereplayer@2, transform_weremoose@2, hit@17, idle@23 | Play weremoose_transform@2, Play hit@17, Push idle_loop loop@23 | weremoose_skin@17 |
| turn-moose-interrupted-30 | Enters `hit` after 30 ticks of turning | transform_wereplayer@2, transform_weremoose@2, hit@32, idle@39 | Play weremoose_transform@2, Play hit@32, Push idle_loop loop@39 | weremoose_skin@32 |
| turn-goose-interrupted-5 | Enters `hit` after 5 ticks of turning | transform_wereplayer@2, transform_weregoose@2, hit@7, transform_wereplayer@8, transform_weregoose@8 | Play transform_weregoose_pre@2, Play hit@7, Play transform_weregoose_pre@8 | — |
| revert-beaver-interrupted-5 | Enters `hit` after 5 ticks of turning back | transform_beaver_person@3, hit@8, transform_beaver_person@9 | Play transform_pre@3, Play hit@8, Play transform_pre@9 | — |
| revert-moose-interrupted-5 | Enters `hit` after 5 ticks of turning back | transform_moose_person@3, hit@8, transform_moose_person@9 | Play weremoose_revert@3, Play hit@8, Play weremoose_revert@9 | normal_skin@3, weremoose_skin@8, normal_skin@9 |
| revert-moose-interrupted-15 | Enters `hit` after 15 ticks of turning back | transform_moose_person@3, hit@18, idle@25 | Play weremoose_revert@3, Play hit@18, Push idle_loop loop@25 | normal_skin@3, normal_skin@18 |
| revert-goose-interrupted-5 | Enters `hit` after 5 ticks of turning back | transform_goose_person@3, hit@8, transform_goose_person@9 | Play revert_weregoose_pre@3, Play hit@8, Play revert_weregoose_pre@9 | — |
| idle-beaver | Then groggy | idle@4 | Play idle_groggy_pre@4, Push idle_groggy loop@4 | — |
| idle-moose | Then groggy | idle@4 | Play idle_groggy_pre@4, Push idle_groggy loop@4 | — |
| idle-goose | Then groggy | idle@4 | Play idle_groggy_pre@4, Push idle_groggy loop@4 | — |
| run-beaver | Runs and stops | run_start@3, run@6, run@22, run@38, run_stop@52, idle@60 | Play run_pre@3, Play run_loop loop@6, Play run_pst@52, Play idle_loop loop@60 | — |
| run-moose | Runs and stops | run_start@3, run@8, run@34, run_stop@54, idle@63 | Play run_pre@3, Play run_loop loop@8, Play run_pst@54, Play idle_loop loop@63 | — |
| run-goose | Runs and stops | run_start@3, run@8, run@24, run@40, run_stop@54, idle@60 | Play run_pre@3, Play run_loop loop@8, Play run_pst@54, Play idle_loop loop@60 | — |
| run-goose-water | Runs over water | run_start@3, run@8, run@24, run_stop@29 | Play run_pre@3, Play run_loop loop@8, Play run_pst@29 | — |
| groggy-walk-beaver | The same, groggy | run_start@3, run@11, run@50, run_stop@57 | Play idle_walk_pre@3, Play idle_walk loop@11, Play idle_walk_pst@57 | — |
| groggy-walk-moose | The same, groggy | run_start@3, run@12, run@44, run_stop@58 | Play idle_walk_pre@3, Play idle_walk loop@12, Play idle_walk_pst@58 | — |
| groggy-walk-goose | The same, groggy | run_start@3, run@10, run@38, run_stop@56 | Play idle_walk_pre@3, Play idle_walk loop@10, Play idle_walk_pst@56 | — |
| hit-beaver | `attacked` | hit@3, idle@10 | Play hit@3, Push idle_loop loop@10 | — |
| hit-moose | `attacked` | hit@3, idle@10 | Play hit@3, Push idle_loop loop@10 | — |
| hit-goose | `attacked` | hit@3, idle@10 | Play hit@3, Push idle_loop loop@10 | — |
| knockback-beaver | `knockback` | repelled@3, idle@10 | Play hit@3, Push idle_loop loop@10 | — |
| knockback-moose | `knockback` | repelled@3, idle@12 | Play hit@3, Push idle_loop loop@12 | — |
| knockback-goose | `knockback` | repelled@3, idle@11 | Play hit@3, Push idle_loop loop@11 | — |
| electrocute-beaver | Enters the state | electrocute@2 | Play shock@2, Push shock_pst@2 | — |
| electrocute-moose | Enters the state | electrocute@2 | Play shock@2, Push shock_pst@2 | — |
| electrocute-goose | Enters the state | electrocute@2 | Play shock@2, Push shock_pst@2 | — |
| yawn-beaver | Enters the state | yawn@2 | Play yawn@2 | — |
| yawn-moose | Enters the state | yawn@2 | Play yawn@2 | — |
| yawn-goose | Enters the state | yawn@2 | Play yawn@2 | — |
| death-beaver | `health:Kill()` | death@3 | Play death@3 | — |
| death-moose | `health:Kill()` | death@3 | Play death@3 | — |
| death-goose | `health:Kill()` | death@3 | Play death@3 | — |
| emote-beaver | `emote` dance | emote@3 | Play emoteXL_pre_dance0@3, Push emoteXL_loop_dance0 loop@3 | — |
| emote-moose | `emote` dance | emote@3 | Play emoteXL_pre_dance0@3, Push emoteXL_loop_dance0 loop@3 | — |
| emote-goose | `emote` dance | emote@3 | Play emoteXL_pre_dance0@3, Push emoteXL_loop_dance0 loop@3 | — |
| attack-beaver | `ATTACK` three times, 20 ticks apart | attack@2, attack@22, attack@42 | Play atk_pre@2, Push atk@2, Play atk_pre@22, Push atk@22, Play atk_pre@42, Push atk@42 | commit ATTACK@8, DoAttack@8, commit ATTACK@29, DoAttack@29, commit ATTACK@49, DoAttack@49 |
| attack-moose | `ATTACK` three times, 20 ticks apart | attack@2, attack@22, attack@42 | Play punch_a@2, Play punch_b@22, Play punch_c@42 | commit ATTACK@9, DoAttack@9, commit ATTACK@29, DoAttack@29, commit ATTACK@50, DoAttack@50 |
| gnaw-chop | `CHOP` its workable | gnaw@2, idle@23 | Play atk_pre@2, Push atk@2, Play idle_loop loop@23 | commit CHOP@8, WorkedBy_Internal@8 |
| gnaw-mine | `MINE` its workable | gnaw@2, idle@23 | Play atk_pre@2, Push atk@2, Play idle_loop loop@23 | commit MINE@8, WorkedBy_Internal@8 |
| gnaw-dig | `DIG` its workable | gnaw@2, idle@23 | Play atk_pre@2, Push atk@2, Play idle_loop loop@23 | commit DIG@8, WorkedBy_Internal@8 |
| gnaw-hammer | `HAMMER` its workable | gnaw@2, idle@23 | Play atk_pre@2, Push atk@2, Play idle_loop loop@23 | commit HAMMER@8, WorkedBy_Internal@8 |
| gnaw-interrupted | `CHOP`, `attacked` 4 ticks in | gnaw@2, hit@7, idle@14 | Play atk_pre@2, Push atk@2, Play hit@7, Push idle_loop loop@14 | — |
| gnaw-invalid | `CHOP`; the tree goes before the commit | gnaw@2 | Play atk_pre@2, Push atk@2 | commit CHOP@8, failed@8 |
| tackle | `TACKLE` a point on open ground | tackle_pre@2, tackle_start@9, tackle@17, tackle@29, tackle@41, tackle@53, tackle_stop@59, idle@81 | Play charge_lag_pre@2, Play charge_pre@9, Play charge_loop loop@17, Play charge_pst@59, Push idle_loop loop@81 | commit TACKLE@9 |
| tackle-tree | A choppable tree in the way | tackle_pre@2, tackle_start@9, tackle_collide@10, idle@46 | Play charge_lag_pre@2, Play charge_pre@9, Play charge_bash@10, Push idle_loop loop@46 | commit TACKLE@9, WorkedBy@10 |
| tackle-house | A structure in the way | tackle_pre@2, tackle_start@9, tackle_collide@10, idle@46 | Play charge_lag_pre@2, Play charge_pre@9, Play charge_bash@10, Push idle_loop loop@46 | commit TACKLE@9, DoAttack@10 |
| tackle-spider | A small creature in the way | tackle_pre@2, tackle_start@9 | Play charge_lag_pre@2, Play charge_pre@9 | commit TACKLE@9, DoAttack@10 |
| tackle-edge | No ground ahead | tackle_pre@2, tackle_start@9, tackle_stop@13, idle@35 | Play charge_lag_pre@2, Play charge_pre@9, Play charge_pst@13, Push idle_loop loop@35 | commit TACKLE@9 |
| load-empty | `OnPreLoad` as a beaver with no wereness | transform_beaver_person@2 | Play transform_pre@2 | — |
| ghost-beaver | `ms_becameghost`, `ms_respawnedfromghost` | — | — | ghost_werebeaver_skin@2, werebeaver_skin@4 |
| ghost-moose | `ms_becameghost`, `ms_respawnedfromghost` | — | — | ghost_weremoose_skin@2, weremoose_skin@4 |
| ghost-goose | `ms_becameghost`, `ms_respawnedfromghost` | — | — | ghost_weregoose_skin@2, weregoose_skin@4 |
| skill-tailslap | `USE_WEREFORM_SKILL` at a point | beaver_tailslap_pre@2, beaver_tailslap@19, idle@42 | Play tail_slap_pre@2, Play tail_slap@19, Push idle_loop loop@42 | commit USE_WEREFORM_SKILL@24, failed@24 |
| skill-flight | `USE_WEREFORM_SKILL` at a point | weregoose_takeoff_pre@2, weregoose_takeoff@19, weregoose_land@119, weregoose_land_pst@152, idle@167 | Play takeoff_pre@2, Push takeoff@19, Play land@119, Play land_pst@152, Push idle_loop loop@167 | commit USE_WEREFORM_SKILL@80, failed@80 |
| skill-slam | As `attack-moose` with `weremoosecombo` | attack@2, attack@22, attack@42 | Play punch_a@2, Play punch_b@22, Play moose_slam@42 | commit ATTACK@9, DoAttack@9, commit ATTACK@29, DoAttack@29, DoAttack@50 |

More check callbacks, pickers, saves and items:

| Replay | Result |
| --- | --- |
| lucy, lucy-held | Chopping with a possessable axe spawns and equips `lucy` with `lucy_transform_fx`; nothing happens when he carries one |
| callbacks-human | Wereness and drain 0; the beard cannot be shaved |
| callbacks-beaver, -moose, -goose | Sanity -0.1 a second; status `BEAVER`, `MOOSE`, `GOOSE`, with `GHOST` appended as a ghost; the breath offset of the form. The beaver hits a choppable target for 17 more, others for 0. Drowning costs 100 wereness, so he turns back |
| pickers-human | No overrides |
| pickers-beaver | Left: `ATTACK`, `CHOP`, `MINE`, `DIG`, `REMOVELUNARBUILDUP`, `MOUNT_PLANK`; another player only when forced. Right: `HAMMER`, `DIG` a sign, `MINE` lunar buildup. The action button takes the same work, not a hammer or a sign |
| pickers-moose | Left: `ATTACK`, `MOUNT_PLANK`. Right, and at a point: `TACKLE`. No action button |
| pickers-goose | Nothing at all without the skill, so the goose neither attacks nor works |
| save-human, -beaver, -moose, -goose | `isbeaver`, `ismoose` or `isgoose`. `wereness` saves its own percentage |

What they show, for the port:

- `wereeater` never turns him itself. `OnForceTransform` sets `wereness`'s mode and fills it, `werenessdelta` calls
  `onwerenesschange`, and that pushes `transform_wereplayer`, handled a tick later. A `nomorph` state holds it back, and
  `onnewstate` asks again when the state ends (`turn-held`).
- The bank and skin change **in the middle** of the turn. The beaver and goose change both 24 ticks in, and the clip that
  follows plays on the new bank, with that bank's length. The moose plays its whole turn on Wilson's bank: `onbecamemoose` runs
  about 24 ticks in, and `onexit` changes the bank and skin.
- Interrupted before the change, he is still human with a full meter and starts again. The moose is past the point of no
  return from tick 10 of `transform_weremoose`; its `onexit` then finishes the change.
- A form drains at its slow rate at first (level 2 of its work, fight or run), then a little faster, then empties in 15 s. Left
  alone, the beaver turns back at tick 696, the moose at 807 and the goose at 586. Work, a hit or a run starts it again.
- A full moon fills an empty meter at once, and he turns into a random form. If a `nomorph` state holds that back until the
  moon is over, it is dropped. Already turned, the moon refills the meter and halves the drain while it lasts.
- `gnaw` commits at frame 6 through `DoToolWork` with `worker`'s effectiveness: 4 for `CHOP`, 0.5 for `MINE` and `DIG`, 0.25 for
  `HAMMER`.
- `TACKLE` commits at once and `OnTackleStart` enters `tackle_start`. `tackler` stops the charge at what it works or a
  structure, and tramples smaller creatures without stopping. The charge ends by itself after its loops.
- `UseWereFormSkill` returns nothing, so the original action reports `actionfailed` although the skill ran.

## Clips

`WOODIE_CONFIG.animations` lists every clip of his own archives, and the shared ones his plays reach, with facings and frame
counts, for five banks: `wilson` (4 facings), `wilsonbeefalo` (6), `werebeaver` (4), `weremoose` (4) and `weregoose` (8, the
only form with `SetEightFaced`). Generation and `--check` fail when a played clip lacks a facing. `clipsNotInBank` is empty for
all five. `dynamicClips` has `anim` (SGwilson.lua 4357; `idle_woodie` with Lucy in hand). The dance's clips come from the
`emote` event, and `"idle_"..were_mode` belongs to the totems. The builds and skins are not mirrored yet.

`SGwilson`'s `attack` would play `punch` for a goose, which has no such clip. Its pickers never offer the attack.

## Coverage

`--unexecuted` counts construction only for `prefabs/woodie.lua` and lists 77 functions and 33 branches. The replays
(`recordings[].replay.coverage`) run all but these:

| `woodie.lua` | Disposition |
| --- | --- |
| 1753-1754, 1796-1797 | Not applicable: the quagmire and lavaarena game modes |
| 423-479 `SetWereMode`, `SetGhostMode`; 548-574 `OnPlayerActivated`, `OnPlayerDeactivated`; 1580-1584 `onentityreplicated` | Client HUD, music and colour, for the local player. Static only |
| 152-162, 311-313 action strings; 148-150 `CannotExamine`; 325-343 the reticule | Client input. Static only |
| 489-512 goose flying camera; 536-541 `OnWereMooseSmashShake` | Client camera of two skills |
| 910-915 `OnDodgeAttack`, 1661-1667 `CanTeleportLinkFromPoint`, 1709-1735 `OnInventoryStateChanged`, `OnSkillSelectionChange` | Skill tree. Every `skilltreeupdater` query answers no, so the skill branches of `SetWereFighter`, `CalculateWerenessDrainRate`, `RecalculateWereformSpeed` and `UpdateShadowDominanceState` are not run either |
| 579-580 `GetBeaverness`, `IsBeaverStarving` | Constants, called by nothing recorded |
| 677-679 `IsLucy` | Passed to `inventory:FindItem`, which the replay answers |

His `SGwilson` states are `transform_wereplayer`, `transform_were*`, `transform_*_person`, `woodie_chop_*` in `chop_start` and
`chop`, `gnaw`, `tackle_*`, `beaver_tailslap*` and `weregoose_*`, with the form branches of `idle`, `funnyidle`, `run*`, `hit`,
`repelled`, `electrocute`, `yawn`, `death`, `emote` and `attack`. Not run in them:

| `SGwilson.lua` | Why |
| --- | --- |
| The `playercontroller` branches, such as 2845-2847, 2957-2959, 3114-3116 | No `playercontroller` in the replay |
| 2932, 2999-3004 and similar `onexit` parts | The interruptions tried are those in the table |
| 5395-5432 `gnaw` | The recoil of a tough target and lunar buildup. `gnaw_recoil` is not entered |
| 10913-10919 `attack` | The slam's targets nearby and its planar damage |
| 21946-21967 `tackle` | The edge check after the run-up; `tackle-edge` stops during it |

Gaps, all outside these:

- `makeplayerghost` after `death`, and `SGwilsonghost`. The ghost replays supply the tag and events.
- The returns to life on the forms' banks (`grave_spawn`, `rebirth`, `amulet_rebirth`), boat jumps, planks and sinking, and
  falling into the abyss. Their clips are in the tables.
- `attack` calls a recorded `DoAttack`; the damage is in the callbacks and `WOODIE_CONFIG`.
- `lucy.lua` is replaced by a stub that is only spawned and equipped. Its lines and `possessedaxe` need their own recording.
- The three skill moves run with their action entered directly, not picked.

## Second stage

- [x] `prefabs/woodie.lua` in human form: tags, stats, beard, `honeynuggets`, Lucy as the starting item, `customidleanim`, and his
  builds and 27 skins.
- [x] `components/wereeater.lua`, `prefabs/wereitems.lua` and `prefabs/lucy.lua` with `possessedaxe`; `wereness` exists.
- [x] The shared turn: `transform_wereplayer`, the six transformation states, `onwerenesschange`, `onnewstate`, the full moon,
  `CustomSetSkinMode` with a bank per form, the closed inventory, save and load. `owner.weremode` makes the HUD badge appear.
- [x] Beaver: `components/worker.lua`, `gnaw`, the pickers and the bonus damage. `groundpounder` exists.
- [x] Goose: running over water, what turning back over water does, eight facings, its ripples and flapping sound.
- [x] Moose: `components/tackler.lua`, `tackle_*` and the three punches.
- [x] The form branches of the shared `SGwilson` states listed above, together with each form.
- [x] Skill tree moves stay out until there is a skill tree; mark them `Not ported`.

Ported in `packages/prefab/src/woodie.ts`, `lucy.ts` and `wereitems.ts`, `packages/stategraphs/src/SGwoodie.ts` and `SGwilson.ts`, and
`packages/componets/src/{worker,tackler,wereeater,possessedaxe}.ts`. Left out, each with a `Not ported` note in the code:

- every move and bonus of the skill tree;
- `sentientaxe`: Lucy never speaks;
- drowning: turning back over water puts him ashore instead;
- footsteps, `honeynuggets`' food affinity, temperature and freezing of the forms, and the controller's reticule.
