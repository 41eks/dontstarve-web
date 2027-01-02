"""Build the examine and announce strings from the DST Lua sources: chinese_s.po's STRINGS.CHARACTERS, ARCHIVE_RUNE_STATUE and NIGHTMARE_OVERGROWTH entries."""
import argparse
import json
from pathlib import Path
import re

# wilson speaks STRINGS.CHARACTERS.GENERIC; only playable characters with their own speech are kept.
CHARACTERS = ('GENERIC', 'WORTOX', 'WANDA', 'WOODIE')
# foodbuffs.lua MakeBuff, whose sleepimmunity says nothing.
FOOD_BUFFS = ('ATTACK', 'PLAYERABSORPTION', 'WORKEFFECTIVENESS', 'MOISTUREIMMUNITY', 'ELECTRICATTACK', 'SLEEPRESISTANCE')
BUFF_KEYS = tuple(f'ANNOUNCE_{change}_BUFF_{buff}' for change in ('ATTACH', 'DETACH') for buff in FOOD_BUFFS)
CHARACTER_KEYS = (*BUFF_KEYS, 'DESCRIBE', 'DESCRIBE_GENERIC', 'DESCRIBE_TOODARK', 'DESCRIBE_SMOLDERING',
                  # SGwilson.lua tent: GetString(inst, failreason).
                  'ANNOUNCE_DESPAWN', 'ANNOUNCE_NODAYSLEEP', 'ANNOUNCE_NONIGHTSIESTA', 'ANNOUNCE_NOSLEEPONFIRE', 'ANNOUNCE_NOHUNGERSLEEP',
                  'ANNOUNCE_HEALINGSALVE_ACIDBUFF_DONE', 'ANNOUNCE_HEALINGSALVE_FUMAROLEBUFF_DONE',
                  # actions.lua INTERACT_WITH and farmplantstress.lua GetStressDescription.
                  'ANNOUNCE_TALK_TO_PLANTS', 'DESCRIBE_PLANTHAPPY', 'DESCRIBE_PLANTSTRESSED', 'DESCRIBE_PLANTVERYSTRESSED',
                  # wardrobe.lua OnIgnite and SGwilson.lua openwardrobe.
                  'ANNOUNCE_NOWARDROBEONFIRE',
                  # wanda.lua, pocketwatch.lua and pocketwatch_portal.lua.
                  'ANNOUNCE_WANDA_NORMALTOOLD', 'ANNOUNCE_WANDA_YOUNGTONORMAL', 'ANNOUNCE_WANDA_OLDTONORMAL',
                  'ANNOUNCE_WANDA_NORMALTOYOUNG', 'ANNOUNCE_POCKETWATCH_MARK', 'ANNOUNCE_POCKETWATCH_RECALL',
                  'ANNOUNCE_POCKETWATCH_PORTAL', 'ANNOUNCE_POCKETWATCH_OPEN_PORTAL',
                  'ANNOUNCE_POCKETWATCH_OPEN_PORTAL_DIFFERENTSHARD')
ENTRY = re.compile(r'msgctxt "((?:[^"\\]|\\.)*)"\nmsgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"')


# GetActionFailString(inst, action, reason): the ported actions' failure lines and each character's fallback.
ACTIONFAIL_ACTIONS = ('WRAPBUNDLE', 'GIVE', 'CHANGEIN', 'SHAVE', 'USEITEMON', 'ROW_FAIL', 'USEKLAUSSACKKEY', 'PICKUP',
                     'CAST_POCKETWATCH', 'DISMANTLE_POCKETWATCH', 'TEACH', 'CHARGE_FROM')


# worm.lua displaynamefn: STRINGS.NAMES of what the worm looks like; nightmarefissure.lua, shadowthrall_horns.lua and
# shadowthrall_hands.lua displaynamefn; beequeenhive.lua BaseDisplayNameFn.
NAMES = ('WORM', 'WORM_DIRT', 'WORM_PLANT', 'DREADSTONE_STACK', 'SHADOWTHRALL_HORNS_ALLEGIANCE',
         'SHADOWTHRALL_HANDS_ALLEGIANCE', 'BEEQUEENHIVE', 'BEEQUEENHIVEGROWING', 'BLUEPRINT', 'BLUEPRINT_RARE', 'UNKNOWN',
         'SKETCH')
# blueprint.lua names a blueprint after the recipe it teaches.
RECIPE_NAMES = {recipe['name'].upper() for recipe in json.loads(
    (Path(__file__).resolve().parents[2] / 'animation/recipes.json').read_text(encoding='utf8'))['recipes']}


def wanted(path):
    # farm_plants.lua RandomSeedDescriptionFn names the plant an identified seed grows into.
    if path[:2] == ['STRINGS', 'NAMES'] and len(path) == 3 and (
            path[2] in NAMES or path[2] in RECIPE_NAMES or path[2].startswith('FARM_PLANT_')):
        return path[1:]
    if path[:2] in (['STRINGS', 'ARCHIVE_RUNE_STATUE'], ['STRINGS', 'NIGHTMARE_OVERGROWTH']):
        return path[1:]
    if path[:2] == ['STRINGS', 'CHARACTERS'] and len(path) > 3 and path[2] in CHARACTERS:
        if path[3] in CHARACTER_KEYS or path[3].startswith('DESCRIBE_PLANTSTRESSOR') or path[3] == 'ACTIONFAIL_GENERIC':
            return path[1:]
        if path[3] == 'ACTIONFAIL' and len(path) > 4 and path[4] in ACTIONFAIL_ACTIONS:
            return path[1:]
    return None


def lists(node):
    """A Lua table of numbered lines stays a list, as `#topic_tab` reads it."""
    if not isinstance(node, dict):
        return node
    if node and all(key.isdigit() for key in node):
        return [lists(node[key]) for key in sorted(node, key=int)]
    return {key: lists(value) for key, value in sorted(node.items())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    po = (args.source / 'databundles/scripts_unpacked/scripts/languages/chinese_s.po').read_text(encoding='utf8')
    # Preserve the project's existing nitre formation display name.
    strings = {'NAMES': {'NITRE_FORMATION': '硝石矿'}}
    count = 0
    for context, msgid, msgstr in ENTRY.findall(po):
        path = wanted(context.split('.'))
        if path is None:
            continue
        node = strings
        for key in path[:-1]:
            node = node.setdefault(key, {})
        node[path[-1]] = json.loads(f'"{msgstr or msgid}"', strict=False)
        count += 1
    generic = strings['CHARACTERS']['GENERIC']
    if not {'BIRDCAGE', 'ROCK', 'EVERGREEN'} <= set(generic['DESCRIBE']) or 'DESCRIBE_GENERIC' not in generic:
        raise ValueError('Missing supported examine strings')
    target = Path(__file__).resolve().parents[2] / 'componets/src/strings.json'
    text = json.dumps(lists(strings), ensure_ascii=False, separators=(',', ':')) + '\n'
    if args.check:
        if target.read_text(encoding='utf8') != text:
            raise ValueError(f'{target} differs from the source strings')
    else:
        target.write_text(text, encoding='utf8')
    print(f'{"Checked" if args.check else "Imported"} {count} strings')


if __name__ == '__main__':
    main()
