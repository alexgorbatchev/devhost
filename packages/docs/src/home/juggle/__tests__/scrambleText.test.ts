import { expect, it } from "bun:test";

import { scrambleText } from "../scrambleText";

it("replaces the text from left to right and grows to the new length", () => {
  const read = (progress: number): string => scrambleText("localhost:3000", "https://shop.localhost", progress);

  expect(read(0)).toBe("localhost:3000");
  expect(read(0.5)).toBe("https://sho000····");
  expect(read(1)).toBe("https://shop.localhost");
});
