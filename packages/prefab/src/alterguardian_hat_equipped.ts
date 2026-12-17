import { AnimState, type AnimStateArt } from '@dontstarve-web/animation/animState';
import type { ArchiveSpriteCommands, SpriteResources } from '@dontstarve-web/display';
import { createArchiveEntity, type PrefabInstance } from './prefabInstance';

/** Where the display loads the FX entity's art: its own archive, and the item skin's build that SetSkin names. */
export interface AlterguardianHatEquippedArt {
  readonly archive: string;
  /** The owner's shared archive art, released after the layers are removed. */
  readonly sprites: SpriteResources;
  readonly skin?: { readonly archive: string; readonly art: AnimStateArt };
}

const PREFAB = 'alterguardian_hat_equipped';
let nextId = 0;

/**
 * SetBank / SetBuild("hat_alterguardian_equipped") from the FX archive, in the owner's shared archive art. SetMultColour
 * needs the sprite's own material copies.
 */
export function alterguardianHatEquippedSource(sprites: SpriteResources, archive: string) {
  return sprites.archive(
    { animationArchive: archive, buildArchives: [archive], bank: 'hat_alterguardian_equipped' },
    { colour: [1, 1, 1] },
  );
}

/**
 * alterguardian_hat_equipped.lua: one of the crown's two layers, spawned under its owner (SpawnPrefab followed by
 * OnActivated's SetParent), drawn before or after the owner at its hair symbol.
 */
export class AlterguardianHatEquipped {
  readonly instance: PrefabInstance;
  private readonly owner: PrefabInstance<ArchiveSpriteCommands>;
  private readonly anim: AnimState;
  private readonly art: AlterguardianHatEquippedArt;
  private readonly key = `${PREFAB}:${nextId++}`;

  constructor(art: AlterguardianHatEquippedArt, owner: PrefabInstance<ArchiveSpriteCommands>) {
    this.art = art;
    this.owner = owner;
    const anim = (this.anim = new AnimState());
    // The display loads the archive before it draws the layer.
    const { instance } = createArchiveEntity(
      PREFAB,
      alterguardianHatEquippedSource(art.sprites, art.archive),
      { name: 'idle' },
      PREFAB,
      instance => {
        // hats.lua's empty spore container: alterguardianhat_animstatemult sets SetMultColour(0.7, 0.7, 0.7) on both entities.
        instance.sprite.setColour([0.7, 0.7, 0.7]);
        // The layer's own AnimState, by its json signal: its display follows it.
        instance.sprite.setAnimState(anim.json, art.skin?.art);
        instance.addTag('FX');
        instance.addTag('DECOR');
        instance.persists = false;
        // Transform:SetNoFaced()
        instance.sprite.setFacing(0);
      },
      owner.status,
    );
    this.instance = instance;
    // SetBloomEffectHandle: approximated by a local halo of p4_piece, drawn just behind it.
    anim.SetSymbolBloom('p4_piece');
    // Lua 71: inst.AnimState:SetSymbolMultColour("flame_swap", 1, 1, 1, 0.2)
    anim.SetSymbolMultColour('flame_swap', 1, 1, 1, 0.2);
    anim.SetSymbolLightOverride('flame_swap', 0.5);
  }

  /** OnActivated: it follows the owner's hair on one side of the owner, with activate_pre into the activate_loop. */
  OnActivated(isFront: boolean): void {
    this.owner.AddChild(this.instance);
    this.anim.Hide(isFront ? 'back' : 'front');
    // AnimState:SetFinalOffset(is_front and 1 or -1)
    this.instance.sprite.setDepthOffset(isFront);
    this.instance.sprite.setBehindFoot(!isFront);
    this.instance.AddFollower().FollowSymbol(this.owner, 'hair', 0, 0, 0); // "swap_hat"
    this.instance.sprite.playOnce('activate_pre');
    this.instance.sprite.pushAnimation('activate_loop', true);
  }

  /** activate_pst, removed on animover. */
  OnDeactivated(): void {
    this.instance.sprite.playOnce('activate_pst', () => this.Remove());
  }

  /** The item skin replaces p4_piece and fx_glow; every other symbol stays the FX build's. */
  SetSkin(): void {
    const skin = this.art.skin;
    if (!skin) {
      return;
    }
    for (const symbol of ['p4_piece', 'fx_glow']) {
      this.anim.OverrideItemSkinSymbol(symbol, skin.archive, symbol, this.key, this.art.archive);
    }
  }

  Remove(): void {
    this.instance.remove();
  }
}
