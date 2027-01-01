import { smallHash } from '@dontstarve-web/animation/animationAssets';
import type { PrefabDisplay, SpriteResources } from '@dontstarve-web/display';
import type { WilsonFx } from '@dontstarve-web/stategraphs';
import { createSignal } from '@dontstarve-web/signals';
import { createArchiveEntity, type EntityTask, type PrefabInstance } from './prefabInstance';
import { PlaySound } from './sound';
import { BOOK_HORTICULTURE_CONFIG } from './generated/book_horticulture.schema';
import { animationTiming } from './animationTimings';

/** book_fx.lua MakeBookFX and books.lua MakeFX. */
const FX_PREFABS = {
  book_fx: {
    archive: 'book_fx_wicker.zip',
    bank: 'book_fx_wicker',
    anim: 'book_fx_wicker',
    failanim: 'book_fx_fail_wicker',
    opacity: 0.4,
  },
  fx_roots_under_book: { archive: 'fx_books.zip', bank: 'fx_books', anim: 'roots' },
  fx_tentacles_under_book: { archive: 'fx_books.zip', bank: 'fx_books', anim: 'tentacles' },
  [BOOK_HORTICULTURE_CONFIG.fx.prefab]: BOOK_HORTICULTURE_CONFIG.fx,
} as const;
export type BookFxPrefab = keyof typeof FX_PREFABS;
const BOOK_FX_FAIL_SOUND = 'wickerbottom_rework/book_spells/fail';
const ACTIVE = createSignal(true);

/** The reader, and how the scene takes the display of an FX that left it. */
type BookReader = PrefabInstance & { readonly mountFx?: (display: PrefabDisplay) => void };

class FxInst implements WilsonFx {
  readonly instance: PrefabInstance;
  readonly prefab: BookFxPrefab;
  private readonly owner: BookFxController;
  private readonly symbol?: string;
  /** The clip's animover, which removes the FX, as a game-time task. */
  private task?: EntityTask;
  private detached = false;
  private readonly display: PrefabDisplay;
  private readonly key: string;

  constructor(owner: BookFxController, prefab: BookFxPrefab, symbol?: string) {
    this.owner = owner;
    this.prefab = prefab;
    this.symbol = symbol;
    this.key = `book-fx:${owner.nextId++}`;
    const definition = FX_PREFABS[prefab];
    const source = owner.source(prefab);
    const { instance, display } = createArchiveEntity(
      prefab,
      source,
      { name: definition.anim },
      prefab,
      instance => {
        instance.addTag('FX');
        instance.persists = false;
        instance.sprite.playOnce(definition.anim);
        if ('opacity' in definition) {
          instance.sprite.setOpacity(definition.opacity);
        }
      },
      owner.instance.status,
    );
    this.instance = instance;
    this.display = display;
    instance.onRemove(() => {
      owner.instance.sprite.detachFx(this.key);
      owner.forget(this);
    });
    this.declare();
    this.removeAfter(definition.anim);
  }

  private removeAfter(name: string): void {
    const definition = FX_PREFABS[this.prefab],
      clip = animationTiming(definition.archive, name, smallHash(definition.bank));
    this.task?.Cancel();
    this.task = this.instance.DoTaskInTime(clip.frames / clip.frameRate, inst => inst.remove());
  }

  private declare(): void {
    const { symbol, instance, display } = this;
    const owner = this.owner.instance;
    owner.AddChild(instance);
    if (symbol !== undefined) {
      // SGwilson.lua book2: Follower:FollowSymbol(inst.GUID, "swap_book_fx_over" / "swap_book_fx_under", 0, 0, 0, true)
      instance.AddFollower().FollowSymbol(owner, symbol, 0, 0, 0, true);
      return;
    }
    this.face();
    // AnimState:SetFinalOffset(3)
    instance.sprite.setDepthOffset(true);
    owner.sprite.attachFx(this.key, { sprite: instance.sprite, display, active: ACTIVE, sortLayer: 2 });
  }

  /** Transform:SetFourFaced: the art has one view for every facing, mirrored with the reader's, who holds still. */
  private face(): void {
    const facing = this.owner.instance.transform.facing.peek();
    if (facing) {
      this.instance.transform.facing.declare(facing);
    }
  }

  private play(name: string): void {
    this.instance.sprite.playOnce(name);
    this.removeAfter(name);
  }

  isValid(): boolean {
    return this.instance.status.value !== 'removed';
  }
  remove(): void {
    this.instance.remove();
  }
  detach(): void {
    if (!this.isValid() || this.detached || this.symbol !== undefined) {
      return;
    }
    this.detached = true;
    const { instance, display } = this;
    const owner = this.owner.instance;
    // entity:SetParent(nil), SetPosition of its world position, which is the reader's, and SetRotation of the reader's.
    owner.RemoveChild(instance);
    owner.sprite.detachFx(this.key);
    instance.copyPosition(owner.position);
    this.face();
    owner.mountFx?.(display);
  }
  pushEvent(name: 'fail_fx'): void {
    const definition = FX_PREFABS[this.prefab];
    if (name !== 'fail_fx' || !this.isValid() || !('failanim' in definition)) {
      return;
    }
    this.play(definition.failanim);
    PlaySound(BOOK_FX_FAIL_SOUND);
  }
}

/** The FX entities the reading states spawn, on the player's FX clock: their timers own removal. */
export class BookFxController {
  readonly instance: BookReader;
  readonly resources: SpriteResources;
  private readonly fx = new Set<FxInst>();
  private disposed = false;
  nextId = 0;

  /** Settles once the art of every FX the reader spawns has loaded, failed or not. */
  readonly artLoaded: Promise<unknown>;

  constructor(instance: BookReader, resources: SpriteResources) {
    this.instance = instance;
    this.resources = resources;
    // The player's FX load with the player, as SGwilson's prefabs do, so a read draws them from its first frame.
    this.artLoaded = Promise.all(
      (Object.keys(FX_PREFABS) as BookFxPrefab[]).map(prefab =>
        this.source(prefab).preload?.({ withoutBaseBuild: false }),
      ),
    );
  }

  /** SetBank / SetBuild from the FX's archive; book_fx's SetMultColour alpha needs its own translucent materials. */
  source(prefab: BookFxPrefab) {
    const definition = FX_PREFABS[prefab];
    return this.resources.archive(
      { animationArchive: definition.archive, buildArchives: [definition.archive], bank: definition.bank },
      'opacity' in definition ? { opacity: definition.opacity } : {},
    );
  }

  spawn(prefab: string, followSymbol?: string): WilsonFx {
    if (this.disposed || !Object.hasOwn(FX_PREFABS, prefab)) {
      throw new Error(`Invalid FX prefab ${prefab}`);
    }
    const fx = new FxInst(this, prefab as BookFxPrefab, followSymbol);
    this.fx.add(fx);
    return fx;
  }

  forget(fx: FxInst): void {
    this.fx.delete(fx);
  }
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const fx of this.fx) {
      fx.remove();
    }
  }
}
