import { expect, test } from "vitest";
import { SCHEMA_VERSION } from "../src/index.js";

test("the initial wire format is version 1", () => {
  expect(SCHEMA_VERSION).toBe(1);
});
