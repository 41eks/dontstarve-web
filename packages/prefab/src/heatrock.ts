import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import catalog from './groundItems.json' with { type: 'json' };
import { createEffect, createMemo, createSignal, readonlySignal, watchSignal } from '@dontstarve-web/signals';
import type { ArchiveSpriteCommands } from '@dontstarve-web/display';
import { Heater } from '../../componets/src/heater';
import { GetLocalTemperature, GetWorldTemperature } from '../../componets/src/temperatureoverrider';

export const HEATROCK_ID = 'heatrock';
export const HEATROCK_FUEL = 100;
/** tuning.lua HEATROCK_NUMUSES. */
const HEATROCK_NUMUSES = 8;
/** tuning.lua HEAT_ROCK_CARRIED_BONUS_HEAT_FACTOR. */
const HEAT_ROCK_CARRIED_BONUS_HEAT_FACTOR = 2.1;
export const HEATROCK_IMAGES = catalog.items.heatrock.inventoryImageVariants;
/** The variant images by texture name, as SetImageFromSprite builds it. */
const HEATROCK_IMAGES_BY_NAME: Readonly<
  Partial<Record<string, (typeof HEATROCK_IMAGES)[keyof typeof HEATROCK_IMAGES]>>
> = HEATROCK_IMAGES;

const THRESHOLDS = [-30, -10, 10, 30];
const EMITTED_TEMPERATURES = [-10, 10, 25, 40, 60];
export function GetHeatRockRange(temperature: number, ambient: number): number {
  return 1 + THRESHOLDS.filter(threshold => temperature > ambient + threshold).length;
}

/** heatrock.lua TemperatureChange owns extremum tracking and charge consumption. */
export class HeatRock {
  private readonly currentTemperature;
  private readonly ambientTemperature;
  private readonly rangeMemo;
  readonly range;
  // Last domain event's range, so usage accounting also works inside an open signal batch.
  private previousRange = 3;
  private readonly cleanups: (() => void)[] = [];
  private readonly stopTemperature: () => void;
  private readonly stopAnimation: () => void;
  private readonly temperature;
  private readonly heater;
  private readonly entity: ItemEntity;
  constructor(entity: ItemEntity) {
    this.entity = entity;
    this.temperature = entity.AddTemperature(GetWorldTemperature());
    this.temperature.inherentinsulation = 120;
    this.temperature.inherentsummerinsulation = 120;
    this.temperature.IgnoreTags('heatrock');
    this.currentTemperature = watchSignal(this.temperature.current, stop => this.cleanups.push(stop));
    this.ambientTemperature = createSignal(GetLocalTemperature(entity));
    this.rangeMemo = createMemo(() => GetHeatRockRange(this.currentTemperature.get(), this.ambientTemperature.get()));
    this.range = readonlySignal(this.rangeMemo);
    this.heater = addComponent(entity, 'heater', Heater);
    this.heater.SetThermics(false, false);
    // Lua 54-64: HeatFn
    const HeatFn = () => {
      const range = GetHeatRockRange(this.temperature.GetCurrent(), GetLocalTemperature(entity));
      this.heater.SetThermics(range >= 4, range <= 2);
      return EMITTED_TEMPERATURES[range - 1];
    };
    this.heater.SetHeatFn(HeatFn);
    this.heater.SetCarriedHeatFn(HeatFn);
    this.heater.SetCarriedHeatMultiplier(HEAT_ROCK_CARRIED_BONUS_HEAT_FACTOR);
    this.stopTemperature = entity.ListenForEvent('temperaturedelta', (_inst, data) =>
      this.TemperatureChange(data.hasrate),
    );
    // Evaluate restored temperature without spending a charge; fresh stones remain neutral.
    this.TemperatureChange(false);
    // UpdateImages: PlayAnimation(range, true) on the inst's own AnimState, on the ground, in a container or equipped.
    // The hottest range blooms.
    entity.sprite.setAnimState(entity.AnimState.json);
    this.stopAnimation = createEffect(() => {
      const range = this.rangeMemo.get();
      entity.sprite.start(String(range));
      if (range === 5) {
        entity.AnimState.SetBloomEffectHandle();
      } else {
        entity.AnimState.ClearBloomEffectHandle();
      }
    });
    // ChangeImageName(skinname..range): the inventory image is a pure function of the sprite json's skin and range
    // clip. Catalog entries are constant, so sprite writes that keep the image do not reach the item tile.
    entity.components.inventoryitem.SetImageFromSprite(({ skinId, clip }) => {
      const name = `${skinId ?? 'heat_rock'}${clip.name}.tex`;
      const image = HEATROCK_IMAGES_BY_NAME[name];
      if (!image) {
        throw new Error(`Missing thermal stone image: ${name}`);
      }
      return image;
    });
  }
  private TemperatureChange(hasrate: boolean): void {
    const current = this.temperature.GetCurrent(),
      ambient = GetLocalTemperature(this.entity);
    // Sample GetLocalTemperature on every event, including when current stays clamped or unchanged.
    this.ambientTemperature.set(ambient);
    const range = GetHeatRockRange(current, ambient),
      entity = this.entity;
    if (range <= 1) {
      if (entity.lowTemp === undefined || entity.lowTemp > current) {
        entity.lowTemp = Math.floor(current);
      }
      entity.highTemp = undefined;
    } else if (range >= 5) {
      if (entity.highTemp === undefined || entity.highTemp < current) {
        entity.highTemp = Math.ceil(current);
      }
      entity.lowTemp = undefined;
    } else if (entity.lowTemp !== undefined) {
      if (GetHeatRockRange(entity.lowTemp, ambient) >= 3) {
        entity.lowTemp = undefined;
      }
    } else if (entity.highTemp !== undefined && GetHeatRockRange(entity.highTemp, ambient) <= 3) {
      entity.highTemp = undefined;
    }
    if (range === this.previousRange) {
      return;
    }
    this.previousRange = range;
    if (hasrate && ((entity.lowTemp !== undefined && range >= 3) || (entity.highTemp !== undefined && range <= 3))) {
      entity.lowTemp = undefined;
      entity.highTemp = undefined;
      // Each use costs 1 / HEATROCK_NUMUSES; SetDepletedFn(inst.Remove) removes a spent rock.
      const fueled = entity.components.fueled!;
      fueled.SetPercent(fueled.GetPercent() - 1 / HEATROCK_NUMUSES);
    }
  }
  dispose(): void {
    this.stopTemperature();
    this.stopAnimation();
    this.entity.components.inventoryitem.SetImageFromSprite(undefined);
    this.cleanups.splice(0).forEach(stop => stop());
  }
}

/** A new ground visual presents the item's sprite in its default clip; the stone keeps playing its range, `1`..`5`. */
export function declareHeatRockSprite(entity: ItemEntity, sprite: ArchiveSpriteCommands): void {
  const rock = entity.getComponent<HeatRock>('heatrock');
  if (rock) {
    sprite.start(String(rock.range.value));
  }
}

export function configureHeatRockEntity(entity: ItemEntity): void {
  for (const tag of ['heatrock', 'icebox_valid', 'bait', 'molebait', 'HASHEATER', 'tradable']) {
    entity.addTag(tag);
  }
  if (!entity.components.fueled) {
    const fueled = entity.AddFueled();
    fueled.fueltype = 'USAGE';
    fueled.InitializeFuelLevel(HEATROCK_FUEL);
    fueled.SetDepletedFn(inst => {
      inst.remove();
    });
  }
  entity.component('heatrock', () => new HeatRock(entity));
}
