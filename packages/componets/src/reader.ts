import type { LuaFn } from './luaFn';
import type { BookResult } from './book';

export interface ReaderInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

export interface ReadableBook<Reader, World> {
  readonly components: { book?: { OnRead(reader: Reader, world: World): BookResult } };
}

export type ReaderOnReadFn<Inst, World> = LuaFn<[inst: Inst, book: ReadableBook<Inst, World>]>;

/**
 * Lua 9-18: components/reader.lua `Reader`.
 *
 * Not ported: aspiring_bookworm, which only wurt sets (Lua 1-7, 16-18, 22, 25-31 and Read's Lua 48-50), as
 * Book:OnPeruse, its one use, is not ported.
 */
export class Reader<Inst extends ReaderInst, World> {
  private readonly inst: Inst;
  /** The world services the books' Lua callbacks reach through globals, injected with the component. */
  private readonly world: World;
  private sanity_mult?: number;
  private onread?: ReaderOnReadFn<Inst, World>;

  constructor(inst: Inst, world: World) {
    // Lua 10: self.inst = inst
    this.inst = inst;
    this.world = world;
    // Lua 13: inst:AddTag("reader")
    inst.addTag('reader');
  }

  /** Lua 20-23. */
  OnRemoveFromEntity(): void {
    // Lua 21: self.inst:RemoveTag("reader")
    this.inst.removeTag('reader');
    // Not ported (Lua 22): aspiring_bookworm.
    //   self.inst:RemoveTag("aspiring_bookworm")
  }

  // Not ported (Lua 25-31): aspiring_bookworm.
  // SetAspiringBookworm(bookworm: boolean): void {
  //   // Lua 26: self.aspiring_bookworm = bookworm
  //   this.aspiring_bookworm = bookworm;
  // }

  // IsAspiringBookworm(): boolean {
  //   // Lua 30: return self.aspiring_bookworm or false
  //   return this.aspiring_bookworm ?? false;
  // }

  /** Lua 33-35. */
  SetSanityPenaltyMultiplier(mult: number | undefined): void {
    // Lua 34: self.sanity_mult = mult
    this.sanity_mult = mult;
  }

  /** Lua 37-39. */
  GetSanityPenaltyMultiplier(): number {
    // Lua 38: return self.sanity_mult or 1
    return this.sanity_mult ?? 1;
  }

  /** Lua 42-44. */
  SetOnReadFn(fn: ReaderOnReadFn<Inst, World> | undefined): void {
    // Lua 43: self.onread = fn
    this.onread = fn;
  }

  /** Lua 46-60. */
  Read(book: ReadableBook<Inst, World>): BookResult | undefined {
    // Lua 47: book.components.book
    if (book.components.book) {
      // Not ported (Lua 48-50): aspiring_bookworm.
      //   if self.aspiring_bookworm then return book.components.book:OnPeruse(self.inst)
      // Lua 51: local success, reason = book.components.book:OnRead(self.inst)
      const result = book.components.book.OnRead(this.inst, this.world);
      const [success] = result;
      // Lua 53: success and self.onread
      if (success && this.onread) {
        // Lua 54: self.onread(self.inst, book)
        this.onread(this.inst, book);
      }
      // Lua 57: return success, reason
      return result;
    }
    return undefined;
  }
}
