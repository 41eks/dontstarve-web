import { vi } from 'vitest';
import { Container } from '../../packages/componets/src/container';
import type { ItemEntity } from '../../packages/inventory/src/entity';

/** Records what containers drop from now on, each the inst container:DropItemBySlot sets down. */
export function droppedContents(): () => ItemEntity[] {
  const drop = vi.spyOn(Container.prototype, 'DropItemBySlot');
  return () => drop.mock.results.flatMap(({ value }) => (value ? [value as ItemEntity] : []));
}
