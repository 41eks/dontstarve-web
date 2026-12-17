/** The DOM owns the Widget tree. Positions are DST UI units, with the origin at the parent's centre. */
export class Widget<E extends HTMLElement = HTMLDivElement> {
  readonly name: string;
  readonly element: E;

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

  SetPosition(x: number, y: number): void {
    this.element.style.position = 'absolute';
    this.element.style.left = `calc(50% + ${x}px)`;
    this.element.style.top = `calc(50% - ${y}px)`;
    this.element.style.translate = '-50% -50%';
  }

  SetScale(scale: number): void {
    this.element.style.scale = String(scale);
  }

  MoveToBack(): void {
    this.element.parentElement?.prepend(this.element);
  }

  MoveToFront(): void {
    this.element.parentElement?.append(this.element);
  }

  Show(): void {
    this.element.hidden = false;
  }

  Hide(): void {
    this.element.hidden = true;
  }
}
