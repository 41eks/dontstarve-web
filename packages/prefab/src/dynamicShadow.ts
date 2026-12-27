import type { ArchiveSpriteCommands, DynamicShadowJson } from '@dontstarve-web/display';

/** The engine's settings after AddDynamicShadow: enabled, and nothing to see until SetSize. */
const ADDED: DynamicShadowJson = Object.freeze({ width: 0, height: 0, enabled: true });

/**
 * inst.DynamicShadow, the engine's component: it declares the shadow in the entity's sprite json, which holds its only
 * state. The display draws it with the entity.
 */
export class DynamicShadow {
  private readonly sprite: Pick<ArchiveSpriteCommands, 'sprite' | 'setShadow'>;

  constructor(sprite: Pick<ArchiveSpriteCommands, 'sprite' | 'setShadow'>) {
    this.sprite = sprite;
    sprite.setShadow(this.json);
  }

  private get json(): DynamicShadowJson {
    return this.sprite.sprite.value.shadow ?? ADDED;
  }

  /** DynamicShadow:SetSize(width, height), in DST units. */
  SetSize(width: number, height: number): void {
    this.sprite.setShadow({ ...this.json, width, height });
  }

  /** DynamicShadow:Enable(enabled) */
  Enable(enabled: boolean): void {
    this.sprite.setShadow({ ...this.json, enabled });
  }
}
