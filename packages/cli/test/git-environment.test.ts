import { resolve, sep } from "node:path";
import { expect, test } from "vitest";
import { gitInspectionEnvironment } from "../src/git-environment.js";

const checkout = resolve("fixture root", "receiving repo");

test("carries the launcher's exact directory trust into Git and filters unrelated overrides", () => {
  const env = gitInspectionEnvironment(resolve(checkout, "docs"), {
    PATH: "keep this",
    LC_ALL: "fr_FR.UTF-8",
    GIT_DIR: resolve("unrelated checkout", ".git"),
    GIT_WORK_TREE: resolve("unrelated checkout"),
    GIT_CONFIG_GLOBAL: resolve("other config"),
    GIT_CONFIG_COUNT: "3",
    GIT_CONFIG_KEY_0: "safe.directory",
    GIT_CONFIG_VALUE_0: resolve("unrelated checkout"),
    GIT_CONFIG_KEY_1: "core.fsmonitor",
    GIT_CONFIG_VALUE_1: "true",
    GIT_CONFIG_KEY_2: "safe.directory",
    GIT_CONFIG_VALUE_2: checkout.split(sep).join("/"),
  });
  expect(env).toEqual({
    PATH: "keep this",
    LC_ALL: "C",
    GIT_NO_LAZY_FETCH: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "safe.directory",
    GIT_CONFIG_VALUE_0: checkout.split(sep).join("/"),
  });
});

test("rejects wildcard, relative and sibling-prefix trust entries", () => {
  const env = gitInspectionEnvironment(checkout, {
    GIT_CONFIG_COUNT: "4",
    GIT_CONFIG_KEY_0: "safe.directory",
    GIT_CONFIG_VALUE_0: "*",
    GIT_CONFIG_KEY_1: "safe.directory",
    GIT_CONFIG_VALUE_1: `${resolve("fixture root")}/*`,
    GIT_CONFIG_KEY_2: "safe.directory",
    GIT_CONFIG_VALUE_2: "receiving repo",
    GIT_CONFIG_KEY_3: "safe.directory",
    GIT_CONFIG_VALUE_3: checkout.slice(0, -2),
  });
  expect(env).not.toHaveProperty("GIT_CONFIG_COUNT");
});

test("respects an explicit trust reset and isolates malformed or ambiguous config bundles", () => {
  const grant = { GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: checkout };
  const reset = gitInspectionEnvironment(checkout, {
    ...grant,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_1: "safe.directory",
    GIT_CONFIG_VALUE_1: "",
  });
  expect(reset).toMatchObject({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_VALUE_0: "" });
  expect(gitInspectionEnvironment(checkout, { ...grant, GIT_CONFIG_COUNT: "2" })).not.toHaveProperty("GIT_CONFIG_COUNT");
  expect(gitInspectionEnvironment(checkout, {
    ...grant, GIT_CONFIG_COUNT: "1", GIT_CONFIG_PARAMETERS: "legacy override",
  })).not.toHaveProperty("GIT_CONFIG_COUNT");
});
