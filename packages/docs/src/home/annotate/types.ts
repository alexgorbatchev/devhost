export interface IElementDescription {
  element: string;
  elementPath: string;
  boundingBox: IElementBounds;
  computedStyles: Record<string, string>;
  nearbyText: string;
}

export interface IElementBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IDemoRequest {
  // What the visitor sends, such as `Make #1 match #2`.
  text: string;
  // How the scripted agent reports the edit.
  reply: string;
  // The style changes for the first marked element, by CSS property.
  createChange: (elements: readonly HTMLElement[]) => Record<string, string>;
}
