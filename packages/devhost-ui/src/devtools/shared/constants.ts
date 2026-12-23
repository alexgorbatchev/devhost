import type { DevtoolsPosition } from "./devtoolsConfig";

export const CONTROL_PATH_PREFIX: string = "/__devhost__";
export const HEALTH_WEBSOCKET_PATH: string = `${CONTROL_PATH_PREFIX}/ws/health`;
export const LOGS_WEBSOCKET_PATH: string = `${CONTROL_PATH_PREFIX}/ws/logs`;
export const RESOURCES_WEBSOCKET_PATH: string = `${CONTROL_PATH_PREFIX}/ws/resources`;
export const RESTART_SERVICE_PATH: string = `${CONTROL_PATH_PREFIX}/restart-service`;
export const RESTART_STACK_PATH: string = `${CONTROL_PATH_PREFIX}/restart-stack`;
export const START_SERVICE_PATH: string = `${CONTROL_PATH_PREFIX}/start-service`;
export const REACT_HIGHLIGHT_WEBSOCKET_PATH: string = `${CONTROL_PATH_PREFIX}/ws/react-highlight`;
export const DEVHOST_SERVICE_NAME: string = "devhost";
export const DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME: string = "__DEVHOST_INJECTED_CONFIG__";
export const DEVTOOLS_HOST_ID: string = "devhost-devtools-host";
export const DEVTOOLS_ROOT_ID: string = "devhost-devtools-root";
// Marks the body of devhost's own pages, such as the recovery and Markdown pages.
export const STATUS_PAGE_ATTRIBUTE_NAME: string = "data-devhost-recovery";
// How far the toolbar reaches from its viewport edge. `statusPages.css` reads these on devhost's own pages.
export const TOOLBAR_INSET_PROPERTY_NAMES: Readonly<Record<DevtoolsPosition, string>> = {
  "bottom-right": "--devhost-toolbar-inset-bottom",
  "top-right": "--devhost-toolbar-inset-top",
};
export const DEVTOOLS_ROOT_ATTRIBUTE_NAME: string = "data-devhost-devtools";
// Matches elements the browser renders in its top layer: open popovers and modal dialogs.
export const TOP_LAYER_ELEMENT_SELECTOR: string = ":popover-open, :modal";
// AnnotationTopLayer roots. The attribute's value is the layer's placement relative to DevtoolsTopLayer.
export const ANNOTATION_LAYER_SELECTOR: string = "[data-devhost-annotation-layer]";
export const BELOW_DEVTOOLS_ANNOTATION_LAYER_SELECTOR: string = '[data-devhost-annotation-layer="below-devtools"]';
export const DEVTOOLS_FONT_FAMILY: string = "devhost JetBrains Mono";
export const maximumRetainedLogEntries: number = 512;
export const DEFAULT_RESTART_SERVICES_SHORTCUT: string = "alt+ctrl+r";
