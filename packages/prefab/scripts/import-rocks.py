#!/usr/bin/env python3
"""Mirror source rock, cave hole, pillar, moon fissure, water tree pillar, atrium overgrowth, atrium rubble, broken clockwork, reeds, grass gekko, glommer, shadow leech, lunar grazer, carpentry station, bee, punching bag, frog, spider, spider warrior, spider healer, rook, bishop, ruins nightmare, knight, shadow thrall horns, shadow thrall hands, hound, malbatross mast, rope bridge, support pillar, oasis lake, farming soil moisture, hive and telelocator focus world art, retaining split animation/build archives and original bytes."""
import argparse
import runpy
import zipfile
from pathlib import Path


ASSETS = {
    'fossil_stalker': ['fossil_stalker.zip'],
    'livingtree': ['evergreen_living_wood.zip'],
    'rocks': ['rock.zip', 'rock2.zip', 'rock_flintless.zip', 'rock7.zip', 'moonrock_shell.zip',
              'moonglass_rock.zip', 'moonglass_rock2.zip', 'moonglass_rock3.zip', 'moonglass_rock4.zip'],
    'cave_hole': ['cave_hole.zip'],
    'pillar': ['pillar_ruins.zip', 'pillar_cave.zip', 'pillar_cave_flintless.zip', 'pillar_cave_rock.zip', 'pillar_algae.zip'],
    'atrium_fence': ['atrium_fence.zip'],
    'atrium_pillar': ['pillar_atrium.zip'],
    'archive_pillar': ['pillar_archive.zip', 'pillar_archive_broken.zip'],
    'vault_pillar': ['pillar_vault_deep.zip'],
    'monkeypillar': ['pillar_monkey.zip'],
    # tentacle_pillar.lua: one archive holds the tentaclepillar bank and the tentacle_pillar build.
    'tentacle_pillar': ['tentacle_pillar.zip'],
    'cavein_boulder': ['cavein_boulder.zip', 'swap_cavein_boulder.zip'],
    'moonrockseed': ['moonrock_seed.zip'],
    'stalagmite': ['rock_stalagmite.zip'],
    'stalagmite_tall': ['rock_stalagmite_tall.zip'],
    # moon_fissure.lua: the fissure's bank and the moon_fissure_fx child's bank.
    'moon_fissure': ['moon_fissure.zip', 'moon_fissure_fx.zip'],
    # moon_altar.lua MakeAltar's shared dependency and the target altar's bank and build.
    'moon_altar': ['moon_fissure.zip', 'moon_altar.zip', 'moon_altar_link_fx.zip', 'shock_fx.zip'],
    # watertree_pillar.lua: the bank, its build and the override build all three of its prefabs add.
    'watertree_pillar': ['oceantree_pillar.zip', 'oceantree_pillar_build1.zip', 'oceantree_pillar_build2.zip'],
    # oceantree.lua: one bank and build per growth stage, and MakeEnriched's build.
    'oceantree': ['oceantree_short.zip', 'oceantree_normal.zip', 'oceantree_tall.zip', 'oceantree_tall_jammed_build.zip'],
    # oceantree_pillar.lua: the bank, the build and the override build its four prefabs set.
    'oceantree_pillar': ['oceantree_pillar_small.zip', 'oceantree_pillar_small_build1.zip', 'oceantree_pillar_small_build2.zip'],
    'oceanvine': ['oceanvine.zip'],
    # ocean_trawler.lua: the bank and build, the override build it adds and the ripple symbols it overrides.
    'ocean_trawler': ['ocean_trawler.zip', 'splash_water_rot.zip', 'swimming_ripple.zip'],
    'bullkelp_plant': ['bullkelp.zip', 'bullkelp_underwater.zip', 'swimming_ripple.zip'],
    # reeds.lua: the grass bank's archive and the reeds build.
    'reeds': ['grass.zip', 'reeds.zip'],
    # flower_evil.lua: one archive holds the flowers_evil bank and build.
    'flower_evil': ['flowers_evil.zip'],
    # weed_plants.lua MakeWeed(weed_forgetmelots): one archive holds the bank and build; farm_soil.zip is mirrored already.
    'weed_forgetmelots': ['weed_forgetmelots.zip'],
    # atrium_overgrowth.lua: one archive holds the bank and the build.
    'atrium_overgrowth': ['atrium_overgrowth.zip'],
    # atrium_rubble.lua: one archive holds the bank and the build.
    'atrium_rubble': ['atrium_rubble.zip'],
    # chessjunk.lua: one archive holds the bank and the build of all three piles.
    'chessjunk': ['chessmonster_ruins.zip'],
    # oceanvine_deco.lua: the vine_rainforest_border bank and its waterforest_vines build share one archive.
    'oceanvine_deco': ['waterforest_vines.zip'],
    # mast.lua malbatross_assets: the mast_malbatross bank's three archives and its build; the item's
    # seafarer_mast_malbatross.zip is not ported.
    'mast': ['boat_mast_malbatross_wip.zip', 'boat_mast_malbatross_knots_wip.zip', 'boat_mast_malbatross_opens_wip.zip',
             'boat_mast_malbatross_build.zip'],
    # rope_bridge.lua: rope_bridge_fx, its ropes and the kit share the rope_bridge bank and build.
    'rope_bridge': ['rope_bridge.zip'],
    # support_pillar.lua MakePillar("support_pillar", "support_pillar", "support_pillar"): one archive holds the bank and
    # build; the dreadstone pillar's archive is not ported.
    'support_pillar': ['support_pillar.zip', 'firefighter_placement.zip'],
    # nutrients_overlay.lua: the moisture's bank and build; nutrients_overlay_visual's archive is not ported.
    'nutrients_overlay': ['farm_soil_moisture.zip'],
    # oasislake.lua: the oasis_tile bank and build, and splash.zip, which oasislake.lua itself never plays.
    'oasislake': ['oasis_tile.zip', 'splash.zip'],
    # beehive.lua / wasphive.lua: one archive each for the bank and build; snow.zip is mirrored elsewhere.
    'beehive': ['beehive.zip'],
    'wasphive': ['wasphive.zip'],
    # shadow_forge.lua: one archive holds the bank and the build; snow.zip is mirrored elsewhere.
    'shadow_forge': ['shadow_forge.zip'],
    # dead_sea_bones.lua Asset("ANIM", "anim/fishbones.zip"): one archive holds the bank and the build.
    'dead_sea_bones': ['fishbones.zip'],
    # driftwood_trees.lua driftwood_{tall,small1,small2}_assets: one archive each holds the bank and the build.
    'driftwood_trees': ['driftwood_tall.zip', 'driftwood_small1.zip', 'driftwood_small2.zip'],
    # hambat.lua: the ham_bat bank and build of the ground item, and the held and floating swap_ham_bat build.
    'hambat': ['ham_bat.zip', 'swap_ham_bat.zip'],
    # lunar_forge.lua: one archive holds the bank and the build of the forge, its kit and the kit's placer.
    'lunar_forge': ['lunar_forge.zip'],
    # spiderden.lua: spider_cocoon.zip holds the spider_cocoon bank and build; frozen.zip is mirrored elsewhere.
    'spiderden': ['spider_cocoon.zip'],
    # seastack.lua: water_rock_01.zip holds the water_rock01 bank and the water_rock_01 build.
    'seastack': ['water_rock_01.zip'],
    # slurtlehole.lua: slurtle_mound.zip holds the slurtle_mound bank and build.
    'slurtlehole': ['slurtle_mound.zip'],
    # lightninggoat.lua: the lightning_goat bank's basic and actions archives, the build and the charged (shocked) build.
    'lightninggoat': ['lightning_goat_basic.zip', 'lightning_goat_actions.zip', 'lightning_goat_build.zip',
                      'lightning_goat_shocked_build.zip'],
    # telebase.lua: one archive holds the staff_purple_base_ground bank and build; vaultorbdestination.zip belongs to the
    # unported vaultorbteleportdestination component.
    'telebase': ['staff_purple_base_ground.zip'],
    # walkingplank.lua MakeWalkingPlank("walkingplank", "boat_plank_build"): the plank bank and the boat's plank build.
    'walkingplank': ['boat_plank.zip', 'boat_plank_build.zip'],
    # statue_marble.lua: the statue_small bank and build, and the four swap_statue builds SetStatueType picks from.
    'statue_marble': ['statue_small.zip', *(f'statue_small_type{n}_build.zip' for n in range(1, 5))],
    # statuemaxwell.lua: the bank, its build and invokecharliesanger's vine override build.
    'statuemaxwell': ['statue_maxwell.zip', 'statue_maxwell_build.zip', 'statue_maxwell_vine_build.zip'],
    # sculptures.lua makesculpture("knight", ...): "anim/sculpture_"..name..".zip" holds the knight bank and build. The
    # rook and bishop sculptures are not ported.
    'sculptures': ['sculpture_knight.zip'],
    # gargoyles.lua makegargoyle: "anim/sculpture_"..data.name..".zip" holds the bank and its _moonrock_build the build of the
    # statues of each creature; makefx: the sculpture_fx bank, drawn with the petrified_tree_fx build.
    'gargoyles': ['sculpture_hound.zip', 'sculpture_hound_moonrock_build.zip', 'sculpture_werepig.zip',
                  'sculpture_werepig_moonrock_build.zip', 'sculpture_fx.zip', 'petrified_tree_fx.zip'],
    # grassgekko.lua: one archive holds the grassgecko bank and build; grassgecko_disease.zip is a PKGREF kept for mods.
    'bunnyman': ['manrabbit_basic.zip', 'manrabbit_actions.zip', 'manrabbit_attacks.zip', 'manrabbit_build.zip', 'manrabbit_boat_jump.zip', 'manrabbit_parasite_death.zip', 'manrabbit_beard_build.zip', 'manrabbit_beard_basic.zip', 'manrabbit_beard_actions.zip'],
    'pigman': ['ds_pig_basic.zip', 'ds_pig_actions.zip', 'ds_pig_attacks.zip', 'ds_pig_elite.zip', 'ds_pig_boat_jump.zip', 'pig_build.zip', 'pigspotted_build.zip', 'pigman_yotb.zip', 'werepig_build.zip', 'werepig_basic.zip', 'werepig_actions.zip', 'pig_token.zip', 'ds_pig_parasite_death.zip', 'merm_actions.zip'],
    # merm.lua: the pigman bank's archives and the builds the merm wears outside the skill tree. The guard, lunar and
    # shadow builds are not mirrored.
    'merm': ['merm_build.zip', 'merm_actions.zip', 'merm_actions_skills.zip', 'merm_guard_transformation.zip',
             'ds_pig_boat_jump.zip', 'pigman_yotb.zip', 'ds_pig_basic.zip', 'ds_pig_actions.zip', 'ds_pig_attacks.zip',
             'ds_pig_elite.zip', 'ds_pig_parasite_death.zip', 'ds_pig_halloween.zip', 'werepig_actions.zip',
             'merm_mummy_build.zip'],
    'grassgekko': ['grassgecko.zip'],
    # tentacle.lua: one archive holds the tentacle bank and build.
    'tentacle': ['tentacle.zip'],
    # shadowtentacle.lua: the tentacle_arm bank, drawn with the tentacle_arm_black_build build.
    'shadowtentacle': ['tentacle_arm.zip', 'tentacle_arm_black_build.zip'],
    # wormlight_plant.lua: one archive holds the worm bank and build.
    'wormlight_plant': ['worm.zip'],
    # catcoonden.lua: one archive holds the catcoon_den bank and build.
    'catcoonden': ['catcoon_den.zip'],
    # moonstorm_spark.lua: one archive holds the charged_particle bank and build.
    'moonstorm_spark': ['charged_particle.zip'],
    # nightmarefissure.lua Make: each fissure's bank and build; nightmarelightfx.lua Make: their inst.fx children's.
    'nightmarefissure': ['nightmare_crack_upper.zip', 'nightmare_crack_ruins.zip', 'fissure_grottowar.zip'],
    'nightmarelightfx': ['nightmare_crack_upper_fx.zip', 'nightmare_crack_ruins_fx.zip', 'fissure_grottowarfx.zip'],
    # glommer.lua Asset("ANIM", "anim/glommer.zip"): the glommer bank and build. Its glommer_fantasy skin build is
    # glommerflower_fantasy's too, mirrored by import-ground-items.py.
    'glommer': ['glommer.zip'],
    # bee.lua: the bee bank's archive and the two builds commonfn and worker_OnIsSpring set (bee_build for the worker,
    # bee_angry_build for the killerbee and the worker in spring).
    'bee': ['bee.zip', 'bee_build.zip', 'bee_angry_build.zip'],
    # punchingbag.lua: the punchingbag bank and build in one archive, and the builds of the lunar and shadow bags.
    'punchingbag': ['punchingbag.zip', 'punchingbag_lunar.zip', 'punchingbag_shadow.zip'],
    # frog.lua normalfn: commonfn("frog") sets the frog bank and the frog build, both in frog.zip (lunarfrog's froglunar
    # archives are another prefab).
    'frog': ['frog.zip'],
    # spider.lua assets (create_spider): the spider bank in ds_spider_basic, its boat hop and parasite death clips, and
    # spider_build (the other spiders' banks and builds are other prefabs).
    'spider': ['ds_spider_basic.zip', 'spider_build.zip', 'ds_spider_boat_jump.zip', 'ds_spider_parasite_death.zip'],
    # spider.lua warrior_assets (create_warrior): the spider bank in ds_spider_basic, the warrior_atk leap in
    # ds_spider_warrior, spider_warrior_build and the parasite death clips (no boat hop archive).
    'spider_warrior': ['ds_spider_basic.zip', 'ds_spider_warrior.zip', 'spider_warrior_build.zip',
                       'ds_spider_parasite_death.zip'],
    # spider.lua healer_assets (create_healer): the spider bank in ds_spider_cannon (no ds_spider_basic), spider_wolf_build
    # and the parasite death clips.
    'spider_healer': ['ds_spider_cannon.zip', 'spider_wolf_build.zip', 'ds_spider_parasite_death.zip'],
    # spider.lua dropperassets (create_dropper): the warrior's ds_spider_basic and ds_spider_warrior, spider_white and the
    # parasite death clips.
    'spider_dropper': ['ds_spider_basic.zip', 'ds_spider_warrior.zip', 'spider_white.zip', 'ds_spider_parasite_death.zip'],
    # spider.lua hiderassets (create_hider): ds_spider_basic, the spider_hider bank and DS_spider_caves build in
    # ds_spider_caves, its boat hop and the parasite death clips.
    'spider_hider': ['ds_spider_basic.zip', 'ds_spider_caves.zip', 'ds_spider_caves_boat_jump.zip',
                     'ds_spider_parasite_death.zip'],
    # spider.lua spitterassets (create_spitter): ds_spider_basic, the spider_spitter bank and DS_spider2_caves build in
    # ds_spider2_caves, its boat hop and the parasite death clips.
    'spider_spitter': ['ds_spider_basic.zip', 'ds_spider2_caves.zip', 'ds_spider2_caves_boat_jump.zip',
                       'ds_spider_parasite_death.zip'],
    # rocky.lua: the rocky bank and build in rocky.zip, and the parasite death clips.
    'rocky': ['rocky.zip', 'rocky_parasite_death.zip'],
    # slurtle.lua: both prefabs list the slurtle bank and build, and the build of the snurtle's shell.
    'slurtle': ['slurtle.zip', 'slurtle_snaily.zip'],
    'snurtle': ['slurtle.zip', 'slurtle_snaily.zip'],
    # worm.lua: the worm bank and build, which wormlight_plant.lua shares.
    'worm': ['worm.zip'],
    # leif.lua: the leif bank is split over four archives; leif_sparse has the lumpy build.
    'leif': ['leif_walking.zip', 'leif_actions.zip', 'leif_attacks.zip', 'leif_idles.zip', 'leif_build.zip',
             'leif_lumpy_build.zip'],
    # spider_web_spit.lua: the spitter's projectile, bank and build spider_spit.
    'spider_web_spit': ['spider_spit.zip'],
    # spider.lua moon_assets (create_moon): ds_spider_basic, the spider_moon bank and ds_spider_moon build, its boat hop,
    # and spider_white, whose web symbol spider_moon_common_init overrides.
    'spider_moon': ['ds_spider_basic.zip', 'ds_spider_moon.zip', 'ds_spider_moon_boat_jump.zip', 'spider_white.zip'],
    # moonspider_spike.lua: the moon spider's ground spikes, bank and build spider_spike.
    'moonspider_spike': ['spider_spike.zip'],
    # spider.lua water_assets (create_water): the spider_water bank and build, and the spider_water_water bank and build
    # amphibiouscreature switches to in the ocean.
    'spider_water': ['spider_water.zip', 'spider_water_water.zip'],
    # spider_mutators.lua MakeMutatorFn("water"): mutator_extra_data sets the spider_water_mutator bank and build; the
    # other mutators' shared spider_mutators archive belongs to the other prefabs.
    'mutator_water': ['spider_water_mutator.zip'],
    # rook.lua assets (MakeRook("rook")): the rook bank in rook.zip and, for the stun states, rook_attacks.zip; rook_build;
    # and CreateGroundFx's ground_breaking bank and build ; rook_nightmare.zip is the build of rook_nightmare.
    'rook': ['rook.zip', 'rook_build.zip', 'rook_nightmare.zip', 'rook_attacks.zip', 'ground_chunks_breaking.zip'],
    # dragonfly.lua assets: the dragonfly bank split over two archives and the four builds.
    'dragonfly': ['dragonfly_basic.zip', 'dragonfly_actions.zip', 'dragonfly_build.zip', 'dragonfly_fire_build.zip',
                  'dragonfly_yule_build.zip', 'dragonfly_fire_yule_build.zip'],
    # beequeen.lua assets: the bee_queen bank split over two archives and its build.
    'beequeen': ['bee_queen_basic.zip', 'bee_queen_actions.zip', 'bee_queen_build.zip'],
    # beeguard.lua assets: the bee_guard bank, its build and the puffy one of a guard sent at a target.
    'beeguard': ['bee_guard.zip', 'bee_guard_build.zip', 'bee_guard_puffy_build.zip'],
    # honey_trail.lua: one archive holds the bank and the build.
    'honey_trail': ['honey_trail.zip'],
    # fireringfx.lua: the ground pound's ring, bank and build dragonfly_ring_fx.
    'fireringfx': ['dragonfly_ring_fx.zip'],
    # lavae.lua: one archive holds the bank and the build.
    'lavae': ['lavae.zip'],
    # fruitfly.lua friendlyassets: the fruitfly bank and the friendly build (the evil builds are the lord's and minion's).
    'friendlyfruitfly': ['fruitfly.zip', 'fruitfly_good.zip'],
    # fruitfly.lua fn and minifn: the lord and the minions he summons.
    'lordfruitfly': ['fruitfly.zip', 'fruitfly_evil.zip', 'fruitfly_evil_minion.zip'],
    # lunarthrall_plant.lua assets: the lunarthrall_plant bank (and its flame) in the front archive and the
    # lunarthrall_plant_back bank in the back one.
    'lunarthrall_plant': ['lunarthrall_plant_front.zip', 'lunarthrall_plant_back.zip'],
    # lunarthrall_plant.lua vineassets: each archive holds the vine bank and build of its name.
    'lunarthrall_plant_vine_end': ['lunarthrall_plant_vine.zip', 'lunarthrall_plant_vine_big.zip'],
    # bishop.lua assets (MakeBishop("bishop")): the bishop bank, which also holds bishop_targeting_fx's reticule and its
    # build; bishop_build; and CreateShotSegFx's bishop_attack.
    'bishop': ['bishop.zip', 'bishop_build.zip', 'bishop_nightmare.zip', 'bishop_attack.zip'],
    # knight.lua assets (MakeKnight("knight")): the knight bank and knight_build, and knight_nightmare's build
    # (the yoth builds are another prefab's).
    'knight': ['knight.zip', 'knight_build.zip', 'knight_nightmare.zip'],
    # nightmarecreature.lua ruinsnightmare and ruinsnightmare_horn_attack.lua: one archive holds the shadowcreature3 bank
    # and build.
    'ruinsnightmare': ['shadow_insanity3_basic.zip'],
    'klaus_sack': ['klaus_bag.zip'],
    # deer.lua assets, and unshackle_assets of the deer_growantler_fx it spawns.
    'deer': ['deer_build.zip', 'deer_basic.zip', 'deer_action.zip', 'deer_unshackle.zip'],
    # shadowthrall_horns.lua assets: the horns bank and build, and the wings archive its flame and fabric FX play.
    'shadowthrall_horns': ['shadow_thrall_horns.zip', 'shadow_thrall_wings.zip'],
    # shadowthrall_hands.lua assets: the hands bank and build, and the wings archive its flame and fabric FX play.
    'shadowthrall_hands': ['shadow_thrall_hands.zip', 'shadow_thrall_wings.zip'],
    # bishop_charge.lua bishop_charge2_fx: the hit and its ground projection.
    'bishop_charge': ['wx78_taser_blast_fx.zip'],
    # hound.lua assets, as hound and moonhound use them: the hound bank in hound_basic.zip, hound_water in
    # hound_basic_water.zip and the hound_ocean build of both; firehound has hound_red_ocean, icehound hound_ice_ocean
    # and mutatedhound hound_mutated.
    'hound': ['hound_basic.zip', 'hound_basic_water.zip', 'hound_ocean.zip', 'hound_red_ocean.zip', 'hound_ice_ocean.zip',
              'hound_mutated.zip'],
    # corpses_defs.lua's hound: the clips of its corpse and of the hound that rises from it; the build is the dead one's.
    'corpses_defs': ['hound_basic_transformation.zip'],
    # warglet.lua: the same banks with its own build.
    'warglet': ['hound_basic.zip', 'hound_basic_water.zip', 'hound_warglet.zip'],
    # warg.lua MakeWarg: bank warg from warg_actions.zip, and the plain warg's own build.
    'warg': ['warg_actions.zip', 'warg_build.zip'],
    'monkey': ['kiki_basic.zip', 'kiki_nightmare_skin.zip'],
    # nitre_formation.lua: the crystal bank and build in one archive, spawned by pond_cave.
    'nitre_formation': ['pond_nitrecrystal.zip'],
    # marsh_plant.lua: the marsh_plant and pond_algae art, the latter spawned by pond_cave.
    'marsh_plant': ['marsh_plant.zip', 'pond_plant_cave.zip'],
    # monkeybarrel.lua: the barrel bank and the monkey_barrel build in one archive.
    'monkeybarrel': ['monkey_barrel.zip'],
    # resurrectionstone.lua: the stone bank/build and the client light FX archive.
    'resurrectionstone': ['resurrection_stone.zip', 'resurrection_stone_fx.zip'],
    # daywalker_pillar.lua: the pillar bank/build and the hole archive.
    'daywalker_pillar': ['daywalker_pillar.zip', 'daywalker_hole.zip'],
    # rock_ice.lua, and rock_ice_temperature.lua and sharkboi_ice_hazard.lua: one archive holds the ice_boulder bank and build.
    'rock_ice': ['ice_boulder.zip'],
    # ice_puddle.lua and ice_splash.lua, the ice's child and its melt fx: one archive each for the bank and the build.
    'ice_puddle': ['ice_puddle.zip'],
    'ice_splash': ['ice_splash.zip'],
    # shadow_leech.lua Asset("ANIM", "anim/shadow_leech.zip"): one archive holds the bank and the build.
    'shadow_leech': ['shadow_leech.zip'],
    # lunar_grazer.lua Asset("ANIM", "anim/lunar_grazer.zip"): the grazer, its core fx and debris share one archive.
    'lunar_grazer': ['lunar_grazer.zip'],
    # carpentry_station.lua Asset("ANIM", "anim/carpentry_station.zip"): one archive holds the bank and the build.
    'carpentry_station': ['carpentry_station.zip'],
    # rocks.lua rock_petrified_tree: the four size banks/builds.
    'rock_petrified_tree': ['petrified_tree.zip', 'petrified_tree_tall.zip', 'petrified_tree_short.zip',
                            'petrified_tree_old.zip'],
}
# skinprefabs.lua: mast_malbatross's and telebase's PREFAB_SKINS, each a dynamic build with its .dyn atlas package.
SKINS = ['mast_malbatross_tesla', 'mast_malbatross_wagstaff', 'telebase_crystal', 'telebase_hallowpylon', 'telebase_mystical']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    parser.add_argument("--prefab", choices=['livingtree', 'chessjunk', 'atrium_fence', 'bullkelp_plant', 'fossil_stalker',
                                                'moon_altar', 'statue_marble', 'statuemaxwell', 'sculptures', 'gargoyles', 'beehive', 'wasphive',
                                                'grassgekko', 'tentacle', 'lunarthrall_plant', 'lunarthrall_plant_vine_end', 'shadowtentacle', 'glommer', 'wormlight_plant', 'ocean_trawler',
                                                'catcoonden', 'slurtlehole', 'bee', 'punchingbag', 'moonstorm_spark', 'frog', 'spider', 'spider_warrior', 'spider_healer', 'spider_dropper', 'spider_spitter', 'spider_hider', 'spider_web_spit', 'spider_moon', 'moonspider_spike', 'mutator_water', 'spider_water', 'rook', 'bishop', 'bishop_charge', 'ruinsnightmare', 'lavae', 'friendlyfruitfly', 'lordfruitfly', 'dragonfly', 'fireringfx', 'knight', 'shadowthrall_horns', 'shadowthrall_hands', 'hound', 'corpses_defs', 'warg', 'warglet', 'rocky', 'slurtle', 'snurtle', 'worm', 'leif', 'monkey',
                                                'nitre_formation', 'marsh_plant', 'monkeybarrel', 'flower_evil', 'bunnyman', 'pigman', 'merm', 'resurrectionstone', 'rock_petrified_tree', 'daywalker_pillar', 'support_pillar', 'weed_forgetmelots', 'nutrients_overlay', 'nightmarefissure', 'nightmarelightfx', 'klaus_sack', 'deer', 'rock_ice', 'ice_puddle', 'ice_splash', 'shadow_leech', 'carpentry_station', 'lunar_forge', 'dead_sea_bones', 'driftwood_trees', 'hambat', 'beequeen', 'beeguard', 'honey_trail'])
    args = parser.parse_args()
    target = Path(__file__).resolve().parents[3] / 'public/dst/data'
    selected = ASSETS if args.prefab is None else {args.prefab: ASSETS[args.prefab]}
    for prefab, archives in selected.items():
        lua_name = 'fossil_mound' if prefab == 'fossil_stalker' else 'rocks' if prefab == 'rock_petrified_tree' else 'spider_mutators' if prefab == 'mutator_water' else 'slurtle' if prefab == 'snurtle' else 'spider' if prefab in ('spider_warrior', 'spider_healer', 'spider_dropper', 'spider_spitter', 'spider_hider', 'spider_moon', 'spider_water') else 'weed_plants' if prefab == 'weed_forgetmelots' else 'fruitfly' if prefab in ('friendlyfruitfly', 'lordfruitfly') else 'nightmarecreature' if prefab == 'ruinsnightmare' else 'lunarthrall_plant' if prefab == 'lunarthrall_plant_vine_end' else prefab
        lua = (args.source / f'databundles/scripts_unpacked/scripts/prefabs/{lua_name}.lua').read_text()
        for archive in archives:
            relative = Path('anim') / archive
            # pillar.lua's makeassetlist builds each path from the name its pillar() call passes.
            templated = any(f'"anim/"..{name}..".zip"' in lua for name in ('name', 'build', 'bank')) and f'"{relative.stem}"' in lua
            # sculptures.lua: makesculpture(name, ...) declares "anim/sculpture_"..name..".zip".
            templated = templated or (prefab == 'sculptures' and '"anim/sculpture_"..name..".zip"' in lua
                                      and f'makesculpture("{relative.stem.removeprefix("sculpture_")}",' in lua)
            # gargoyles.lua makegargoyle builds both paths of a statue from data.name.
            if prefab == 'gargoyles' and not templated and relative.stem not in ('sculpture_fx', 'petrified_tree_fx'):
                name, build, _ = relative.stem.removeprefix('sculpture_').partition('_moonrock_build')
                templated = f'"anim/sculpture_"..data.name.."{build}.zip"' in lua and f'name = "{name}",' in lua
            # nightmarecreature.lua MakeShadowCreature declares "anim/"..data.build..".zip"; its data rows name the build.
            templated = templated or (prefab == 'ruinsnightmare' and '"anim/"..data.build..".zip"' in lua
                                      and f'build = "{relative.stem}"' in lua)
            # weed_plants.lua MakeWeed declares "anim/"..weed_def.build..".zip"; weed_defs.lua names the build.
            if prefab == 'weed_forgetmelots':
                defs = (args.source / 'databundles/scripts_unpacked/scripts/prefabs/weed_defs.lua').read_text()
                templated = '"anim/"..weed_def.build..".zip"' in lua and f'{{build = "{relative.stem}"' in defs
            # forest.lua preloads the common water symbols used by AddDefaultRippleSymbols.
            declared_in = lua
            if prefab == 'bullkelp_plant' and archive == 'swimming_ripple.zip':
                declared_in = (args.source / 'databundles/scripts_unpacked/scripts/prefabs/forest.lua').read_text()
            if prefab == 'moon_altar' and archive in ('moon_altar_link_fx.zip', 'shock_fx.zip'):
                # prefabs/fx.lua builds the animation asset path from the fx.lua entry's build.
                fx = (args.source / 'databundles/scripts_unpacked/scripts/fx.lua').read_text()
                templated = archive == 'moon_altar_link_fx.zip' and 'build ="moon_altar_link_fx"' in fx \
                    or archive == 'shock_fx.zip' and 'build = "shock_fx"' in fx
            if f'"{relative.as_posix()}"' not in declared_in and not templated:
                raise ValueError(f'{relative} is not declared by {prefab}.lua')
            data = (args.source / relative).read_bytes()
            output = target / relative
            if args.check:
                if not output.is_file() or output.read_bytes() != data:
                    raise ValueError(f'{output} differs from source')
            else:
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_bytes(data)
    if args.prefab == 'livingtree':
        # MakeSnowCoveredPristine and MakeLarge/MediumBurnable reuse these source archives.
        for path in ('anim/snow.zip', 'anim/fire.zip'):
            data = (args.source / path).read_bytes()
            output = target / path
            if args.check:
                if not output.is_file() or output.read_bytes() != data:
                    raise ValueError(f'{output} differs from source')
            else:
                output.write_bytes(data)
        print(f'{"Checked" if args.check else "Imported"} 3 livingtree animation archives')
        return
    if args.prefab is not None:
        print(f'{"Checked" if args.check else "Imported"} {len(ASSETS[args.prefab])} {args.prefab} animation archives')
        return
    skin_lua = (args.source / 'databundles/scripts_unpacked/scripts/prefabs/skinprefabs.lua').read_text()
    with zipfile.ZipFile(args.source / 'databundles/anim_dynamic.zip') as bundle:
        for skin in SKINS:
            if f'CreatePrefabSkin("{skin}",' not in skin_lua:
                raise ValueError(f'{skin} is not a source skin')
            for relative, data in ((Path(f'anim/dynamic/{skin}.zip'), bundle.read(f'anim/dynamic/{skin}.zip')),
                                   (Path(f'anim/dynamic/{skin}.dyn'), (args.source / f'anim/dynamic/{skin}.dyn').read_bytes())):
                output = target / relative
                if args.check:
                    if not output.is_file() or output.read_bytes() != data:
                        raise ValueError(f'{output} differs from source')
                else:
                    output.parent.mkdir(parents=True, exist_ok=True)
                    output.write_bytes(data)
    # Audit every source stalagmite and moon glass bank/pose without rendering every prefab ID and rock_type.
    check_clips = runpy.run_path(str(Path(__file__).with_name('static-ground-items.py')))['check_animation_clips']
    art = {f'{bank}/{clip}': {'animationArchive': f'{bank}.zip', 'bank': bank, 'animation': clip}
           for bank, clips in [('cave_hole', ['idle']), ('pillar_ruins', ['idle', 'hit']), ('rock_stalagmite', ['full', 'med', 'low']),
                               *((bank, ['full', 'med', 'low']) for bank in
                                 ('moonglass_rock', 'moonglass_rock2', 'moonglass_rock3', 'moonglass_rock4')),
                               ('rock_stalagmite_tall', [stage + suffix for stage in ['full', 'med', 'low']
                                                       for suffix in ['_1', '_2']])]
           for clip in clips}
    # Every bank and clip the ported pillars' Lua names. pillar_vault's bank is in an archive of another name.
    art |= {f'{bank}/{clip}': {'animationArchive': f'{bank}.zip', 'bank': bank, 'animation': clip}
            for bank, clips in [*((bank, ['idle'])
                                  for bank in ('pillar_cave', 'pillar_cave_flintless', 'pillar_cave_rock', 'pillar_algae',
                                               'pillar_archive', 'pillar_archive_broken')),
                                ('pillar_atrium', ['idle', 'idle_active']),
                                ('pillar_monkey', [f'idle{id}{move}' for id in range(1, 5) for move in ('', '_move')])]
            for clip in clips}
    art |= {f'pillar_vault/{clip}': {'animationArchive': 'pillar_vault_deep.zip', 'bank': 'pillar_vault', 'animation': clip}
            for clip in ['idle_upper', 'idle_lower', 'idle_upper_capped', 'idle_upper_capped_2', 'idle_upper_broken']}
    # tentacle_pillar.lua: the clips its fn, OnHit, OnEmerge and OnDeath play; hit_hole and idle_hole are the hole's.
    art |= {f'tentaclepillar/{clip}': {'animationArchive': 'tentacle_pillar.zip', 'bank': 'tentaclepillar', 'animation': clip}
            for clip in ['idle', 'hit', 'emerge', 'retract']}
    # moon_fissure.lua fn's loop and delayed_transition's clip, and its moon_fissure_fx child's.
    art |= {f'moon_fissure/{clip}': {'animationArchive': 'moon_fissure.zip', 'bank': 'moon_fissure', 'animation': clip}
            for clip in ['crack_idle', 'transition']}
    art |= {f'moon_fissure_fx/{clip}': {'animationArchive': 'moon_fissure_fx.zip', 'bank': 'moon_fissure_fx', 'animation': clip}
            for clip in ['crack_idle', 'transition']}
    # watertree_pillar.lua: fn's idle loop, and root_ripple / root_shadow of its unported ripples and roots children.
    art |= {f'oceantree_pillar/{clip}': {'animationArchive': 'oceantree_pillar.zip', 'bank': 'oceantree_pillar', 'animation': clip}
            for clip in ['idle', 'root_ripple', 'root_shadow']}
    # oceantree.lua: every stage bank's anims table and its ripples / roots children, each stage's grow clip, and
    # the tall bank's enrichment and pillar clips.
    oceantree_clips = ['sway1_loop', 'sway2_loop', 'chop', 'fallleft', 'fallright', 'stump', 'burning_loop', 'burnt',
                       'chop_burnt', 'idle_chop_burnt', 'root_ripple', 'root_shadow']
    art |= {f'oceantree_{stage}/{clip}': {'animationArchive': f'oceantree_{stage}.zip', 'bank': f'oceantree_{stage}', 'animation': clip}
            for stage, clips in [('short', [*oceantree_clips, 'grow_seed_to_short', 'grow_tall_to_short']),
                                 ('normal', [*oceantree_clips, 'grow_short_to_normal']),
                                 ('tall', [*oceantree_clips, 'grow_normal_to_tall', 'gooped', 'ungooped', 'grow_tall_to_pillar'])]
            for clip in clips}
    # oceantree_pillar.lua: every clip it plays: fn's idle, the ripples' root_ripple, the roots' root_shadow, the leaves'
    # leaf_fall_ground and leaf_fall_water, and those of the unported OnSprout, chop_tree, chop_down_tree and OnBurnt.
    art |= {f'oceantree_pillar_small/{clip}': {'animationArchive': 'oceantree_pillar_small.zip',
                                               'bank': 'oceantree_pillar_small', 'animation': clip}
            for clip in ['idle', 'grow_tall_to_pillar', 'chop', 'fall', 'burnt', 'root_ripple', 'root_shadow',
                         'leaf_fall_ground', 'leaf_fall_water']}
    # oceanvine.lua: every clip it plays.
    art |= {f'oceanvine/{clip}': {'animationArchive': 'oceanvine.zip', 'bank': 'oceanvine', 'animation': clip}
            for clip in ['idle_fruit', 'idle_nofruit', 'fruit_grow', 'harvest', 'spawn', 'burn', 'fall_land', 'fall_ocean']}
    # oceanvine_deco.lua: idle_1..idle_6 by animnum.
    art |= {f'vine_rainforest_border/idle_{n}': {'animationArchive': 'waterforest_vines.zip', 'bank': 'vine_rainforest_border',
                                                 'animation': f'idle_{n}'} for n in range(1, 7)}
    # atrium_overgrowth.lua: fn's only clip.
    art |= {'atrium_overgrowth/idle': {'animationArchive': 'atrium_overgrowth.zip', 'bank': 'atrium_overgrowth', 'animation': 'idle'}}
    # atrium_rubble.lua: SetAnimId's idle1 / idle2.
    art |= {f'atrium_rubble/idle{n}': {'animationArchive': 'atrium_rubble.zip', 'bank': 'atrium_rubble', 'animation': f'idle{n}'}
            for n in (1, 2)}
    # reeds.lua: fn's idle loop and the picking / picked / grow clips of its pickable callbacks.
    art |= {f'grass/{clip}': {'animationArchive': 'grass.zip', 'bank': 'grass', 'animation': clip}
            for clip in ['idle', 'picking', 'picked', 'grow']}
    # flower_evil.lua: fn's random draw from `names`.
    art |= {f'flowers_evil/f{n}': {'animationArchive': 'flowers_evil.zip', 'bank': 'flowers_evil', 'animation': f'f{n}'}
            for n in range(1, 9)}
    # mast.lua: every clip the mast_malbatross bank plays: fn's closed, on_hit's open2_hit / open_loop / closed_hit,
    # onbuilt's place, and mast.lua's SailFurled / SailUnfurled / UnfurlSail / OnUpdate knots and opens.
    for archive, clips in [('boat_mast_malbatross_wip.zip', ['closed', 'closed_hit', 'open2_hit', 'place']),
                           ('boat_mast_malbatross_knots_wip.zip', ['knot_tie', 'knot_release']),
                           ('boat_mast_malbatross_opens_wip.zip', ['open_loop', 'open_pre', 'open_pst'])]:
        art |= {f'mast_malbatross/{clip}': {'animationArchive': archive, 'bank': 'mast_malbatross', 'animation': clip} for clip in clips}
    # rope_bridge.lua: every clip rope_bridge_fx and its ropes play, including the unported shake and break branches.
    art |= {f'rope_bridge/{clip}': {'animationArchive': 'rope_bridge.zip', 'bank': 'rope_bridge', 'animation': clip}
            for clip in ['bridge_place', 'bridge_idle', 'bridge_shake', *(f'break_{n}' for n in range(1, 4)),
                         *(f'rope_{state}_{n}' for state in ('place', 'support', 'shake', 'break') for n in range(1, 5))]}
    # support_pillar.lua: every clip of the support_pillar bank, the pillar's levelled idle / hit / quake / repair clips,
    # build and collapse, the scaffold's scaffold / place / scaffold_hit and the debris fx's collapse_top / hit_debris /
    # quake_debris, though only the pillar is ported.
    art |= {f'support_pillar/{clip}': {'animationArchive': 'support_pillar.zip', 'bank': 'support_pillar', 'animation': clip}
            for clip in [*(f'idle{state}{suffix}' for state in ('', '_hit', '_quake', '_repair') for suffix in ('', '_1', '_2', '_3')),
                         'idle_4', 'build', 'collapse', 'scaffold', 'place', 'scaffold_hit', 'collapse_top', 'hit_debris', 'quake_debris']}
    # support_pillar.lua CreateHelperRadiusCircle.
    art['firefighter_placement/idle'] = {'animationArchive': 'firefighter_placement.zip',
                                          'bank': 'firefighter_placement', 'animation': 'idle'}
    # nutrients_overlay.lua: UpdateMoisture's SetPercent("anim", percent).
    art['farm_soil_moisture/anim'] = {'animationArchive': 'farm_soil_moisture.zip', 'bank': 'farm_soil_moisture',
                                      'animation': 'anim'}
    # oasislake.lua: fn's idle, OnIsWetChanged's wet / dry_pre / dry_idle and TryFillLake's dry_pst, and splash.zip's clip.
    art |= {f'oasis_tile/{clip}': {'animationArchive': 'oasis_tile.zip', 'bank': 'oasis_tile', 'animation': clip}
            for clip in ['idle', 'wet', 'dry_pre', 'dry_idle', 'dry_pst']}
    art |= {'splash/splash': {'animationArchive': 'splash.zip', 'bank': 'splash', 'animation': 'splash'}}
    # beehive.lua / wasphive.lua: fn's cocoon_small, OnHit's cocoon_small_hit, OnKilled's cocoon_dead and
    # OnFreeze / OnThaw's frozen / frozen_loop_pst (the wasp hive's bank holds them too, though it never freezes).
    art |= {f'{bank}/{clip}': {'animationArchive': f'{bank}.zip', 'bank': bank, 'animation': clip}
            for bank in ('beehive', 'wasphive')
            for clip in ['cocoon_small', 'cocoon_small_hit', 'cocoon_dead', 'frozen', 'frozen_loop_pst']}
    # SGlightninggoat.lua: every clip its states play, from the basic archive (idle, walk, frozen) and the actions archive.
    art |= {f'lightning_goat/{clip}': {'animationArchive': archive, 'bank': 'lightning_goat', 'animation': clip}
            for archive, clips in [('lightning_goat_basic.zip', ['idle_loop', 'walk_pre', 'walk', 'walk_pst', 'frozen',
                                                                 'frozen_loop_pst']),
                                   ('lightning_goat_actions.zip', ['bleet', 'taunt_pre', 'taunt', 'taunt_pst', 'trans', 'shock',
                                                                   'shock_pst', 'atk', 'hit', 'death', 'death_2', 'sleep_pre',
                                                                   'sleep_loop', 'sleep_pst'])]
            for clip in clips}
    # nightmarefissure.lua: every clip the states play; idle_open_rift is played on nightmare_crack_upper alone.
    art |= {f'{bank}/{clip}': {'animationArchive': f'{bank}.zip', 'bank': bank, 'animation': clip}
            for bank in ('nightmare_crack_upper', 'nightmare_crack_upper_fx', 'nightmare_crack_ruins',
                         'nightmare_crack_ruins_fx', 'fissure_grottowar', 'fissure_grottowarfx')
            for clip in ['idle_closed', 'open_1', 'open_2', 'idle_open', 'close_1', 'close_2',
                         *(['idle_open_rift'] if bank == 'nightmare_crack_upper' else [])]}
    # telebase.lua: every clip of the staff_purple_base_ground bank: commonfn's idle and the scrapbook pose.
    art |= {f'staff_purple_base_ground/{clip}': {'animationArchive': 'staff_purple_base_ground.zip',
                                                 'bank': 'staff_purple_base_ground', 'animation': clip}
            for clip in ['idle', 'scrapbook']}
    # shadow_forge.lua: every clip of the shadow_forge bank. onhit's PlayAnimation("hit_close") names no clip the bank has
    # (it holds hit_closed), so the audit lists the bank's own clips.
    art |= {f'shadow_forge/{clip}': {'animationArchive': 'shadow_forge.zip', 'bank': 'shadow_forge', 'animation': clip}
            for clip in ['idle', 'place', 'use', 'kit', 'hit_open', 'hit_closed', 'proximity_pre', 'proximity_loop',
                         'proximity_pst']}
    # spiderden.lua: every clip of the spider_cocoon bank, including the unported queen, hit, death, freeze, shave and
    # bedazzle branches.
    art |= {f'spider_cocoon/{clip}': {'animationArchive': 'spider_cocoon.zip', 'bank': 'spider_cocoon', 'animation': clip}
            for clip in ['cocoon_dead', 'cocoon_enter', 'cocoon_large', 'cocoon_large_bedazzled', 'cocoon_large_burst',
                         'cocoon_large_burst_pst', 'cocoon_large_hit', 'cocoon_large_hit_combat', 'cocoon_medium',
                         'cocoon_medium_bedazzled', 'cocoon_medium_hit', 'cocoon_medium_hit_combat', 'cocoon_sleep_loop',
                         'cocoon_small', 'cocoon_small_bedazzled', 'cocoon_small_hit', 'cocoon_small_hit_combat',
                         'frozen_large', 'frozen_loop_pst_large', 'frozen_loop_pst_medium', 'frozen_loop_pst_small',
                         'frozen_medium', 'frozen_small', 'grow_medium_to_large', 'grow_sac_to_small',
                         'grow_small_to_medium', 'shave_large_to_medium', 'shave_medium_to_small']}
    # seastack.lua: every clip of the water_rock01 bank; UpdateArt plays <stackid>_full / _low, and _med is kept although
    # no source sets has_medium_state.
    art |= {f'water_rock01/{clip}': {'animationArchive': 'water_rock_01.zip', 'bank': 'water_rock01', 'animation': clip}
            for clip in [*(f'{stack}_{part}' for stack in range(1, 6) for part in ('emerge', 'full', 'low')),
                         '1_med', '2_med', '4_med', 'hit_fx']}
    check_clips(art, {}, args.source)
    print(f'{"Checked" if args.check else "Imported"} {sum(map(len, ASSETS.values()))} animation/build archives and {len(SKINS)} skin builds')


if __name__ == '__main__':
    main()
