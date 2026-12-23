import { expect, it } from "bun:test";

import { isSignedIn, signIn } from "../cookieJars";

it("signs the first app out when both share localhost", () => {
  const jars = signIn(signIn({}, "ports", "shop"), "ports", "admin");

  expect(isSignedIn(jars, "ports", "shop")).toBe(false);
  expect(isSignedIn(jars, "ports", "admin")).toBe(true);
});

it("keeps both apps signed in when each has a hostname", () => {
  const jars = signIn(signIn({}, "hostnames", "shop"), "hostnames", "admin");

  expect(isSignedIn(jars, "hostnames", "shop")).toBe(true);
  expect(isSignedIn(jars, "hostnames", "admin")).toBe(true);
});
