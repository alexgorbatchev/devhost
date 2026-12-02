import { expect, test } from "bun:test";
import { createActivityAgentsURL } from "../createActivityAgentsURL";

test("lists the agents of the checkout the page was opened for, on the page's own origin", () => {
  expect(createActivityAgentsURL({ search: "?chatTarget=project&pageURL=x" })).toBe(
    "/__devhost__/agents?chatTarget=project&pageURL=x",
  );
});
