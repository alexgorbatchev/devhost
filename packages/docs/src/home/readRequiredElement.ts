type ElementConstructor<TElement extends Element> = abstract new () => TElement;

// Finds an element the page's own markup supplies, so a missing one is a mistake in this package.
export function readRequiredElement<TElement extends Element>(
  root: ParentNode,
  selector: string,
  type: ElementConstructor<TElement>,
): TElement {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`The home page has no ${type.name} matching ${selector}`);
  return element;
}
