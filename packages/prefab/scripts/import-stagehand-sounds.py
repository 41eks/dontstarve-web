#!/usr/bin/env python3
"""Decode prefab FEV events and compare the mirrored PCM WAVs byte for byte."""

import argparse
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
ROOT = SCRIPT.parents[3]
DESTINATION = ROOT / 'public/dst/data/sound'
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
# Each prefab's (FEV project, events) pairs.
EVENTS_BY_PREFAB = {
    'trap': (('dontstarve', ('common/trap_close', 'common/trap_rustle')),),
    'moon_altar': (
        ('hookline_2', tuple(f'common/moon_alter/idol/{event}' for event in
                            ('place1', 'place2', 'place3', 'prox_pre', 'prox_pst', 'use', 'LP'))),
        ('moonstorm', ('common/moonstorm/spark_attack',)),
    ),
    'beehive': (('dontstarve', ('bee/bee_hive_LP', 'bee/beehive_hit', 'bee/beehive_destroy')),),
    'wasphive': (('dontstarve', ('bee/killerbee_hive_LP', 'bee/beehive_hit', 'bee/beehive_destroy')),),
    'fossil_stalker': (('dontstarve', ('creatures/together/fossil/repair',)),),
    'stagehand': (('dontstarve', tuple(f'creatures/together/stagehand/{event}' for event in ('hit', 'awake_pre', 'footstep'))),),
    'glasscutter': (('terraria1', ('skins/terraprisma_summon',)),),
    'atrium_fence': (('dontstarve', ('common/together/atrium/gate_spike', 'common/together/atrium/retract')),),
    'hotspring': (('turnoftides', tuple(f'common/together/water/hotspring/{event}'
                                       for event in ('refill', 'glassify', 'small_splash', 'bathbomb'))),),
    'nightmaregrowth': (('grotto', ('common/nightmare_growth/crack', 'common/nightmare_growth/grow')),),
    'nightlight': (('dontstarve', ('common/nightmareAddFuel', 'common/nightlight')),),
    'birdcage': (('dontstarve', ('creatures/together/canary/cough',)),),
    # mushroom_light.lua sounds_1 and sounds_2.
    'mushroom_light': (('dontstarve', tuple(f'common/together/mushroom_lamp/{event}' for event in (
        'lantern_1_on', 'craft_1', 'lantern_2_on', 'change_colour', 'craft_2'))),),
    # SGdeer.lua, deer.lua's hurt sound, and the chains of the gemmed deer, whose bells ring at the Winter's Feast alone.
    # common/deathpoof and the freeze sounds are common ones.
    'deer': (('dontstarve', tuple(f'creatures/together/deer/{event}' for event in (
        'footstep', 'footstep_run', 'curious', 'eat', 'hit', 'huff', 'scratch', 'grrr', 'swish', 'taunt', 'bodyfall',
        'bodyfall_2', 'chain', 'chain_idle'))),),
    # firesuppressor.lua and SGfiresuppressor.lua; fx.lua splash_snow_fx plays the impact of its snowball.
    'firesuppressor': (('dontstarve_DLC001', ('common/machine_fuel', *(f'common/firesupressor_{event}' for event in (
        'on', 'off', 'idle', 'chuff', 'warningbell', 'spin', 'shoot', 'craft', 'impact')))),),
    # nightstick.lua: its loop while it is held.
    'nightstick': (('dontstarve_DLC001', ('common/morningstar',)),),
    # winona_spotlight.lua, winona_battery_low.lua and SGwilson.lua's dismantling; the hit is the catapult's.
    'winona_spotlight': (
        ('dontstarve', ('common/together/catapult/hit', *(f'common/together/spot_light/{event}' for event in (
            'electricity', 'on', 'on_hum_LP', 'place', 'destroy')))),
        ('meta4', ('winona_spotlight/collapse', 'winona_spotlight/deploy')),
    ),
    'winona_battery_low': (
        ('dontstarve', tuple(f'common/together/battery/{event}' for event in ('place', 'up', 'down', 'on_LP'))),
        ('meta4', ('winona_battery/nightmarefuel_powered', 'winona_battery/battery_low_collapse',
                   'winona_battery/battery_low_deploy',
                   *(f'winona_battery/battery_level_{level}_f19' for level in range(1, 7)))),
    ),
    # deer_fx.lua: the loops of the circles, of the ice circle's steam and of the charges.
    'deer_fx': (('dontstarve', tuple(f'creatures/together/deer/fx/{event}' for event in (
        'ice_circle_LP', 'fire_circle_LP', 'steam_LP', 'charge_LP'))),),
    # klaus_sack.lua onuseklauskey: the true key opens the lock, a wrong one rattles the chain.
    'klaus_sack': (('dontstarve', (
        'creatures/together/klaus/chain_foley', 'creatures/together/klaus/lock_break',
        'creatures/together/deer/chain')),),
    # ocean_trawler.lua onopen / onclose and SGoceantrawler.lua.
    'ocean_trawler': (('monkeyisland', tuple(f'trawlingpole/{event}' for event in (
        'open', 'close', 'place', 'hit', 'lower', 'raise', 'shake', 'overload'))),),
    # resurrectionstatue.lua onlink / onunlink, SGwilson.lua rebirth as the player leaves the effigy, and
    # statusdisplays.lua effigybreaksound. rebirth's common/dropwood is in no FEV.
    'resurrectionstatue': (('dontstarve', (
        'common/together/meat_effigy_attune/on', 'common/together/meat_effigy_attune/off', 'common/rebirth',
        'creatures/together/lavae/egg_deathcrack')),),
    'support_pillar': (('meta2', ('pillar/pillar_collapse', 'pillar/pillar_quake')),),
    # SGglommer.lua: the flap task, the voices and the landing thumps.
    'glommer': (('dontstarve_DLC001', tuple(f'creatures/glommer/{event}' for event in (
        'flap', 'idle_voice', 'vomit_voice', 'vomit_liquid', 'bounce_voice', 'bounce_ground', 'hurt_voice',
        'die_voice', 'die_ground', 'sleep_voice'))),),
    # SGshadow_leech.lua: daywalker.fev leech (die, fall_off, leap, suck, vocalization, walk) and death's
    # sanity/death_pop.
    'shadow_leech': (
        ('daywalker', tuple(f'leech/{event}' for event in ('die', 'fall_off', 'leap', 'suck', 'vocalization', 'walk'))),
        ('dontstarve', ('sanity/death_pop',)),
    ),
    # SGwormhole.lua idle: the idle loop and the breath its second sounddef spawns.
    'wormhole': (('dontstarve', ('common/teleportworm/idle',)),),
    # walls.lua buildsound and onhit.
    'walls': (('dontstarve', tuple(f'common/{event}_{material}' for event in ('place_structure', 'destroy')
                                   for material in ('stone', 'straw', 'wood'))),),
    # statueruins.lua and atrium_statue.lua DoFx, and the small statues' hum.
    'statueruins': (('dontstarve', ('common/ghost_spawn', 'common/floating_statue_hum')),),
    # nightmarelight.lua and nightmarefissure.lua.
    'nightmarelight': (('dontstarve', tuple(
        f'cave/nightmare_{event}' for event in (
            'spawner_close', 'spawner_warning_LP', 'spawner_open_warning', 'spawner_open_LP', 'spawner_open',
            'fissure_open_warning', 'fissure_open_LP', 'fissure_open'))),),
    # nightmarefissure.lua OnFissureMinedFinished.
    'nightmarefissure': (('dontstarve', ('impacts/lava_arena/fossilized_break',)),),
    # trap_starfish.lua do_snap and on_reset.
    'trap_starfish': (('turnoftides', tuple(f'creatures/together/starfishtrap/{event}' for event in ('trap', 'idle'))),),
    # boat.lua wood_fn sounds played by SGboat.lua place (place, water/splash/large), snapping (creak, damage) and
    # postsinkfn (damage, sink).
    'boat': ((
        'turnoftides',
        (*(f'common/together/boat/{event}' for event in ('creak', 'damage', 'sink', 'place')),
         'common/together/water/splash/large'),
    ),),
    # SGwilson.lua's hop states: hop_loop's jump and hop_land_sound.
    'boathop': (('turnoftides', ('common/together/boat/jump', 'common/together/boat/jump_on')),),
    # rabbit.lua rabbitsounds / wintersounds / beardsounds (played by SGrabbit run, death and hit) and SGrabbit hop.
    'rabbit': (('dontstarve', tuple(f'rabbit/{event}' for event in (
        'scream', 'scream_short', 'winterscream', 'winterscream_short', 'beardscream', 'beardscream_short', 'hop'))),),
    # birds.lua makebird("canary"): BIRD_SOUNDS takeoff / flyin (SGbird flyaway and glide) and health.murdersound.
    'canary': (('dontstarve', ('birds/takeoff_canary', 'birds/flyin', 'wilson/hit_animal')),),
    # bedroll.lua: SGwilson's bedroll state plays use_bedroll as the sleeper lies down on the roll.
    'bedroll_straw': (('dontstarve', ('wilson/use_bedroll',)),),
    # bundle.lua OnWrapped / OnUnwrapped on the doer: the wrap sound, or bundle_metal's skin_wrap_sound.
    'bundle': (('dontstarve', ('common/together/packaged',)), ('skin_sfx', ('common/bundle_metal_wrap',))),
    # sculptures.lua DoStruggle and MakeFixed.
    'sculptures': (('dontstarve', ('common/together/sculptures/shake',)),),
    # gargoyles.lua PlayFX; its other sounds are the sculptures'.
    'gargoyles': (('dontstarve', ('common/together/petrified/post',)),),
    # magicprototyper.lua onactivate's run loop and doonact's ding.
    'magicprototyper': (('dontstarve', tuple(f'common/researchmachine_lvl{level}_{event}'
                                             for level in (3, 4) for event in ('run', 'ding'))),),
    # SGgrassgekko.lua scare, regrow_tail, emerge, the death and sleep timelines, and combat:SetHurtSound.
    'grassgekko': (('dontstarve', tuple(f'creatures/together/grass_gekko/{event}' for event in (
        'tail_off', 'tail_regrow', 'emerge', 'hit', 'death', 'body_fall', 'sleep_pre', 'sleep'))),),
    # furniture_tables.lua OnDecorGiven and OnBuilt.
    'furniture_tables': (('wintersfeast2019', ('winters_feast/table/food',)), ('dontstarve', ('common/repair_stonefurniture',))),
    # SGwilson.lua pour, and wateringcan.lua OnFill.
    'wateringcan': (('farming', ('common/watering_can/use',)), ('turnoftides', ('common/together/water/emerge/small',))),
    # tentacle.lua's tentacle.fsb, played by SGtentacle.lua: emerge, its voice, attack, disappear, death and hurt
    # voices, the rumble loop, and the splat, which uses frog and wilson waveforms.
    'tentacle': (('dontstarve', tuple(f'tentacle/{event}' for event in (
        'tentacle_attack', 'tentacle_emerge', 'tentacle_emerge_VO', 'tentacle_disappear', 'tentacle_death_VO',
        'tentacle_hurt_VO', 'tentacle_rumble_LP', 'tentacle_splat'))),),
    # rook.lua soundpath and effortsound events, played by SGrook.lua, and OnGroundFx_Client's stone_drop.
    'rook': (('dontstarve', (*(f'creatures/rook/{event}' for event in (
        'idle', 'pawground', 'charge_LP', 'explo', 'voice', 'bounce', 'land', 'hurt', 'liedown', 'sleep', 'steam')),
        'common/stone_drop')),),
    # bee.lua workersounds and killersounds (buzz, attack, hit, death, takeoff), played by bee.lua and SGbee.lua,
    # and SGbee.lua catchbreath's tired loop.
    'bee': (('dontstarve', tuple(f'bee/{kind}_{event}' for kind in ('bee', 'killerbee') for event in (
        'fly_LP', 'attack', 'hurt', 'death', 'takeoff')) + ('bee/bee_tired_LP',)),),
    # beequeenhive.lua OnHiveGrowthTimer and OnHive*GrowAnimOver.
    'beequeenhive': (('dontstarve', ('creatures/together/bee_queen/hive_grow',)),),
    # beequeen.lua, SGbeequeen.lua, beeguard.lua, SGbeeguard.lua, honey_trail.lua and fx.lua bee_poof_big's sound2:
    # dontstarve.fev creatures/together/bee_queen.
    'beequeen': (('dontstarve', tuple(f'creatures/together/bee_queen/{event}' for event in (
        'wings_LP', 'enter', 'taunt', 'breath', 'hit', 'attack_pre', 'attack', 'spawn', 'sleep', 'honey_drip',
        'beeguard/hurt', 'beeguard/death', 'beeguard/puff'))),),
    # bishop.lua soundpath and effortsound events, played by SGbishop.lua, and bishop_charge.lua's shotexplo.
    'bishop': (('dontstarve', tuple(f'creatures/bishop/{event}' for event in (
        'idle', 'voice', 'hurt', 'charge', 'shoot', 'shotexplo', 'land', 'liedown', 'bounce', 'sleep', 'death'))),),
    # SGlavae.lua: the lavae's own sounds; its freeze sounds are common ones.
    'lavae': (('dontstarve', tuple(f'creatures/together/lavae/{event}' for event in (
        'jump', 'attack', 'land', 'taunt', 'move', 'sizzle_snow', 'death', 'frozen', 'shatter', 'sleep'))),),
    # lightninggoat.lua and SGlightninggoat.lua: creatures/lightninggoat, of lightninggoat.fsb, and headbutt of stuff.fsb.
    'lightninggoat': (('dontstarve_DLC001', tuple(
        f'creatures/lightninggoat/{event}' for event in (
            'bleet', 'jump', 'chew', 'death', 'headbutt', 'hoof', 'hurt', 'jacobshorn', 'shocked_bleet',
            'shocked_electric', 'sleep', 'taunt'))),),
    # dragonfly.lua and SGdragonfly.lua: dontstarve_DLC001.fev creatures/dragonfly, of dragonfly.fsb.
    'dragonfly': (('dontstarve_DLC001', tuple(f'creatures/dragonfly/{event}' for event in (
        'angry', 'blink', 'buttstomp', 'buttstomp_voice', 'death', 'firedup', 'fly', 'hurt', 'land', 'punchimpact',
        'sleep', 'sleep_pre', 'swipe', 'vomit', 'vomitrumble', 'wake'))),),
    # fruitfly.lua friendlysounds, played by SGfruitfly.lua: farming.fev creatures/fruitfly.
    'friendlyfruitfly': (('farming', tuple(f'creatures/fruitfly/{event}' for event in ('LP', 'hit', 'die', 'sleep'))),),
    # fruitfly.lua sounds and minionsounds, played by SGfruitfly.lua.
    'lordfruitfly': (('farming', tuple(f'creatures/{fly}/{event}' for fly in ('lord_fruitfly', 'minion_fruitfly')
                                       for event in ('LP', 'hit', 'attack', 'die', 'sleep', 'spin', 'plant_attack'))),),
    # ruins_bat.lua onattack: the shadow tentacle rising.
    'ruins_bat': (('dontstarve', ('common/shadowTentacleAttack_1', 'common/shadowTentacleAttack_2')),),
    # staff_tornado.lua tornado_fn: the spinLoop of the tornado.
    'tornado': (('dontstarve_DLC001', ('common/tornado',)),),
    # knight.lua kind ('') sound paths, played by SGknight.lua.
    'knight': (('dontstarve', tuple(f'creatures/knight/{event}' for event in (
        'idle', 'voice', 'pawground', 'hurt', 'attack', 'land', 'bounce', 'liedown', 'sleep', 'death'))),),
    # The nightmare postinits' sound paths: knight.lua kind '_nightmare' for SGknight.lua's events, soundpath for those of
    # SGrook.lua and SGbishop.lua, and the effortsound of the two.
    'nightmare_clockwork': (('dontstarve', (
        *(f'creatures/knight_nightmare/{event}' for event in (
            'idle', 'voice', 'pawground', 'hurt', 'attack', 'land', 'bounce', 'liedown', 'sleep', 'death')),
        *(f'creatures/rook_nightmare/{event}' for event in (
            'idle', 'pawground', 'charge_LP', 'explo', 'voice', 'bounce', 'land', 'hurt', 'liedown', 'sleep', 'rattle')),
        *(f'creatures/bishop_nightmare/{event}' for event in (
            'idle', 'voice', 'hurt', 'charge', 'shoot', 'land', 'liedown', 'bounce', 'sleep', 'death', 'rattle')))),),
    # hound.lua sounds, sounds_mutated, DoFireExplosion and DoIceExplosion, SGhound.lua's chewing loop and
    # swimming splash.
    'hound': (
        ('dontstarve', (*(f'creatures/hound/{event}' for event in (
            'pant', 'attack', 'bite', 'bark', 'death', 'sleep', 'growl', 'hurt', 'firehound_explo', 'icehound_explo')),
            'creatures/together/clayhound/howl')),
        ('turnoftides', (*(f'creatures/together/mutated_hound/{event}' for event in (
            'pant', 'attack', 'bite', 'bark', 'death', 'growl', 'hurt')),
            'common/together/water/splash/jump_small')),
        ('rifts3', ('chewing/hounds',)),
    ),
    # warg.lua sounds, and SGwarg.lua's chewing.
    'warg': (
        ('dontstarve_DLC001', tuple(f'creatures/vargr/{event}' for event in (
            'idle', 'howl', 'hit', 'attack', 'death', 'sleep'))),
        ('rifts3', ('chewing/warg',)),
    ),
    # houndmound.lua OnEntityWake.
    'houndmound': (('dontstarve', ('creatures/hound/mound_LP',)),),
    # SGhound.lua 1088-1120: the corpse that turns into a mutatedhound.
    'houndcorpse': (
        ('turnoftides', ('creatures/together/mutated_hound/mutate', 'creatures/together/mutated_hound/punch')),
        ('lunarhail_event', ('creatures/lunar_mutation/mutate_crack_thump',)),
        ('dontstarve', ('movement/body_fall',)),
    ),
    # spider.lua SoundPath(inst, event) for the spider, played by SGspider.lua: death (and incineratesound), walk,
    # scream, eat, attack, hit_response and the sleep timelines.
    'spider': (('dontstarve', tuple(f'creatures/spider/{event}' for event in (
        'die', 'walk_spider', 'scream', 'eat', 'Attack', 'attack_grunt', 'hit_response', 'fallAsleep', 'sleeping',
        'wakeUp'))),),
    # spider.lua SoundPath for the spider_warrior tag: the spider's events under creatures/spiderwarrior, and
    # SGspider.lua warrior_attack's Jump (the FEV names it jump).
    'spider_warrior': (('dontstarve', tuple(f'creatures/spiderwarrior/{event}' for event in (
        'die', 'walk_spider', 'scream', 'eat', 'Attack', 'attack_grunt', 'jump', 'hit_response', 'fallAsleep',
        'sleeping', 'wakeUp'))),),
    # spider.lua SoundPath for the spider_healer tag: webber1.fev creatures/spider_cannonfodder, with SGspider heal's
    # heal and DoHeal's heal_fartcloud.
    'spider_healer': (('webber1', tuple(f'creatures/spider_cannonfodder/{event}' for event in (
        'die', 'walk_spider', 'scream', 'eat', 'Attack', 'attack_grunt', 'hit_response', 'fallAsleep', 'sleeping',
        'wakeUp', 'heal', 'heal_fartcloud'))),),
    # SGspider.lua dropper_enter's descend, played directly rather than through SoundPath; the dropper's other sounds
    # are spider_warrior's.
    'spider_dropper': (('dontstarve', ('creatures/spider/descend',)),),
    # spider.lua SoundPath for the spider_hider and spider_spitter tags: dontstarve.fev creatures/cavespider, with SGspider.lua
    # spitter_attack's spit_web and spit_voice; fx.lua round_puff_fx_sm, the acid-infused spit's hit, plays woodie's
    # moose/hit.
    'spider_spitter': (('dontstarve', (*(f'creatures/cavespider/{event}' for event in (
        'die', 'walk_spider', 'scream', 'eat', 'Attack', 'attack_grunt', 'hit_response', 'fallAsleep', 'sleeping',
        'wakeUp', 'spit_web', 'spit_voice')), 'characters/woodie/moose/hit')),),
    # SGrocky.lua: dontstarve.fev creatures/rocklobster, of rocklobster.fsb.
    'rocky': (('dontstarve', tuple(f'creatures/rocklobster/{event}' for event in (
        'idle', 'foley', 'taunt', 'attack', 'hide', 'sleep', 'clawsnap_small', 'clawsnap', 'attack_whoosh', 'hurt',
        'death', 'explode', 'footstep'))),),
    # merm.lua sounds and SGmerm.lua, with the mummy's; the mummy's hn_attack swings with the bearger's swhoosh.
    'merm': (
        ('dontstarve', (*(f'creatures/merm/{event}' for event in (
            'attack', 'death', 'hurt', 'sleep', 'eat', 'mermummy_attack', 'mermummy_idle')),
            *(f'characters/wurt/merm/{event}' for event in ('warrior/yell', 'buff', 'transform_pre')))),
        ('dontstarve_DLC001', ('creatures/bearger/swhoosh', 'common/iceboulder_hit')),
    ),
    # slurtle.lua and SGslurtle.lua: dontstarve.fev creatures/slurtle, of slurtle.fsb.
    'slurtle': (('dontstarve', tuple(f'creatures/slurtle/{event}' for event in (
        'idle', 'taunt', 'hide', 'emerge', 'bite', 'eat', 'slide_out', 'slide_in', 'death', 'rattle', 'shatter',
        'explode'))),),
    'snurtle': (('dontstarve', tuple(f'creatures/slurtle/{event}' for event in (
        'idle', 'taunt', 'hide', 'emerge', 'bite', 'eat', 'slide_out', 'slide_in', 'death', 'rattle', 'shatter',
        'explode'))),),
    # SGlunarthrall_plant.lua: rifts.fev lunarthrall, of rifts.fsb, and planarentity.lua's planar_resist_fx.
    'lunarthrall_plant': (('rifts', (*(f'lunarthrall/{event}' for event in (
        'spawn', 'hit', 'attack', 'death', 'tired_pre', 'rustle_wakeup_LP')), 'fx/planar_resist_fx')),),
    # SGlunarthrall_plant_vine.lua: the vines' events of the same bank.
    'lunarthrall_plant_vine': (('rifts', tuple(f'lunarthrall/{event}' for event in (
        'vine_breach', 'vine_attack', 'vine_death', 'vine_spawn', 'vine_retract'))),),
    # SGworm.lua: dontstarve.fev creatures/worm, of worm.fsb and, for its emerging and retracting, tentacle.fsb.
    'worm': (('dontstarve', tuple(f'creatures/worm/{event}' for event in (
        'emerge', 'retract', 'lure_emerge', 'lure_retract', 'bite', 'death', 'eat', 'hurt', 'move', 'dirt'))),),
    # SGLeif.lua: dontstarve.fev creatures/leif, and pinecone.lua ondeploy's taunt.
    'leif': (('dontstarve', tuple(f'creatures/leif/{event}' for event in (
        'foley', 'attack_VO', 'swipe', 'hurt_VO', 'transform_VO', 'walk_vo', 'footstep', 'taunt_VO'))),),
    # SGspider_water.lua SoundPath: waterlogged1.fev creatures/spider_water; moving's dash plays turnoftides'
    # swim/walk_water_med and mutate webber2's common/mutate. fx.lua splash_green and ocean_splash_small1, which its
    # hop and eat states spawn, play the turnoftides splashes.
    'spider_water': (
        ('waterlogged1', tuple(f'creatures/spider_water/{event}' for event in (
            'die', 'walk_spider', 'walk_water', 'eat', 'scream', 'Attack', 'attack_grunt', 'fallAsleep',
            'sleeping', 'wakeUp'))),
        ('turnoftides', ('common/together/water/swim/walk_water_med', 'common/together/water/splash/medium',
                         'common/together/water/splash/bird')),
        ('webber2', ('common/mutate',)),
    ),
    # spider.lua SoundPath for the spider_moon tag: turnoftides.fev creatures/together/spider_moon, with
    # moonspider_spike.lua StartAttack's spike and KillSpike's break (the FEV names its events in lower case).
    'spider_moon': (('turnoftides', tuple(f'creatures/together/spider_moon/{event}' for event in (
        'die', 'walk_spider', 'scream', 'eat', 'attack', 'attack_grunt', 'hit_response', 'fallasleep', 'sleeping',
        'wakeup', 'spike', 'break'))),),
}

# creatures/merm/mermummy_idle's playlist also names 67 ms of silence, which sound.ts leaves out.
# That of common/together/petrified/post mixes one take of together.fsb with six of leif.fsb's, which it leaves out too.
LEFT_OUT = {('bat', 55), ('together', 201)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--prefab', choices=EVENTS_BY_PREFAB, default='stagehand')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['parse']
    streams = sorted({
        (bank, index + 1)
        for project, events in EVENTS_BY_PREFAB[args.prefab]
        for definitions in (parse(args.source / f'{project}.fev'),)
        for event in events for _, files in definitions[event]
        for _, bank, index, _ in files
    } - LEFT_OUT)
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} {args.prefab} sound streams')


if __name__ == '__main__':
    main()
