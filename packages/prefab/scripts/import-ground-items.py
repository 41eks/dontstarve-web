#!/usr/bin/env python3
"""Import source ground art for materials, tools and food, preserving DST paths."""
import argparse
import json
from pathlib import Path
import re
import runpy
import zipfile
import xml.etree.ElementTree as ET


SIMPLE = '''cutgrass twigs log cutreeds boards rope cutstone flint goldnugget
gears charcoal pigskin silk stinger houndstooth nitre livinglog nightmarefuel
petals petals_evil ash beefalowool boneshard butterflywings butter honey honeycomb
thulecite thulecite_pieces guano tentaclespots spidergland slurtleslime
slurtle_shellpieces walrus_tusk deerclops_eyeball bearger_fur dragon_scales
glommerfuel acorn marblebean dreadstone wagpunk_bits moonrocknugget moonrockidol moonglass dock_kit papyrus featherpencil
foliage cutlichen beardhair cookingrecipecard scrapbook_page blueprint nightmare_timepiece onemanband bandage
bandage_butterflywings tillweedsalve forgetmelots'''.split()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    package = Path(__file__).resolve().parent.parent
    repo = package.parent.parent
    scripts = args.source / 'databundles/scripts_unpacked/scripts'
    read_po = runpy.run_path(str(Path(__file__).with_name('import-hats.py')))['read_po']
    messages = read_po(scripts / 'languages/chinese_s.po')
    icons = {}
    with zipfile.ZipFile(args.source / 'databundles/images.zip') as archive:
        for path in sorted(archive.namelist()):
            if re.fullmatch(r'images/inventoryimages\d*\.xml', path):
                for element in ET.fromstring(archive.read(path)).iter('Element'):
                    icons.setdefault(element.attrib['name'], path)
    items = {}
    assets = set()

    # turfs.lua constructs every item from tiledefs.lua's sixth AddTile argument.
    read_tiles = runpy.run_path(str(Path(__file__).with_name('turf-source.py')))['read_tiles']
    # standardcomponents.lua MakeInventoryFloatable as each item's constructor calls it.
    read_floater = runpy.run_path(str(Path(__file__).with_name('floater-source.py')))['floater']

    def read(name):
        return (scripts / 'prefabs' / (name + '.lua')).read_text()

    def sinks(item, source, source_text):
        """inventoryitem:SetSinks(true) in the constructor that makes `item`."""
        if 'SetSinks(true)' not in source_text:
            return False
        # veggies.lua: only fn_oversized and its waxed / rotten forms sink.
        if source == 'veggies':
            return item.endswith(('_oversized', '_oversized_rotten'))
        # amulet.lua commonfn(anim, tag, should_sink): only the red amulet passes should_sink.
        if source == 'amulet':
            return item == 'amulet'
        # walls.lua MakeWallType: item_floats for wood and hay.
        if source == 'walls':
            return item not in ('wall_wood_item', 'wall_hay_item')
        # rock_avocado_fruit.lua: only rock_avocado_fruit_full.
        if source == 'rock_avocado_fruit':
            return item == 'rock_avocado_fruit'
        # pocketwatch.lua: only pocketwatch_revive_reviver.
        if source == 'pocketwatch':
            return item == 'pocketwatch_revive_reviver'
        # birds.lua makebird: a bird without a water_bank (all but the puffin).
        if source == 'birds':
            return item != 'puffin'
        return True

    def pickup_sound(item, source, source_text):
        """Read the constructor's pickupsound as consumed by player_common.lua."""
        if source in ('mushrooms', 'moon_mushroom', 'veggies') and item.endswith(('_cooked', '_dried')):
            return None
        if source == 'rock_avocado_fruit' and item != source:
            return None
        # veggies.lua: only fn_seeds and fn set it, not fn_oversized or fn_oversized_rotten.
        if item.endswith(('_oversized', '_oversized_rotten')):
            return None
        # bundle.lua: only MakeWrap sets inst.pickupsound; MakeBundle's bundles have none.
        if source == 'bundle' and not item.endswith('wrap'):
            return None
        sounds = set(re.findall(r'^\s*inst\.pickupsound\s*=\s*"([^"]+)"', source_text, re.M))
        if len(sounds) > 1:
            raise ValueError(f'Multiple pickup sounds in {source}.lua for {item}')
        return next(iter(sounds), None)

    def add(item, bank, build, animation, source, animation_archive=None, overrides=None, loop=False, icon_name=None):
        animation_archive = animation_archive or build + '.zip'
        builds = [build + '.zip']
        for override in (overrides or {}).values():
            if override['archive'] not in builds:
                builds.append(override['archive'])
        icon = (icon_name or item) + '.tex'
        if icon_name is not False and icon not in icons:
            raise ValueError(f'No inventory icon for {item}')
        definition = {
            'source': 'databundles/scripts_unpacked/scripts/prefabs/' + source + '.lua',
            'name': messages.get('STRINGS.NAMES.' + item.upper(), item),
            **({'icon': icon, 'atlas': icons[icon]} if icon_name is not False else {}),
            'animationArchive': animation_archive, 'buildArchives': builds,
            'bank': bank, 'animation': animation, 'loop': loop,
            'symbolOverrides': overrides or {}, 'skinArchives': {},
        }
        source_text = read(source)
        sound = pickup_sound(item, source, source_text)
        if sound is not None:
            definition['pickupSound'] = sound
        if 'AddTag("molebait")' in source_text and 'AddComponent("bait")' in source_text:
            if source != 'rock_avocado_fruit' or item in ('rock_avocado_fruit', 'rock_avocado_fruit_ripe'):
                definition['moleBait'] = True
        if 'foodtype = FOODTYPE.ELEMENTAL' in source_text and (source != 'rock_avocado_fruit' or item == 'rock_avocado_fruit'):
            hunger = re.search(r'edible.hungervalue\s*=\s*(\d+(?:\.\d+)?)', source_text)
            definition['elementalFoodHunger'] = float(hunger[1]) if hunger else 10
        if sinks(item, source, source_text):
            definition['sinks'] = True
        items[item] = definition
        assets.update('anim/' + path for path in [animation_archive, *builds])

    for tile in read_tiles(scripts):
        turf = tile['turf']
        if not turf:
            continue
        bank_build = turf.get('bank_build', 'turf')
        add('turf_' + turf['name'], turf.get('bank_override', bank_build),
            turf.get('build_override', bank_build), turf.get('anim', turf['name']), 'turfs',
            animation_archive=turf.get('animzip_override', bank_build) + '.zip',
            icon_name='turf_' + turf.get('invicon_override', turf['name']))
        item = items['turf_' + turf['name']]
        item['groundTile'] = tile['name']
        if 'pickupsound' in turf:
            item['pickupSound'] = turf['pickupsound']

    # These constructors have literal bank/build/clip values before SetPristine.
    for item in SIMPLE:
        source = read(item)
        constructor = source[source.index('MakeInventoryPhysics(inst)'):]
        constructor = constructor[:constructor.index('SetPristine')]
        bank = re.search(r'SetBank\("([^"]+)"\)', constructor)[1]
        build = re.search(r'SetBuild\("([^"]+)"\)', constructor)[1]
        clip = re.search(r'PlayAnimation\("([^"]+)"(?:,\s*(true|false))?\)', constructor)
        add(item, bank, build, clip[1], item, loop=clip[2] == 'true' or item == 'nightmarefuel')
        # cookingrecipecard.lua names each card after a random recipe; without one the name keeps no placeholder.
        if item == 'cookingrecipecard':
            items[item]['name'] = items[item]['name'].replace('{item}', '')
        # Preserve source render settings separately from the texture's alpha.
        mult_colour = re.search(r'SetMultColour\(([^)]+)\)', constructor)
        if mult_colour:
            values = [float(value.strip()) for value in mult_colour[1].split(',')]
            if len(values) != 4:
                raise ValueError(f'Invalid SetMultColour for {item}')
            items[item]['multColour'] = values
        point_filtering = re.search(r'UsePointFiltering\((true|false)\)', constructor)
        if point_filtering:
            items[item]['pointFiltering'] = point_filtering[1] == 'true'

    # wortox_soul.lua 274-277
    add('wortox_soul', 'wortox_soul_ball', 'wortox_soul_ball', 'idle_loop', 'wortox_soul', loop=True)

    # willow_ember.lua fn: bank and build willow_embers.
    add('willow_ember', 'willow_embers', 'willow_embers', 'idle_loop', 'willow_ember', loop=True)
    # warg_mutated_fx.lua: the bank and build of the lunar flame's breath and embers.
    assets.add('anim/warg_mutated_breath_fx.zip')
    # deer_fx.lua MakeFX: each effect's bank and build are its own name.
    assets.update(f'anim/deer_{fx}.zip' for fx in (
        'ice_circle', 'ice_fx', 'ice_burst', 'ice_flakes', 'fire_circle', 'fire_burst', 'fire_flakes',
        'ice_charge', 'fire_charge'))

    # deer_antler.lua MakeAntler(antlertype, trueklaussackkey): SetPrefabNameOverride names the plain antlers.
    for number, item in enumerate(('deer_antler1', 'deer_antler2', 'deer_antler3', 'klaussackkey'), 1):
        add(item, 'deer_antler', 'deer_antler', f'idle{number}', 'deer_antler')
        items[item]['tags'] = ['deerantler', 'klaussackkey'] + (['irreplaceable'] if item == 'klaussackkey' else [])
        if item != 'klaussackkey':
            items[item]['name'] = messages['STRINGS.NAMES.DEER_ANTLER']

    # moonrockidol.lua onmoonportalproximity / onproximitytimeout
    items['moonrockidol']['inventoryImageVariants'] = {
        icon: {'icon': icon, 'atlas': icons[icon]} for icon in ('moonrockidol.tex', 'moonrockidolon.tex')}

    # nightmare_timepiece.lua STATES: one inventory image per nightmare phase.
    items['nightmare_timepiece']['inventoryImageVariants'] = {
        icon: {'icon': icon, 'atlas': icons[icon]} for icon in (
            'nightmare_timepiece.tex', 'nightmare_timepiece_warn.tex', 'nightmare_timepiece_nightmare.tex')}

    # Shared constructors use arguments or select an idle pose after SetPristine.
    add('rocks', 'rocks', 'rocks', 'f1', 'inv_rocks')
    # chester_eyebone.lua: the eyebone item; SetBuild switches its state builds at runtime.
    add('chester_eyebone', 'eyebone', 'chester_eyebone_build', 'idle_loop', 'chester_eyebone',
        animation_archive='chester_eyebone.zip', loop=True)
    add('ice', 'ice', 'ice', 'f1', 'inv_rocks_ice')
    # moon_altar_pieces.lua makepiece uses a common bank and one body-swap build per piece.
    altar_pieces = read('moon_altar_pieces')
    for piece in ('idol', 'glass', 'seed', 'crown'):
        if not re.search(r'\bmakepiece\("' + piece + r'"[,)]', altar_pieces):
            raise ValueError(f'missing moon_altar {piece} in moon_altar_pieces.lua')
        add('moon_altar_' + piece, 'moon_altar_pieces', 'swap_altar_' + piece + 'piece', 'anim',
            'moon_altar_pieces', animation_archive='moon_altar_pieces.zip')

    # veggies.lua fn_oversized / fn_oversized_rotten: the giant potato draws its crop's bank and build.
    if 'PLANT_DEFS.potato\t\t= {}' not in read('farm_plant_defs'):
        raise ValueError('farm_plant_defs.lua no longer gives the potato its default bank and build')
    add('potato_oversized', 'farm_plant_potato', 'farm_plant_potato', 'idle_oversized', 'veggies')
    add('potato_oversized_rotten', 'farm_plant_potato', 'farm_plant_potato', 'idle_rot_oversized', 'veggies',
        icon_name='potato_oversized_rot')

    # fossil_piece.lua sets the client pose through SetFossilType. The generated schema supplies the runtime poses.
    fossil_piece = read('fossil_piece')
    fossil_bank = re.search(r'SetBank\("([^"]+)"\)', fossil_piece)[1]
    fossil_build = re.search(r'SetBuild\("([^"]+)"\)', fossil_piece)[1]
    fossil_type = re.search(r'SetFossilType\(inst, (\d+)\)', fossil_piece)[1]
    add('fossil_piece', fossil_bank, fossil_build, 'f' + fossil_type, 'fossil_piece')
    add('marble', 'marble', 'marble', 'anim', 'inv_marble')
    # cactus.lua cactusflowerfn shares the file with the cactus plants: SetBank("cactusflower"), SetBuild("cactus_flower").
    add('cactus_flower', 'cactusflower', 'cactus_flower', 'idle', 'cactus')
    # heatrock.lua initializes UpdateImages(inst, 3); the five source images
    # belong to one nonstackable prefab, not five inventory item IDs.
    heatrock_lua = read('heatrock')
    heatrock_range = re.search(r'UpdateImages\(inst, (\d)\)', heatrock_lua)[1]
    add('heatrock', 'heat_rock', 'heat_rock', heatrock_range, 'heatrock',
        loop=True, icon_name='heat_rock' + heatrock_range)
    items['heatrock']['inventoryImageVariants'] = {}

    def heatrock_images(prefix):
        for range_ in range(1, 6):
            icon = prefix + str(range_) + '.tex'
            if icon not in icons:
                raise ValueError(f'No inventory icon for {icon}')
            items['heatrock']['inventoryImageVariants'][icon] = {'icon': icon, 'atlas': icons[icon]}

    heatrock_images('heat_rock')
    # razor.lua: bank razor from razor.zip with the swap_razor build; the cursor-held shaver has no equipped art.
    add('razor', 'razor', 'swap_razor', 'idle', 'razor', animation_archive='razor.zip')
    # ruinsrelic.lua: only the four decor entries have inventoryitem; every idle is non-looping.
    for name in ['plate', 'bowl', 'chipbowl', 'vase']:
        add('ruinsrelic_' + name, 'ruins_' + name, 'ruins_' + name, 'idle', 'ruinsrelic')
        items['ruinsrelic_' + name]['tags'] = ['furnituredecor']
    # smashables.lua shares these banks/builds. Only the replica chair has skins (prefabskin.lua basic_init_fn).
    assets.update('anim/ruins_' + name + '.zip' for name in ['table', 'chair'])
    assets.update('anim/dynamic/ruinsrelic_chair_' + name + suffix
                  for name in ['tesla', 'toilet'] for suffix in ['.zip', '.dyn'])
    # panflute.lua: bank/build pan_flute from pan_flute.zip; SGwilson's play_flute overrides pan_flute01 from the same build.
    add('panflute', 'pan_flute', 'pan_flute', 'idle', 'panflute', animation_archive='pan_flute.zip')
    # moonbutterfly.lua uses the butterfly bank from butterfly_basic.zip with its own build.
    add('moonbutterfly', 'butterfly', 'butterfly_moon', 'idle', 'moonbutterfly', animation_archive='butterfly_basic.zip', loop=True)
    add('moonbutterflywings', 'moonbutterfly_wings', 'moonbutterfly_wings', 'idle', 'moonbutterflywings')
    # moontree_blossom.lua: the loot of chopped moon trees.
    add('moon_tree_blossom', 'moon_tree_petal', 'moon_tree_petal', 'idle', 'moontree_blossom')
    # axe.lua: held swap builds, player_actions_axe's chop clips, and moontree.lua's chop petals.
    assets.update('anim/' + name + '.zip' for name in ['swap_axe', 'swap_goldenaxe', 'swap_glassaxe', 'player_actions_axe', 'tree_petal_fx', 'moon_tree'])
    # evergreens.lua normal build: split short/normal and tall/old banks, plus pine_needles_chop.
    assets.update('anim/' + name + '.zip' for name in ['evergreen_new', 'evergreen_new_2', 'evergreen_short_normal', 'evergreen_tall_old', 'pine_needles'])
    # deciduoustrees.lua / fx.lua: trunk, three size banks, seasonal swap_leaves builds and leaf FX.
    assets.update('anim/' + name + '.zip' for name in [
        'tree_leaf_trunk_build', 'tree_leaf_short', 'tree_leaf_normal', 'tree_leaf_tall',
        *['tree_leaf_' + colour + '_build' for colour in ['green', 'red', 'orange', 'yellow']],
        *['tree_leaf_fx_' + colour for colour in ['green', 'red', 'orange', 'yellow']],
    ])
    # sculptingtable.lua: the station's cutstone01 symbol is replaced by the marble/cutstone builds.
    assets.add('anim/sculpting_station.zip')
    # lava_pond.lua: ground-oriented pool plus separately sorted scorched rock children.
    assets.update(['anim/lava_tile.zip', 'anim/scorched_rock.zip'])
    # trinkets.lua MakeTrinket: bank/build `trinkets` from trinkets.zip, one numbered clip per trinket.
    num_trinkets = int(re.search(r'NUM_TRINKETS\s*=\s*(\d+)', (scripts / 'constants.lua').read_text())[1])
    for number in range(1, num_trinkets + 1):
        add(f'trinket_{number}', 'trinkets', 'trinkets', str(number), 'trinkets', animation_archive='trinkets.zip')
    # blueprint.lua: a rare blueprint switches to bank/build blueprint_rare and the blueprint_rare inventory image.
    assets.add('anim/blueprint_rare.zip')
    if 'blueprint_rare.tex' not in icons:
        raise ValueError('No inventory icon for blueprint_rare')
    items['blueprint']['inventoryImageVariants'] = {'blueprint_rare.tex': {'icon': 'blueprint_rare.tex', 'atlas': icons['blueprint_rare.tex']}}
    # sketch.lua: every sketch draws blueprint_sketch; some rows of SKETCHES have an inventory image of their own.
    add('sketch', 'blueprint_sketch', 'blueprint_sketch', 'idle', 'sketch')
    items['sketch']['name'] = items['sketch']['name'].replace('{item}', '')
    items['sketch']['inventoryImageVariants'] = {
        f'{image}.tex': {'icon': f'{image}.tex', 'atlas': icons[f'{image}.tex']}
        for image in re.findall(r'image = "(\w+)"', read('sketch'))}
    # hotspring.lua: crater_pool bank/build; bathbomb.lua: bath_bomb bank/build, the item that lights it.
    assets.add('anim/crater_pool.zip')
    add('bathbomb', 'bath_bomb', 'bath_bomb', 'idle', 'bathbomb')
    # tumbleweed.lua: four-faced bank/build tumbleweed (move_pre/move_loop/move_pst/idle) and the break fx.
    assets.add('anim/tumbleweed.zip')
    add('seeds', 'seeds', 'seeds', 'idle', 'seeds')
    add('seeds_cooked', 'seeds', 'seeds', 'cooked', 'seeds')
    # mushrooms.lua's capcommonfn/cookedcommonfn share mushrooms bank/build;
    # data.animname and data.pickloot select the distinct raw/cooked poses.
    mushroom_data = read('mushrooms').split('local data =', 1)[1]
    mushrooms = re.findall(r'animname\s*=\s*"([^"]+)",\s*pickloot\s*=\s*"([^"]+)"', mushroom_data)
    if len(mushrooms) != 3:
        raise ValueError('Expected the three source mushroom colour definitions')
    for colour, item in mushrooms:
        add(item, 'mushrooms', 'mushrooms', colour + '_cap', 'mushrooms')
        add(item + '_cooked', 'mushrooms', 'mushrooms', item + '_cooked', 'mushrooms')
    add('pinecone', 'pinecone', 'pinecone', 'idle', 'pinecone')
    add('acorn_cooked', 'acorn', 'acorn', 'cooked', 'acorn')
    add('poop', 'poop', 'poop', 'dump', 'poop')
    # poop.lua spawns flies as a NOCLICK/DECOR child, not as an inventory item.
    assets.add('anim/flies.zip')
    add('spoiled_food', 'spoiled', 'spoiled_food', 'idle', 'spoiledfood')
    # spoiledfood.lua's icebox_valid, which containers.lua's params.icebox.itemtestfn reads.
    items['spoiled_food']['tags'] = ['icebox_valid']
    # gunpowder.lua ground art; explode_small.lua plays anim/explode.zip (bank/build explode, clip small) as its fx.
    add('gunpowder', 'gunpowder', 'gunpowder', 'idle', 'gunpowder')
    # fence.lua MakeInvItem: bank/build `fence`, clip `inventory`. The placed `fence` uses bank `fence` (wide) and
    # `fence_thin` (narrow) with build `fence`.
    add('fence_item', 'fence', 'fence', 'inventory', 'fence')
    assets.add('anim/fence_thin.zip')
    assets.add('anim/explode.zip')
    for colour in ['red', 'blue', 'purple', 'green', 'orange', 'yellow']:
        add(colour + 'gem', 'gems', 'gems', colour + 'gem_idle', 'gem', loop=True)
    add('opalpreciousgem', 'gems', 'gems', 'opalgem_idle', 'gem', loop=True)
    for colour in ['crow', 'robin', 'robin_winter', 'canary']:
        item = 'feather_' + colour
        add(item, item, item, 'idle', 'feathers')

    # birds.lua makebird: a dropped bird shows SGbird's stunned_loop pose (crow bank, <name>_build).
    for item in ['crow', 'robin', 'robin_winter', 'canary']:
        add(item, 'crow', item + '_build', 'stunned_loop', 'birds', animation_archive='crow.zip', loop=True)
        # The shared crow bank animates bird_gem for the rift-possessed birds; plain birds' builds have no such symbol.
        items[item]['hiddenSymbols'] = ['bird_gem']
    # egg.lua: bird_egg and rottenegg share the birdegg bank and bird_eggs build; birdcage.lua lays them.
    add('bird_egg', 'birdegg', 'bird_eggs', 'idle', 'egg')
    add('bird_egg_cooked', 'birdegg', 'bird_eggs', 'cooked', 'egg')
    add('rottenegg', 'birdegg', 'bird_eggs', 'rotten', 'egg')
    # froglegs.lua commonfn(anim) and trunk.lua create_common(anim).
    add('froglegs', 'frog_legs', 'frog_legs', 'idle', 'froglegs')
    add('froglegs_cooked', 'frog_legs', 'frog_legs', 'cooked', 'froglegs')
    add('trunk_summer', 'trunk', 'koalephant_trunk', 'idle_summer', 'trunk')
    add('trunk_winter', 'trunk', 'koalephant_trunk', 'idle_winter', 'trunk')
    add('trunk_cooked', 'trunk', 'koalephant_trunk', 'cooked', 'trunk')
    # moon_mushroom.lua capfn and cookedfn.
    add('moon_cap', 'moon_cap', 'moon_cap', 'moon_cap', 'moon_mushroom')
    add('moon_cap_cooked', 'moon_cap', 'moon_cap', 'moon_cap_cooked', 'moon_mushroom')

    # torch.lua and hammer.lua deliberately split their bank and build archives.
    add('torch', 'torch', 'swap_torch', 'idle', 'torch', animation_archive='torch.zip')
    # backpack.lua: world bank backpack1/anim comes from backpack.zip, while
    # both ground and worn swap_body images come from swap_backpack.zip.
    add('backpack', 'backpack1', 'swap_backpack', 'anim', 'backpack', animation_archive='backpack.zip')
    add('krampus_sack', 'backpack1', 'swap_krampus_sack', 'anim', 'krampus_sack', animation_archive='backpack.zip')
    # containers.lua uses this animation bank for its 14-slot widget.
    assets.add('anim/ui_krampusbag_2x8.zip')
    # Inventory Bernie rests in bernie.zip; both animated ground forms share
    # bernie_build.zip, with the large bank supplied by bernie_big.zip.
    add('bernie_inactive', 'bernie', 'bernie_build', 'inactive', 'bernie_inactive', animation_archive='bernie.zip')
    # farm_plow.lua: inventory item is packed; deployed machinery overrides soil01.
    add('farm_plow_item', 'farm_plow', 'farm_plow', 'idle_packed', 'farm_plow')
    assets.update('anim/' + name + '.zip' for name in ['farm_soil', 'farm_soil_debris', 'smoke_puff_small', 'gridplacer'])
    assets.add('anim/bernie_big.zip')
    # mininglantern.lua registers lantern, with separate ground and worn builds.
    add('lantern', 'lantern', 'lantern', 'idle_off', 'mininglantern')
    assets.add('anim/swap_lantern.zip')
    # phonograph.lua and records.lua: source world poses, with independent inventory atlases.
    add('phonograph', 'phonograph', 'decor_phonograph', 'idle', 'phonograph')
    # anim.bin's snow placeholder has no build art; seasonal engine snow is hidden.
    items['phonograph']['hiddenSymbols'] = ['snow']
    assets.add('anim/structure_collapse_fx.zip')
    add('record', 'records', 'records', 'idle', 'records')
    add('lightbulb', 'bulb', 'bulb', 'idle', 'lightbulb')
    # plantables.lua: dug grass uses the grass bank, grass1 build and dropped pose.
    add('rock_avocado_fruit', 'rock_avo_fruit_master', 'rock_avocado_fruit_build', 'idle', 'rock_avocado_fruit', animation_archive='rock_avocado_fruit.zip', icon_name='rock_avocado_fruit_rockhard')
    for item, clip in [('rock_avocado_fruit_ripe', 'idle_split_open'), ('rock_avocado_fruit_ripe_cooked', 'cooked'), ('rock_avocado_fruit_sprout', 'idle_seed')]:
        add(item, 'rock_avo_fruit_master', 'rock_avocado_fruit_build', clip, 'rock_avocado_fruit', animation_archive='rock_avocado_fruit.zip')
    add('dug_rock_avocado_bush', 'rock_avocado', 'rock_avocado_build', 'dropped', 'plantables', animation_archive='rock_avocado.zip')
    add('dug_berrybush', 'berrybush', 'berrybush', 'dropped', 'plantables')
    assets.add('anim/snow.zip')
    add('dug_monkeytail', 'grass', 'reeds_monkeytails', 'dropped', 'plantables', animation_archive='grass.zip')
    add('dug_grass', 'grass', 'grass1', 'dropped', 'plantables', animation_archive='grass.zip')
    # plantables.lua: dug saplings use their own bank/build and dropped pose.
    for item in ['sapling', 'sapling_moon']:
        add('dug_' + item, item, item, 'dropped', 'plantables')
    # trap_starfish.lua dug_trap_starfish: PlayAnimation("inactive", true); trap_starfish.ts adds its deployable.
    add('dug_trap_starfish', 'star_trap', 'star_trap', 'inactive', 'trap_starfish', loop=True)
    # boat.lua common_item_fn_pre: the boat kit; boat_item.ts adds its deployable.
    add('boat_item', 'seafarer_boat', 'seafarer_boat', 'IDLE', 'boat')
    # ocean_trawler.lua MakeDeployableKitItem: the trawler's own bank and build at its kit clip; ocean_trawler_kit.ts adds
    # its deployable.
    add('ocean_trawler_kit', 'ocean_trawler', 'ocean_trawler', 'kit', 'ocean_trawler')
    # winona_battery_low.lua itemfn: the generator's own bank and build, folded; winona_battery_low_item.ts adds its
    # deployable and fuel.
    add('winona_battery_low_item', 'winona_battery_low', 'winona_battery_low', 'idle_ground', 'winona_battery_low')
    items['winona_battery_low_item']['name'] = messages['STRINGS.NAMES.WINONA_BATTERY_LOW']
    # winona_spotlight.lua itemfn: the spotlight's own bank and build, folded; winona_spotlight_item.ts adds its deployable.
    add('winona_spotlight_item', 'winona_spotlight', 'winona_spotlight', 'idle_ground', 'winona_spotlight')
    items['winona_spotlight_item']['name'] = messages['STRINGS.NAMES.WINONA_SPOTLIGHT']
    # player_common.lua: SGwilson's hop states onto and off the boat play player_boat_jump's clips.
    assets.add('anim/player_boat_jump.zip')
    # player_common.lua: commonstates.lua AddRowStates' rowing clips.
    assets.add('anim/player_oar.zip')
    # player_common.lua: SGwilson's heavy-lifting states and the carrier's idle, walk and talk clips.
    assets.add('anim/player_encumbered.zip')
    # player_common.lua: SGwilson's bundle, bundling and bundle_pst play player_wrap_bundle's wrap clips; bundle.lua
    # MakeContainer("bundle_container", "ui_bundle_2x2") declares the bundling container's widget.
    assets.add('anim/player_wrap_bundle.zip')
    # SGwilson.lua rebirth, from a meat effigy; statusdisplays.lua resurrectbuttonfx plays effigy_button's break.
    assets.update(['anim/player_rebirth.zip', 'anim/effigy_button.zip'])
    # SGwilson dochannelaction and the living / ghost builds of the selectable survivor.
    assets.add('anim/player_channel.zip')
    for build in ('wilson', 'ghost_wilson_build'):
        assets.update([f'anim/dynamic/{build}.zip', f'anim/dynamic/{build}.dyn'])
    assets.add('anim/ui_bundle_2x2.zip')
    assets.add('anim/mole_move_fx.zip')
    # lightcrab.lua Asset("ANIM", "anim/lightcrab.zip"): the lightcrab bank and build, mirrored for its extractor
    # profile's clip table until the prefab is ported.
    assets.add('anim/lightcrab.zip')
    # furniture_decor_items.lua MakeDecorItem("decor_portraitframe", ...) Asset("ANIM", ...): its bank and build, mirrored
    # for its extractor profile's clip table until the prefab is ported.
    assets.add('anim/decor_portraitframe.zip')
    # fruitfly.lua fruitfn: the Friendly Fruit Fly's fruit. OnLoseChild changes its inventory image to
    # fruitassets' INV_IMAGE fruitflyfruit_dead.
    add('fruitflyfruit', 'fruitflyfruit', 'fruitflyfruit', 'idle', 'fruitfly')
    items['fruitflyfruit']['inventoryImageVariants'] = {
        icon: {'icon': icon, 'atlas': icons[icon]} for icon in ('fruitflyfruit.tex', 'fruitflyfruit_dead.tex')}
    # hutch_fishbowl.lua: Hutch's leader item. RefreshFishBowlIcon changes its inventory image between the assets'
    # INV_IMAGE hutch_fishbowl and hutch_fishbowl_dead, the skin's name in place of hutch_fishbowl (prefabskin.lua
    # hutch_fishbowl_init_fn).
    add('hutch_fishbowl', 'fishbowl', 'hutch_fishbowl', 'idle_loop', 'hutch_fishbowl', loop=True)
    items['hutch_fishbowl']['inventoryImageVariants'] = {
        icon: {'icon': icon, 'atlas': icons[icon]}
        for name in ('hutch_fishbowl', 'hutch_fishbowl_fantasy', 'hutch_fishbowl_swamp')
        for icon in (name + '.tex', name + '_dead.tex')}
    # chester_eyebone.lua SetBuild switches to the snow and shadow builds; the static scan sees only the base one.
    assets.update(['anim/chester_eyebone_snow_build.zip', 'anim/chester_eyebone_shadow_build.zip'])

    # mole.lua uses a split animation bank/build; the live prefab selects SGmole clips.
    add('mole', 'mole', 'mole_build', 'idle_under', 'mole', animation_archive='mole_basic.zip', loop=True)

    # carrat.lua fn, including the split bank and the colour overrides used on load.
    add('carrat', 'carrat', 'carrat_build', 'planted', 'carrat', animation_archive='carrat_basic.zip')
    assets.update(['anim/carrat_yotc.zip', 'anim/yotc_carrat_colour_swaps.zip', 'anim/carrat_exhausted_yotc.zip',
                   'anim/carrat_traits_yotc.zip', 'anim/redpouch_yotc.zip'])
    # rabbit.lua: the rabbit bank from ds_rabbit_basic.zip with rabbit_build; BecomeWinterRabbit and BecomeBeardling
    # SetBuild the other two archives the prefab declares. SGrabbit selects the live clips.
    add('rabbit', 'rabbit', 'rabbit_build', 'idle', 'rabbit', animation_archive='ds_rabbit_basic.zip', loop=True)
    assets.update(['anim/rabbit_winter_build.zip', 'anim/beard_monster.zip'])

    # bee.lua commonfn: the bee bank from bee.zip with bee_build (workerbee) or bee_angry_build (killerbee and the
    # worker's spring build, worker_OnIsSpring).
    add('bee', 'bee', 'bee_build', 'idle', 'bee', animation_archive='bee.zip', loop=True)
    add('killerbee', 'bee', 'bee_angry_build', 'idle', 'bee', animation_archive='bee.zip', loop=True)
    # spider.lua create_spider: the spider bank from ds_spider_basic.zip with spider_build; SGspider's hop and
    # parasite_revive clips are in the other two ANIM archives the prefab declares.
    add('spider', 'spider', 'spider_build', 'idle', 'spider', animation_archive='ds_spider_basic.zip', loop=True)
    assets.update(['anim/ds_spider_boat_jump.zip', 'anim/ds_spider_parasite_death.zip'])
    # spider.lua create_warrior: the spider bank with spider_warrior_build; warrior_assets adds ds_spider_warrior.zip
    # (SGspider's warrior_atk leap).
    add('spider_warrior', 'spider', 'spider_warrior_build', 'idle', 'spider', animation_archive='ds_spider_basic.zip',
        loop=True)
    assets.update(['anim/ds_spider_warrior.zip'])
    # spider.lua create_dropper: the warrior's spider bank (ds_spider_basic, with dropper_enter's enter clip) and spider_white.
    add('spider_dropper', 'spider', 'spider_white', 'idle', 'spider', animation_archive='ds_spider_basic.zip',
        loop=True)
    # spider.lua create_healer: the spider bank from ds_spider_cannon.zip (its heal clip) with spider_wolf_build; DoHeal
    # spawns fx.lua's spider_heal_fx, spider_heal_target_fx and spider_heal_ground_fx from spider_heal_fx.zip.
    add('spider_healer', 'spider', 'spider_wolf_build', 'idle', 'spider', animation_archive='ds_spider_cannon.zip',
        loop=True)
    assets.update(['anim/spider_heal_fx.zip'])
    # spider.lua create_hider: the spider_hider bank and the DS_spider_caves build, both in ds_spider_caves.zip (the build
    # archive is named here), with its boat hop.
    add('spider_hider', 'spider_hider', 'ds_spider_caves', 'idle', 'spider',
        animation_archive='ds_spider_caves.zip', loop=True)
    assets.update(['anim/ds_spider_caves_boat_jump.zip'])
    # spider.lua create_spitter: the spider_spitter bank and the DS_spider2_caves build, both in ds_spider2_caves.zip
    # (the build archive is named here), with its boat hop. Its weapon throws spider_web_spit.lua's spit (spider_spit.zip),
    # whose acid-infused variant spawns fx.lua's round_puff_fx_sm (round_puff_fx.zip).
    add('spider_spitter', 'spider_spitter', 'ds_spider2_caves', 'idle', 'spider',
        animation_archive='ds_spider2_caves.zip', loop=True)
    assets.update(['anim/ds_spider2_caves_boat_jump.zip', 'anim/spider_spit.zip', 'anim/round_puff_fx.zip'])
    # spider.lua create_water: the spider_water bank and build, in the ocean amphibiouscreature's spider_water_water ones
    # (water_assets). SGspider_water spawns boat_water_fx.lua's wake (boat_water_fx2.zip) and fx.lua's splash_green
    # (pond_splash_fx.zip), ocean_splash_small1 (splash_water_drop.zip) and spider_mutate_fx (mutate_fx.zip).
    add('spider_water', 'spider_water', 'spider_water', 'idle', 'spider', loop=True)
    assets.update(['anim/spider_water_water.zip', 'anim/boat_water_fx2.zip', 'anim/pond_splash_fx.zip',
                   'anim/splash_water_drop.zip', 'anim/mutate_fx.zip'])
    # spider_mutators.lua MakeMutatorFn for mutator_water: its extra_data bank and build, PlayAnimation(mutator_target).
    add('mutator_water', 'spider_water_mutator', 'spider_water_mutator', 'water', 'spider_mutators')
    # spider.lua create_moon: the spider_moon bank and the ds_spider_moon build, both in ds_spider_moon.zip, with
    # spider_moon_common_init's web symbol from spider_white.zip; moon_assets adds ds_spider_basic.zip and its boat hop,
    # and DoSpikeAttack spawns moonspider_spike.lua's spike (spider_spike.zip).
    add('spider_moon', 'spider_moon', 'ds_spider_moon', 'idle', 'spider', loop=True,
        overrides={'web': {'archive': 'spider_white.zip', 'symbol': 'web'}})
    assets.update(['anim/ds_spider_basic.zip', 'anim/ds_spider_moon_boat_jump.zip', 'anim/spider_spike.zip'])
    # Live butterflies use this bank/build; SGbutterfly selects the flight clips
    # after OnDropped switches the stategraph to idle.
    add('butterfly', 'butterfly', 'butterfly_basic', 'idle', 'butterfly', loop=True)
    # fireflies.lua switches between swarm_pre/loop/pst rather than an item pose.
    add('fireflies', 'fireflies', 'fireflies', 'swarm_loop', 'fireflies', loop=True)
    add('lightflier', 'lightflier', 'lightflier', 'walk_loop', 'lightflier', loop=True)
    assets.update(('anim/bulb_plant_single.zip', 'anim/bulb_plant_springy.zip'))
    # butterfly.lua's OnDeploy spawns planted_flower from flower.lua.
    assets.add('anim/flowers.zip')
    # flower_cave.lua and lightflier_flower.lua share these world plant builds.
    assets.update('anim/bulb_plant_' + variant + '.zip' for variant in ['single', 'springy', 'double', 'triple'])
    add('yellowstaff', 'staffs', 'staffs', 'yellowstaff', 'staff')
    add('opalstaff', 'staffs', 'staffs', 'opalstaff', 'staff')
    add('greenstaff', 'staffs', 'staffs', 'greenstaff', 'staff')
    # staff.lua commonfn: anim = colour .. 'staff'; red is registered as `firestaff`, purple as `telestaff`.
    add('firestaff', 'staffs', 'staffs', 'redstaff', 'staff')
    add('telestaff', 'staffs', 'staffs', 'purplestaff', 'staff')
    add('orangestaff', 'staffs', 'staffs', 'orangestaff', 'staff')
    # staff.lua blue_common("blue", 1) is registered as `icestaff`.
    add('icestaff', 'staffs', 'staffs', 'bluestaff', 'staff')
    # staff_projectile.lua ice(): shatter.lua's frozen_shatter fx; commonstates' frozen states and freezable owners
    # OverrideSymbol("swap_frozen", "frozen", "frozen") from frozen.zip.
    assets.update(['anim/frozen_shatter.zip', 'anim/frozen.zip'])
    # blinkstaff SetFX: fx.lua sand_puff_large_front / sand_puff_large_back (bank/build sand_puff, clip forage_out).
    assets.add('anim/sand_puff.zip')
    # SGhound.lua workmoonbase: fx.lua mining_fx (bank and build mining_fx, clip anim).
    assets.add('anim/mining_fx.zip')
    assets.update(['anim/swap_staffs.zip', 'anim/player_staff.zip', 'anim/star_hot.zip', 'anim/star_cold.zip', 'anim/moonbase_fx.zip'])
    # trident.lua: ground bank/build trident from trident.zip, held swap_trident; SGwilson play_strum uses player_strum.zip.
    # fx.lua crab_king_waterspout (bank Bubble_fx) is the spell's water-column fx.
    add('trident', 'trident', 'trident', 'idle', 'trident')
    assets.update(['anim/swap_trident.zip', 'anim/player_strum.zip', 'anim/crab_king_bubble_fx.zip'])
    # staff_tornado.lua: the staff has separate ground and swap builds; its spell spawns the tornado (bank and build
    # tornado), whose skin tornado_crow comes with the staff skin (skinprefabs.lua granted_items).
    add('staff_tornado', 'tornado_stick', 'tornado_stick', 'idle', 'staff_tornado')
    assets.update(['anim/swap_tornado_stick.zip', 'anim/tornado.zip',
                   'anim/dynamic/tornado_crow.zip', 'anim/dynamic/tornado_crow.dyn'])
    # ruins_bat.lua: the ground bank ruins_bat is drawn with the held build swap_ruins_bat.
    add('ruins_bat', 'ruins_bat', 'swap_ruins_bat', 'idle', 'ruins_bat', animation_archive='ruins_bat.zip')
    # nightstick.lua: overlaid with the Lua-recorded configuration at runtime.
    add('nightstick', 'nightstick', 'nightstick', 'idle', 'nightstick')
    assets.add('anim/swap_nightstick.zip')
    # reskin_tool.lua uses its idle ground pose and a separate held build.
    add('reskin_tool', 'reskin_tool', 'reskin_tool', 'idle', 'reskin_tool')
    assets.add('anim/swap_reskin_tool.zip')
    assets.update(['anim/reskin_tool_fx.zip', 'anim/player_attacks.zip'])
    # books.lua MakeBook: bank/build books with PlayAnimation(def.name). SGwilson's
    # book/book2 states use player_actions_uniqueitem, swap_books symbols, book_fx
    # (book_fx_wicker) and the def.fx_under roots from fx_books.
    add('book_silviculture', 'books', 'books', 'book_silviculture', 'books')
    # Its fx_under is fx_books plants_small.
    add('book_horticulture', 'books', 'books', 'book_horticulture', 'books')
    # fx.lua fx_book_rain is spawned by components/book.lua at the reader on a successful read.
    add('book_rain', 'books', 'books', 'book_rain', 'books')
    # fx.lua fx_book_moon: bank/build fx_book_moon, play_fx.
    add('book_moon', 'books', 'books', 'book_moon', 'books')
    # Its fx_under is fx_books tentacles.
    add('book_tentacles', 'books', 'books', 'book_tentacles', 'books')
    assets.update(['anim/player_actions_uniqueitem.zip', 'anim/swap_books.zip',
                   'anim/book_fx_wicker.zip', 'anim/fx_books.zip', 'anim/fx_book_rain.zip', 'anim/fx_book_moon.zip'])
    add('hammer', 'hammer', 'swap_hammer', 'idle', 'hammer', animation_archive='hammer.zip')
    # glasscutter.lua: overlaid with the Lua-recorded configuration at runtime.
    add('glasscutter', 'glasscutter', 'glasscutter', 'idle', 'glasscutter')
    assets.add('anim/swap_glasscutter.zip')
    # axe_pickaxe.lua has a separate swap build in addition to its ground bank.
    add('multitool_axe_pickaxe', 'multitool_axe_pickaxe', 'multitool_axe_pickaxe', 'idle', 'axe_pickaxe')
    assets.add('anim/swap_multitool_axe_pickaxe.zip')
    # pickaxe_lunarplant.lua: one build holds the ground idle / broken clips and the held swap_pickaxe_lunarplant.
    add('pickaxe_lunarplant', 'pickaxe_lunarplant', 'pickaxe_lunarplant', 'idle', 'pickaxe_lunarplant')
    # voidcloth_umbrella.lua: one build holds the ground clips, the dome's and the held swap_umbrella.
    add('voidcloth_umbrella', 'umbrella_voidcloth', 'umbrella_voidcloth', 'idle', 'voidcloth_umbrella')
    # healingsalve.lua MakeHealingSalve('healingsalve'): its default bank and build are spider_gland_salve.
    add('healingsalve', 'spider_gland_salve', 'spider_gland_salve', 'idle', 'healingsalve')
    # MakeHealingSalve('healingsalve_acid' / 'healingsalve_fumarole', ...): ACID_DATA / FUMAROLE_DATA bank and build.
    for salve in ('healingsalve_acid', 'healingsalve_fumarole'):
        add(salve, salve, salve, 'idle', 'healingsalve')
    # mandrake_inactive.lua rawfn: commonfn('object', true), bank and build mandrake. mandrake_active.lua (the walking
    # mandrake) plays its live clips from the same archive.
    add('mandrake', 'mandrake', 'mandrake', 'object', 'mandrake_inactive')
    # forge_repair_kits.lua MakeKit('lunarplant_kit', ...): bank and build are the kit name, PlayAnimation('idle').
    add('lunarplant_kit', 'lunarplant_kit', 'lunarplant_kit', 'idle', 'forge_repair_kits')
    # bomb_lunarplant.lua: one build holds the ground idle, the thrown spin_loop / spin_idle, the held
    # swap_bomb_lunarplant and bomb_lunarplant_explode_fx's used clip, whose sleepcloud_pre comes from sleepcloud.
    add('bomb_lunarplant', 'bomb_lunarplant', 'bomb_lunarplant', 'idle', 'bomb_lunarplant')
    # pumpkin_bomb.lua: one build holds the ground idle, the thrown spin_loop, the held swap_pumpkin_bomb and the used
    # clip of pumpkin_bomb_explode_fx.
    add('pumpkin_bomb', 'pumpkin_bomb', 'pumpkin_bomb', 'idle', 'pumpkin_bomb')
    # SGwilson's throw state uses throw_pre / throw from player_actions_boomerang.
    assets.update(['anim/sleepcloud.zip', 'anim/player_actions_boomerang.zip'])
    # SGwilson's use_beef_bell plays player_actions_cowbell's cowbell clip.
    assets.add('anim/player_actions_cowbell.zip')
    # nightsword.lua: ground nightmaresword bank/build; equip uses swap_nightmaresword.
    add('nightsword', 'nightmaresword', 'nightmaresword', 'idle', 'nightsword')
    assets.add('anim/swap_nightmaresword.zip')
    # armor_snurtleshell.lua: ground and worn art share armor_slurtleshell (swap_body_tall);
    # SGwilson's shell states use the hideshell/hitshell clips from player_slurtle_armor.
    add('armorsnurtleshell', 'armor_slurtleshell', 'armor_slurtleshell', 'anim', 'armor_snurtleshell')
    assets.add('anim/player_slurtle_armor.zip')
    # armor_bramble.lua: ground and worn swap_body art share one build; bramblefx.lua: the thorns it releases.
    add('armor_bramble', 'armor_bramble', 'armor_bramble', 'anim', 'armor_bramble')
    assets.add('anim/bramblefx.zip')
    # amulet.lua: the red amulet's ground pose is amulets/redamulet; worn art is torso_amulets' redamulet swap_body symbol.
    # SGwilson's amulet_rebirth overrides FX from player_amulet_resurrect.
    add('amulet', 'amulets', 'amulets', 'redamulet', 'amulet', icon_name='amulet')
    assets.update(['anim/torso_amulets.zip', 'anim/player_amulet_resurrect.zip'])
    add('bugnet', 'bugnet', 'swap_bugnet', 'idle', 'bugnet', animation_archive='bugnet.zip')
    assets.add('anim/player_actions_bugnet.zip')
    # fishingrod.lua: ground idle from fishingrod, held swap_fishingrod; SGwilson fishing states use player_actions_fishing.
    add('fishingrod', 'fishingrod', 'fishingrod', 'idle', 'fishingrod')
    # catchfish swaps the landed fish's build (pondfish: fish01) into the fish01 symbol.
    assets.update(['anim/swap_fishingrod.zip', 'anim/player_actions_fishing.zip', 'anim/fish01.zip'])
    # burnable structure FX from fire.lua; LIGHT uses player_actions_item.zip.
    assets.add('anim/fire.zip')
    # smoke_plant.lua: the smoke of a smoldering burnable.
    assets.add('anim/smoke_plants.zip')
    # pitchfork.lua: idle ground bank/build and separate held swap symbols.
    for item in ['pitchfork', 'goldenpitchfork']:
        add(item, item, item, 'idle', 'pitchfork')
        assets.add('anim/swap_' + item + '.zip')
    assets.add('anim/player_actions_shovel.zip')
    # farm_hoe.lua: ground builds differ from the golden held swap build.
    add('farm_hoe', 'quagmire_hoe', 'quagmire_hoe', 'idle', 'farm_hoe')
    add('golden_farm_hoe', 'goldenhoe', 'goldenhoe', 'idle', 'farm_hoe')
    assets.update(['anim/swap_goldenhoe.zip', 'anim/player_actions_till.zip'])
    # wateringcan.lua MakeWateringCan("wateringcan"): its bank and build, the held swap_wateringcan, and SGwilson's pour
    # state (water_pre / water) from player_actions_farming.
    add('wateringcan', 'wateringcan', 'wateringcan', 'idle', 'wateringcan')
    add('oar', 'oar', 'oar', 'idle', 'oar')
    assets.add('anim/swap_oar.zip')
    # wormlight.lua item_commonfn("worm_light_lesser", "worm_light_lesser", lesseritemfn): the edible glowing worm light.
    add('wormlight_lesser', 'worm_light_lesser', 'worm_light_lesser', 'idle', 'wormlight')
    assets.update(['anim/swap_wateringcan.zip', 'anim/player_actions_farming.zip'])
    assets.add('levels/textures/Ground_noise_dirt.tex')
    for item in ['axe', 'goldenaxe', 'pickaxe', 'goldenpickaxe', 'shovel', 'goldenshovel']:
        source = 'pickaxe' if 'pickaxe' in item else 'shovel' if 'shovel' in item else 'axe'
        add(item, item, item, 'idle', source)
    # shovel.lua's worn symbols come from swap builds, independently of idle art.
    assets.update(['anim/swap_shovel.zip', 'anim/swap_goldenshovel.zip'])
    add('moonglassaxe', 'glassaxe', 'glassaxe', 'idle', 'axe')
    # walls.lua gives every wall item the shared wall bank and its own build.
    # wall_stone_2_item and wall_ruins_2_item ship no inventory icon in DST.
    for item, bank, animation_archive in [
        ('wall_stone_item', 'wall', 'wall.zip'),
        ('wall_wood_item', 'wall', 'wall.zip'),
        ('wall_hay_item', 'wall', 'wall.zip'),
        ('wall_ruins_item', 'wall', 'wall.zip'),
        ('wall_moonrock_item', 'wall', 'wall.zip'),
        ('wall_scrap_item', 'wall', 'wall.zip'),
        ('wall_dreadstone_item', 'wall_dreadstone', 'wall_dreadstone.zip'),
    ]:
        add(item, bank, item.removesuffix('_item'), 'idle', 'walls', animation_archive=animation_archive)

    # meats.lua passes bank/build/animation to common() for every edible form.
    meat_source = read('meats')
    constructors = {}
    for match in re.finditer(r'local function (\w+)\(\)\n(.*?)(?=\nlocal function|\nreturn Prefab)', meat_source, re.S):
        common = re.search(r'common\("([^"]+)",\s*"([^"]+)",\s*"([^"]+)"', match[2])
        if common:
            constructors[match[1]] = common.groups()
    for item, constructor in re.findall(r'Prefab\("([^"]+)",\s*(\w+)', meat_source):
        if constructor in constructors and not item.startswith('quagmire_'):
            add(item, *constructors[constructor], 'meats')

    # pondfish.lua commonfn("fish", "fish", ...) plays idle once, and pondfish.ts flops it; mermhead's deconstruct loot returns it.
    add('pondfish', 'fish', 'fish', 'idle', 'pondfish')

    # veggies.lua uses each vegetable's bank/build with idle and cooked clips.
    for item in re.findall(r'^\s+(\w+)\s*=\s*MakeVegStats\(', read('veggies'), re.M):
        icon = 'quagmire_' + item if item in {'tomato', 'onion'} else item
        add(item, item, item, 'idle', 'veggies', icon_name=icon)
        add(item + '_cooked', item, item, 'cooked', 'veggies', icon_name=icon + '_cooked')

    # veggies.lua fn_seeds: every non-SEEDLESS veggie shares the farm_plant_seeds bank/build and
    # selects its clip by name; farmplantable then sows farm_plant_<name> (farm_plant_defs.lua
    # supplies each plant's bank/build, with farm_soil's soil01 overriding the ground symbol).
    veggies_lua = read('veggies')
    seedless = set(re.findall(r'(\w+)\s*=\s*true', re.search(r'local SEEDLESS =\s*\{(.*?)\}', veggies_lua, re.S)[1]))
    plant_defs = read('farm_plant_defs')
    for item in re.findall(r'^\s+(\w+)\s*=\s*MakeVegStats\(', veggies_lua, re.M):
        if item in seedless:
            continue
        add(item + '_seeds', 'farm_plant_seeds', 'farm_plant_seeds', item, 'veggies')
        entry = re.search(r'PLANT_DEFS\.' + item + r'\s*=\s*\{([^}]*)\}', plant_defs)[1]
        bank = re.search(r'bank\s*=\s*"([^"]+)"', entry)
        build = re.search(r'build\s*=\s*"([^"]+)"', entry)
        assets.update('anim/' + name + '.zip' for name in {(bank or [0, 'farm_plant_' + item])[1], (build or [0, 'farm_plant_' + item])[1]})
    # veggies.lua fn_dried: the dryable table's build is both bank and build, clip dried_<name>.
    entries = list(re.finditer(r'^\s+(\w+)\s*=\s*MakeVegStats\(', veggies_lua, re.M))
    for index, entry in enumerate(entries):
        body = veggies_lua[entry.end():entries[index + 1].start() if index + 1 < len(entries) else len(veggies_lua)]
        dried = re.search(r'\{\s*build = "([^"]+)",\s*hunger', body)
        if dried:
            add(entry[1] + '_dried', dried[1], dried[1], 'dried_' + entry[1], 'veggies')

    # preparedfoods.lua overrides swap_food; later foods use additional builds.
    # Of preparedfoods_warly.lua's, only the foods preparedfoods_warly.ts ports.
    foods = (scripts / 'preparedfoods.lua').read_text() + (scripts / 'preparedfoods_warly.lua').read_text()
    not_ported = {'nightmarepie', 'glowberrymousse', 'dragonchilisalad', 'gazpacho', 'potatosouffle', 'monstertartare',
                  'freshfruitcrepes', 'bonesoup', 'moqueca'}
    entries = list(re.finditer(r'^(?:\t| {4})(\w+)\s*=\s*\n(?:\t| {4})\{', foods, re.M))
    for index, entry in enumerate(entries):
        if entry[1] in not_ported:
            continue
        body = foods[entry.end():entries[index + 1].start() if index + 1 < len(entries) else len(foods)]
        override = re.search(r'overridebuild\s*=\s*"([^"]+)"', body)
        basename = re.search(r'basename\s*=\s*"([^"]+)"', body)
        build = override[1] if override else 'cook_pot_food'
        add(entry[1], 'cook_pot_food', build, 'idle', 'preparedfoods',
            animation_archive='cook_pot_food.zip',
            overrides={'swap_food': {'archive': build + '.zip', 'symbol': basename[1] if basename else entry[1]}})

    # preparedfoods.lua fn of spicedfoods.lua's foods, which groundItems.ts makes of every prepared food: the spice's
    # image over the food's, and STRINGS.NAMES[spice.."_FOOD"].
    spices = {spice: {'foodName': messages[f'STRINGS.NAMES.{spice.upper()}_FOOD'],
                      'icon': spice + '_over.tex', 'atlas': icons[spice + '_over.tex']}
              for spice in re.findall(r'^\s*(SPICE_\w+)\s*=\s*\{', (scripts / 'spicedfoods.lua').read_text().lower(), re.M | re.I)}
    assets.update(['anim/plate_food.zip', 'anim/spices.zip'])

    # pocketwatch.lua / pocketwatch_portal.lua: PocketWatchCommon.common_fn("pocketwatch", <build>, ...), and the idle clip.
    for watch, build in (('heal', 'marble'), ('revive', 'wood'), ('warp', 'warp'), ('recall', 'recall')):
        add('pocketwatch_' + watch, 'pocketwatch', 'pocketwatch_' + build, 'idle', 'pocketwatch',
            animation_archive='pocketwatch.zip')
    add('pocketwatch_portal', 'pocketwatch', 'pocketwatch_portal', 'idle', 'pocketwatch_portal',
        animation_archive='pocketwatch.zip')
    add('pocketwatch_weapon', 'pocketwatch_weapon', 'pocketwatch_weapon', 'idle', 'pocketwatch_weapon', loop=True)
    add('pocketwatch_dismantler', 'pocketwatch_dismantler', 'pocketwatch_dismantler', 'idle', 'pocketwatch_dismantler')
    add('pocketwatch_parts', 'pocketwatch_parts', 'pocketwatch_parts', 'idle1', 'pocketwatch_parts')
    # lucy.lua and wereitems.lua: MakeWereItem(were_mode) plays "idle_"..were_mode.
    add('lucy', 'Lucy_axe', 'lucy_axe', 'idle', 'lucy')
    for mode in ('beaver', 'moose', 'goose'):
        add('wereitem_' + mode, 'wereitems', 'wereitems', 'idle_' + mode, 'wereitems')
    # What Lucy swaps in the hand and turns with, and the effects of the turns.
    assets.update(['anim/swap_lucy_axe.zip', 'anim/axe_transform_fx.zip', 'anim/weremoose_poof_fx.zip'])
    # The effects and markers of the watches, the portal and the weapon.
    assets.update(['anim/pocketwatch_casting_fx.zip', 'anim/pocketwatch_warp_casting_fx.zip',
                   'anim/pocketwatch_warp_marker.zip', 'anim/pocketwatch_portal_fx.zip',
                   'anim/pocketwatch_weapon_fx.zip', 'fx/pocketwatch.tex'])
    # Static world imports have art, but do not become inventory/gameplay items.
    static_source = runpy.run_path(str(Path(__file__).with_name('static-ground-items.py')))
    static_items = static_source['read_static_items'](add, items, read)
    static_variants = static_source['read_static_variants']()
    # Exhaustively check the shared relic banks/poses, without rendering every prefab.
    relic_art = {f'ruins_{name}/{clip}': {'animationArchive': f'ruins_{name}.zip', 'bank': f'ruins_{name}', 'animation': clip}
                 for name in ['table', 'chair', 'vase', 'chipbowl', 'bowl', 'plate']
                 for clip in (['idle', 'broken', 'hit', 'repair'] if name in ['table', 'chair', 'vase'] else ['idle', 'broken'])}
    static_source['check_animation_clips'](items | static_items | relic_art, static_variants, args.source)

    # bundle.lua UpdateInventoryImage of the unskinned bundle: bundle_small / _medium / _large.
    static_items['bundle']['inventoryImageVariants'] = {
        f'bundle{size}.tex': {'icon': f'bundle{size}.tex', 'atlas': icons[f'bundle{size}.tex']}
        for size in ('_small', '_medium', '_large')}
    # Skin builds replace matching symbols while the original bank keeps its pose.
    skin_specs = {}
    staff_morph_skins = {}
    skins = read('skinprefabs')
    for match in re.finditer(r'CreatePrefabSkin\("([^"]+)",\s*\{(.*?)\}\)\)', skins, re.S):
        base = re.search(r'base_prefab\s*=\s*"([^"]+)"', match[2])
        if not base or base[1] not in items | static_items:
            continue
        override = re.search(r'build_name_override\s*=\s*"([^"]+)"', match[2])
        build = override[1] if override else match[1]
        path = f'dynamic/{build}.zip'
        (items | static_items)[base[1]]['skinArchives'][match[1]] = path
        icon = match[1] + (heatrock_range if base[1] == 'heatrock' else '') + '.tex'
        if base[1] == 'bundle':
            # bundle.lua UpdateInventoryImage: ChangeImageName(skin_name..suffix), "_small" before any wrap
            # (prefabskin.lua bundle_init_fn); every size of every skin is an inventory image.
            for size in ('_small', '_medium', '_large'):
                image = match[1] + size + '.tex'
                if image not in icons:
                    raise ValueError(f'No inventory icon for {image}')
                static_items['bundle']['inventoryImageVariants'][image] = {'icon': image, 'atlas': icons[image]}
            icon = match[1] + '_small.tex'
        elif base[1] in static_items:
            # Other static art skins (bundlewrap's come from its recipe's skins) are not inventory specs here.
            assets.update(['anim/' + path, 'anim/' + str(Path(path).with_suffix('.dyn'))])
            continue
        if base[1] == 'heatrock':
            heatrock_images(match[1])
        if icon not in icons:
            raise ValueError(f'No inventory icon for skin {match[1]}')
        if base[1] == 'yellowstaff':
            granted = re.search(r'granted_items\s*=\s*\{\s*"([^"]+)"', match[2])
            if not granted:
                raise ValueError(f'Missing morph skin for {match[1]}')
            staff_morph_skins[match[1]] = granted[1]
        skin_specs[match[1]] = {'itemId': base[1], 'name': messages.get('STRINGS.SKIN_NAMES.' + match[1], match[1]),
                                 'icon': icon, 'atlas': icons[icon]}
        assets.update(['anim/' + path, 'anim/' + str(Path(path).with_suffix('.dyn'))])

    # MakeInventoryFloatable of the gameplay items and of the loose static art alike (a shadowheart in a cove floats).
    for item, definition in [*items.items(), *static_items.items()]:
        floater = read_floater(scripts, item, Path(definition['source']).stem, read)
        if floater is None:
            continue
        definition['floater'] = floater
        swap = floater.get('bankSwap')
        if swap:
            # Floater:SwitchToFloatAnim draws floating_items' floating_item bank with swap_spear from the swap build, one
            # of the item's own ANIM assets.
            assets.update(['anim/floating_items.zip', 'anim/' + swap['build'] + '.zip'])
            if swap['build'] + '.zip' not in definition['buildArchives']:
                definition['buildArchives'].append(swap['build'] + '.zip')
    # float_fx.lua float_fx_front / float_fx_back, and fx.lua splash, beside a floating item.
    assets.update(['anim/float_fx.zip', 'anim/splash.zip'])

    output = package / 'src/groundItems.json'
    serialized = json.dumps({'items': items, 'spices': spices, 'staticItems': static_items, 'staticVariants': static_variants,
                             'skinSpecs': skin_specs, 'staffMorphSkins': staff_morph_skins}, ensure_ascii=False, indent=2) + '\n'
    if args.check:
        if output.read_text() != serialized:
            raise ValueError('groundItems.json is out of date')
    else:
        output.write_text(serialized)
    with zipfile.ZipFile(args.source / 'databundles/anim_dynamic.zip') as dynamic:
        for relative in sorted(assets):
            data = dynamic.read(relative) if relative.startswith('anim/dynamic/') and relative.endswith('.zip') else (args.source / relative).read_bytes()
            target = repo / 'public/dst/data' / relative
            if args.check:
                if not target.exists() or target.read_bytes() != data:
                    raise ValueError(f'Missing or different asset: {relative}')
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
    print(f'{"Checked" if args.check else "Imported"} {len(items)} ground items, {len(static_items)} static art entries, '
          f'{len(skin_specs)} inventory skins, {len(assets)} assets')


if __name__ == '__main__':
    main()
