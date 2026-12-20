import { expect, test } from "vitest";
import { contextSize, median, toCsv, withinPairDifference } from "./lib.mjs";

test("median covers odd, even and empty samples", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
  expect(() => median([])).toThrow();
});

test("context size counts unicode characters and utf-8 bytes", () => {
  expect(contextSize("ab")).toEqual({ chars: 2, utf8Bytes: 2 });
  expect(contextSize("é🎉")).toEqual({ chars: 2, utf8Bytes: 6 });
});

test("csv escapes commas, quotes and newlines", () => {
  expect(toCsv([{ a: 'x,"y"', b: "z" }], ["a", "b"])).toBe('a,b\n"x,""y""",z\n');
});

test("within-pair difference names the favored arm", () => {
  expect(withinPairDifference(100, 60)).toEqual({ differenceMs: 40, favors: "agentmesh" });
  expect(withinPairDifference(50, 70)).toEqual({ differenceMs: -20, favors: "baseline" });
  expect(withinPairDifference(null, 70).favors).toBe("unmeasured");
});
