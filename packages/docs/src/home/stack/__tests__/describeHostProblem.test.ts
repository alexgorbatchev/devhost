import { expect, it } from "bun:test";

import { INITIAL_HOSTS } from "../constants";
import { describeHostProblem } from "../describeHostProblem";

it.each([
  ["shop", undefined],
  ["", "services.web.host must be a valid hostname, received: "],
  ["Shop", "services.web.host must be a valid hostname, received: Shop"],
  ["shop-", "services.web.host must be a valid hostname, received: shop-"],
  ["api-shop", "services.api.path overlaps another routed service on host api-shop: /"],
])("checks the web host %p", (web, problem) => {
  expect(describeHostProblem({ ...INITIAL_HOSTS, web })).toBe(problem);
});
