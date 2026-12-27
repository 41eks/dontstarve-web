/** Lua 1-8. */
const giant_loot1 = ['deerclops_eyeball', 'dragon_scales', 'hivehat', 'shroom_skin', 'mandrake'] as const;

/** Lua 10-21. */
const giant_loot2 = [
  'dragonflyfurnace_blueprint',
  'red_mushroomhat_blueprint',
  'green_mushroomhat_blueprint',
  'blue_mushroomhat_blueprint',
  'mushroom_light2_blueprint',
  'mushroom_light_blueprint',
  'townportal_blueprint',
  'bundlewrap_blueprint',
  'trident_blueprint',
] as const;

/** Lua 23-34. */
const giant_loot3 = [
  'bearger_fur',
  'royal_jelly',
  'goose_feather',
  'lavae_egg',
  'spiderhat',
  'steelwool',
  'townportaltalisman',
  'malbatross_beak',
  'tallbirdegg',
] as const;

/** What one bundle wraps: a prefab, or a prefab and its stack size. */
export type KlausSackBundle = readonly (string | readonly [prefab: string, stacksize: number])[];

export interface KlausSackLootSave {
  loot: KlausSackBundle[];
}

// Not ported (Lua 36-48): AddGiantLootPrefabs fills klaus_sack.lua's prefab dependencies; items load their own art.
// function AddGiantLootPrefabs(prefabs: unknown[]): void {}

// Not ported (Lua 56-62): boss_ornaments, Winter's Feast loot; winter_ornaments.lua is not ported.

/** math.random(n), from 1. */
const random = (n: number) => Math.floor(Math.random() * n) + 1;

/** Lua 64-68. */
function FillItems(items: string[], prefab: string): void {
  // Lua 65: for i = 1 + #items, math.random(3, 4)
  for (let i = 1 + items.length, last = random(2) + 2; i <= last; i++) {
    // Lua 66: table.insert(items, prefab)
    items.push(prefab);
  }
}

/** components/klaussackloot.lua `KlausSackLoot`: what the next sack holds, rolled again once a sack has taken it. */
export class KlausSackLoot {
  // Not ported (Lua 72-88): self.wintersfeast_loot, its ornaments, goatmilk and winter food; no special event is modelled.
  private loot!: KlausSackBundle[];

  /** Lua 50-54. */
  constructor() {
    // Lua 53: self:RollKlausLoot()
    this.RollKlausLoot();
  }

  /** Lua 70-125. */
  RollKlausLoot(): void {
    // Lua 91: self.loot = {}
    this.loot = [];
    // Lua 93-97
    let items: string[] = [];
    items.push('amulet');
    items.push('goldnugget');
    FillItems(items, 'charcoal');
    this.loot.push(items);
    // Lua 99-105
    items = [];
    if (Math.random() < 0.5) {
      items.push('amulet');
    }
    items.push('goldnugget');
    FillItems(items, 'charcoal');
    this.loot.push(items);
    // Lua 107-113
    items = [];
    if (Math.random() < 0.1) {
      items.push('krampus_sack');
    }
    items.push('goldnugget');
    FillItems(items, 'charcoal');
    this.loot.push(items);
    // Lua 115
    items = [];
    // Lua 116-117: two different entries of giant_loot3
    const i1 = random(giant_loot3.length);
    const i2 = random(giant_loot3.length - 1);
    // Lua 118: table.insert(items, giant_loot1[math.random(#giant_loot1)])
    items.push(giant_loot1[random(giant_loot1.length) - 1]!);
    // Lua 119-121
    if (Math.random() < 0.5) {
      items.push(giant_loot2[random(giant_loot2.length) - 1]!);
    }
    // Lua 122: table.insert(items, giant_loot3[i1])
    items.push(giant_loot3[i1 - 1]!);
    // Lua 123: table.insert(items, giant_loot3[i2 == i1 and #giant_loot3 or i2])
    items.push(giant_loot3[(i2 === i1 ? giant_loot3.length : i2) - 1]!);
    // Lua 124: table.insert(self.loot, items)
    this.loot.push(items);
  }

  /** Lua 127-142. */
  GetLoot(): KlausSackBundle[] {
    // Lua 128: local loot = {}
    const loot: KlausSackBundle[] = [];
    // Not ported (Lua 129-133): IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST) adds self.wintersfeast_loot.
    // Lua 135-137
    for (const v of this.loot) {
      loot.push(v);
    }
    // Lua 139: self:RollKlausLoot()
    this.RollKlausLoot();
    // Lua 141
    return loot;
  }

  /** Lua 144-150. */
  OnSave(): KlausSackLootSave {
    return { loot: this.loot };
  }

  /** Lua 152-157. */
  OnLoad(data: KlausSackLootSave | undefined): void {
    // Lua 153-156
    if (data !== undefined) {
      this.loot = data.loot;
    }
  }
}
