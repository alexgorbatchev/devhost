import type { ServiceHealth } from "./types";

/** Why the restart command chose its services: they changed, one serves this page, or it is the primary service. */
type RestartTargetReason = "changed" | "page" | "primary";

export interface IRestartTarget {
  reason: RestartTargetReason;
  serviceNames: string[];
}

/**
 * Keep the restart command and its keyboard shortcut on the same target: every changed service, or else the managed
 * service serving this page, or else the primary service. Returns null while a restart runs or when nothing qualifies.
 */
export function selectRestartTarget(
  services: ServiceHealth[],
  pageServiceName: string | null,
  primaryService: string | undefined,
): IRestartTarget | null {
  if (services.some((service) => service.restarting)) return null;
  const changed = services.filter((service) => service.dirty).map((service) => service.name);
  if (changed.length > 0) return { reason: "changed", serviceNames: changed };
  const pageService = services.find((service) => service.managed && service.name === pageServiceName);
  if (pageService !== undefined) return { reason: "page", serviceNames: [pageService.name] };
  return primaryService ? { reason: "primary", serviceNames: [primaryService] } : null;
}

/** The one service the restart button names when no service changed, or null when it restarts the changed ones. */
export function readRestartTargetServiceName(target: IRestartTarget | null): string | null {
  return target === null || target.reason === "changed" ? null : target.serviceNames[0];
}
