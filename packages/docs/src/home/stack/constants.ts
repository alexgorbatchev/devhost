import type { IServiceDefinition, ServiceHosts, ServiceName } from "./types";

export const STACK_NAME = "shop";

export const PRIMARY_SERVICE: ServiceName = "web";

// In the order the manifest lists them.
export const SERVICES: readonly IServiceDefinition[] = [
  {
    name: "web",
    port: 3000,
    dependsOn: ["api"],
    crashMessage: "ReferenceError: quack is not defined",
  },
  {
    name: "api",
    port: 4000,
    dependsOn: [],
    crashMessage: "TypeError: ducks.map is not a function",
  },
  {
    name: "admin",
    port: 5000,
    dependsOn: [],
    crashMessage: "Error: 1 duck found in the wrong row",
  },
];

export const INITIAL_HOSTS: ServiceHosts = { web: "shop", api: "api-shop", admin: "admin-shop" };
