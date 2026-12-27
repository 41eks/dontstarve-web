/** The DOM owns the Widget tree. Positions are DST UI units, with the origin at the parent's centre. */
export class Widget<E extends HTMLElement = HTMLDivElement> {
  readonly name: string;
  readonly element: E;
  /** widget.lua self.enabled */
  protected enabled = true;
  private position = { x: 0, y: 0 };

  constructor(name: string, element: E) {
    this.name = name;
    this.element = element;
    element.dataset.widget = name;
  }

  /** Lua widget.lua 300-308, including reparenting an existing child. */
  AddChild<T extends Widget<HTMLElement>>(child: T): T {
    this.element.append(child.element);
    return child;
  }

  /** widget.lua GetPosition: where SetPosition last put the widget. */
  GetPosition(): { readonly x: number; readonly y: number } {
    return this.position;
  }

  SetPosition(x: number, y: number): void {
    this.position = { x, y };
    this.element.style.position = 'absolute';
    this.element.style.left = `calc(50% + ${x}px)`;
    this.element.style.top = `calc(50% - ${y}px)`;
    this.element.style.translate = '-50% -50%';
  }

  /** Widget:SetScale(x, y): one value scales both axes. */
  SetScale(x: number, y = x): void {
    this.element.style.scale = x === y ? String(x) : `${x} ${y}`;
  }

  MoveToBack(): void {
    this.element.parentElement?.prepend(this.element);
  }

  MoveToFront(): void {
    this.element.parentElement?.append(this.element);
  }

  Show(): void {
    this.element.hidden = false;
    this.OnShow();
  }

  Hide(): void {
    this.element.hidden = true;
  }

  /** widget.lua OnShow, which Show calls. */
  protected OnShow(): void {}

  /** Widget:IsVisible(): shown, with every parent shown. */
  IsVisible(): boolean {
    return this.element.isConnected && this.element.checkVisibility();
  }

  /** Widget:SetClickable(false): input passes through to what is beneath. */
  SetClickable(clickable: boolean): void {
    this.element.style.pointerEvents = clickable ? '' : 'none';
  }

  /** Widget:SetHoverText(text): the browser's tooltip stands in for the hover text widget. */
  SetHoverText(text: string): void {
    this.element.title = text;
  }

  ClearHoverText(): void {
    this.element.removeAttribute('title');
  }

  Enable(): void {
    this.enabled = true;
    this.element.removeAttribute('aria-disabled');
  }

  Disable(): void {
    this.enabled = false;
    this.element.setAttribute('aria-disabled', 'true');
  }

  IsEnabled(): boolean {
    return this.enabled;
  }

  /** Widget:Kill(): removes the widget with its children. */
  Kill(): void {
    this.element.remove();
  }
}
