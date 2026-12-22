import { isAbsolute, parse, relative, sep } from "node:path";

/** Preserve explicit path trust from the launcher while isolating Git operations. */
export function gitInspectionEnvironment(cwd: string, source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const environment = Object.fromEntries(Object.entries(source).filter(([key]) => !/^GIT_/i.test(key)));
  environment["GIT_NO_LAZY_FETCH"] = "1";
  environment["GIT_NO_REPLACE_OBJECTS"] = "1";
  environment["LC_ALL"] = "C";

  const count = source["GIT_CONFIG_COUNT"] ?? "";
  // The legacy parameters can override indexed config. Leave an ambiguous
  // bundle isolated instead of treating its indexed trust entries as grants.
  if (!/^\d{1,3}$/.test(count) || source["GIT_CONFIG_PARAMETERS"] !== undefined) return environment;

  const safeDirectories: string[] = [];
  for (let i = 0; i < Number(count); i++) {
    const key = source[`GIT_CONFIG_KEY_${i}`];
    const path = source[`GIT_CONFIG_VALUE_${i}`];
    if (!key || path === undefined) return environment;
    if (key.toLowerCase() !== "safe.directory") continue;
    if (path === "") {
      // Git treats an empty value as a reset, including for system/global trust.
      safeDirectories.splice(0, safeDirectories.length, "");
      continue;
    }
    if (!isAbsolute(path) || path.includes("*") || (sep === "\\" && parse(path).root.length === 1)) continue;
    const fromTrusted = relative(path, cwd);
    if (!isAbsolute(fromTrusted) && fromTrusted !== ".." && !fromTrusted.startsWith(`..${sep}`)) {
      // This includes a caller starting in a subdirectory. Git still compares
      // the discovered repository root with the original explicit path.
      safeDirectories.push(path);
    }
  }

  if (safeDirectories.length > 0) {
    environment["GIT_CONFIG_COUNT"] = String(safeDirectories.length);
    for (const [i, path] of safeDirectories.entries()) {
      environment[`GIT_CONFIG_KEY_${i}`] = "safe.directory";
      environment[`GIT_CONFIG_VALUE_${i}`] = path;
    }
  }
  return environment;
}
