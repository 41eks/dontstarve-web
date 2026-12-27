import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { FarmPlantTendable } from '../../componets/src/farmplanttendable';
import { Instrument } from '../../componets/src/instrument';
import { Tool } from '../../componets/src/tool';
import type { EntityQuery } from './prefabInstance';
import { itemSkinBuild } from './itemSkinBuild';
import { TILE_SIZE } from './tile';

export const PANFLUTE_ID = 'panflute';
export const PANFLUTE_SLEEPTIME = 20;
export const PANFLUTE_SLEEPRANGE = 15;
export const PANFLUTE_USES = 10;
/** The sleepiness HearPanFlute adds to each sleeper in range. */
const PANFLUTE_SLEEPINESS = 10;

/** What panflute.lua reads from an entity that hears it. */
export interface PanfluteListener {
  hasTag(tag: string): boolean;
  readonly components: {
    farmplanttendable?: Pick<FarmPlantTendable, 'TendTo'>;
    sleeper?: { AddSleepiness(sleepiness: number, sleeptime: number): void };
  };
}

/** The player playing the flute: instrument:Play finds the listeners around it. */
export interface PanfluteMusician {
  getPosition(): import('three').Vector3;
  readonly TheSim: EntityQuery;
}
export type PanfluteInstrument = Instrument<PanfluteMusician, PanfluteListener>;

/** instrument.lua Play: TheSim:FindEntities(x, y, z, self.range, nil, {"FX", "DECOR", "INLIMBO"}) at the musician. */
const findListeners = (musician: PanfluteMusician, range: number) =>
  musician.TheSim.FindEntities(musician.getPosition(), (range * TILE_SIZE) / 4, undefined, ['FX', 'DECOR', 'INLIMBO']);

/**
 * panflute.lua HearPanFlute for the ported branches: farm plants are tended, and sleepers that are not players fall
 * asleep. Rider mounts, grogginess, knockedout and the Wortox buff/skills need unported components.
 */
function HearPanFlute(listener: PanfluteListener, musician: unknown): void {
  if (
    listener === musician ||
    listener.hasTag('player') ||
    !(listener.hasTag('sleeper') || listener.hasTag('tendable_farmplant'))
  ) {
    return;
  }
  if (listener.components.farmplanttendable) {
    listener.components.farmplanttendable.TendTo(musician);
    return;
  }
  listener.components.sleeper?.AddSleepiness(PANFLUTE_SLEEPINESS, PANFLUTE_SLEEPTIME);
}

/** panflute.lua: a finite-use `flute` instrument whose PLAY tool action costs one use. */
export function configurePanfluteEntity(entity: ItemEntity): void {
  entity.addTag('flute');
  entity.GetSkinBuild = () => itemSkinBuild(entity);
  entity.components.finiteuses.setMaxUses(PANFLUTE_USES);
  entity.components.finiteuses.setConsumption('PLAY', 1);
  if (entity.components.instrument) {
    return;
  }
  const instrument: PanfluteInstrument = addComponent(
    entity,
    'instrument',
    Instrument<PanfluteMusician, PanfluteListener>,
    findListeners,
  );
  instrument.SetRange(PANFLUTE_SLEEPRANGE);
  instrument.SetOnHeardFn(HearPanFlute);
  addComponent(entity, 'tool', Tool).SetAction('PLAY');
}
