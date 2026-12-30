import { addComponent } from './components';
import type { ItemEntity, InventoryItemSpec } from '@dontstarve-web/inventory';
import { GROUND_ITEM_DISPLAY_SPECS } from './groundItems';
import type { SoundEventPath } from './sound';
import { Tradable } from '../../componets/src/tradable';

export const RECORD_ID = 'record';

// records.lua's default and skinprefabs.lua's record_init_fn song overrides.
export const RECORD_SONGS: Readonly<Record<string, SoundEventPath>> = {
  record: 'dontstarve/music/gramaphone_ragtime',
  record_advent: 'dontstarve/music/gramaphone_wintersfeast2026',
  record_creepyforest: 'dontstarve/music/gramaphone_creepyforest',
  record_drstyle: 'dontstarve/music/gramaphone_drstyle',
  record_efs: 'dontstarve/music/gramaphone_efs',
  record_hallowednights: 'dontstarve/music/gramaphone_hallowednights',
};

export function configureRecordEntity(entity: ItemEntity): void {
  addComponent(entity, 'tradable', Tradable);
  entity.addTag('cattoy');
  entity.addTag('phonograph_record');
}

/** phonograph.lua: ShouldAcceptItem checks the prefab tag, independently of its skin. */
export function isPhonographRecord(entity: Pick<ItemEntity, 'hasTag'>): boolean {
  return entity.hasTag('phonograph_record');
}

export const RECORD_ITEM_SPECS: Readonly<Record<string, InventoryItemSpec>> = {
  [RECORD_ID]: { ...GROUND_ITEM_DISPLAY_SPECS[RECORD_ID], maxStack: 1, configureEntity: configureRecordEntity },
};
