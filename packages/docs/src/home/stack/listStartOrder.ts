import { SERVICES } from "./constants";
import type { ServiceName } from "./types";

// The given services with each one after the services it depends on, as `devhost start` launches them.
export function listStartOrder(names: readonly ServiceName[]): ServiceName[] {
  const ordered: ServiceName[] = [];
  const visit = (name: ServiceName): void => {
    SERVICES.find((service) => service.name === name)?.dependsOn.forEach(visit);
    if (names.includes(name) && !ordered.includes(name)) ordered.push(name);
  };
  SERVICES.forEach((service) => visit(service.name));
  return ordered;
}
