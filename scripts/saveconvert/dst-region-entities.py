#!/usr/bin/env python3
"""The imported DST prefabs: which keys each one saves, and the component rule that converts each key.

Each entry lists the keys of the prefab's GetPersistData (its components' OnSave tables and its own OnSave fields) with
the rule from dst-region-components.py and the prefab's tuning limits, in the order the project writes them. A key that
is not listed is unsupported and fails the import, so adding a prefab means stating how each saved key converts rather
than copying arbitrary Lua data. `onload` rules check what the prefab's OnLoad reads across several keys.
"""
from itertools import combinations
import json
import math
from dataclasses import dataclass, field
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[2]
C = runpy.run_path(str(Path(__file__).with_name('dst-region-components.py')))
(flag, boolean, fixed, integer, number, choice, text, ignored, keep, table, is_count, in_range, needs_items,
 pickable, witherable, growable, workable, work_left, lunar_hail_buildup, timers, ordered, remaining, running, defaulted,
 fraction, partial, anything, health, childspawner, SPAWN_FIELDS, known_locations, upgradeable, container, stewer,
 stackable, inventory_item_moisture, perishable, submersible, scenario_runner, entity_tracker, world_migrator,
 object_spawner, teleporter, empty_table, fishable, construction_site, saved_rotation, true_flags, petrifiable, shaveable,
 periodic_spawner, beard, domesticatable, unnamed, leader, leader_followers, creature_moisture, ramping_spawner, exclusive,
 together, burnt_structure, linked_teleporter, empty_inventory, herd, mood, spell_targets, furniture_decor_taker) = (C[name] for name in (
    'flag', 'boolean', 'fixed', 'integer', 'number', 'choice', 'text', 'ignored', 'keep', 'table', 'is_count',
    'in_range', 'needs_items', 'pickable', 'witherable', 'growable', 'workable', 'work_left', 'lunar_hail_buildup',
    'timers', 'ordered', 'remaining', 'running', 'defaulted', 'fraction', 'partial', 'anything', 'health', 'childspawner',
    'SPAWN_FIELDS', 'known_locations', 'upgradeable', 'container', 'stewer', 'stackable', 'inventory_item_moisture',
    'perishable', 'submersible', 'scenario_runner', 'entity_tracker', 'world_migrator', 'object_spawner', 'teleporter',
    'empty_table', 'fishable', 'construction_site', 'saved_rotation', 'true_flags', 'petrifiable', 'shaveable',
    'periodic_spawner', 'beard', 'domesticatable', 'unnamed', 'leader', 'leader_followers', 'creature_moisture',
    'ramping_spawner', 'exclusive', 'together', 'burnt_structure', 'linked_teleporter', 'empty_inventory',
    'herd', 'mood', 'spell_targets', 'furniture_decor_taker'))

DEFINITIONS = json.loads((ROOT / 'packages/prefab/src/definitions.json').read_text())
ANIMATED_BUILDINGS = DEFINITIONS['animatedBuildings']
WALLS = DEFINITIONS['walls']
EQUIPMENT = DEFINITIONS['equipment']
GROUND_ART = json.loads((ROOT / 'packages/prefab/src/groundItems.json').read_text())
GROUND_ITEMS = GROUND_ART['items']
HATS = json.loads((ROOT / 'packages/prefab/src/hats.json').read_text())['hats']


@dataclass(frozen=True)
class Entity:
    """How one source prefab's saved table converts.

    saved: saved key -> rule, in the order the project writes their components.
    required: saved keys every non-empty table has. `empty`: an empty table (an unsaved entity) imports with no state.
    defaults: values for unsaved keys whose rule still writes state (the value the constructor or OnLoad uses).
    base: components every imported record starts with. order: the project's component order, where it differs from
    the order the rules write them in. skins: the skinnames GetSaveRecord may write (a set, or a function of the prefab);
    None rejects any skin. height: 'ground' (y = 0), 'raised' (an item keeps its height) or 'settles' (a boulder still
    falling lands). save_as: the project prefab the records are saved under, when it is not the source prefab.
    """
    saved: dict = field(default_factory=dict)
    required: tuple = ()
    empty: bool = False
    defaults: dict = field(default_factory=dict)
    base: dict = field(default_factory=dict)
    onload: tuple = ()
    order: tuple = ()
    skins: object = None
    height: str = 'ground'
    save_as: str | None = None

    @property
    def needs_items(self):
        return any(getattr(rule, 'needs_items', False) for rule in (*self.saved.values(), *self.onload))


def entity(saved=None, **options):
    return Entity(saved or {}, **options)


def building_skins(upgraded=True):
    """The animated building's skins (packages/prefab/src/definitions.json). Without `upgraded`, an upgraded skin is
    rejected: DoUpgradeVisuals derives the *_upgraded_* build at runtime, so the saved skinname is the base skin."""
    def skins(prefab):
        names = set(ANIMATED_BUILDINGS[prefab]['skinArchives'])
        return names if upgraded else {name for name in names if not name.startswith(f'{prefab}_upgraded_')}
    return skins


# --- Rules for saved state that only these prefabs have ---------------------------------------------------------------

def hutch_amorphous(value, context):
    saved = table(value, context, 'Hutch form', ('form',), ('form',))
    if saved['form'] not in ('FUGU', 'MUSIC'):
        context.fail('Hutch form FUGU or MUSIC', saved['form'])
    context.write('amorphous', dict(saved))


def eater_time_since_eat(value, context):
    """eater.lua OnSave's time_since_eat. The rabbit's eater keeps no such clock (it only refreshes the perish time on
    eating), so a valid record is dropped."""
    state = table(value, context, 'eater', ('time_since_eat',), ('time_since_eat',))
    if not in_range(state['time_since_eat'], 0, math.inf):
        context.fail('eater.time_since_eat', state['time_since_eat'])


def canary_gaslevel(value, context):
    """birds.lua OnCanarySave's gaslevel: math.ceil of a positive level. It is only registered in a world with a
    toadstoolspawner, which the project does not port, so a valid level is dropped like the forest's unsaved one."""
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        context.fail('gaslevel', value)


# farm_plant_defs.lua PLANT_DEFS, randomseed apart.
FARM_PLANTS = tuple(f'farm_plant_{name}' for name in (
    'asparagus', 'carrot', 'corn', 'dragonfruit', 'durian', 'eggplant', 'garlic', 'onion', 'pepper', 'pomegranate',
    'potato', 'pumpkin', 'tomato', 'watermelon'))
FARM_PLANT_STRESSORS = ('nutrients', 'moisture', 'killjoys', 'family', 'overcrowding', 'season', 'happiness')


def farm_plant_flag(name):
    """A boolean farm_plants.lua OnSave writes; false is its default and is left out."""
    def rule(value, context):
        if not isinstance(value, bool):
            context.fail(name, value)
        if value:
            context.write(('farmPlant', name), True)
    return rule


def farm_plant_stress(value, context):
    """FarmPlantStress:OnSave."""
    state = table(value, context, 'farmplantstress', ('final_stress_state', 'stress_points', 'stressors'),
                  ('stress_points', 'stressors'))
    stressors = table(state['stressors'], context, 'farmplantstress stressors', FARM_PLANT_STRESSORS)
    if type(state['stress_points']) is not int or state['stress_points'] < 0 \
            or state.get('final_stress_state', 1) not in (1, 2, 3, 4) \
            or not all(isinstance(stressed, bool) for stressed in stressors.values()):
        context.fail('farmplantstress', state)
    context.write('farmplantstress', {**state, 'stressors': dict(stressors)})


def farm_soil_drinker(value, context):
    """FarmSoilDrinker:OnSave: the settled seconds and those of the current stretch."""
    state = table(value, context, 'farmsoildrinker', ('time', 'timer_start_time'), ('time',))
    seconds = table(state['time'], context, 'farmsoildrinker time', ('dry', 'wet'))
    if not all(in_range(entry, 0, math.inf) for entry in (*seconds.values(), state.get('timer_start_time', 0))):
        context.fail('farmsoildrinker', state)
    context.write('farmsoildrinker', {**state, 'time': dict(seconds)})


def farm_plant_tendable(value, context):
    """FarmPlantTendable:OnSave."""
    state = table(value, context, 'farmplanttendable', ('tendable',))
    if not isinstance(state.get('tendable', False), bool):
        context.fail('farmplanttendable', state)
    context.write('farmplanttendable', dict(state))


def farm_plant(stages, **saved):
    """farm_plants.lua OnSave and its components' records."""
    return entity({
        'growable': growable(stages),
        'farmplantstress': farm_plant_stress,
        'farmsoildrinker': farm_soil_drinker,
        'farmplanttendable': farm_plant_tendable,
        'knownlocations': known_locations(names=('herd',), unique=True),
        'is_oversized': farm_plant_flag('is_oversized'),
        'no_oversized': farm_plant_flag('no_oversized'),
        'long_life': farm_plant_flag('long_life'),
        # MakeStressCheckpoint: .86 or .93, plus up to .07.
        'scale': number(0.86, 1, ('farmPlant', 'scale')),
        'magicgrowthtime': number(0, math.inf, ('farmPlant', 'magicgrowthtime')),
        'magic_tending': farm_plant_flag('magic_tending'),
        **saved,
    })


# hotspring.lua OnSave's states.
HOTSPRING_STATES = ('delay_refill', 'glassed', 'isbathbombed', 'empty')

# moonbase.lua: the staffs a moon stone holds, and timer.lua's charge tasks (tuning.lua MOONBASE_CHARGE_*).
MOONBASE_STAFFS = ('yellowstaff', 'opalstaff')
MOONBASE_TIMERS = {'fullmoonstartdelay': 10, 'moonchargepre': 10, 'mooncharge': 49.9, 'mooncharge2': 18.7,
                   'mooncharge3': 18.7}


@needs_items
def held_staff(context):
    """moonbase.lua OnLoad: pickable gates the held staff (saved whole, or by name and uses in older saves), which a
    broken base cannot hold; only a yellow staff charges."""
    data = context.data
    work = data.get('workable')
    workleft = work.get('workleft', 4) if work else 4
    state = {}
    held = None
    if (data.get('pickable') or {}).get('caninteractwith') and ('staff' in data or 'staffname' in data):
        staff = data.get('staff')
        if staff is None:
            staff = {'prefab': data['staffname'],
                     'data': {**({'finiteuses': {'uses': data['staffuse']}} if 'staffuse' in data else {})}}
        if not isinstance(staff, dict) or staff.get('prefab') not in MOONBASE_STAFFS or workleft <= 0:
            context.fail('staff', staff)
        held = context.item(staff, 'staff')
        if held is None or 'stackable' in held['components']:
            context.fail('staff: expected one supported staff')
        state['staff'] = dict(held)
    names = (data.get('timer') or {}).get('timers', {}).keys()
    charging = {'moonchargepre', 'mooncharge', 'mooncharge2', 'mooncharge3'} & names
    if (charging and (held is None or held['prefab'] != 'yellowstaff')) or {'moonchargepre', 'mooncharge'} <= names \
            or ({'mooncharge2', 'mooncharge3'} & names and 'mooncharge' not in names) \
            or {'mooncharge2', 'mooncharge3'} <= names:
        context.fail('charge state', sorted(names))
    if 'timer' in data:
        state['timer'] = {'timers': {name: dict(entry) for name, entry in data['timer']['timers'].items()}}
    if state:
        context.write('moonbase', state)


def nightlight_fuel(value, context):
    """fueled.lua OnSave: the fuel below NIGHTLIGHT_FUEL_MAX, (night_time + dusk_time) * 3."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 540):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def campfire_fuel(value, context):
    """fueled.lua OnSave: the fuel below CAMPFIRE_FUEL_MAX, (night_time + dusk_time) * 1.5."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 270):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def nightstick_fuel(value, context):
    """fueled.lua OnSave: the fuel below TUNING.NIGHTSTICK_FUEL; out of it the morning star is removed."""
    if (not isinstance(value, dict) or set(value) != {'fuel'} or value['fuel'] == 0
            or not in_range(value['fuel'], 0, EQUIPMENT['nightstick']['maxFuel'])):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def voidcloth_umbrella_fuel(value, context):
    """fueled.lua OnSave: the fuel below TUNING.VOIDCLOTH_UMBRELLA_PERISHTIME (7200), 0 when broken."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 7200):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def firesuppressor_fuel(value, context):
    """fueled.lua OnSave: the fuel below FIRESUPPRESSOR_MAX_FUEL, total_day_time * 5."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 2400):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def winona_battery_fuel(value, context):
    """fueled.lua OnSave: the fuel below TUNING.WINONA_BATTERY_LOW_MAX_FUEL_TIME, seg_time * 6."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 180):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def own_state(key, rules):
    """The prefab's own OnSave fields, kept under `key`: each one is checked by its rule."""
    def field(name, valid):
        def rule(value, context):
            if not valid(value):
                context.fail(name, value)
            context.write((key, name), value)
        return rule
    return {name: field(name, valid) for name, valid in rules.items()}


def saved_true(value):
    return value is True


def user_id(value):
    return isinstance(value, str) and value != ''


def machine_switch(value, context):
    """machine.lua OnSave."""
    if not isinstance(value, dict) or set(value) != {'ison'} or type(value['ison']) is not bool:
        context.fail('machine', value)
    context.write('machine', {'ison': value['ison']})


def molehat_fuel(value, context):
    """fueled.lua OnSave: the fuel below TUNING.MOLEHAT_PERISHTIME (720); a full hat saves none."""
    if not isinstance(value, dict) or set(value) != {'fuel'} or not in_range(value['fuel'], 0, 720):
        context.fail('fueled', value)
    context.write('fueled', {'fuel': value['fuel']})


def oar_finite_uses(value, context):
    """finiteuses.lua OnSave and TUNING.BOAT.OARS.BASIC.USES."""
    state = table(value, context, 'finiteuses', ('uses',), ('uses',))
    if not in_range(state['uses'], 0, DEFINITIONS['equipment']['oar']['maxUses']):
        context.fail('finiteuses.uses', state['uses'])
    context.write('finiteuses', state)


def dropped_spawner(child):
    """spawner.lua OnSave of a prefab whose spawner is not imported: the child inside (child, its GetSaveRecord), the GUID of
    the one outside (childid), the internal timer's startdelay, or the external timer's externaltimerfinished. The state
    is checked and dropped: the prefab imports empty, as one whose child has not been spawned."""
    def rule(value, context):
        if not isinstance(value, dict) or set(value) - {'child', 'childid', 'startdelay', 'externaltimerfinished'} \
                or len(value) > 1:
            context.fail('spawner', value)
        if 'child' in value and (not isinstance(value['child'], dict) or value['child'].get('prefab') != child):
            context.fail('spawner child', value['child'])
        if 'childid' in value and (type(value['childid']) is not int or value['childid'] < 0):
            context.fail('spawner childid', value['childid'])
        if 'startdelay' in value and (type(value['startdelay']) not in (int, float) or not math.isfinite(value['startdelay'])):
            context.fail('spawner startdelay', value['startdelay'])
        if 'externaltimerfinished' in value and value['externaltimerfinished'] is not True:
            context.fail('spawner externaltimerfinished', value['externaltimerfinished'])
    return rule


def dropped_hideout(value, context):
    """hideout.lua OnSave: the GUIDs of the bats inside and whether they are leaving. The component is not ported, so a
    valid record is dropped."""
    if not isinstance(value, dict) or set(value) != {'storedcreatures', 'spawning'} \
            or type(value['spawning']) is not bool:
        context.fail('hideout', value)
    creatures = value['storedcreatures']
    if any(type(guid) is not int for guid in (creatures.values() if isinstance(creatures, dict) else creatures)):
        context.fail('hideout storedcreatures', creatures)



# inventory.lua EQUIPSLOTS names -> the project equip kind an item declares.
# containers.lua bundle_container: four slots; itemtestfn refuses irreplaceable, _container, bundle and nobundling items.
BUNDLE_CONTAINER_SLOTS = 4


@needs_items
def bundle_unwrappable(value, context):
    """unwrappable.lua OnSave: each wrapped item's GetSaveRecord (its x / z are not read back: Unwrap drops every item at
    the bundle) and the session that wrapped them. OnLoad ignores an empty list. An item the project has no rule for is
    reported with the container items and left off."""
    state = table(value, context, 'unwrappable', ('items', 'origin'), ('items',))
    records = state['items']
    if isinstance(records, dict) and set(records) == {str(i) for i in range(1, len(records) + 1)}:
        records = [records[str(i)] for i in range(1, len(records) + 1)]
    if not isinstance(records, list) or len(records) > BUNDLE_CONTAINER_SLOTS:
        context.fail('unwrappable.items', records)
    if 'origin' in state and not isinstance(state['origin'], str):
        context.fail('unwrappable.origin', state['origin'])
    items = []
    for i, record in enumerate(records):
        if not isinstance(record, dict) or set(record) - {'prefab', 'data', 'skinname', 'skin_id', 'x', 'z'}:
            context.fail(f'unwrappable.items.{i + 1}', record)
        item = context.item(record, f'unwrappable_{i}')
        if item is None:
            continue
        # A bundle never wraps another; a container item cannot be in the save either (its _container tag).
        if item['prefab'] == 'bundle':
            context.fail(f'unwrappable.items.{i + 1}', item['prefab'])
        items.append(item)
    if items:
        context.write('unwrappable', {'items': items, **({'origin': state['origin']} if 'origin' in state else {})})


MANNEQUIN_EQUIP_SLOTS = {'hands': 'hand', 'head': 'head', 'body': 'body'}


@needs_items
def mannequin_equipment(value, context):
    """sewing_mannequin.lua's and punchingbag.lua's inventory (maxslots 0): Inventory:OnSave's worn items by EQUIPSLOTS
    name. An item the project does not have is reported with the container items and left off; one that is not worn in its
    saved slot fails."""
    state = table(value, context, 'inventory', ('items', 'equip'), ('items', 'equip'))
    items, equipped = table(state['items'], context, 'inventory.items'), table(state['equip'], context, 'inventory.equip')
    if items or set(equipped) - MANNEQUIN_EQUIP_SLOTS.keys():
        context.fail('inventory', state)
    equip = {}
    for slot in ('hands', 'head', 'body'):
        if slot not in equipped:
            continue
        item = context.item(equipped[slot], f'equip_{slot}')
        if item is None:
            continue
        if context.equipslot(item['prefab']) != MANNEQUIN_EQUIP_SLOTS[slot] or 'stackable' in item['components']:
            context.fail(f'inventory.equip.{slot}', item['prefab'])
        equip[slot] = item
    if equip:
        context.write('inventory', {'items': {}, 'equip': equip})


def mannequin_burnt(context):
    """mannequin_onburnt drops everything: Inventory:OnSave of a burnt mannequin writes empty tables."""
    if (context.out.get('building') or {}).get('burnt') and 'inventory' in context.out:
        context.fail('burnt state with worn items')


def smashable(starts_as_rubble=False):
    """smashables.lua OnSave/OnPreLoad: rubble and maxhealth, and the health left (80% when intact, 20% as rubble, when
    unsaved). An early snapshot without them uses the constructor's state."""
    def check(context):
        data = context.data
        maximum = data.get('maxhealth')
        if maximum is None:
            if data:
                context.fail('state: missing maxhealth')
            if starts_as_rubble:
                context.write(('ruinsRelic', 'rubble'), True)
            return
        if not in_range(maximum, 0, math.inf) or maximum == 0:
            context.fail('maxhealth', maximum)
        saved = table(data.get('health', {}), context, 'health', ('health',))
        current = saved.get('health', maximum * (.2 if data.get('rubble') else .8))
        if not in_range(current, 0, maximum):
            context.fail('health', current)
        context.write('health', {'current': current, 'maximum': maximum})
    return check


def tree_growth(counted=None, ignore=()):
    """A living tree saves its growable stage; a stump, a burnt tree or a table without tree state does not."""
    def check(context):
        saved = (set(context.source) if counted is None else set(context.source) & set(counted)) - set(ignore)
        if 'growable' not in saved and saved and not (context.data.get('stump') or context.data.get('burnt')):
            context.fail('growable state: missing')
    return check


def dead_tree_sheds_hail(context):
    """evergreens.lua onload: a stump or burnt tree calls RemoveLunarHailBuildup after its components load."""
    if any(context.data.get(key) for key in ('stump', 'burnt', 'burntcone')):
        context.out.pop('lunarhailbuildup', None)


def leaf_change(context):
    """deciduoustrees.lua: OnChangeLeaves returns at once on stumps and burnt trees, which keep no target or timer."""
    dead = context.data.get('stump') or context.data.get('burnt')
    if 'target_leaf_state' not in context.data and not dead:
        context.fail('leaf state: missing target_leaf_state')
    if 'leaveschangetime' in context.data and not dead:
        context.write(('deciduoustree', 'leaveschangetime'), context.data['leaveschangetime'])


MOON_TREE_SIZES = ('short', 'normal', 'tall')


def size_matches_stage(context):
    """moontree.lua: size names the same three growable stages."""
    growth = context.out.get('growable')
    if growth and growth['stage'] != MOON_TREE_SIZES.index(context.data['size']) + 1:
        context.fail('size: expected it to match the growable stage')


def mushtree_timers(context):
    """mushtree.lua: only a stump decays (makestump); the acid visuals of a stump or burnt tree are not restored."""
    state = context.out.get('mushtree', {})
    if 'decay' in state and not context.data.get('stump'):
        context.fail('decay timer: only a stump decays')
    if context.data.get('stump') or context.data.get('burnt'):
        state.pop('acidvisualsupdate', None)


def bulb_light(component, *, timer_required):
    """flower_cave.lua / lightflier_flower.lua: light_state's running task (turnoff while ON, recharge while RECHARGING)
    and pickable's regrow time. A picked plant is never lit; a picked flower_cave runs no light timer, and an unpicked one
    that is not CHARGED runs one."""
    def check(context):
        pick = context.data.get('pickable') or {}
        picked = bool(pick.get('picked'))
        light_state = context.data['light_state']
        saved = (context.data.get('timer') or {}).get('timers', {})
        expected = {'ON': 'turnoff', 'RECHARGING': 'recharge'}.get(light_state)
        if (picked and light_state == 'ON') or set(saved) - {expected} \
                or ('time' in pick and (not picked or pick['time'] <= 0)) \
                or (timer_required and (bool(saved) if picked else light_state != 'CHARGED' and not saved)):
            context.fail('light state', {'light_state': light_state, 'picked': picked, 'timers': sorted(saved)})
        if picked:
            context.write((component, 'picked'), True)
            if 'time' in pick:
                context.write((component, 'regrowSeconds'), pick['time'])
    return check


def pool_children(big):
    """grotto_pool_big.lua saves its children's GUIDs by index, grotto_pool_small.lua its waterfall's. They become project
    IDs once every entity has been imported; a pool respawns any prop that was not (setup_children)."""
    def check(context):
        data = context.data
        if big:
            ids, indexes = data.get('children_ids', []), data.get('children_indexes', [])
            if not isinstance(ids, list) or not isinstance(indexes, list) or len(ids) != len(indexes) \
                    or len(set(indexes)) != len(indexes) or not all(is_count(child) for child in ids) \
                    or not all(type(index) is int and 1 <= index <= 5 for index in indexes):
                context.fail('children', data)
            children = [{'index': index, 'sourceId': child} for index, child in zip(indexes, ids)]
        else:
            if 'wf_id' in data and not is_count(data['wf_id']):
                context.fail('wf_id', data['wf_id'])
            children = [{'index': 1, 'sourceId': data['wf_id']}] if 'wf_id' in data else []
        out = context.out
        out['grottoPool'] = {'children': children}

        def link(imported_ids):
            linked = [{'index': child['index'], 'id': imported_ids[child['sourceId']]}
                      for child in children if child['sourceId'] in imported_ids]
            if linked:
                out['grottoPool'] = {'children': linked}
            else:
                del out['grottoPool']
        context.link(link)
    return check


def pond_plants(value, context):
    """pond.lua saves its plants' offsets; a frozen pond has none. Offsets turn with the world, as project_position does:
    X is kept and Z negated."""
    if not isinstance(value, list) or any(
            not isinstance(plant, dict) or set(plant) != {'offset'} or not isinstance(plant['offset'], list)
            or len(plant['offset']) != 3 or not all(in_range(axis, -math.inf, math.inf) for axis in plant['offset'])
            for plant in value):
        context.fail('plants', value)
    plants = [{'offset': [x, y, 0 - z]} for x, y, z in (plant['offset'] for plant in value)]
    if plants:
        context.write('plants', plants)


def nitre_formations(value, context):
    """pond.lua OnSave: each crystal's offset x/y/z and animation 1..3; offsets turn with the world (Z is negated)."""
    if not isinstance(value, list) or any(
            not isinstance(v, list) or len(v) != 4 or not all(in_range(axis, -math.inf, math.inf) for axis in v[:3])
            or v[3] not in (1, 2, 3) for v in value):
        context.fail('nitreformations', value)
    forms = [[x, y, 0 - z, anim] for x, y, z, anim in value]
    if forms:
        context.write('nitreformations', forms)


def cooldown_state(value, context):
    """cooldown.lua OnSave: charged, or the time left to charge."""
    state = table(value, context, 'cooldown', ('charged', 'time_to_charge'))
    if ('charged' in state and state['charged'] is not True) \
            or ('time_to_charge' in state and not in_range(state['time_to_charge'], 0, math.inf)):
        context.fail('cooldown', state)
    context.write('cooldown', dict(state))


def prop_hider(value, context):
    """prophider.lua OnSave: hiding, and how often it still looks for its hunter; older saves had its hidetime."""
    state = table(value, context, 'prophider', ('hiding', 'counter', 'hidetime'))
    if state.get('hiding') is not True and 'hidetime' not in state:
        context.fail('prophider', state)
    result = {'hiding': True}
    if 'counter' in state:
        if not isinstance(state['counter'], int) or not in_range(state['counter'], 1, 10):
            context.fail('prophider', state)
        result['counter'] = state['counter']
    context.write('prophider', result)


def acid_level(value, context):
    """acidlevel.lua OnSave: the current level out of 100."""
    state = table(value, context, 'acidlevel', ('current',), ('current',))
    if not in_range(state['current'], 0, 100):
        context.fail('acidlevel', state)
    context.write('acidlevel', {'current': state['current']})


def lava_rocks(value, context):
    """lava_pond.lua saves the rock layout spawned around the pool."""
    if not isinstance(value, list) or any(
            not isinstance(rock, dict) or set(rock) != {'rocktype', 'offset'}
            or rock['rocktype'] not in ('', '2', '3', '4', '5', '6', '7') or not isinstance(rock['offset'], list)
            or len(rock['offset']) != 3 or not all(in_range(axis, -math.inf, math.inf) for axis in rock['offset'])
            for rock in value):
        context.fail('rocks', value)
    context.write(('lavaPond', 'rocks'), [{'rocktype': rock['rocktype'], 'offset': list(rock['offset'])} for rock in value])


def bud_list(into):
    """oceantree.lua: the bud slots (1..7) grown or used."""
    def rule(value, context):
        if not isinstance(value, list) or len(value) > 7 or any(type(bud) is not int or not 1 <= bud <= 7 for bud in value):
            context.fail('buds', value)
        context.write(into, value)
    return rule


def smart_minisign(value, context):
    """smart_minisign, newer than the source scripts: its attached minisign is not ported and is dropped."""
    sign = table(value, context, 'smart_minisign state', ('sign', 'nohuaminisign'))
    if type(sign.get('nohuaminisign', False)) is not bool or not isinstance(sign.get('sign', {}), dict) \
            or sign.get('sign', {'prefab': 'minisign'}).get('prefab') != 'minisign':
        context.fail('smart_minisign state', sign)


# --- Shared tables ----------------------------------------------------------------------------------------------------

DECAY = {'decay': ordered(21600)}  # timer.lua's stump decay task.
EVERGREEN_SAVE = {
    **{key: flag(('evergreen', key)) for key in ('stump', 'burnt', 'burntcone')},
    'growable': growable(4), 'plantregrowth': ignored, 'timer': timers(DECAY, into='evergreenTimer'),
    'petrifiable': petrifiable, 'lunarhailbuildup': lunar_hail_buildup(4, keep=True),
}
EVERGREEN_ONLOAD = (exclusive('stump', 'burnt'), tree_growth(), dead_tree_sheds_hail)
SPAWN_TIMERS = ('ChildSpawner_SpawnPeriod', 'ChildSpawner_RegenPeriod')


def spawn_timer(entry, context, name):
    """A childspawner period timer: a sampled period may exceed the nominal maximum by up to 10%."""
    partial(entry, context, name)
    if 'timeleft' not in entry:
        context.fail(f'{name} missing timeleft', entry)
    return {**entry, 'paused': entry.get('paused', False)}
HIVE_CHILDREN = (*SPAWN_FIELDS, 'emergencychildreninside', 'emergencychildrenoutside')
GEMS = ('greengem', 'redgem', 'bluegem', 'yellowgem', 'orangegem', 'purplegem')
FLOWER_ANIMS = tuple(f'f{number}' for number in range(1, 11))
LIGHT_STATES = ('ON', 'CHARGED', 'RECHARGING')
BULB_VARIANTS = {'_single': 'single', '_springy': 'springy'}
BULB_PICKABLE = ('picked', 'caninteractwith', 'time')
BULB_TIMERS = {'turnoff': running, 'recharge': running}
LEAF_STATES = ('normal', 'colorful', 'barren')
BEEFALO_TENDENCIES = ('DEFAULT', 'ORNERY', 'RIDER', 'PUDGY')  # beefalo.lua TENDENCY
EMPTY_CLOTHING = {'clothing': {slot: '' for slot in ('beef_horn', 'beef_feet', 'beef_head', 'beef_tail', 'beef_body')}}
# spiderden.lua stages: SPIDERDEN_SPIDERS (times SPRING_COMBAT_MOD), SPIDERDEN_EMERGENCY_WARRIORS, SPIDERDEN_HEALTH.
SPIDERDEN_SPIDERS, SPIDERDEN_EMERGENCY, SPIDERDEN_HEALTH = (3, 6, 9), (0, 4, 8), (250, 500, 1000)


def spiderden_stage(context):
    growth = context.data.get('growable')
    return growth['stage'] - 1 if growth else 0


def spiderden_health(context):
    if 'growable' not in context.data:
        context.fail('health: missing growable stage')
    return SPIDERDEN_HEALTH[spiderden_stage(context)]


def bedazzlement(value, context):
    """bedazzlement.lua OnSave: `bedazzled` for a bedazzled den, else an empty table."""
    entry = table(value, context, 'bedazzlement', ('bedazzled',))
    if entry.get('bedazzled', True) is not True:
        context.fail('bedazzlement', entry)
    if entry:
        context.write('bedazzlement', entry)


def relic(*, skins=None):
    """ruinsrelic.lua's replica table and chair: no prefab OnSave, and workable saves nothing. The decor replicas are
    ground items."""
    return entity({'workable': workable}, skins=skins)


def ancient_relic(starts_as_rubble=False):
    """ruinsrelic.lua's ancient furniture: no prefab OnSave; smashables.lua keeps rubble and maxhealth."""
    return entity({'rubble': flag(('ruinsRelic', 'rubble')), 'maxhealth': ignored, 'health': ignored},
                  onload=(smashable(starts_as_rubble),))


def ruins_statue(gemmed):
    """statueruins.lua: gem() saves only its gem (the project keeps the mage's field name for every gem() statue);
    nogem() never sets inst.gemmed, so it saves nothing. workable.savestate remains false."""
    if not gemmed:
        return entity()
    return entity({'gem': choice(GEMS, ('ruinsStatueMage', 'gem'))}, required=('gem',))


def rock():
    """rocks.lua / stalagmite.lua / stalagmite_tall.lua: no prefab OnSave; workable.savestate defaults false."""
    return entity({'workable': workable})


ROCK_ICE_STAGES = ('dryup', 'empty', 'short', 'medium', 'tall')


def saved_scale(value, context):
    """savedscale.lua OnSave: x unless 1, y and z unless equal to x."""
    scale = table(value, context, 'savedscale', ('x', 'y', 'z'))
    if any(not in_range(size, 0, math.inf) for size in scale.values()):
        context.fail('savedscale', scale)
    context.write('savedscale', dict(scale))


def string_list(name):
    def check(value, context):
        if not isinstance(value, list) or any(type(item) is not str for item in value):
            context.fail(name, value)
    return check


def rock_ice(timer, duration, own):
    """rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua: the stage, the timer that changes it, `own`
    and the hail of MakeSnowCovered (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE)."""
    return entity({'stage': choice(ROCK_ICE_STAGES, 'stage'), 'timer': timers({timer: ordered(duration)}, into='timer'),
                   'workable': workable, 'lunarhailbuildup': lunar_hail_buildup(4, keep=True), **own})


def chessjunk():
    """chessjunk.lua OnSave: repaired, with who repaired it; workable.savestate defaults false."""
    return entity({'repaired': flag(('chessJunk', 'repaired')), 'repairerid': text(('chessJunk', 'repairerid')),
                   'repairerchar': text(('chessJunk', 'repairerchar')), 'workable': workable},
                  required=('repaired',), empty=True)


def chesspiece_marble(save_as=None):
    """chesspieces.lua onsave: materialid (onload: `or 1`, marble); submersible.lua: force_no_repositioning. Stone and
    moonglass are other prefabs, not ported, so they must not import as marble. The heavy piece's inventoryitemmoisture
    is not ported."""
    return entity({'materialid': fixed(1, ('chesspiece', 'materialid')), 'submersible': submersible(),
                   'inventoryitemmoisture': inventory_item_moisture()}, defaults={'materialid': 1}, save_as=save_as)


def stateless(**options):
    """A prefab with no OnSave whose components save nothing."""
    return entity(**options)


def extra_resist(maximum):
    """Freezable:OnSave's extraresist, which SetExtraResist caps at 2.5 times the resistance."""
    def rule(value, context):
        entry = table(value, context, 'freezable', ('extraresist',), ('extraresist',))
        if not in_range(entry['extraresist'], 0, maximum):
            context.fail('extraresist', entry)
        context.write('freezable', entry)
    return rule


def hive(max_children, max_health, *, hail_work=None, max_emergency=8, others=False):
    """childspawner.lua OnSave: the bees outside are linked to their imported bee or killerbee (LoadPostPass takes
    them back); the emergency killer bees outside are not kept, so they wander without a home.
    `others`: the den keeps children of another prefab as they are (childspawner.lua TakeInChild)."""
    keep = ('emergencychildreninside',)
    if hail_work is not None:
        keep += ('spawning', 'regening', 'queued_spawn', 'timetonextspawn', 'timetonextregen')
    fields = HIVE_CHILDREN
    if others:
        fields += ('otherchildreninside',)
        keep += ('otherchildreninside',)
    config = {
        'health': health(max_health),
        'childspawner': childspawner(max_children, max_emergency=max_emergency, fields=fields, keep=keep,
                                     children='link_imported'),
    }
    if hail_work is None:
        config['worldsettingstimer'] = timers({name: partial for name in SPAWN_TIMERS})
    else:
        def hive_timer(entry, context, name):
            # A sampled childspawner period may exceed the nominal maximum by up to 10%.
            partial(entry, context, name)
            if 'timeleft' not in entry:
                context.fail(f'{name} missing timeleft', entry)
            return {**entry, 'paused': entry.get('paused', False)}

        config['worldsettingstimer'] = timers({name: hive_timer for name in SPAWN_TIMERS}, into='worldsettingstimer')
        config['lunarhailbuildup'] = lunar_hail_buildup(hail_work, keep=True)
        if hail_work == 2:
            config['freezable'] = extra_resist(math.inf)
    return entity(config)


def inv_age(value, context):
    """catcoonden.lua _inv_age: one world age per cached slot, as the one-based slot keys the project reads."""
    if not isinstance(value, list) or len(value) != 20 or any(not in_range(age, 0, math.inf) for age in value):
        context.fail('_inv_age', value)
    context.write('_inv_age', {str(i + 1): age for i, age in enumerate(value)})


def pig_health_limit(context):
    # Legacy records have no saved maxhealth. Keep the franken and werepig limits distinct.
    if context.data.get('franken'):
        return 600
    if context.data.get('werebeast') or in_range(context.data['health']['health'], 251, 525):
        return 525
    return 250


def werebeast(value, context):
    state = table(value, context, 'werebeast', ('time',), ('time',))
    if not in_range(state['time'], 0, 480):
        context.fail('werebeast.time', state)
    context.write('werebeast', state)


def pig_name(value, context):
    state = table(value, context, 'named', ('name',), ('name',))
    if not isinstance(state['name'], str) or not state['name']:
        context.fail('named.name', state)
    context.write('named', state)


def farm_soil_drinker(value, context):
    """FarmSoilDrinker:OnSave: the settled seconds in dry and wet soil, and those since the last settlement."""
    state = table(value, context, 'farmsoildrinker', ('time', 'timer_start_time'), ('time',))
    time = table(state['time'], context, 'farmsoildrinker time', ('dry', 'wet'))
    if any(not in_range(seconds, 0, math.inf)
           for seconds in (*time.values(), *([state['timer_start_time']] if 'timer_start_time' in state else []))):
        context.fail('farmsoildrinker', state)
    context.write('farmsoildrinker', {**state, 'time': dict(time)})


def farm_plant_tendable(value, context):
    """FarmPlantTendable:OnSave: whether the plant still takes care."""
    state = table(value, context, 'farmplanttendable', ('tendable',), ('tendable',))
    if type(state['tendable']) is not bool:
        context.fail('farmplanttendable', state)
    context.write('farmplanttendable', dict(state))


def creature_eater(value, context):
    eater_time_since_eat(value, context)
    context.write('eater', value)


def attunable_links(value, context):
    """attunable.lua OnSave: the userids attuned to it, whether or not those players are in the world."""
    links = table(value, context, 'attunable', ('links',), ('links',))['links']
    if not isinstance(links, list) or not links or any(not isinstance(userid, str) for userid in links):
        context.fail('attunable', value)
    context.write('attunable', {'links': list(links)})


def ocean_trawler(value, context):
    """oceantrawler.lua OnSave. Raising the net spawns each overflow fish, so an unported one is not imported."""
    keys = ('lowered', 'elapsedsleeptime', 'overflowfish', 'fishescaped')
    state = table(value, context, 'oceantrawler', keys, keys)
    fish = [] if state['overflowfish'] == {} else state['overflowfish']
    if type(state['lowered']) is not bool or type(state['fishescaped']) is not bool \
            or not in_range(state['elapsedsleeptime'], 0, math.inf) \
            or not isinstance(fish, list) or any(item not in GROUND_ITEMS for item in fish):
        context.fail('oceantrawler', state)
    context.write('oceantrawler', {**state, 'overflowfish': list(fish)})


def follower_memory(value, context):
    """followermemory.lua OnSave: the remembered leader's userid and prefab, and whether it leads as it saves."""
    state = table(value, context, 'followermemory', ('id', 'char', 'lost'), ('id',))
    if not isinstance(state['id'], str) or not isinstance(state.get('char', ''), str) \
            or state.get('lost', True) is not True:
        context.fail('followermemory', state)
    context.write('followermemory', dict(state))


@needs_items
def creature_inventory(value, context):
    state = table(value, context, 'inventory', ('items', 'equip'), ('items',))
    saved = context.items(state['items'], 'inventory', 15)
    if state.get('equip'):
        equip = table(state['equip'], context, 'inventory.equip', ('head',), ('head',))
        hat = context.item(equip['head'], 'inventory.equip.head')
        # An item the catalog does not know is reported as skipped by convert_item, as in the slots.
        if hat is not None:
            if context.equipslot(hat['prefab']) != 'head' or 'stackable' in hat['components']:
                context.fail('inventory.equip.head', hat)
            saved['equip'] = {'head': hat}
    context.write('inventory', saved)


def rocky_scaler(value, context):
    """scaler.lua OnSave, between TUNING.ROCKY_MIN_SCALE and ROCKY_MAX_SCALE."""
    state = table(value, context, 'scaler', ('scale',), ('scale',))
    if not in_range(state['scale'], 0.75, 1.2):
        context.fail('scaler', state)
    context.write('scaler', {'scale': state['scale']})


def merm_health_limit(context):
    if context.data['health']['health'] <= 500:
        return 500
    return 600 if context.data.get('mummy') else 560


def merm_candidate(value, context):
    """mermcandidate.lua OnSave: the calories eaten on the throne, and how many make a king."""
    fields = ('calories', 'transformation_calories')
    state = table(value, context, 'mermcandidate', fields, fields)
    if not in_range(state['calories'], -math.inf, math.inf) \
            or not in_range(state['transformation_calories'], 0, math.inf):
        context.fail('mermcandidate', state)
    context.write('mermcandidate', state)


@needs_items
def den_inventory(value, context):
    """catcoonden.lua inventory: cached items by one-based slot; nothing is equipped."""
    state = table(value, context, 'inventory', ('items', 'equip'))
    if state.get('equip'):
        context.fail('inventory.equip', state['equip'])
    context.write('inventory', context.items(state['items'], 'inventory', 20))


def mushtree(grows):
    """mushtree.lua / mushtree_moon.lua OnSave plus growable (the medium and tall trees) and plantregrowth (offspring
    regrowth, not ported). A stump's decay timer and the acid rain visuals keep their time left; onsave's
    time_since_acid_infusion and acidrecoveryremaining are dropped, as onload reads them from the tree data."""
    return entity({
        'stump': flag(('mushtree', 'stump')), 'burnt': flag(('mushtree', 'burnt')),
        **({'treestate': choice(('normal', 'bloom'), ('mushtree', 'treestate'))} if grows else {}),
        'timer': timers({'decay': ordered(21600, paused=False), 'acidvisualsupdate': remaining(10)}, nonempty=True,
                        left_into={'decay': ('mushtree', 'decay'),
                                   'acidvisualsupdate': ('mushtree', 'acidvisualsupdate')}),
        **({'growable': growable(3)} if grows else {}),
        'plantregrowth': ignored, 'time_since_acid_infusion': ignored, 'acidrecoveryremaining': ignored,
    }, onload=(exclusive('stump', 'burnt'), mushtree_timers))


def pickable_plant(*, morphs=False):
    """grass.lua / sapling.lua: pickable and witherable. OnSave only adds was_herd, which re-registers the herd with
    lunarthrall_plantspawner (with herdmember's knownlocations); that spawner is not ported. Transplanted grass also
    saves its grassgekko morph timers; the morph into a grassgekko is not ported."""
    return entity({'pickable': pickable(), 'witherable': witherable(), 'was_herd': flag(),
                   'knownlocations': known_locations(names=('herd',), keep=False),
                   **({'worldsettingstimer': timers({name: anything for name in ('morphdelay', 'morphing', 'morphrelay')},
                                                    optional_table=True)} if morphs else {})})


def pickable_only():
    """cactus.lua, lichen.lua, reeds.lua and wormlight_plant.lua have no OnSave of their own: only pickable state is
    saved. cactus's has_flower follows the season on load; reeds.lua SetUp leaves max_cycles nil, so pickable saves no
    cycles."""
    return entity({'pickable': pickable()})


def cave_fern():
    """cave_fern.lua / cave_fern_withered.lua OnSave: anim is one of f1..f10."""
    return entity({'pickable': pickable(), 'anim': choice(FLOWER_ANIMS, ('variant', 'anim'))}, required=('anim',))


def flower_cave(variant=None):
    """flower_cave.lua OnSave: light_state, and plantname for the single flower; double and triple have fixed art."""
    saved = {'plantname': choice(BULB_VARIANTS, ('bulbPlant', 'variant'), BULB_VARIANTS)} if variant is None else {}
    return entity({**saved, 'light_state': choice(LIGHT_STATES, ('bulbPlant', 'lightState')),
                   'timer': timers(BULB_TIMERS, optional_table=True,
                                   left_into={'turnoff': ('bulbPlant', 'remainingSeconds'),
                                              'recharge': ('bulbPlant', 'remainingSeconds')}),
                   'pickable': pickable(BULB_PICKABLE, keep=None)},
                  required=(*saved, 'light_state'), empty=True,
                  base={'bulbPlant': {'variant': variant}} if variant else {},
                  onload=(bulb_light('bulbPlant', timer_required=True),))


def grotto_glass():
    """grotto_pool_moonglass.lua / grotto_waterfall_small.lua: workable.savestate writes workleft (and maxwork -1)."""
    return entity({'workable': work_left(6, keep=('grottoGlass', 'workleft'))})


def stafflight(duration):
    """stafflight.lua has no OnSave. Only timer.lua's extinguish task is saved; `duration` is its tuning.lua limit."""
    return entity({'timer': timers({'extinguish': ordered(duration)}, exact=True, into='timer')}, required=('timer',))


def storage(slot_count, *, upgraded_skins=True, **saved):
    """An item container building: container.lua OnSave writes items by one-based slot (`slot_count` is the containers.lua
    widget's); the building component holds no saved state."""
    return entity({**saved, 'container': container(slot_count)}, defaults={'container': {}}, base={'building': {}},
                  order=('container', 'building', *saved), skins=building_skins(upgraded_skins))


def equipment_entity(prefab: str) -> Entity:
    """The recorded durability and skins for a non-stackable loose weapon or tool."""
    spec = EQUIPMENT[prefab]
    return entity({
        # keepsDepleted: an item whose onfinished keeps it (MakeForgeRepairable) saves zero uses.
        'finiteuses': C['finite_uses'](spec['maxUses'], spec['useStep'], 0 if spec.get('keepsDepleted') else None),
        'inventoryitemmoisture': inventory_item_moisture('clamped'),
    }, empty=True, skins=set(spec['skinArchives']), height='raised')


# wormhole.ts WORMHOLE_SKINS: prefabskins.lua's wormhole skins.
WORMHOLE_SKINS = ('wormhole_claw', 'wormhole_fantasy', 'wormhole_gothic', 'wormhole_lureplant', 'wormhole_spider',
                  'wormhole_worm')

def mine_state(value, context):
    """mine.lua OnSave: { sprung = true } or { inactive = true }; an armed mine saves nothing."""
    if value not in ({'sprung': True}, {'inactive': True}):
        context.fail('mine state', value)
    context.write('mine', dict(value))


# trap_starfish.lua start_reset_task: GetRandomWithVariance(STARFISH_TRAP_NOTDAY_RESET.BASE, .VARIANCE).
TRAP_STARFISH_RESET_MAX = 2 * 30 + 2


# boat.lua wood_fn: TUNING.BOAT.HEALTH.
BOAT_HEALTH = 200
BOAT_PHYSICS_FIELDS = ('target_rudder_direction_x', 'target_rudder_direction_z', 'boat_rotation_offset', 'velocity_x',
                       'velocity_z')


def boat_ring(value, context):
    """boatring.lua OnSave: the rotation direction, -1, 0 or 1."""
    state = table(value, context, 'boatring', ('rotationdirection',), ('rotationdirection',))
    if state['rotationdirection'] not in (-1, 0, 1) or type(state['rotationdirection']) is not int:
        context.fail('boatring', state)
    context.write('boatring', dict(state))


def walkable_platform(value, context):
    """walkableplatform.lua OnSave: the platform's UID from walkableplatformmanager."""
    state = table(value, context, 'walkableplatform', ('uid',), ('uid',))
    if not is_count(state['uid']):
        context.fail('walkableplatform', state)
    context.write('walkableplatform', dict(state))


def boat_physics(value, context):
    """boatphysics.lua OnSave: the rudder's target direction, the rotation offset and the velocity, always all five."""
    state = table(value, context, 'boatphysics', BOAT_PHYSICS_FIELDS, BOAT_PHYSICS_FIELDS)
    if not all(in_range(state[key], -math.inf, math.inf) for key in BOAT_PHYSICS_FIELDS) \
            or not all(in_range(state[key], -1, 1) for key in BOAT_PHYSICS_FIELDS[:2]):
        context.fail('boatphysics', state)
    context.write('boatphysics', dict(state))


def boat_hull(value, context):
    """hull.lua OnSave: the plank's skin (a walkingplank skin of the boat's catalog row); plank_skin_name, its skin_id
    ownership token, is not kept, as no entity's skin_id is."""
    state = table(value, context, 'hull', ('plank_skinname', 'plank_skin_name'), ('plank_skinname',))
    if state['plank_skinname'] not in ANIMATED_BUILDINGS['boat']['plankSkinArchives'] \
            or not isinstance(state.get('plank_skin_name', ''), (str, int)):
        context.fail('hull', state)
    context.write('hull', {'plank_skinname': state['plank_skinname']})


# telebase.ts TELEBASE_SKINS: prefabskins.lua's telebase skins.
TELEBASE_SKINS = ('telebase_crystal', 'telebase_hallowpylon', 'telebase_mystical')

ENTITIES = {
    'glasscutter': equipment_entity('glasscutter'),
    # ruins_bat.lua: weapon and shadowlevel have no OnSave; the shadowtentacle is persists = false.
    'ruins_bat': equipment_entity('ruins_bat'),
    # staff_tornado.lua: spellcaster has no OnSave; the tornado is persists = false.
    'staff_tornado': equipment_entity('staff_tornado'),
    'multitool_axe_pickaxe': equipment_entity('multitool_axe_pickaxe'),
    'pickaxe_lunarplant': equipment_entity('pickaxe_lunarplant'),
    # nightstick.lua has no OnSave: the fuel while it is not full, and the moisture. burnable and batteryuser save nothing.
    'nightstick': entity({'fueled': nightstick_fuel, 'inventoryitemmoisture': inventory_item_moisture('clamped')},
                         empty=True, skins=set(EQUIPMENT['nightstick']['skinArchives']), height='raised'),
    # voidcloth_umbrella.lua has no OnSave: the MAGIC fuel while it is not full, the dome's switch and the moisture.
    'voidcloth_umbrella': entity({'fueled': voidcloth_umbrella_fuel, 'machine': machine_switch,
                                  'inventoryitemmoisture': inventory_item_moisture('source')},
                                 skins=set(EQUIPMENT['voidcloth_umbrella']['skinArchives']), height='raised'),
    # bomb_lunarplant.lua has no OnSave: stackable (its default STACK_SIZE_MEDITEM 20) and the inventory item's moisture.
    # A thrown bomb does not persist.
    'bomb_lunarplant': entity({'stackable': stackable(20), 'inventoryitemmoisture': inventory_item_moisture('source')},
                              empty=True, skins=set(EQUIPMENT['bomb_lunarplant']['skinArchives']), height='raised'),
    # hutch_fishbowl.lua OnSave: the remaining Hutch respawn (TUNING.HUTCH_RESPAWN_TIME 480) and leader.lua's
    # followers (Hutch).
    'hutch_fishbowl': entity({
        'respawntimeremaining': number(0, 480, 'respawntimeremaining'),
        'leader': leader_followers,
    }, skins=set(GROUND_ITEMS['hutch_fishbowl']['skinArchives']), height='raised'),
    # fruitfly.lua fruitfn: OnSave's deadchild, leader.lua's followers (the friendly fruit fly), and the paused
    # perishable OnLoseChild adds (PERISH_FAST = 2880).
    'fruitflyfruit': entity({
        'deadchild': boolean('deadchild'),
        'leader': leader_followers,
        'perishable': C['perishable'](2880),
    }, height='raised'),
    # wateringcan.lua: SetDoesNotStartFull saves every can's uses (WATERINGCAN_USES = 40), an empty can's 0 among them.
    'wateringcan': entity({
        'finiteuses': C['finite_uses'](40, 1, minimum=0),
        'inventoryitemmoisture': inventory_item_moisture('clamped'),
    }, required=('finiteuses',), skins=set(GROUND_ITEMS['wateringcan']['skinArchives']), height='raised'),
    # pigking.lua has no OnSave; trader and sleep/stategraph state are rebuilt on load.
    'pigking': stateless(),
    # moonbase.lua OnSave/OnLoad: workable owns the repair state; pickable gates the held staff.
    'moonbase': entity({'workable': work_left(6, maxwork=6, require_workleft=False, keep='workable', default=4),
                        'pickable': pickable(('picked', 'paused', 'caninteractwith', 'time', 'pause_time'), keep=None,
                                             maximum=1000000),
                        'staff': ignored, 'staffname': ignored, 'staffuse': ignored,
                        'timer': timers({name: ordered(limit) for name, limit in MOONBASE_TIMERS.items()})},
                       base={'building': {'state': 'idle'}}, onload=(held_staff,)),
    # scienceprototyper.lua / magicprototyper.lua save burnt. Workable has savestate=false.
    **{prefab: entity({'burnt': flag(('building', 'burnt')), 'workable': workable}, base={'building': {'state': 'idle'}},
                      skins=building_skins())
       for prefab in ('researchlab', 'researchlab2', 'researchlab3', 'researchlab4')},
    # statueglommer.lua OnSave plus pickable.lua and workable.lua component records.
    'statueglommer': entity({'worked': flag(('statueglommer', 'worked')), 'spawned': flag(('statueglommer', 'spawned')),
                             'pickable': pickable(('picked', 'caninteractwith'), keep='source'),
                             'workable': work_left(6, require_maxwork=True, keep='source')}),
    # atrium_fence.lua OnSave writes the shape from math.random(NUM_SHAPES).
    'atrium_fence': entity({'fenceid': integer(1, 5, 'fenceid')}),
    # atrium_gate.lua OnSave plus the component records used by OnLoadPostPass.
    'atrium_gate': entity({
        **{key: flag(('atriumGate', key)) for key in ('vault_key_socketed', 'can_spawn_charlie_hand_keystone', 'launch_key')},
        'pickable': pickable(('picked', 'paused', 'caninteractwith'), keep='source'),
        'charliecutscene': true_flags(('running', 'gatefixed'), 'charliecutscene'),
        'worldsettingstimer': timers({name: fraction(9600) for name in ('destabilizing', 'destabilizedelay', 'cooldown')},
                                     into='worldsettingstimer'),
        'entitytracker': entity_tracker(('stalker', 'charlie_hand'), keep=True),
        'ritual_state': fixed(0)}),
    # nightmarelight.lua: the nightmares outside and the spawn/regen tasks are not imported.
    'nightmarelight': entity({
        'childspawner': childspawner(2, fields=HIVE_CHILDREN),
        'worldsettingstimer': timers({name: partial for name in SPAWN_TIMERS})}),
    # nightmarefissure.lua: childspawner and its timers; the two shadow thralls fight at have the dreadstone's work and
    # OnSave's temp, and fissure_grottowar remembers where grottowarmanager's war is.
    **{prefab: entity({
        'childspawner': childspawner(1, max_emergency=0, fields=HIVE_CHILDREN,
                                     keep=('spawning', 'regening', 'queued_spawn', 'timetonextspawn',
                                           'timetonextregen', 'emergencychildreninside'), children='link_imported'),
        'worldsettingstimer': timers({name: partial for name in SPAWN_TIMERS}, into='worldsettingstimer'),
        **({'knownlocations': known_locations(names=('war_home',), unique=True)} if prefab == 'fissure_grottowar' else
           {'workable': work_left(6, maxwork=6, require_maxwork=True, keep='workable'), 'temp': flag('temp')})})
       for prefab in ('fissure', 'fissure_lower', 'fissure_grottowar')},
    # atrium_statue.lua MakeStatue("atrium_statue", false) has no OnSave; only the _facing variant saves savedrotation.
    'atrium_statue': stateless(),
    'atrium_statue_facing': entity({'savedrotation': saved_rotation}),
    # atrium_overgrowth.lua rune_onsave: storyprogress is written once an inspection assigned it.
    'atrium_overgrowth': entity({'storyprogress': integer(1, 5, ('atriumOvergrowth', 'storyprogress'))}),
    # fossil_piece.lua always saves its type. The mound's legacy wrong flag maps to form 2 in OnLoad.
    'fossil_piece': entity({
        'stackable': stackable(40),
        'inventoryitemmoisture': inventory_item_moisture('source'),
        'fossiltype': integer(1, 4, 'fossiltype'),
    }, required=('fossiltype',), height='raised'),
    # sketch.lua onsave; every chesspiece_*_sketch prefab is saved as a sketch.
    'sketch': entity({
        'inventoryitemmoisture': inventory_item_moisture('source'), 'named': pig_name, 'sketchitem': text('sketchitem'),
    }, required=('sketchitem',), height='raised'),
    # blueprint.lua onsave; every <recipe>_blueprint prefab is saved as a blueprint.
    'blueprint': entity({
        'inventoryitemmoisture': inventory_item_moisture('source'),
        'named': pig_name, 'recipetouse': text('recipetouse'), 'is_rare': fixed(True, 'is_rare'),
    }, required=('recipetouse',), height='raised'),
    'fossil_stalker': entity({
        'workable': work_left(8, maxwork=8, require_maxwork=True, keep='source'),
        'moundsize': integer(1, 8, ('fossilStalker', 'moundsize')),
        'form': integer(1, 3, ('fossilStalker', 'form')),
        'wrong': boolean(('fossilStalker', 'wrong')),
    }),
    # atrium_rubble.lua always saves animid and saves storyprogress once getstatus or OnLoad assigned it.
    'atrium_rubble': entity({'animid': integer(1, 2, ('atriumRubble', 'animid')),
                             'storyprogress': integer(1, 5, ('atriumRubble', 'storyprogress'))}, required=('animid',)),
    # statue_marble.lua OnSave writes typeid; the workable has savestate, with maxwork never set (-1).
    **{prefab: entity({'typeid': integer(1, 4, 'typeid'),
                       'workable': work_left(10, require_maxwork=True, keep='source')})
       for prefab in ('statue_marble', 'statue_marble_muse', 'statue_marble_pawn')},
    # statuemaxwell.lua OnSave writes charlies_work and charlie_test only when true. Its workable saves no state.
    'statuemaxwell': entity({key: flag(('statueMaxwell', key)) for key in ('charlies_work', 'charlie_test')}),
    # sculptures.lua saves only the workable (savestate, maxwork SCULPTURE_COMPLETE_WORK). The two-piece
    # sculpture_knight and the rook and bishop sculptures are not ported.
    'sculpture_knightbody': entity({'workable': work_left(10, maxwork=10, require_maxwork=True, keep='source')}),
    # gargoyles.lua has no OnSave: the workable has savestate (GARGOYLE_MINE, maxwork never set), and the pigs are named.
    **{f'gargoyle_{name}': entity({'workable': work_left(4, require_maxwork=True, keep='source'),
                                   'savedrotation': saved_rotation,
                                   **({'named': pig_name} if name.startswith('werepig') else {})})
       for name in ('houndatk', 'hounddeath', 'werepigatk', 'werepigdeath', 'werepighowl')},
    # tentacle_pillar.lua saves overtaken, health and linked teleporters. The project writes maximum health
    # (TENTACLE_PILLAR_HEALTH) and drops teleporter links because it does not restore them.
    'tentacle_pillar': entity({'overtaken': flag('overtaken'),
                               'health': health(500 * 1.5, shape='max', saved_maximum='ignore', penalty=True),
                               'teleporter': teleporter}),
    # catcoonden.lua onsave/onload: lives_left, or the repair delay when empty, and the cached slot ages; the
    # childspawner, its world-settings timers and the cached inventory save themselves. lunarhailbuildup is not ported.
    'catcoonden': entity({
        'lives_left': integer(1, 9, into='lives_left'),
        'delay_remaining': number(0, math.inf, into='delay_remaining'),
        '_inv_age': inv_age,
        'childspawner': childspawner(1, max_emergency=0, fields=(*SPAWN_FIELDS, 'emergencychildreninside'),
                                     keep=('spawning', 'regening', 'queued_spawn', 'timetonextspawn',
                                           'timetonextregen')),
        'worldsettingstimer': timers({name: partial for name in SPAWN_TIMERS}, into='worldsettingstimer'),
        'inventory': den_inventory,
        'lunarhailbuildup': ignored,
    }),
    # tentacle.lua has no OnSave: health:OnSave writes the current health (TENTACLE_HEALTH 500). Its SG and combat
    # state are rebuilt on load.
    'tentacle': entity({'health': health(500, shape='max')}),
    # wormhole.lua: teleporter:OnSave links each wormhole to its pair; its inventory only ever holds a traded item for an
    # instant. disable_sanity_drain is never set by world generation.
    'wormhole': entity({'teleporter': linked_teleporter, 'inventory': empty_inventory}, skins=set(WORMHOLE_SKINS)),
    # telebase.lua has no OnSave of its own: savedrotation.lua saves a non-zero rotation, and objectspawner.lua the
    # gemsocket GUIDs, which have no ported owner (gemsocket is not imported).
    # trap_starfish.lua on_save writes the reset task's time left; mine.lua saves sprung or inactive.
    'trap_starfish': entity({
        'mine': mine_state,
        'reset_task_time_remaining': number(0, TRAP_STARFISH_RESET_MAX, into='reset_task_time_remaining')}),
    'telebase': entity({'savedrotation': saved_rotation, 'objectspawner': object_spawner}, skins=set(TELEBASE_SKINS)),
    # boat.lua wood_fn: health, savedrotation, the boat components' records and hull.lua's plank skin. hullhealth.lua
    # saves only leaks, which are not ported, so it is an unknown field.
    'boat': entity({'health': health(BOAT_HEALTH, shape='max'), 'savedrotation': saved_rotation, 'boatring': boat_ring,
                    'walkableplatform': walkable_platform, 'boatphysics': boat_physics, 'hull': boat_hull},
                   skins=building_skins()),
    # oar.lua has no prefab OnSave. InventoryItem enables moisture and FiniteUses saves remaining uses when worn.
    # bedroll.lua bedroll_straw has no prefab OnSave: stackable (STACK_SIZE_LARGEITEM 10) and the inventory item's
    # moisture. Burnable and sleepingbag save nothing for a roll at rest; any other key fails.
    'bedroll_straw': entity({'stackable': stackable(10), 'inventoryitemmoisture': inventory_item_moisture('source')},
                            height='raised'),
    # bundle.lua MakeBundle("bundle", ...) has no prefab OnSave (variations is nil): unwrappable's wrapped items and the
    # inventory item's moisture. Burnable saves nothing for a bundle at rest; any other key fails.
    'bundle': entity({'unwrappable': bundle_unwrappable, 'inventoryitemmoisture': inventory_item_moisture('source')},
                     skins=set(GROUND_ART['staticItems']['bundle']['skinArchives']), height='raised'),
    # bundle.lua MakeWrap("bundle", ...): stackable (STACK_SIZE_MEDITEM 20) and moisture; bundlemaker saves nothing.
    'bundlewrap': entity({'stackable': stackable(20), 'inventoryitemmoisture': inventory_item_moisture('source')},
                         skins=set(GROUND_ART['staticItems']['bundlewrap']['skinArchives']), height='raised'),
    # wereitems.lua MakeWereItem has no prefab OnSave: stackable (STACK_SIZE_LARGEITEM 10) and the inventory item's
    # moisture. Edible saves only a chill, which the idol never has, and burnable nothing at rest; any other key fails.
    'wereitem_goose': entity({'stackable': stackable(10), 'inventoryitemmoisture': inventory_item_moisture('source')},
                             height='raised'),
    'trap': entity(C['trap_saved_fields'](8),
                   skins=set(GROUND_ART['staticItems']['trap']['skinArchives']), height='raised'),
    # hats.lua fns.mole has no prefab OnSave: the WORMLIGHT fuel while it is not full and the inventory item's moisture.
    'molehat': entity({'fueled': molehat_fuel, 'inventoryitemmoisture': inventory_item_moisture('source')},
                      skins=set(HATS['molehat']['skinArchives'])),
    'oar': entity({'inventoryitemmoisture': inventory_item_moisture('source'), 'finiteuses': oar_finite_uses},
                  skins=set(DEFINITIONS['equipment']['oar']['skinArchives'])),
    # nightmarerock.lua has no OnSave; the refresh task derives activation from nearby players.
    'insanityrock': stateless(),
    # mast.lua onsave off any boat: rotation and is_sail_raised, plus upgradeable:OnSave's numupgrades / stage.
    # Burnt and the lamp / lightning rod upgrade fields belong to unported branches.
    'mast_malbatross': entity({'rotation': number(-360, 360, ('mastMalbatross', 'rotation')),
                               'is_sail_raised': boolean(('mastMalbatross', 'is_sail_raised')),
                               'upgradeable': upgradeable(require_stage=False)},
                              base={'mastMalbatross': {}}, skins={'mast_malbatross_tesla', 'mast_malbatross_wagstaff'}),
    # stagehand.lua has no OnSave. Workable has savestate=false; only lunar hail buildup can persist.
    'stagehand': entity({'workable': workable, 'lunarhailbuildup': lunar_hail_buildup(2, keep=True)},
                        skins=building_skins()),
    # furniture_chairs.lua saves burnt; savedrotation.lua saves a non-zero rotation in degrees.
    'wood_chair': entity({'burnt': flag(('building', 'burnt')), 'savedrotation': saved_rotation}, base={'building': {}},
                         skins=building_skins()),
    # furniture_tables.lua saves burnt and controlled_burn, which only the wooden tables can have; savedrotation.lua a
    # non-zero rotation; furnituredecortaker.lua the item on the table.
    **dict.fromkeys(('wood_table_round', 'wood_table_square'), entity(
        {'burnt': flag(('building', 'burnt')), 'controlled_burn': flag('controlled_burn'),
         'savedrotation': saved_rotation, 'furnituredecortaker': furniture_decor_taker},
        base={'building': {}}, skins=building_skins())),
    **dict.fromkeys(('stone_table_round', 'stone_table_square'), entity(
        {'savedrotation': saved_rotation, 'furnituredecortaker': furniture_decor_taker},
        base={'building': {}}, skins=building_skins())),
    # sewing_mannequin.lua saves burnt; savedrotation.lua a non-zero rotation; inventory.lua the worn items. A burnt
    # mannequin has dropped everything (mannequin_onburnt), so it wears nothing.
    'sewing_mannequin': entity({'burnt': flag(('building', 'burnt')), 'savedrotation': saved_rotation,
                                'inventory': mannequin_equipment}, base={'building': {}},
                               onload=(mannequin_burnt,), skins=building_skins()),
    # punchingbag.lua on_save saves burnt (when burnt or burning); health.lua the health (SetMaxHealth(MAX_NUM + 10));
    # inventory.lua the worn head and body items. on_burnt removes health and drops everything, so a burnt bag has
    # neither. It has no skins. The lunar and shadow bags save the same.
    **dict.fromkeys(('punchingbag', 'punchingbag_lunar', 'punchingbag_shadow'), entity(
        {'burnt': flag(('building', 'burnt')), 'health': health(10009, shape='max'), 'inventory': mannequin_equipment},
        base={'building': {}}, onload=(mannequin_burnt,))),
    # campfire.lua saves queued_charcoal; fueled.lua fuel when it is not full. A fire that has gone out does not persist.
    'campfire': entity({'fueled': campfire_fuel, 'queued_charcoal': flag('queued_charcoal')}, base={'building': {}},
                       skins=building_skins()),
    # nightlight.lua has no OnSave; fueled.lua saves fuel when it is not full (NIGHTLIGHT_FUEL_MAX).
    'nightlight': entity({'fueled': nightlight_fuel}, base={'building': {}}, skins=building_skins()),
    # firesuppressor.lua onsave writes burnt only for a burnable it does not have. machine.lua saves its switch and
    # fueled.lua the fuel when it is not full (FIRESUPPRESSOR_MAX_FUEL): the fuel first, which the switch's OnLoad reads.
    'firesuppressor': entity({'fueled': firesuppressor_fuel, 'machine': machine_switch}, base={'building': {}},
                             skins=building_skins()),
    # winona_battery_low.lua OnSave: burnt alone, or the two kinds of nightmare fuel in it and its engineer's skills.
    'winona_battery_low': entity({
        'burnt': flag(('building', 'burnt')), 'fueled': winona_battery_fuel,
        **own_state('winonaBatteryLow', {
            'nightmare': lambda value: in_range(value, 0, 180),
            'horror': lambda value: in_range(value, 0, 180),
            'noidledrain': saved_true,
            'efficiency': lambda value: type(value) is int and 1 <= value <= 3,
            'engineerid': user_id,
        }),
    }, base={'building': {}}, skins=building_skins()),
    # winona_spotlight.lua OnSave: destroyed alone, burnt with its heading, or where it points (DST units, degrees), the
    # power left in ms and its engineer's skills.
    'winona_spotlight': entity({
        'burnt': flag(('building', 'burnt')),
        **own_state('winonaSpotlight', {
            'lightdist': lambda value: in_range(value, 0, 26),
            'lightdir': lambda value: in_range(value, -180, 180),
            'power': lambda value: in_range(value, 0, float('inf')),
            'heated': saved_true,
            'ranged': saved_true,
            'engineerid': user_id,
            'destroyed': saved_true,
        }),
    }, base={'building': {}}, skins=building_skins()),
    'magician_chest': entity({'burnt': flag(('building', 'burnt')), 'lunarhailbuildup': lunar_hail_buildup(3, keep=True)},
                            base={'building': {}}, skins=building_skins()),
    # tent.lua (both prefabs) saves burnt, finiteuses.lua the uses left (TUNING.TENT_USES and SIESTA_CANOPY_USES, both 15)
    # once one is spent, and MakeSnowCovered's hail (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE). A sleeper is not
    # saved.
    **{prefab: entity({'burnt': flag(('building', 'burnt')), 'finiteuses': C['finite_uses'](15, 1),
                       'lunarhailbuildup': lunar_hail_buildup(4, keep=True)},
                      base={'building': {}}, skins=building_skins())
       for prefab in ('tent', 'siestahut')},
    # rabbithouse.lua saves burnt; spawner.lua its bunnyman (inside or outside), which the project does not port.
    'rabbithouse': entity({'burnt': flag(('building', 'burnt')), 'spawner': dropped_spawner('bunnyman')},
                          base={'building': {}}, skins=building_skins()),
    # support_pillar.lua saves reinforced and constructionsite materials. Regen belongs to the dreadstone pillar.
    'support_pillar': entity({'reinforced': integer(1, 10, ('supportPillar', 'reinforced')),
                              'constructionsite': construction_site({'rocks': 40})}),
    # oasislake.lua only saves the regrowth flag as false. fishable:OnSave writes fish below OASISLAKE_MAX_FISH.
    'oasislake': entity({'regrowth': fixed(False, ('oasislake', 'regrowth')), 'fishable': fishable(15)}),
    # tuning.lua: math.ceil(BEEHIVE_BEES * SPRING_COMBAT_MOD) bees in spring, health 200; WASPHIVE_WASPS, health 250.
    'beehive': hive(7, 200, hail_work=2),
    'wasphive': hive(5, 250, hail_work=3),
    # houndmound.lua: TUNING.HOUNDMOUND_HOUNDS_MAX hounds, health 300, and the mutated hounds that went in.
    'houndmound': hive(3, 300, hail_work=3, max_emergency=0, others=True),
    'ruinsrelic_table': relic(),
    'ruinsrelic_chair': relic(skins={'ruinsrelic_chair_tesla', 'ruinsrelic_chair_toilet'}),
    'ruins_table': ancient_relic(),
    'ruins_chair': ancient_relic(),
    'ruins_vase': ancient_relic(),
    'ruins_chipbowl': ancient_relic(),
    'ruins_bowl': ancient_relic(),
    'ruins_plate': ancient_relic(),
    'ruins_rubble_table': ancient_relic(starts_as_rubble=True),
    'ruins_rubble_chair': ancient_relic(starts_as_rubble=True),
    'ruins_rubble_vase': ancient_relic(starts_as_rubble=True),
    'ruins_statue_mage': ruins_statue(gemmed=True),
    'ruins_statue_mage_nogem': ruins_statue(gemmed=False),
    'ruins_statue_head': ruins_statue(gemmed=True),
    'ruins_statue_head_nogem': ruins_statue(gemmed=False),
    'chessjunk1': chessjunk(),
    'chessjunk2': chessjunk(),
    'chessjunk3': chessjunk(),
    # chesspieces.lua SetPrefabName saves every material under chesspiece_malbatross; materialid selects marble.
    'chesspiece_malbatross': chesspiece_marble(save_as='chesspiece_malbatross_marble'),
    'chesspiece_malbatross_marble': chesspiece_marble(),
    # archive_centipede.lua huskfn has no OnSave; health:OnSave writes health (and maxhealth only with save_maxhealth).
    'archive_centipede_husk': entity({'health': health(300, saved_maximum='use')}),
    # walls.lua has no OnSave; health:OnSave writes health. gridnudge, which its onload reads, is worldgen's alone.
    **{prefab: entity({'health': health(wall['maxhealth'])}, required=('health',), skins=set(wall['skinArchives']))
       for prefab, wall in WALLS.items()},
    # deciduoustrees.lua OnSave/OnLoad; hostile monster trees are a separate, unported behaviour branch.
    'deciduoustree': entity({
        'growable': growable(3), 'plantregrowth': ignored, 'timer': timers(DECAY, into='deciduousTimer'),
        **{key: flag(('deciduoustree', key)) for key in ('stump', 'burnt', 'burntcone')},
        'monster': fixed(False),
        'build': choice(('normal', 'red', 'orange', 'yellow', 'barren'), ('deciduoustree', 'build')),
        'leaf_state': choice(LEAF_STATES, ('deciduoustree', 'leaf_state')),
        'target_leaf_state': choice(LEAF_STATES, ('deciduoustree', 'target_leaf_state')),
        'leaveschangetime': number(0, 900),
    }, required=('leaf_state',), onload=(
        exclusive('stump', 'burnt'),
        tree_growth(counted=('growable', 'plantregrowth', 'stump', 'burnt', 'burntcone', 'timer')), leaf_change)),
    # moontree.lua on_save/on_load; size selects the same three growable stages.
    'moon_tree': entity({
        'growable': growable(4), 'plantregrowth': ignored, 'timer': timers(DECAY, into='moonTreeTimer'),
        'stump': flag(('moonTree', 'stump')), 'burnt': flag(('moonTree', 'burnt')),
        'size': choice(MOON_TREE_SIZES, ('moonTree', 'size')),
    }, defaults={'size': 'normal'}, onload=(
        exclusive('stump', 'burnt'), tree_growth(ignore=('size', 'lunarhailbuildup')), size_matches_stage)),
    # planted_tree.lua: the timer component owns the saved grow deadline.
    'pinecone_sapling': entity({'timer': timers({
        'grow': ordered(
            DEFINITIONS['plantedSaplings']['pinecone_sapling']['growth']['base']
            + DEFINITIONS['plantedSaplings']['pinecone_sapling']['growth']['random'],
            DEFINITIONS['plantedSaplings']['pinecone_sapling']['growth']['base']
            - DEFINITIONS['plantedSaplings']['pinecone_sapling']['growth']['random'],
        ),
    }, exact=True, into='saplingTimer')}),
    'moonbutterfly_sapling': entity({'timer': timers({'grow': ordered(300, 150)}, exact=True, into='saplingTimer')},
                                    required=('timer',)),
    # rock_avocado_fruit.lua rock_avocado_fruit_sprout_sapling: the timer component owns the grow deadline
    # (ROCK_FRUIT_SPROUT_GROWTIME = 5 * day_time = 1500). A sapling saved after its grow timer fired keeps no timer
    # record, and a fresh sapling re-arms the full deadline on load.
    'rock_avocado_fruit_sprout_sapling': entity({'timer': timers({'grow': ordered(1500)}, exact=True,
                                                                 into='saplingTimer')}),
    # fireflies.lua / butterfly.lua: inventoryitem prefabs saved under their own prefab IDs. Stackable:OnSave only
    # writes non-singleton stacks; live butterflies have maximum health 1 and no known locations.
    'fireflies': entity({'stackable': stackable(40), 'workable': workable,
                         'inventoryitemmoisture': inventory_item_moisture('clamped')}, height='raised'),
    # flower.lua OnSave: anim + planted. Picking removes the entity, so only an unpicked flower persists.
    'flower': entity({'anim': choice((*FLOWER_ANIMS, 'rose'), ('flower', 'animation')),
                      'planted': flag(('flower', 'planted')), 'pickable': pickable(('caninteractwith',))},
                     required=('anim',)),
    # flower_evil.lua onsave: anim is one of its eight `names`. Picking removes the entity, as for flower.
    'flower_evil': entity({'anim': choice(FLOWER_ANIMS[:8], ('variant', 'anim')),
                           'pickable': pickable(('caninteractwith',))}, required=('anim',)),
    # weed_plants.lua OnSave (from_seed, mature, the magic growth task) with growable's four stages, the spread timer
    # (OnTrySpread doubles its minimum after a new weed), farmsoildrinker and farmplanttendable. growable puts the
    # pickable of a full weed back, and a full weed's own record says only that it can be interacted with.
    'weed_forgetmelots': entity({
        'growable': growable(4), 'timer': timers({'spread': ordered(1440 * 2 + 960)}, into='timer', write_empty=False),
        'farmsoildrinker': farm_soil_drinker, 'farmplanttendable': farm_plant_tendable, 'workable': workable,
        'pickable': pickable(('caninteractwith',)), 'from_seed': boolean('from_seed'), 'mature': boolean('mature'),
        'magicgrowthtime': number(0, math.inf, 'magicgrowthtime'), 'magic_tending': boolean('magic_tending'),
    }, required=('growable',)),
    # forgetmelots.lua respawner_fn: only its regenover timer (FORGETMELOTS_RESPAWNER_MIN + VAR).
    'weed_forgetmelots_respawner': entity({
        'timer': timers({'regenover': ordered(960 + 1440, 960)}, exact=True, into='timer')}, required=('timer',)),
    'butterfly': entity({'stackable': stackable(40), 'workable': workable,
                         'inventoryitemmoisture': inventory_item_moisture('clamped'), 'perishable': perishable(1440),
                         'health': fixed({'health': 1}), 'knownlocations': known_locations(names=(), keep=False)},
                        height='raised'),
    # carrat.lua common_onsave and MakeFeedableSmallLivestock.
    'carrat': entity({'perishable': perishable(2400), 'health': health(25, shape='max'),
                      'color': choice(('blue', 'brown', 'green', 'pink', 'purple', 'white', 'yellow'), 'color'),
                      'is_burrowed': boolean('is_burrowed'), 'beefalo_carrat': flag('beefalo_carrat'),
                      'has_trained': boolean('has_trained'), 'eater': creature_eater,
                      'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # bee.lua commonfn: an inventoryitem prefab with no OnSave of its own. MakeFeedableSmallLivestock(TOTAL_DAY_TIME * 2)
    # pauses perishable on the ground; health is BEE_HEALTH 100 (killerbee: KILLERBEE_HEALTH 100); knownlocations holds
    # the brain's OnInitializationComplete home. homeseeker is not saved: the hive's childspawner owns its children.
    'bee': entity({'perishable': perishable(960), 'health': health(100, shape='max'),
                   'knownlocations': known_locations(names=('home',)),
                   'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    'killerbee': entity({'perishable': perishable(960), 'health': health(100, shape='max'),
                         'knownlocations': known_locations(names=('home',)),
                         'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_common: an inventoryitem prefab saved under its own ID with no OnSave of its own.
    # MakeFeedableSmallLivestock(SPIDER_PERISH_TIME 2400) pauses perishable on the ground; health is SPIDER_HEALTH 100;
    # knownlocations holds the wander home and spiderden.lua's investigate point; the inventory holds what it was given
    # and the head item OnGetItemFromPlayer equips (spider.lua 181-186).
    'spider': entity({'perishable': perishable(2400), 'health': health(100, shape='max'),
                      'knownlocations': known_locations(names=('home', 'investigate')), 'eater': creature_eater,
                      'inventory': creature_inventory, 'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_warrior: create_common's fields, with SPIDER_WARRIOR_HEALTH 400. Its halloweenmoonmutable
    # saves nothing.
    'spider_warrior': entity({'perishable': perishable(2400), 'health': health(400, shape='max'),
                              'knownlocations': known_locations(names=('home', 'investigate')),
                              'eater': creature_eater, 'inventory': creature_inventory,
                              'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_dropper: create_common's fields, with SPIDER_WARRIOR_HEALTH 400. Its halloweenmoonmutable saves
    # nothing.
    'spider_dropper': entity({'perishable': perishable(2400), 'health': health(400, shape='max'),
                              'knownlocations': known_locations(names=('home', 'investigate')),
                              'eater': creature_eater, 'inventory': creature_inventory,
                              'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_healer: create_common's fields, with SPIDER_HEALER_HEALTH 400. inst.healtime is not saved, and
    # its halloweenmoonmutable saves nothing.
    'spider_healer': entity({'perishable': perishable(2400), 'health': health(400, shape='max'),
                             'knownlocations': known_locations(names=('home', 'investigate')),
                             'eater': creature_eater, 'inventory': creature_inventory,
                             'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_hider: create_common's fields, with SPIDER_HIDER_HEALTH 225. The shield's absorption is not saved,
    # and its halloweenmoonmutable saves nothing.
    'spider_hider': entity({'perishable': perishable(2400), 'health': health(225, shape='max'),
                            'knownlocations': known_locations(names=('home', 'investigate')),
                            'eater': creature_eater, 'inventory': creature_inventory,
                            'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_spitter: create_common's fields, with SPIDER_SPITTER_HEALTH 350. Its weapon is not persistent,
    # acidinfusible saves nothing, and its halloweenmoonmutable saves nothing.
    'spider_spitter': entity({'perishable': perishable(2400), 'health': health(350, shape='max'),
                              'knownlocations': known_locations(names=('home', 'investigate')),
                              'eater': creature_eater, 'inventory': creature_inventory,
                              'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # spider.lua create_water: create_common's fields, with SPIDER_WATER_HEALTH 200, and timer.lua's eat_cooldown
    # (SPIDER_WATER_EATCD 20, SGspider_water's eat) and investigating (oceanvine_cocoon.lua, SPIDER_WATER_INVESTIGATETIMEBASE
    # 15 + 5 * math.random()). amphibiouscreature saves nothing; in_water is set again by its first OnUpdate.
    'spider_water': entity({'perishable': perishable(2400), 'health': health(200, shape='max'),
                            'knownlocations': known_locations(names=('home', 'investigate')),
                            'eater': creature_eater, 'inventory': creature_inventory,
                            'inventoryitemmoisture': inventory_item_moisture('clamped'),
                            'timer': timers({'eat_cooldown': ordered(20), 'investigating': ordered(20)},
                                            into='timer')}),
    # spider.lua create_moon: create_common's fields, with SPIDER_MOON_HEALTH 250. moonspider_spike is not persistent,
    # and save_in_foreign_childspawner only changes how a den saves it.
    'spider_moon': entity({'perishable': perishable(2400), 'health': health(250, shape='max'),
                           'knownlocations': known_locations(names=('home', 'investigate')),
                           'eater': creature_eater, 'inventory': creature_inventory,
                           'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # rabbit.lua: an inventoryitem prefab saved under its own ID. MakeFeedableSmallLivestock's perishable is paused on
    # the ground (RABBIT_PERISH_TIME 2400); health is RABBIT_HEALTH 25; knownlocations holds the wander home. The
    # beardling's forcenightmare timer is not ported, so a saved timer is rejected.
    'rabbit': entity({'perishable': perishable(2400), 'health': health(25, shape='max'),
                      'knownlocations': known_locations(names=('home',)), 'eater': eater_time_since_eat,
                      'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # birds.lua makebird("canary"): an inventoryitem prefab saved under its own ID. MakeFeedableSmallLivestock's
    # perishable is paused on the ground (BIRD_PERISH_TIME 2400); health is BIRD_HEALTH 25. OnCanarySave's gas level
    # (caves only) is validated and dropped.
    'canary': entity({'perishable': perishable(2400), 'health': health(25, shape='max'), 'gaslevel': canary_gaslevel,
                      'inventoryitemmoisture': inventory_item_moisture('clamped')}),
    # stickheads.lua onsave/onload. Workable.savestate is false; awake is rebuilt.
    'pighead': entity({'burnt': flag(('building', 'burnt')), 'workable': workable}, base={'building': {'state': 'idle'}}),
    # archive_props.lua onsave/onloadpostpass; mining work is deliberately not persisted.
    'archive_moon_statue': entity({'anim': integer(1, 4, ('archiveProp', 'anim')), 'workable': workable}),
    # cave_exit.lua has no OnSave; worldmigrator.lua saves its portal ids.
    'cave_exit': entity({'worldmigrator': world_migrator}),
    # cavelight.lua: the hideout's stored bats and spawning flag are not ported, so a valid record is dropped.
    # cavelightmoon.lua: only the widest has the molebat spawner, which is not ported either.
    'cavelight': entity({'hideout': dropped_hideout}),
    'cavelight_small': entity({'hideout': dropped_hideout}),
    'cavelight_tiny': entity({'hideout': dropped_hideout}),
    'cavelight_atrium': entity({'hideout': dropped_hideout}),
    'cavelightmoon': entity({'spawner': dropped_spawner('molebat')}),
    'cavelightmoon_small': stateless(),
    'cavelightmoon_tiny': stateless(),
    # cave_hole.lua saves allowspawn. The project has no owner for objectspawner.lua's object GUIDs.
    'cave_hole': entity({'allowspawn': boolean('allowspawn'), 'objectspawner': object_spawner}),
    # pillar.lua and atrium_pillar.lua have no OnSave and add no component that saves anything.
    'pillar_ruins': stateless(),
    'pillar_cave': stateless(),
    'pillar_cave_flintless': stateless(),
    'pillar_cave_rock': stateless(),
    'pillar_algae': stateless(),
    'pillar_atrium': stateless(),
    # archive_pillar.lua saves broken. Without it the constructor rolls one.
    'archive_pillar': entity({'broken': boolean('broken')}),
    # moon_fissure.lua has no OnSave; its workable leaves savestate false and sanityaura / repairable save nothing.
    'moon_fissure': stateless(),
    'moon_altar': entity({
        'workable': work_left(3, maxwork=3, require_maxwork=True, keep='workable'),
        'lunarhailbuildup': lunar_hail_buildup(3, keep=True),
        'stage': integer(1, 3, ('moonAltar', 'stage')),
        'force_on': boolean(('moonAltar', 'force_on')),
    }),
    **{f'moon_altar_{piece}': entity({
        'submersible': submersible(), 'inventoryitemmoisture': inventory_item_moisture('clamped'),
    }, height='raised') for piece in ('glass', 'seed', 'idol')},
    # watertree_pillar.lua saves nuts, cocoon regrowth and childspawner state. The project drops the outside grassgator
    # GUIDs and their spawn/regen tasks.
    'watertree_pillar': entity({
        'num_oceantreenuts': integer(0, 2, ('watertreePillar', 'num_oceantreenuts')),
        'last_ram_time': number(0, math.inf, ('watertreePillar', 'last_ram_time')),
        'cocoons_to_regrow': integer(0, math.inf, ('watertreePillar', 'cocoons_to_regrow')),
        'childspawner': childspawner(1, fields=(*SPAWN_FIELDS, 'emergencychildreninside'),
                                     into=('watertreePillar', 'childspawner')),
        'timer': timers({'regrow_oceantreenut': defaulted, 'cocoon_regrow_check': defaulted},
                        into=('watertreePillar', 'timer'), write_empty=False),
        'worldsettingstimer': timers({name: anything for name in SPAWN_TIMERS}),
    }, required=('num_oceantreenuts', 'childspawner')),
    # oceantree.lua onsave plus growable. Its stump / burnt states, the enriched_cooldown timer (MakeEnriched) and a tree
    # saved while turning into oceantree_pillar are not ported. OCEANTREE_STAGES_TO_SUPERTALL bounds the progress.
    'oceantree': entity({
        'growable': growable(3),
        'supertall_growth_progress': integer(0, 3, ('oceantree', 'supertall_growth_progress')),
        'no_grow': boolean(('oceantree', 'no_grow')),
        'buds': bud_list(('oceantree', 'buds')), 'buds_used': bud_list(('oceantree', 'buds_used')),
    }, defaults={'supertall_growth_progress': 0}),
    # oceantree_pillar.lua saves droppedvines only when true.
    'oceantree_pillar': entity({'droppedvines': flag(('oceantreePillar', 'droppedvines'))}),
    # bullkelp_plant.lua configures Pickable without cycles. Its child has persists = false.
    'bullkelp_plant': entity({'pickable': pickable(('picked', 'time', 'caninteractwith'), maximum=1440,
                                                 keep_interaction=True)}),
    # oceanvine.lua has no OnSave of its own. Its fn sets max_cycles = nil and cycles_left = 1, which pickable.lua OnSave
    # therefore always writes; cycles only fall for a transplanted plant, which a vine never is, so cycles_left must be
    # 1 and is left to fn.
    'oceanvine': entity({'pickable': pickable(('protected_cycles', 'picked', 'transplanted', 'paused', 'caninteractwith',
                                               'cycles_left', 'time'), fixed={'cycles_left': 1})}),
    # oceanvine_deco.lua saves animnum. Without it the constructor rolls one.
    'oceanvine_deco': entity({'animnum': integer(1, 6, 'animnum')}),
    # vault_pillar.lua saves capped or broken. World generation can also specify random.
    'vault_pillar': entity({'capped': integer(1, 2, 'capped'), 'broken': fixed(1, 'broken'), 'random': flag('random')}),
    # monkeypillar.lua saves pillar_id as a string, and world generation may supply a number.
    'monkeypillar': entity({'pillar_id': choice((1, 2, 3, 4, '1', '2', '3', '4'), 'pillar_id')}),
    # The open entrance also saves the unported bat childspawner and worldsettingstimer.
    'cave_entrance': entity({'worldmigrator': world_migrator}),
    'cave_entrance_open': entity({'worldmigrator': world_migrator, 'childspawner': ignored, 'worldsettingstimer': ignored},
                                  required=('worldmigrator',), empty=True),
    'mushtree_moon': mushtree(grows=False),
    'mushtree_medium': mushtree(grows=True),
    'mushtree_tall': mushtree(grows=True),
    # mushrooms.lua OnSave: rain only while positive. The open/closed pose follows the world phase, and the pickable
    # component saves nothing else for an unpicked mushroom: a picked pickable is not carried over. MakeNoGrowInWinter
    # pauses it in winter, which pickable.lua OnSave keeps as paused = true.
    'blue_mushroom': entity({'pickable': pickable(('caninteractwith', 'paused')),
                             'rain': integer(1, 20, ('mushroom', 'rain'))}),
    'grass': pickable_plant(morphs=True),
    'sapling': pickable_plant(),
    # rock_avocado_bush.lua on_save/on_load: data.burning (on_save) plus growable, pickable, witherable and the unported
    # lunarhailbuildup. Growable drives the four stages and the pickable has no regrow task of its own.
    'rock_avocado_bush': entity({'growable': growable(4), 'pickable': pickable(), 'witherable': witherable(),
                                 'burning': flag('burning')}, required=('growable',)),
    'cactus': pickable_only(),
    'oasis_cactus': pickable_only(),
    'lichen': pickable_only(),
    'reeds': pickable_only(),
    # carrot.lua: the planted carrot has no OnSave of its own; only pickable state is saved.
    'carrot_planted': pickable_only(),
    # wormlight_plant.lua: the Light is rebuilt from fn; only pickable state is saved.
    'wormlight_plant': pickable_only(),
    # cave_banana_tree.lua: the tree saves pickable and, while burning, burnt and no_banana (tree_onsave); the stump
    # saves burnt (stump_onsave), the burnt tree no_banana (burnt_onsave).
    'cave_banana_tree': entity({'pickable': pickable(), 'burnt': flag('burnt'), 'no_banana': flag('no_banana')}),
    'cave_banana_stump': entity({'burnt': flag('burnt')}),
    'cave_banana_burnt': entity({'no_banana': flag('no_banana')}),
    # livingtree.lua's independent stump/burnt flags and its lunar hail component.
    'livingtree': entity({'stump': flag(('livingtree', 'stump')), 'burnt': flag(('livingtree', 'burnt')),
                          'workable': workable, 'lunarhailbuildup': lunar_hail_buildup(4, keep=True)}),
    # evergreens.lua OnSave plus growable/plantregrowth; plantregrowth (offspring regrowth) is not ported.
    'evergreen': entity(EVERGREEN_SAVE, onload=EVERGREEN_ONLOAD),
    # SetPrefabName already saves the sparse variant under its own ID; build is checked against that identity.
    'evergreen_sparse': entity({'build': choice(('sparse',)), **EVERGREEN_SAVE},
                               required=('build',), onload=EVERGREEN_ONLOAD),
    'flower_cave': flower_cave(),
    'flower_cave_double': flower_cave('double'),
    'flower_cave_triple': flower_cave('triple'),
    # lightflier_flower.lua OnSave: light_state + plantname, plus the pickable, timer and childspawner components.
    # Children are source GUIDs, linked to the imported lightfliers.
    'lightflier_flower': entity({
        'plantname': choice(BULB_VARIANTS, ('lightflierFlower', 'variant'), BULB_VARIANTS),
        'light_state': choice(LIGHT_STATES, ('lightflierFlower', 'lightState')),
        'childspawner': childspawner(1, fields=(*SPAWN_FIELDS, 'emergencychildreninside'), children='link_imported',
                                     into=('lightflierFlower', 'childspawner')),
        'timer': timers(BULB_TIMERS, optional_table=True, left_into={'recharge': ('lightflierFlower', 'rechargeSeconds'),
                                                                    'turnoff': ('lightflierFlower', 'turnoffSeconds')}),
        'pickable': pickable(BULB_PICKABLE, keep=None),
    }, required=('plantname', 'light_state', 'childspawner'), empty=True,
        onload=(bulb_light('lightflierFlower', timer_required=False),)),
    # houndbone.lua OnSave: data.bonetype (1..3). The legacy `anim` field is no longer written, and workable saves nothing.
    'houndbone': entity({'bonetype': integer(1, 3, ('houndbone', 'bonetype'))}, required=('bonetype',)),
    # beequeenhive.lua base_fn: OnBaseSave's queenkilled, the one growth being timed and the hive or queen it tracks.
    'beequeenhive': entity({
        'queenkilled': flag('queenkilled'),
        'timer': timers({'firsthivegrowth': ordered(10), 'shorthivegrowth': ordered(10),
                         **{name: ordered(3200) for name in ('hivegrowth1', 'hivegrowth2', 'hivegrowth')}}, into='timer'),
        'entitytracker': entity_tracker(('hive', 'queen'), link=True),
    }, empty=True),
    # beequeenhive.lua fn: workable.savestate = true; timer.lua saves an optional hiveregen task, 8 segments after a
    # short growth.
    'beequeenhivegrown': entity({'workable': work_left(16, maxwork=16, require_maxwork=True, keep='workable'),
                                 'timer': timers({'hiveregen': ordered(240)}, exact=True, into='timer')}),
    'cave_fern': cave_fern(),
    'cave_fern_withered': cave_fern(),
    'stalagmite': rock(),
    'stalagmite_full': rock(),
    'stalagmite_med': rock(),
    'stalagmite_low': rock(),
    'stalagmite_tall': rock(),
    'stalagmite_tall_full': rock(),
    'stalagmite_tall_med': rock(),
    'stalagmite_tall_low': rock(),
    'rock1': rock(),
    'rock2': rock(),
    # cavein_boulder.lua OnSave: the default swap_boulder symbol omits variation (1). Ground art and the raised/formed
    # state are ported; entitytracker's propped link is not simulated. A boulder saved while settling lands.
    'cavein_boulder': entity({'variation': integer(1, 8, ('caveinBoulder', 'variation')),
                              'raised': flag(('caveinBoulder', 'raised')), 'formed': flag(('caveinBoulder', 'formed')),
                              'submersible': submersible(keep=False), 'workable': workable,
                              'entitytracker': entity_tracker(('propped',))},
                             defaults={'variation': 1}, onload=(exclusive('raised', 'formed'),), height='settles'),
    'rock_moon_shell': rock(),
    'rock_flintless': rock(),
    'rock_flintless_med': rock(),
    'rock_flintless_low': rock(),
    'rock_moon': rock(),
    # rocks.lua on_save_moonglass: data.rock_type (1..4); workable.savestate defaults false.
    'moonglass_rock': entity({'rock_type': integer(1, 4, 'rock_type'), 'workable': workable}),
    # rocks.lua rock_petrified_tree onsave: treeSize; MakeSnowCovered's lunar hail.
    'rock_petrified_tree': entity({'treeSize': integer(1, 4, 'treeSize'),
                                   'lunarhailbuildup': lunar_hail_buildup(4, keep=True)}),
    'grotto_pool_big': entity({'children_ids': ignored, 'children_indexes': ignored}, onload=(pool_children(big=True),)),
    'grotto_pool_small': entity({'wf_id': ignored}, onload=(pool_children(big=False),)),
    'grotto_moonglass_1': grotto_glass(),
    'grotto_moonglass_3': grotto_glass(),
    'grotto_moonglass_4': grotto_glass(),
    'grotto_waterfall_big': stateless(),
    'grotto_waterfall_small1': grotto_glass(),
    'grotto_waterfall_small2': grotto_glass(),
    # pond.lua saves plants and the unported frog childspawner and worldsettingstimer. A frozen pond has no plants.
    'pond': entity({'plants': pond_plants, 'childspawner': ignored, 'worldsettingstimer': ignored}),
    # pond_mos restores its mosquito child spawner and the two world settings timers.
    # pond.lua pondcave: the workable saves workleft, acidlevel its current level, the child spawner the
    # mosquito state (no child prefab is registered, so the outside children regenerate), and the plants.
    'pond_cave': entity({
        'workable': work_left(3, maxwork=3, require_maxwork=True, keep='workable'),
        'acidlevel': acid_level,
        'nitreformations': nitre_formations,
        'childspawner': childspawner(
            1, fields=(*SPAWN_FIELDS, 'emergencychildreninside'),
            keep=('queued_spawn', 'spawning', 'regening', 'timetonextspawn', 'timetonextregen',
                  'emergencychildreninside')),
        'plants': pond_plants,
    }),
    'pond_mos': entity({
        'fishable': fishable(10),
        'childspawner': childspawner(
            4, fields=(*SPAWN_FIELDS, 'emergencychildreninside'),
            keep=('queued_spawn', 'spawning', 'regening', 'timetonextspawn', 'timetonextregen',
                  'emergencychildreninside')),
        'worldsettingstimer': timers({name: spawn_timer for name in SPAWN_TIMERS}, into='worldsettingstimer'),
        'plants': pond_plants,
    }),
    # resurrectionstone.lua OnSave: the touch stone id; cooldown.lua saves its charge.
    'resurrectionstone': entity({'touchstoneid': integer(1, 63, 'touchstoneid'), 'cooldown': cooldown_state}),
    # rock_ice.lua onsave (stage, remove_on_dryup) and its rock_ice_change timer of 1 to 3 days, or 30 seconds.
    'rock_ice': rock_ice('rock_ice_change', 1440, {'remove_on_dryup': boolean('remove_on_dryup')}),
    # deerclopseyeball_sentryward's ice, and sharkboi_ice_hazard.lua's (10 days to grow, 30 seconds to melt).
    'rock_ice_temperature': rock_ice('updatestage', 2400, {'savedscale': saved_scale}),
    'sharkboi_ice_hazard': rock_ice('updatestage', 4800, {'savedscale': saved_scale}),
    # klaus_sack.lua OnSave: despawnday; entitytracker links klaus and his key, neither of them imported as an entity.
    'klaus_sack': entity({
        'despawnday': integer(0, 1_000_000, 'despawnday'),
        'entitytracker': entity_tracker(('klaus', 'key'), link=True),
    }),
    # daywalker_pillar.lua: workable.savestate, and the entitytracker links the unported Daywalker would resolve.
    'daywalker_pillar': entity({
        'workable': work_left(10, maxwork=-1, require_maxwork=True, keep='workable'),
        'entitytracker': entity_tracker(('prisoner', 'freed'), keep=True),
    }),
    # multiplayer_portal.lua: the moonrock portal has no OnSave of its own.
    'multiplayer_portal_moonrock': stateless(),
    # monkeybarrel.lua has no own OnSave: the monkey child spawner and the two world settings timers save.
    'monkeybarrel': entity({
        'childspawner': childspawner(
            4, fields=(*SPAWN_FIELDS, 'emergencychildreninside'),
            keep=('queued_spawn', 'spawning', 'regening', 'timetonextspawn', 'timetonextregen',
                  'emergencychildreninside')),
        'worldsettingstimer': timers({name: spawn_timer for name in SPAWN_TIMERS}, into='worldsettingstimer'),
    }),
    # nightmaregrowth.lua OnSave: the crack's Transform:GetRotation and the assigned story line.
    'nightmaregrowth': entity({'crack_rotation': number(-180, 360, ('nightmareGrowth', 'crackRotation')),
                               'storyprogress': integer(1, 5, ('nightmareGrowth', 'storyprogress'))}),
    # hotspring.lua OnSave writes at most one state flag; its MINE workable saves workleft without a maximum.
    'hotspring': entity({**{state: flag(('hotspring', state)) for state in HOTSPRING_STATES},
                         'workable': work_left(6, require_maxwork=True, integer=True, keep=('workable', 'workleft'))},
                        base={'hotspring': {}},
                        onload=tuple(exclusive(*pair) for pair in combinations(HOTSPRING_STATES, 2))),
    # tuning.lua YELLOWSTAFF_STAR_DURATION and OPALSTAFF_STAR_DURATION.
    'stafflight': stafflight(480 * 3.5),
    'staffcoldlight': stafflight(480 * 2),
    # lava_pond.lua saves the rock layout spawned around the pool.
    'lava_pond': entity({'rocks': lava_rocks}),
    # treasurechest.lua onsave/onload write only burnt. Upgradeable.OnSave writes numupgrades/stage, and only the
    # unupgraded chest is ported. ScenarioRunner and the newer smart_minisign are dropped.
    'treasurechest': entity({'container': container(9), 'burnt': flag(('building', 'burnt')),
                             'upgradeable': upgradeable(1, max_upgrades=0, keep=False),
                             'scenariorunner': scenario_runner(), 'smart_minisign': smart_minisign},
                            defaults={'container': {}}, base={'building': {'state': 'closed'}},
                            order=('container', 'building'), onload=(burnt_structure('container'),),
                            skins=building_skins(upgraded=False)),
    # MakeChest(indestructible = true): no burnable, so onsave writes nothing. The chest_labyrinth scenariorunner is added
    # by SpawnSaveRecord.
    'pandoraschest': entity({'container': container(9), 'scenariorunner': scenario_runner('chest_labyrinth')},
                            defaults={'container': {}}, base={'building': {'state': 'closed'}},
                            order=('container', 'building')),
    # cookpot.lua onsave writes burnt; container.lua and stewer.lua OnSave write the pot's contents and cooking state, and
    # MakeSnowCovered's hail its own record (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_SMALL).
    'cookpot': entity({'container': container(4), 'stewer': stewer, 'burnt': flag(('building', 'burnt')),
                       'lunarhailbuildup': lunar_hail_buildup(2, keep=True)},
                      defaults={'container': {}}, base={'building': {}},
                      order=('container', 'building', 'stewer', 'lunarhailbuildup'),
                      onload=(burnt_structure('container', 'stewer'),), skins=building_skins()),
    # mushroom_light.lua onsave writes burnt, which drops the container; MakeSnowCovered's hail saves its own record
    # (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM). Both containers.lua widgets have four slots.
    **{prefab: entity({'container': container(4), 'burnt': flag(('building', 'burnt')),
                       'lunarhailbuildup': lunar_hail_buildup(3, keep=True)},
                      defaults={'container': {}}, base={'building': {}},
                      order=('container', 'building', 'lunarhailbuildup'), onload=(burnt_structure('container'),),
                      skins=building_skins())
       for prefab in ('mushroom_light', 'mushroom_light2')},
    # ocean_trawler.lua onsave writes burnt, which drops the container; oceantrawler.lua and MakeSnowCovered's hail save
    # their own records (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM).
    'ocean_trawler': entity({'container': container(4), 'burnt': flag(('building', 'burnt')),
                             'lunarhailbuildup': lunar_hail_buildup(3, keep=True), 'oceantrawler': ocean_trawler},
                            defaults={'container': {}}, base={'building': {}},
                            order=('container', 'building', 'lunarhailbuildup', 'oceantrawler'),
                            onload=(burnt_structure('container'),), skins=building_skins()),
    # icebox.lua / saltbox.lua: neither has its own OnSave, and preserver.lua saves nothing. MakeSnowCovered's hail saves
    # its own record (icebox: TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM, saltbox: _SMALL).
    'icebox': storage(9, lunarhailbuildup=lunar_hail_buildup(3, keep=True)),
    'saltbox': storage(9, lunarhailbuildup=lunar_hail_buildup(2, keep=True)),
    # dragonfly_chest.lua has no OnSave of its own and cannot burn. Its upgrade permits oversized stacks that the current
    # container cannot restore: an upgraded chest is not imported (skippedEntities), preserving the source save.
    'dragonflychest': storage(12, upgraded_skins=False,
                              upgradeable=upgradeable(1, max_upgrades=1, keep=False, skip_upgraded=True)),
    # dragonfurnace.lua's furnace saves only container.lua's items: the incinerator and heater save nothing. The `salad`
    # flag belongs to the unported saladfurnace prefab.
    'dragonflyfurnace': storage(4),
    # wardrobe.lua only saves burnt.
    'wardrobe': entity({'burnt': flag(('building', 'burnt'))}, base={'building': {}}),
    # resurrectionstatue.lua saves burnt, attunable.lua the userids attuned to it and MakeSnowCovered's hail
    # (TUNING.LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM). A burnt one has no attunable.
    'resurrectionstatue': entity({'burnt': flag(('building', 'burnt')), 'attunable': attunable_links,
                                  'lunarhailbuildup': lunar_hail_buildup(3, keep=True)},
                                 base={'building': {}}, skins=building_skins()),
    # shadow_forge.lua has no OnSave and workable saves nothing.
    'shadow_forge': stateless(),
    # seastack.lua OnSave (stackid 1..5, tinted), workable.savestate (maxwork -1, workleft up to TUNING.SEASTACK_MINE)
    # and upgradeable:OnSave. The spawner prefabs in the same file are not ported.
    'seastack': entity({'stackid': integer(1, 5, 'stackid'), 'tinted': boolean('tinted'),
                        'workable': work_left(9, keep=('workable', 'workleft')), 'upgradeable': upgradeable(3)},
                       required=('stackid', 'tinted', 'workable', 'upgradeable')),
    # spiderden.lua SetPrefabName saves its three level prefabs as `spiderden`; growable.stage is the level and supplies
    # the health and childspawner limits. The spiders outside are linked to their imported entities.
    'spiderden': entity({
        'growable': growable(3, scaled=True),
        'health': health(spiderden_health),
        'childspawner': childspawner(
            lambda context: math.floor(SPIDERDEN_SPIDERS[spiderden_stage(context)] * 1.33),
            max_emergency=lambda context: SPIDERDEN_EMERGENCY[spiderden_stage(context)],
            fields=(*HIVE_CHILDREN, 'otherchildreninside', 'otheremergencychildreninside', 'maxchildren',
                    'maxemergencychildren'),
            keep=('emergencychildreninside', 'spawning', 'regening', 'queued_spawn', 'timetonextspawn',
                  'timetonextregen'), children='link_imported'),
        'upgradeable': upgradeable(3),
        'shaveable': shaveable,
        'worldsettingstimer': timers({name: spawn_timer for name in SPAWN_TIMERS}, into='worldsettingstimer'),
        'bedazzlement': bedazzlement,
    }),
    # dropperweb.lua: health (default maxhealth 100), childspawner (up to DROPPERWEB_MAX_CHILDREN 3) and
    # worldsettingstimer, saved like the hives.
    'dropperweb': hive(3, 100),
    'farm_plant_randomseed': farm_plant(2, identified_plant_type=choice(
        (*FARM_PLANTS, 'weed_forgetmelots'), ('farmPlant', 'identified_plant_type'))),
    # MakePickable's component on a grown plant saves its default caninteractwith alone.
    **{prefab: farm_plant(6, pickable=pickable(('caninteractwith',))) for prefab in FARM_PLANTS},
    'chester': entity({
        'ChesterState': choice(('NORMAL', 'SNOW', 'SHADOW'), 'ChesterState'),
        'health': health(450, shape='max'),
        'knownlocations': known_locations(unique=True),
        'container': needs_items(lambda value, context: container(
            12 if context.data.get('ChesterState') == 'SHADOW' else 9)(value, context)),
    }, skins=set(DEFINITIONS['creatures']['chester']['skinArchives'])),
    'hutch': entity({
        'amorphous': hutch_amorphous,
        'health': health(450, shape='max'),
        'knownlocations': known_locations(unique=True),
        'container': needs_items(lambda value, context: container(9)(value, context)),
    }, skins=set(DEFINITIONS['creatures']['hutch']['skinArchives'])),
    'shadow_container': entity({'container': container(12)}),
    # beefalo.lua OnSave (tendency, hascarrat) plus the component OnSaves. Only health, knownlocations, periodicspawner
    # and beard are ported; this port's Health saves its maximum too. leader followers are babybeefalo, which is not
    # ported; uniqueid, brushable and an unnamed writeable are rebuilt. A wild, unclothed beefalo's other components are
    # validated and dropped: hunger at its default, no carrat, and no clothing.
    'beefalo': entity({
        'health': health(1000, shape='max', positive=True), 'knownlocations': known_locations(unique=True),
        # periodicspawner:SetRandomTimes(40, 60): the saved time never exceeds the project's poop limit.
        'periodicspawner': periodic_spawner(100), 'beard': beard(3),
        'tendency': choice(BEEFALO_TENDENCIES), 'hascarrat': fixed(False), 'leader': leader, 'uniqueid': ignored,
        'skinner_beefalo': fixed(EMPTY_CLOTHING), 'brushable': ignored,
        'domesticatable': domesticatable(BEEFALO_TENDENCIES), 'hunger': fixed({'hunger': 0}), 'writeable': unnamed,
        'eater': ignored, 'beefalometrics': ignored,
    }, defaults={'health': {'health': 1000}, 'domesticatable': {}}),
    # books.lua book_horticulture_spell_OnSave. OnLoadPostPass reads inst.maximize, never the saved one, so it is dropped.
    # count is at most TUNING.BOOK_GARDENING_UPGRADED_MAX_TARGETS.
    'book_horticulture_spell': entity({'targets': spell_targets, 'count': integer(0, 15, 'count'),
                                       'maximize': ignored}, required=('targets', 'count')),
    # The herd prefabs save only their component OnSaves: herd (the members, linked to the imported ones), beefaloherd's
    # mood, and lightninggoatherd's periodicspawner, which is not ported (no baby spawns) and dropped.
    'beefaloherd': entity({'herd': herd(12), 'mood': mood}),
    'domesticplantherd': entity({'herd': herd(36)}),
    'lightninggoatherd': entity({'herd': herd(6), 'periodicspawner': ignored}),
    'grassgekkoherd': entity({'herd': herd(12)}),
    # rockyherd.lua: periodicspawner's time is within TUNING.ROCKY_SPAWN_DELAY.
    'rockyherd': entity({'herd': herd(6), 'periodicspawner': periodic_spawner(1920)}),
    # lightninggoat.lua OnSave (charged, chargeleft) plus the component OnSaves: health (LIGHTNING_GOAT_HEALTH),
    # knownlocations (spawnpoint and herd) and the charge. An unsalted saltlicker and an empty timer save nothing.
    'lightninggoat': entity({'health': health(350 * 2, shape='max', positive=True),
                             'knownlocations': known_locations(unique=True, plus_zero=True),
                             'charged': flag(('lightninggoat', 'charged')),
                             'chargeleft': integer(1, 3, ('lightninggoat', 'chargeleft'))},
                            defaults={'health': {'health': 350 * 2}}, onload=(together('charged', 'chargeleft'),)),
    # pigman.lua:551-564. Older saves retain transformed health even without a werebeast timer.
    'pigman': entity({'build': choice(('pig_build', 'pigspotted_build'), 'build'),
                      'named': pig_name, '_pigtokeninitialized': boolean('_pigtokeninitialized'),
                      '_frankeninitialized': boolean('_frankeninitialized'), 'franken': boolean('franken'),
                      'health': health(pig_health_limit, shape='max', positive=True), 'werebeast': werebeast,
                      'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                      'eater': creature_eater, 'inventory': creature_inventory}),
    # pigman.lua moon: no OnSave of its own; TUNING.WEREPIG_HEALTH and the moon base entitytracker holds.
    'moonpig': entity({'named': pig_name, 'health': health(350 * 1.5, shape='max', positive=True),
                       'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                       'entitytracker': entity_tracker(('moonbase',), keep=True),
                       'eater': creature_eater, 'inventory': creature_inventory},
                      defaults={'health': {'health': 350 * 1.5}}),
    # rocky.lua onsave (colour) plus the component OnSaves; its health is out of TUNING.ROCKY_HEALTH times the scale. The
    # acidlevel and the bouldercd timer some of the source's rockies hold belong to components this rocky.lua does not
    # add, so its load drops them.
    'rocky': entity({'colour': integer(1, 3, 'colour'), 'scaler': rocky_scaler,
                     'health': health(lambda ctx: 3000 * ctx.data.get('scaler', {}).get('scale', 0.75), shape='max',
                                      positive=True),
                     'knownlocations': known_locations(names=('herd',), unique=True, plus_zero=True),
                     'eater': creature_eater, 'inventory': creature_inventory, 'acidlevel': ignored,
                     'timer': timers({'bouldercd': anything})}),
    # merm.lua OnSave (wantstoteleport, mummy) plus the component OnSaves. merm.lua loads into MERM_HEALTH: the
    # port has no king and no Hallowed Nights to raise it. More than that was saved with a king (MERM_HEALTH_KINGBONUS)
    # or as a mummy (HN_MONSTER_HEALTH).
    'merm': entity({'wantstoteleport': flag('wantstoteleport'), 'mummy': flag('mummy'), 'named': pig_name,
                    'health': health(merm_health_limit, shape='max', positive=True),
                    'mermcandidate': merm_candidate,
                    'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                    'eater': creature_eater, 'inventory': creature_inventory,
                    'timer': timers({'facetime': ordered(4), 'dontfacetime': ordered(10), 'contest_panic': ordered(8)},
                                    into='timer', write_empty=False)}),
    'bunnyman': entity({'vampire': boolean('vampire'), '_vampireinitialized': boolean('_vampireinitialized'), 'named': pig_name,
                        'health': health(lambda ctx: 600 if ctx.data.get('vampire') else 200, shape='max', positive=True),
                        'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                        'eater': creature_eater, 'inventory': creature_inventory,
                        'timer': timers({'forcenightmare': ordered(9007199254740991)}, into='timer', write_empty=False)},
                       defaults={'health': {'health': 200}}),
    'monkey': entity({'eater': creature_eater, 'health': health(125, shape='max', positive=True),
                      'inventory': creature_inventory, 'nightmare': boolean('nightmare'),
                      'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                      'periodicspawner': periodic_spawner(600),
                      'timer': timers({'forcenightmare': ordered(9007199254740991)}, into='timer', write_empty=False)},
                     defaults={'health': {'health': 125}}),
    # slurtle.lua has no OnSave of its own: both prefabs' component OnSaves, with periodicspawner's time within 40 + 60.
    'slurtle': entity({'eater': creature_eater, 'health': health(1200, shape='max', positive=True),
                       'inventory': creature_inventory,
                       'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                       'periodicspawner': periodic_spawner(100)},
                      defaults={'health': {'health': 1200}}),
    'snurtle': entity({'eater': creature_eater, 'health': health(200, shape='max', positive=True),
                       'inventory': creature_inventory,
                       'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                       'periodicspawner': periodic_spawner(100)},
                      defaults={'health': {'health': 200}}),
    # worm.lua has no OnSave of its own. pickable saves `picked` and `caninteractwith` for every worm out of its lure.
    'worm': entity({'eater': creature_eater, 'health': health(900, shape='max', positive=True),
                    'inventory': creature_inventory,
                    'knownlocations': known_locations(names=('home',), unique=True, plus_zero=True),
                    'pickable': pickable(('picked', 'caninteractwith'), keep_interaction=True)},
                   defaults={'health': {'health': 900}}),
    # grassgekko.lua has no OnSave of its own; its component OnSaves are health (GRASSGEKKO_LIFE), knownlocations (the
    # herd) and, while the tail regrows, the
    # growTail timer (GRASSGEKKO_REGROW_TIME). Its other components save nothing in the wild.
    'grassgekko': entity({'health': health(150, shape='max', positive=True),
                          'knownlocations': known_locations(names=('herd',), unique=True, plus_zero=True),
                          'timer': timers({'growTail': ordered(960)}, into='timer', write_empty=False)},
                         defaults={'health': {'health': 150}}),
    # mandrake_active.lua has no OnSave of its own; health (20) is its only component OnSave. Its follower keeps no
    # leader across a save, and the other components save nothing in the wild.
    'mandrake_active': entity({'health': health(20, shape='max', positive=True)},
                               defaults={'health': {'health': 20}}),
    # fruitdragon.lua OnSave (_is_ripe, always written) plus the component OnSaves: health (TUNING.FRUITDRAGON.HEALTH),
    # the panicing and fire_cd timers (CHALLENGE_LOST_PANIC_TIME and FIREATTACK_COOLDOWN) and the tracked home heater.
    'fruitdragon': entity({'health': health(900, shape='max', positive=True),
                           'timer': timers({'panicing': ordered(6), 'fire_cd': ordered(6)}, into='timer',
                                           write_empty=False),
                           'entitytracker': entity_tracker(('home',), keep=True),
                           '_is_ripe': boolean('_is_ripe')},
                          defaults={'health': {'health': 900}}),
    # deer.lua onsave (hasantler, migrating) plus the component OnSaves: health (TUNING.DEER_HEALTH), its place in the
    # herd, an offset from deerherding.lua's herdlocation, and the growantler timer (up to two days).
    'deer': entity({'health': health(700, shape='max', positive=True),
                    'knownlocations': known_locations(names=('herdoffset',), unique=True, plus_zero=True,
                                                      relative=('herdoffset',)),
                    'timer': timers({'growantler': ordered(2 * 480)}, into='timer', write_empty=False),
                    'hasantler': integer(1, 3, 'hasantler'), 'migrating': flag('migrating')},
                   defaults={'health': {'health': 700}}),
    # deer.lua redfn and bluefn have no OnSave: health (TUNING.DEER_GEMMED_HEALTH), the keeper (klaus.lua is not ported)
    # with the place beside it, an offset, and the cooldown of the cast (TUNING.DEER_ICE_CAST_CD is the longer).
    **dict.fromkeys(('deer_red', 'deer_blue'), entity({
        'health': health(1500, shape='max', positive=True),
        'knownlocations': known_locations(names=('keeperoffset',), unique=True, plus_zero=True,
                                          relative=('keeperoffset',)),
        'timer': timers({'deercast_cd': ordered(10)}, into='timer', write_empty=False),
        'entitytracker': entity_tracker(('keeper',), keep=True)},
        defaults={'health': {'health': 1500}})),
    # rook.lua has no OnSave of its own: health (TUNING.ROOK_HEALTH), the home position and followermemory.lua's player.
    'rook': entity({'health': health(900, shape='max', positive=True),
                    'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                   defaults={'health': {'health': 900}}),
    'rook_nightmare': entity({'health': health(900, shape='max', positive=True),
                              'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                             defaults={'health': {'health': 900}}),
    # bishop.lua, as rook.lua: health (TUNING.BISHOP_HEALTH), the home position and followermemory.lua's player.
    'bishop': entity({'health': health(900, shape='max', positive=True),
                      'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                     defaults={'health': {'health': 900}}),
    'bishop_nightmare': entity({'health': health(900, shape='max', positive=True),
                                'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                               defaults={'health': {'health': 900}}),
    # shadow_leech.lua has no OnSave: health (TUNING.SHADOW_LEECH_HEALTH) and the daywalker it tracks (daywalker.lua is
    # not ported).
    'shadow_leech': entity({'health': health(100, shape='max', positive=True),
                            'entitytracker': entity_tracker(('daywalker',), keep=True)},
                           defaults={'health': {'health': 100}}),
    # lavae.lua: health (TUNING.LAVAE_HEALTH), the selfdestruct timer (TUNING.LAVAE_LIFESPAN) and the tracked mother.
    'lavae': entity({'health': health(500, shape='max', positive=True),
                     'timer': timers({'selfdestruct': ordered(30)}, into='timer'),
                     'entitytracker': entity_tracker(('mother',), keep=True)},
                    defaults={'health': {'health': 500}}),
    # fruitfly.lua friendlyfn: health (health.lua's default maximum). follower.lua saves only a player leader, which this
    # fly never has.
    'friendlyfruitfly': entity({'health': health(100, shape='max', positive=True)}, defaults={'health': {'health': 100}}),
    # glommer.lua OnSave (ShouldLeaveWorld, saved even as false) plus health (health.lua's default maximum) and
    # periodicspawner's next glommerfuel, within TUNING.TOTAL_DAY_TIME * 2 + TUNING.TOTAL_DAY_TIME * 2. follower.lua
    # saves only a player leader, which glommer never has.
    'glommer': entity({'ShouldLeaveWorld': boolean('ShouldLeaveWorld'),
                       'health': health(100, shape='max', positive=True),
                       'periodicspawner': periodic_spawner(1920)},
                      defaults={'health': {'health': 100}}),
    # lunarthrall_plant.lua: health (TUNING.LUNARTHRALL_PLANT_HEALTH), OnAttacked's targetswitched timer, the resistance
    # freezable gained, up to 2.5 times its 6, and the plant it infests.
    'lunarthrall_plant': entity({'health': health(1000, shape='max', positive=True),
                                 'timer': timers({'targetswitched': ordered(20)}, into='timer'),
                                 'freezable': extra_resist(15),
                                 'entitytracker': entity_tracker(('targetplant',), link=True)},
                                defaults={'health': {'health': 1000}}),
    # fruitfly.lua fn: health (TUNING.LORDFRUITFLY_HEALTH), the home 20 units up and the fruitflies he leads. minifn:
    # health (TUNING.FRUITFLY_HEALTH). OnSave writes no hascausedhavoc.
    'lordfruitfly': entity({'health': health(1500, shape='max', positive=True),
                            'knownlocations': known_locations(names=('home',)), 'leader': leader_followers},
                           defaults={'health': {'health': 1500}}),
    'fruitfly': entity({'health': health(100, shape='max', positive=True)}, defaults={'health': {'health': 100}}),
    # nightmarecreature.lua ruinsnightmare has no OnSave: health (TUNING.RUINSNIGHTMARE_HEALTH) and the home its brain
    # remembers. Whether a rift is open is the world's.
    'ruinsnightmare': entity({'health': health(850, shape='max', positive=True),
                              'knownlocations': known_locations(names=('home',))},
                             defaults={'health': {'health': 850}}),
    # knight.lua, as rook.lua: health (TUNING.KNIGHT_HEALTH), the home position and followermemory.lua's player.
    'knight': entity({'health': health(900, shape='max', positive=True),
                      'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                     defaults={'health': {'health': 900}}),
    'knight_nightmare': entity({'health': health(900, shape='max', positive=True),
                                'knownlocations': known_locations(names=('home',)), 'followermemory': follower_memory},
                               defaults={'health': {'health': 900}}),
    # shadowthrall_horns.lua has no OnSave: health (TUNING.SHADOWTHRALL_HORNS_HEALTH), the spawn point its brain wanders
    # around and the hands and wings of its team (shadowthrall_wings is not ported).
    'shadowthrall_horns': entity({'health': health(1200, shape='max', positive=True),
                                  'knownlocations': known_locations(names=('spawnpoint',)),
                                  'entitytracker': entity_tracker(('hands', 'wings'), keep=True)},
                                 defaults={'health': {'health': 1200}}),
    # shadowthrall_hands.lua, as shadowthrall_horns.lua: TUNING.SHADOWTHRALL_HANDS_HEALTH, with the horns and wings.
    'shadowthrall_hands': entity({'health': health(1000, shape='max', positive=True),
                                  'knownlocations': known_locations(names=('spawnpoint',)),
                                  'entitytracker': entity_tracker(('horns', 'wings'), keep=True)},
                                 defaults={'health': {'health': 1000}}),
    # hound.lua OnSave (ispet, hedgeitem), health (TUNING.HOUND_HEALTH, FIREHOUND_HEALTH, ICEHOUND_HEALTH,
    # MOONHOUND_HEALTH and MUTATEDHOUND_HEALTH), eater, and the leader and moon base entitytracker holds.
    **{prefab: entity({'health': health(maxhealth, shape='max', positive=True),
                       'entitytracker': entity_tracker(('leader', 'moonbase'), keep=True),
                       'eater': creature_eater,
                       'ispet': flag('ispet'), 'hedgeitem': keep('hedgeitem')},
                      defaults={'health': {'health': maxhealth}})
       for prefab, maxhealth in (('hound', 150), ('firehound', 100), ('icehound', 100), ('moonhound', 150),
                                 ('mutatedhound', 100))},
    # corpses.lua OnSave for the hound's corpse: what is left of TUNING.CREATURE_CARCASS_MEAT_PER_LEVEL.small * 3 meat, its
    # loot, art and flags. The bank is saved as the engine's hash of its name. revive_timer:
    # TUNING.PRERIFT_MUTATION_SPAWN_DELAY_BASE and _VARIANCE; erode_timer: whatever StartFadeTimer was given. A tracked
    # gestalt or warg, and is_gestalt_mutating, are the lunar rift's, which is not ported.
    'houndcorpse': entity({
        'build_hash': choice(('hound_ocean',), 'build_hash'),
        'bank_hash': choice((4270214308,), 'bank_hash', {4270214308: 'hound'}),
        'meat': number(0, 18, 'meat'), 'corpse_loot': keep('corpse_loot', string_list('corpse loot')),
        **{key: flag(key) for key in ('is_reviving', 'nolunarmutate', 'no_destroy_on_burn', 'noburn')},
        'timer': timers({'erode_timer': ordered(math.inf), 'revive_timer': ordered(5)}, into='timer', write_empty=False),
        'entitytracker': entity_tracker(('hound_home',), keep=True), 'savedscale': saved_scale}),
    # warg.lua OnLoad's looted of old saves, health (TUNING.WARG_HEALTH), the hounds leader.lua leads, and prophider.lua's
    # ambush, whose counter starts at 10.
    'warg': entity({'health': health(1800, shape='max'), 'leader': leader_followers, 'looted': flag('looted'),
                    'prophider': prop_hider},
                   defaults={'health': {'health': 1800}}),
    # warglet.lua OnSave (max_hound_spawns, at most TUNING.WARGLET_MAX_HOUND_AMOUNT), health (TUNING.WARGLET_HEALTH),
    # eater, the leader entitytracker holds and the hounds leader.lua leads.
    'warglet': entity({'health': health(600, shape='max', positive=True),
                       'entitytracker': entity_tracker(('leader',), keep=True), 'eater': creature_eater,
                       'leader': leader_followers, 'max_hound_spawns': keep('max_hound_spawns')},
                      defaults={'health': {'health': 600}}),
    # leif.lua onsavefn: its scale (evergreens.lua's stages, .7 to 1.25), a surprise's houndfriend and its sleep, whose
    # sleep_time is a sleeper test's 3.5 to 4.5 seconds. health: TUNING.LEIF_HEALTH times the scale.
    **{prefab: entity({'health': health(lambda ctx: 3000 * ctx.data.get('leifscale', 1), shape='max', positive=True),
                       'leifscale': number(.1, 10, 'leifscale'), 'houndfriend': flag('houndfriend'),
                       'sleeping': flag('sleeping'), 'sleep_time': number(0, 10, 'sleep_time'),
                       'hibernate': flag('hibernate')},
                      defaults={'health': {'health': 3000}})
       for prefab in ('leif', 'leif_sparse')},
    # hound.lua fnfiredrop: burnable.lua saves nothing, and the fire is lit again in fn.
    'houndfire': entity({}),
    # dragonfly.lua OnSave playercombat; component OnSave: health, inventory, moisture and rampingspawner always write,
    # while knownlocations/timer/resistances write only when populated. Nothing gives a dragonfly items.
    'dragonfly': entity({
        'playercombat': flag('playercombat'),
        'health': health(27500, shape='max', saved_maximum='use', penalty=True),
        'inventory': empty_inventory, 'moisture': creature_moisture('moisture'), 'rampingspawner': ramping_spawner,
        'knownlocations': known_locations(names=('home', 'spawnpoint')),
        'timer': timers({'groundpound_cd': ordered(20)}, into='timer'),
        **{key: keep(key) for key in ('sleeper', 'freezable', 'explosiveresist')},
    }, required=('health', 'inventory', 'moisture', 'rampingspawner')),
    # beequeen.lua OnSave boost; health always writes, while knownlocations/timer/resistances write only when populated.
    'beequeen': entity({
        'boost': number(41, 80, 'boost'),
        'health': health(22500, shape='max', positive=True),
        'knownlocations': known_locations(names=('spawnpoint',)),
        'timer': timers({'spawnguards_cd': ordered(60), 'focustarget_cd': ordered(60)}, into='timer'),
        **{key: keep(key) for key in ('sleeper', 'freezable', 'explosiveresist')},
    }, defaults={'health': {'health': 22500}}),
    # beeguard.lua under a queen; a friendid is a book_bees swarm's, which is not ported and fails here.
    'beeguard': entity({
        'health': health(180, shape='max', positive=True),
        'knownlocations': known_locations(names=('queenoffset',)),
        'entitytracker': entity_tracker(('queen',), link=True),
        **{key: keep(key) for key in ('sleeper', 'freezable')},
    }, defaults={'health': {'health': 180}}),
    # dragonfly_spawner.lua has no art; childspawner retains the queued child until OnEntityWake.
    'dragonfly_spawner': entity({
        'childspawner': childspawner(1, fields=(*SPAWN_FIELDS, 'emergencychildreninside'), max_outside=1, children='link',
                                     keep=('emergencychildreninside', 'queued_spawn', 'regening', 'spawning',
                                           'timetonextregen', 'timetonextspawn'),
                                     into=('dragonflySpawner', 'childspawner')),
        'worldsettingstimer': timers({'regen_dragonfly': anything}, exact=True,
                                     into=('dragonflySpawner', 'worldsettingstimer')),
    }, required=('childspawner',)),
}
