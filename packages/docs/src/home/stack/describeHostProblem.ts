import { SERVICES } from "./constants";
import type { ServiceHosts } from "./types";

const hostLabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// The first problem devhost would report for these hosts, in its own words, or undefined when it accepts them.
export function describeHostProblem(hosts: ServiceHosts): string | undefined {
  const claimed = new Set<string>();
  for (const { name } of SERVICES) {
    const host = hosts[name];
    if (!hostLabelPattern.test(host)) return `services.${name}.host must be a valid hostname, received: ${host}`;
    if (claimed.has(host)) return `services.${name}.path overlaps another routed service on host ${host}: /`;
    claimed.add(host);
  }
  return undefined;
}
