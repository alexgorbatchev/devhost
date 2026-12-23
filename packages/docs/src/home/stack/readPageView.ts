import { SERVICES } from "./constants";
import type { IStackPageView, IStackState, ServiceName } from "./types";

// What a browser shows at a service's hostname: its app, or the page devhost serves while the app cannot answer.
export function readPageView(state: IStackState, open: ServiceName): IStackPageView {
  const { phase } = state.services[open];
  if (phase !== "ready") return { kind: phase, service: open };
  const dependencies = SERVICES.find((service) => service.name === open)?.dependsOn ?? [];
  const exited = dependencies.find((name) => state.services[name].phase === "exited");
  return exited === undefined ? { kind: "app", service: open } : { kind: "exited", service: exited };
}
