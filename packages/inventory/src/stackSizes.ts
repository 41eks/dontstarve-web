/** tuning.lua: the stackable.maxsize that item prefabs set. One that sets none keeps stackable.lua 28, MEDITEM. */
export const STACK_SIZE_MEDITEM = 20;
const STACK_SIZE_LARGEITEM = 10;
export const STACK_SIZE_SMALLITEM = 40;
const STACK_SIZE_TINYITEM = 60;
const STACK_SIZE_PELLET = 120;

const sized = (size: number, items: string): readonly (readonly [string, number])[] =>
  items.split(/\s+/).map(id => [id, size] as const);

/** The items whose prefab sets another size than STACK_SIZE_MEDITEM or has no stackable, by prefab ID. */
export const STACK_SIZES: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries([
    ...sized(
      STACK_SIZE_PELLET,
      `slingshotammo_dreadstone slingshotammo_freeze slingshotammo_gelblob slingshotammo_gold
       slingshotammo_gunpowder slingshotammo_honey slingshotammo_horrorfuel slingshotammo_lunarplanthusk
       slingshotammo_marble slingshotammo_moonglass slingshotammo_poop slingshotammo_purebrilliance
       slingshotammo_rock slingshotammo_scrapfeather slingshotammo_slow slingshotammo_stinger
       slingshotammo_thulecite`,
    ),
    ...sized(STACK_SIZE_TINYITEM, `carnival_prizeticket`),
    ...sized(
      STACK_SIZE_SMALLITEM,
      `acorn acorn_cooked ash asparagus asparagus_cooked asparagus_seeds asparagussoup baconeggs bananajuice
       bananapop bandage bandage_butterflywings barnaclepita barnaclestuffedfishhead barnaclesushi
       barnaclinguine beardhair beefalofeed beefalotreat beefalowool beeswax berries berries_cooked
       berries_juicy berries_juicy_cooked bird_egg bird_egg_cooked blackflag blue_cap blue_cap_cooked bluegem
       bonestew bunnystew butter butterflymuffin butterflywings cactus_flower cactus_meat cactus_meat_cooked
       californiaroll carnival_gametoken carnivalfood_corntea carrot carrot_cooked carrot_seeds cave_banana
       cave_banana_cooked ceviche charcoal compostwrap cookedsmallmeat coolant corn corn_cooked corn_seeds
       cutgrass cutlichen cutreeds dragonfruit dragonfruit_cooked dragonfruit_seeds dragonpie dreadstone
       durian_cooked durian_seeds eggplant_cooked eggplant_seeds feather_canary feather_crow feather_robin
       feather_robin_winter fig fig_cooked figatoni figkabab firecrackers fireflies firenettles_dried
       fishsticks fishtacos flint flowersalad foliage foliage_dried forgetmelots forgetmelots_dried
       fossil_piece frogfishbowl frogglebunwich froglegs froglegs_cooked frognewton frozenbananadaiquiri fruitmedley furtuft
       garlic garlic_cooked garlic_seeds gears ghostflower goatmilk green_cap green_cap_cooked greengem
       guacamole gunpowder healingsalve healingsalve_acid healingsalve_fumarole hermithouse_ornament honey
       honeyham honeynuggets horrorfuel hotchili houndstooth ice icecream jammypreserves jellybean justeggs
       kabobs kelp kelp_cooked kelp_dried koalefig_trunk leafloaf leafymeatburger leafymeatsouffle lifeinjector
       lightbulb lobsterbisque lobsterdinner mandrake mandrakesoup manrabbit_tail marble marblebean
       mashedpotatoes meatballs meatysalad milkywhites monsterlasagna moon_cap moon_cap_cooked
       moon_tree_blossom moon_tree_blossom_dried moonbutterflywings moonglass moonglass_charged moonrocknugget
       mosquitomermsalve nightmarefuel nitre oceanfishingbobber_ball oceanfishingbobber_canary
       oceanfishingbobber_crow oceanfishingbobber_goose oceanfishingbobber_malbatross oceanfishingbobber_oval
       oceanfishingbobber_robin oceanfishingbobber_robin_winter oceanfishinglure_hermit_drowsy
       oceanfishinglure_hermit_heavy oceanfishinglure_hermit_rain oceanfishinglure_hermit_snow
       oceanfishinglure_spinner_blue oceanfishinglure_spinner_green oceanfishinglure_spinner_red
       oceanfishinglure_spoon_blue oceanfishinglure_spoon_green oceanfishinglure_spoon_red onion onion_cooked
       onion_seeds opalpreciousgem orangegem papyrus pepper pepper_cooked pepper_seeds pepperpopper perogies
       petals petals_dried petals_evil petals_evil_dried phlegm pig_token pigskin pinecone pomegranate
       pomegranate_cooked pomegranate_seeds potato potato_cooked potato_seeds potatotornado powcake
       pumpkin_cooked pumpkin_seeds pumpkincookie purebrilliance purplegem ratatouille red_cap red_cap_cooked
       redgem refined_dust rock_avocado_fruit rock_avocado_fruit_ripe rock_avocado_fruit_ripe_cooked
       rock_avocado_fruit_sprout rocks rottenegg royal_jelly salsa saltrock scandata scrapbook_page
       seafoodgumbo seeds seeds_cooked sewing_tape shroombait shroomcake silk slurper_pelt slurtle_shellpieces
       slurtleslime smallmeat smallmeat_dried spice_chili spice_garlic spice_salt spice_sugar spoiled_fish
       spoiled_fish_small spoiled_food steelwool stinger stuffedeggplant succulent_picked
       succulent_picked_dried surfnturf sweettea taffy talleggs tentaclespots thulecite_pieces tillweed
       tillweed_dried tillweedsalve tomato tomato_cooked tomato_seeds trailmix trinket_1 trinket_10 trinket_11
       trinket_12 trinket_13 trinket_14 trinket_15 trinket_16 trinket_17 trinket_18 trinket_19 trinket_2
       trinket_20 trinket_21 trinket_22 trinket_23 trinket_24 trinket_25 trinket_26 trinket_27 trinket_28
       trinket_29 trinket_3 trinket_30 trinket_31 trinket_32 trinket_33 trinket_34 trinket_35 trinket_36
       trinket_37 trinket_38 trinket_39 trinket_4 trinket_40 trinket_41 trinket_42 trinket_43 trinket_44
       trinket_45 trinket_46 trinket_5 trinket_6 trinket_7 trinket_8 trinket_9 turkeydinner twigs unagi
       veggieomlet vegstinger voltgoatjelly waffles wagpunk_bits watermelon_cooked watermelon_seeds watermelonicle waxpaper
       wetgoop willow_ember winter_ornament_boss_hermithouse winter_ornament_boss_pearl wintersfeastfuel woby_treat
       wortox_soul yellowgem yotb_pattern_fragment_1 yotb_pattern_fragment_2 yotb_pattern_fragment_3 yotp_food1
       yotp_food2 yotp_food3 yotr_food1 yotr_food2 yotr_food3 yotr_food4 yotr_token`,
    ),
    ...sized(
      STACK_SIZE_LARGEITEM,
      `bearger_fur boards carnivalcannon_confetti_kit carnivalcannon_sparkle_kit carnivalcannon_streamer_kit
       carnivaldecor_banner_kit carnivaldecor_eggride1_kit carnivaldecor_eggride2_kit carnivaldecor_eggride3_kit
       carnivaldecor_eggride4_kit carnivaldecor_eggride5_kit carnivaldecor_eggride6_kit carnivaldecor_lamp_kit
       carnivaldecor_plant_kit cutstone deerclops_eyeball dragon_scales dug_berrybush2 dug_berrybush_juicy
       gelblob_bottle ipecacsyrup leif_idol lightninggoathorn lureplantbulb minisign_item minotaurhorn
       moonstorm_static_catcher rope_bridge_kit shroom_skin spidereggsack townportaltalisman transistor
       trap_fumarole treegrowthsolution voidcloth_kit wagboss_robot_creation_parts wagpunkbits_kit walrus_tusk
       wereitem_beaver wereitem_goose wereitem_moose winona_machineparts_1 winona_machineparts_2 wormlight
       wx78_drone_delivery_item wx78_drone_delivery_small_item`,
    ),
    // These prefabs add an inventoryitem and no stackable.
    ...sized(
      1,
      `abigail_flower alterguardianhatshard amulet anchor_item archive_resonator_item armor_bramble
       armor_carrotlure armor_lunarplant armor_lunarplant_husk armor_sanity armor_voidcloth armordragonfly
       armordreadstone armorgrass armormarble armorruins armorslurper armorsnurtleshell armorwagpunk armorwood
       balloon balloonparty balloons_empty balloonspeed balloonvest batbat battlesong_container
       battlesong_durability battlesong_fireresistance battlesong_healthgain battlesong_instant_panic
       battlesong_instant_revive battlesong_instant_taunt battlesong_lunaraligned battlesong_sanityaura
       battlesong_sanitygain battlesong_shadowaligned beargerfur_sack beargervest bedroll_furry beef_bell
       beemine beeswax_spray birdtrap blueamulet bluemooneye boat_cannon_kit boat_grass_item boat_magnet_beacon
       boat_magnet_kit boat_rotator_kit boatrace_checkpoint_throwable_deploykit
       boatrace_seastack_throwable_deploykit boatrace_start_throwable_deploykit bodypillow_beefalowool
       bodypillow_kelp bodypillow_petals bodypillow_steelwool book_bees book_birds book_brimstone book_fire
       book_fish book_horticulture book_horticulture_upgraded book_light book_light_upgraded
       book_research_station book_sleep book_temperature book_tentacles book_web boomerang brush canary_poisoned
       candybag cane carnival_plaza_kit carnival_prizebooth_kit carnival_seedpacket carnival_vest_a
       carnival_vest_b carnival_vest_c carnivaldecor_figure_kit carnivaldecor_figure_kit_season2
       carnivaldecor_figure_kit_season3 carnivalgame_feedchicks_kit carnivalgame_golfgame_kit_diy
       carnivalgame_golfgame_kit_easy carnivalgame_golfgame_kit_hard carnivalgame_golfgame_kit_medium
       carnivalgame_herding_kit carnivalgame_memory_kit carnivalgame_puckdrop_kit carnivalgame_shooting_kit
       carnivalgame_wheelspin_kit carpentry_blade_moonglass cattoy_mouse chesspiece_anchor_sketch
       chesspiece_beefalo_sketch chesspiece_butterfly_sketch chesspiece_carrat_sketch chesspiece_catcoon_sketch
       chesspiece_clayhound_sketch chesspiece_claywarg_sketch chesspiece_kitcoon_sketch
       chesspiece_manrabbit_sketch chesspiece_moon_sketch chesspiece_yotd_sketch chesspiece_yoth_sketch
       chesspiece_yots_sketch chester_eyebone chestupgrade_stacksize compass cookbook decor_centerpiece
       decor_flowervase decor_lamp decor_pictureframe decor_portraitframe deerclopseyeball_sentryward_kit
       desiccant desiccantboosted dragonboat_kit dragonboat_pack dumbbell dumbbell_bluegem dumbbell_gem
       dumbbell_golden dumbbell_heat dumbbell_marble dumbbell_redgem elixir_container eyeturret_item featherfan
       fence_rotator fertilizer firestaff floatinglantern flotationcushion fruitflyfruit fumarole_farm_hoe fumaroleaxe
       fumarolehammer fumarolepickaxe fumaroleshovel gelblob_storage_kit gestalt_cage gnarwail_horn
       grass_umbrella graveurn greenamulet hambat handpillow_beefalowool handpillow_kelp handpillow_petals
       handpillow_steelwool hawaiianshirt hermit_bundle_shells hermitcrab_relocation_kit hermitcrab_shell
       hermitcrabtea_firenettles hermitcrabtea_foliage hermitcrabtea_forgetmelots
       hermitcrabtea_moon_tree_blossom hermitcrabtea_petals hermitcrabtea_petals_evil
       hermitcrabtea_succulent_picked hermitcrabtea_tillweed horn houndstooth_blowpipe houndwhistle hutch_fishbowl icepack
       icestaff2 icestaff3 kitcoon_nametag kitcoondecor1_kit kitcoondecor2_kit kitcoonden_kit lavae_cocoon
       lighter lucy lunar_forge_kit malbatross_beak mapscroll mast_item mast_malbatross_item mast_yotd_item
       mastupgrade_lamp_item mastupgrade_lamp_item_yotd mastupgrade_lightningrod_item megaflare miniboatlantern
       minifan miniflare moonrockcrater moonrockidol moonstorm_static_item mosquitomusk
       multiplayer_portal_moonrock_constr_plans nightstick nonslipgrit nonslipgritboosted oar_driftwood
       ocean_trawler_kit oceanfish_small_9_inv oceanfishingrod orangeamulet orangemooneye panflute perdfan
       piggyback pocket_scale pocketwatch_dismantler pocketwatch_heal pocketwatch_portal pocketwatch_recall
       pocketwatch_revive pocketwatch_warp pocketwatch_weapon portableblender_item portablecookpot_item
       portablefirepit_item portablespicer_item portabletent_item premiumwateringcan pumpkin_lantern
       purpleamulet purplemooneye rabbitkinghorn raincoat redlantern reflectivevest reviver ruins_bat
       saddle_basic saddle_race saddle_shadow saddle_war saddle_wathgrithr saddlehorn security_pulse_cage
       security_pulse_cage_full seedpouch sewing_kit shadow_battleaxe shadow_beef_bell shadow_forge_kit
       shadowheart_infused shovel_lunarplant singingshell_octave3 slingshot slingshot_band_pigskin
       slingshot_band_tentacle slingshot_frame_bone slingshot_frame_gems slingshot_frame_wagpunk
       slingshot_frame_wagpunk_0 slingshot_handle_jelly slingshot_handle_silk slingshot_handle_sticky
       slingshot_handle_voidcloth slingshotammo_container slingshotmodkit soil_amender spear spear_wathgrithr
       spear_wathgrithr_lightning spicepack spider_repellent spider_whistle spiderden_bedazzler staff_lunarplant
       staff_tornado steeringwheel_item supertacklecontainer sweatervest sword_lunarplant tacklecontainer
       thulecitebugnet trap trap_bramble trap_teeth trunkvest_summer trunkvest_winter umbrella vault_orb
       vault_pillar_guard_constr_plans vault_pillar_guard_piece_1 vault_pillar_guard_piece_2
       vault_pillar_guard_piece_3 vaultrelic_bowl vaultrelic_planter vaultrelic_vase voidcloth_boomerang
       voidcloth_scythe voidcloth_umbrella w_radio wagboss_robot_constructionsite_kit walking_stick
       wathgrithr_shield waxwelljournal whip winona_battery_high_item winona_battery_low_item
       winona_catapult_item winona_remote winona_spotlight_item winona_storage_robot winona_telebrella
       winona_teleport_pad_item wolfgang_whistle wortox_nabbag wortox_reviver wortox_souljar
       wurt_swampitem_lunar wurt_swampitem_shadow wx78_drone_zap_remote wx78_gestalttrapper wx78_moduleremover
       wx78_scanner_item wx78module_bee wx78module_chess wx78module_cold wx78module_digestion wx78module_heat
       wx78module_light wx78module_light2 wx78module_maxhealth wx78module_maxhealth2 wx78module_maxhunger
       wx78module_maxhunger1 wx78module_maxsanity wx78module_maxsanity1 wx78module_movespeed
       wx78module_movespeed2 wx78module_music wx78module_nightvision wx78module_radar wx78module_screech
       wx78module_shielding wx78module_spin wx78module_stacksize wx78module_taser yellowamulet yotb_post_item
       yotb_sewingmachine_item yotb_stage_item yotc_carrat_gym_direction_item yotc_carrat_gym_reaction_item
       yotc_carrat_gym_speed_item yotc_carrat_gym_stamina_item yotc_carrat_race_checkpoint_item
       yotc_carrat_race_finish_item yotc_carrat_race_start_item yotc_carrat_scale_item yotc_seedpacket
       yotc_seedpacket_rare yotd_anchor_item yotd_oar yotd_steeringwheel_item yoth_chair_rocking_item
       yoth_knightstick yotr_decor_1_item yotr_decor_2_item yotr_fightring_kit yots_lantern_post_item`,
    ),
  ]),
);
