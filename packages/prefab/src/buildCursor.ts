import type { PointerRaycaster } from '@dontstarve-web/stategraphs/pointerRaycaster';
import type { WorldContext } from './worldContext';
import type { PrefabInstance } from './prefabInstance';

import type { CursorLabel } from '@dontstarve-web/stategraphs/actionContext';
export type { CursorLabel } from '@dontstarve-web/stategraphs/actionContext';

/** prefabutil.lua MakePlacer / gridplacer.lua: AddTag("CLASSIFIED"), AddTag("NOCLICK"), AddTag("placer"). */
export const PLACER_TAGS = ['CLASSIFIED', 'NOCLICK', 'placer'] as const;

/**
 * The declarations every placer entity shares: MakePlacer's tags, persists = false and SetLightOverride(1). Its placer
 * component moves, shows and tints it.
 */
export function declarePlacer(
  placer: Pick<PrefabInstance, 'addTag' | 'persists'> & {
    readonly sprite: { setLightOverride(value: number | null): void };
  },
): void {
  for (const tag of PLACER_TAGS) {
    placer.addTag(tag);
  }
  placer.persists = false;
  placer.sprite.setLightOverride(1);
}

/** The build's cursor label, which follows the pointer. */
export class BuildCursor {
  private readonly label: CursorLabel;

  constructor(world: Pick<WorldContext, 'createCursorLabel'>, pointer: PointerRaycaster) {
    this.label = world.createCursorLabel?.(pointer) ?? { show() {}, hide() {}, update() {} };
  }

  show(text: string, button: 'left' | 'right' = 'left'): void {
    this.label.show(text, button);
  }

  hide(): void {
    this.label.hide();
  }

  update(): void {
    this.label.update();
  }
}
