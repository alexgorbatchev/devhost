import { expect, test } from "bun:test";
import { readTomlKey, skipTomlBlanks } from "../readTomlKey";

test("reads quoted dotted keys without splitting literal periods", () => {
  expect(readTomlKey("root . \"a.b\" . 'literal\\key' = 1", 0)).toEqual({
    from: 0,
    segments: ["root", "a.b", "literal\\key"],
    to: 28,
  });
  expect(skipTomlBlanks(" \tkey", 0)).toBe(2);
});

test("decodes TOML basic escapes and Unicode scalar values", () => {
  expect(readTomlKey('"\\b\\f\\n\\r\\t\\\"\\\\\\u0041\\U0001F600"', 0)?.segments).toEqual(['\b\f\n\r\t"\\A😀']);
});

test.each([
  "",
  "root.",
  '"unfinished',
  '"line\nbreak"',
  '"\\q"',
  '"\\uZZZZ"',
  '"\\u12zz"',
  '"\\u123"',
  '"\\uD800"',
  '"\\U00110000"',
])("rejects malformed TOML keys: %s", (text) => {
  expect(readTomlKey(text, 0)).toBeNull();
});
