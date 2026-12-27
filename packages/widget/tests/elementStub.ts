import { vi } from 'vitest';

// These tests drive the real Widget tree and DOM events without image decoding or layout.
export class ElementStub extends EventTarget {
  children: ElementStub[] = [];
  parentElement?: ElementStub;
  style = { setProperty: vi.fn() };
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  className = '';
  classList = {
    remove: (value: string) => {
      this.className = this.className
        .split(' ')
        .filter(name => name !== value)
        .join(' ');
    },
    add: (value: string) => {
      this.className += ' ' + value;
    },
  };
  value = '';
  scrollTop = 0;
  hidden = false;
  disabled = false;
  type = '';
  title = '';
  textContent = '';
  isConnected = false;
  tag: string;
  constructor(tag: string) {
    super();
    this.tag = tag;
  }
  setAttribute(key: string, value: string) {
    this.attrs.set(key, value);
  }
  removeAttribute(key: string) {
    this.attrs.delete(key);
  }
  append(...nodes: ElementStub[]) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  prepend(...nodes: ElementStub[]) {
    this.children = this.children.filter(node => !nodes.includes(node));
    this.children.unshift(...nodes);
    for (const node of nodes) {
      node.parentElement = this;
    }
  }
  replaceWith(node: ElementStub) {
    const parent = this.parentElement!;
    parent.children[parent.children.indexOf(this)] = node;
    node.parentElement = parent;
  }
  replaceChildren(...nodes: ElementStub[]) {
    this.children = [];
    this.append(...nodes);
  }
  static active?: ElementStub;
  matches(selector: string) {
    return selector === ':focus-within' && (ElementStub.active === this || ElementStub.active?.parentElement === this);
  }
  focus() {
    ElementStub.active = this;
  }
  blur() {
    if (ElementStub.active === this) {
      ElementStub.active = undefined;
    }
  }
  contains(node: ElementStub | undefined): boolean {
    for (let at = node; at; at = at.parentElement) {
      if (at === this) {
        return true;
      }
    }
    return false;
  }
  checkVisibility() {
    return !this.hidden;
  }
  getAttribute(key: string) {
    return this.attrs.get(key) ?? null;
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(el => el !== this);
    }
  }
  querySelector(selector: string): ElementStub | undefined {
    for (const child of this.children) {
      if (child.tag === selector || child.className.split(' ').includes(selector.slice(1))) {
        return child;
      }
      const nested = child.querySelector(selector);
      if (nested) {
        return nested;
      }
    }
    return undefined;
  }
}
