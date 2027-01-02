#!/usr/bin/env python3
"""Import logical animation durations without making gameplay wait for sprite assets."""
import argparse
import json
import pathlib
import struct
import zipfile

ARCHIVES = (
    # farm_plants.lua PlayStageAnim's SetTime, by the bank each veggie draws from.
    'farm_plant_asparagus.zip', 'farm_plant_carrot.zip', 'farm_plant_garlic.zip', 'farm_plant_pepper.zip',
    'farm_plant_potato.zip', 'farm_plant_pumpkin.zip', 'farm_plant_tomato.zip',
    'mole_basic.zip', 'lightflier.zip', 'bulb_plant_single.zip', 'bulb_plant_springy.zip',
    'bernie.zip', 'bernie_big.zip', 'butterfly_basic.zip',
    'player_idles.zip', 'player_basic.zip', 'player_jump.zip', 'player_actions_item.zip',
    'player_actions_eat.zip', 'player_staff.zip', 'player_actions_bugnet.zip', 'player_actions_pickaxe.zip',
    'player_actions_shovel.zip', 'player_attacks.zip', 'player_actions_till.zip', 'player_actions_farming.zip',
    'player_actions_axe.zip', 'player_actions_boomerang.zip', 'player_actions_cowbell.zip',
    'player_actions.zip', 'player_slip.zip', 'player_strum.zip', 'player_actions_fishing.zip',
    'player_slurtle_armor.zip', 'wortox_portal.zip', 'player_actions_uniqueitem.zip',
    'player_ghost_withhat.zip', 'player_amulet_resurrect.zip', 'player_boat_jump.zip', 'player_oar.zip', 'player_encumbered.zip', 'player_wrap_bundle.zip', 'player_rebirth.zip',
    'player_emotesxl.zip', 'player_wardrobe.zip', 'wardrobe.zip',
    'player_idles_lunacy.zip', 'player_idles_shiver.zip', 'player_idles_groggy.zip', 'player_groggy.zip', 'player_knockedout.zip',
    'player_actions_useitem.zip', 'player_actions_reversedeath.zip', 'player_pocketwatch_portal.zip',
    'wanda_basics.zip', 'wanda_attack.zip', 'wanda_casting.zip', 'wanda_casting2.zip', 'player_idles_wanda.zip',
    'player_woodie.zip', 'player_idles_woodie.zip',
    'werebeaver_basic.zip', 'werebeaver_groggy.zip', 'werebeaver_dance.zip',
    'weremoose_basic.zip', 'weremoose_attacks.zip', 'weremoose_transform.zip', 'weremoose_groggy.zip', 'weremoose_dance.zip',
    'weregoose_basic.zip', 'weregoose_groggy.zip', 'weregoose_dance.zip',
    'werebeaver_boat_jump.zip', 'weremoose_boat_jump.zip', 'weregoose_boat_jump.zip',
    'player_revive_to_werebeaver.zip', 'player_amulet_resurrect_werebeaver.zip', 'player_rebirth_werebeaver.zip',
    'player_revive_to_weremoose.zip', 'player_amulet_resurrect_weremoose.zip', 'player_rebirth_weremoose.zip',
    'player_revive_to_weregoose.zip', 'player_amulet_resurrect_weregoose.zip', 'player_rebirth_weregoose.zip',
    'pocketwatch.zip', 'pocketwatch_portal_fx.zip', 'pocketwatch_parts.zip',
    'player_emotes_dance0.zip', 'player_emotes_sit.zip', 'player_emotes.zip', 'player_emote_extra.zip',
    'book_fx_wicker.zip', 'fx_books.zip', 'bookstation.zip', 'broken_tool.zip',
    'mushroom_tree_med.zip', 'mushroom_tree_tall.zip',
    'beefalo_basic.zip', 'beefalo_actions.zip', 'beefalo_actions_domestic.zip', 'beefalo_actions_quirky.zip',
    'lightning_goat_basic.zip', 'lightning_goat_actions.zip',
    'portal_moonrock.zip', 'moonrock_idol.zip', 'wortox_soul_ball.zip', 'player_channel.zip', 'pillar_monkey.zip', 'star_hot.zip', 'star_cold.zip',
    'moonbase_fx.zip', 'moondial.zip', 'teleporter_worm.zip', 'blocker_sanity.zip', 'pig_king.zip', 'dragonfly_furnace.zip',
    'moon_altar_link_fx.zip', 'shock_fx.zip', 'elec_charged_fx.zip', 'elec_hit_fx.zip', 'elec_immune_fx.zip', 'sparks.zip',
    'fire_large_character.zip', 'acidsmoke.zip', 'nitre_smoke_dense_fx.zip', 'researchlab3.zip', 'researchlab4.zip',
    'sculpture_knight.zip', 'sculpture_hound.zip', 'sculpture_werepig.zip', 'punchingbag.zip', 'spider_spike.zip', 'wilsonstatue.zip',
    'warg_mutated_breath_fx.zip', 'willow_embers.zip', 'bramblefx.zip',
    'wave_shimmer.zip', 'wave_shimmer_med.zip', 'wave_shimmer_deep.zip', 'wave_shore.zip',
)
# Clips whose length differs by facing; the logical AnimState has one length per clip, so the first facing's is kept.
# beefalo walk_pre is 12 frames facing down or sideways and 7 facing up; switch is unused by SGBeefalo.
# beefalo run2_pst is 21/22/20 frames across its three authored facings.
# lightning_goat walk is 18/17/18 frames and walk_pst 15/14/14 by facing.
FACING_DEPENDENT = {('weregoose_boat_jump.zip', 'boat_jump_pst'),
                    ('weregoose_boat_jump.zip', 'boat_jump_loop'),
                    ('weremoose_boat_jump.zip', 'boat_jump_pst'),
                    ('beefalo_basic.zip', 'walk_pre'), ('beefalo_basic.zip', 'switch'),
                    ('beefalo_actions_quirky.zip', 'run2_pst'),
                    ('lightning_goat_basic.zip', 'walk'), ('lightning_goat_basic.zip', 'walk_pst')}
OUTPUT = pathlib.Path(__file__).resolve().parents[1] / 'src/animationTimings.json'


def timings(path):
    with zipfile.ZipFile(path) as archive:
        data = archive.read('anim.bin')
    if data[:4] != b'ANIM':
        raise ValueError(f'Invalid animation archive: {path}')
    offset = 20

    def read(fmt):
        nonlocal offset
        result = struct.unpack_from('<' + fmt, data, offset)
        offset += struct.calcsize('<' + fmt)
        return result[0] if len(result) == 1 else result

    clips = {}
    for _ in range(read('I')):
        length = read('I')
        name = data[offset:offset + length].decode('utf-8')
        offset += length
        _facing, bank, rate, count = read('BIfI')
        key = f'{bank}:{name}'
        timing = {'name': name, 'bank': bank, 'frameRate': rate, 'frames': count}
        if key in clips and clips[key] != timing and (path.name, name) not in FACING_DEPENDENT:
            raise ValueError(f'Facing-dependent timing in {path}:{name}')
        clips.setdefault(key, timing)
        for _ in range(count):
            offset += 16
            events = read('I')
            offset += events * 4
            elements = read('I')
            offset += elements * 40
    return list(clips.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=pathlib.Path, default=pathlib.Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    content = json.dumps({name: timings(args.source_root / 'anim' / name) for name in ARCHIVES}, indent=2) + '\n'
    if args.check:
        if OUTPUT.read_text() != content:
            raise SystemExit('Animation timings differ; rerun import-animation-timings.py')
        print(f'Checked {len(ARCHIVES)} animation timing archives')
    else:
        OUTPUT.write_text(content)


if __name__ == '__main__':
    main()
