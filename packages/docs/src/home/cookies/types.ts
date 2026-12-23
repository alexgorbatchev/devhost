export type CookieApp = "shop" | "admin";

export type CookieAddress = "ports" | "hostnames";

// The session cookie each host holds, by the app that set it. A cookie belongs to a host and ignores the port.
export type CookieJars = Readonly<Record<string, CookieApp>>;
