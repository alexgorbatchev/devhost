import type { CookieAddress, CookieApp, CookieJars } from "./types";

const hosts: Record<CookieAddress, Record<CookieApp, string>> = {
  ports: { shop: "localhost", admin: "localhost" },
  hostnames: { shop: "shop.localhost", admin: "admin-shop.localhost" },
};

// Both apps call their cookie `session`, so a second sign-in on the same host replaces the first.
export function signIn(jars: CookieJars, address: CookieAddress, app: CookieApp): CookieJars {
  return { ...jars, [hosts[address][app]]: app };
}

export function isSignedIn(jars: CookieJars, address: CookieAddress, app: CookieApp): boolean {
  return jars[hosts[address][app]] === app;
}
