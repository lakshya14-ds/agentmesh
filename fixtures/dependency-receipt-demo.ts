
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const fixtureTask = "AM27-workspaces";
export const apiManifest = "packages/api tools/package.json";
export const webManifest = "packages/web client/package.json";

export function createDependencyFixture() {
  const directory = mkdtempSync(join(tmpdir(), "agentmesh dependency receipts "));
  const root = join(directory, "Receiving checkout");
  mkdirSync(root);
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const noGlobalConfig = process.platform === "win32" ? join(root, ".git", "no-global-config") : devNull;
  function git(...args: string[]) {
    return execFileSync("git", [
      "--no-optional-locks", "-c", "core.autocrlf=false", "-c", "user.name=AM27 Fixture",
      "-c", "user.email=fixture@agentmesh.invalid", ...args,
    ], {
      cwd: root, windowsHide: true,
      env: { ...gitEnv, GIT_CONFIG_GLOBAL: noGlobalConfig, GIT_CONFIG_NOSYSTEM: "1" },
      stdio: ["ignore", "pipe", "pipe"], encoding: "utf8",
    });
  }
  function write(path: string, data: unknown) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, JSON.stringify(data, null, 2) + "\n");
  }
  function commit(message: string) {
    git("add", "--all");
    git("commit", "--no-verify", "--no-gpg-sign", "-m", message);
    return git("rev-parse", "HEAD").trim();
  }

  git("init", "--template=", "--object-format=sha1", "--initial-branch=main");
  writeFileSync(join(root, ".gitignore"), ".agentmesh/\nexports/\n");
  write("package.json", { name: "dependency-receipt-fixture", private: true, workspaces: ["packages/*"] });
  write(apiManifest, { name: "fixture-api", devDependencies: { vitest: "^3.1.0", tsx: "~4.1.0" } });
  write(webManifest, { name: "fixture-web", dependencies: { "left-pad": "1.3.0" } });
  writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  const base = commit("Establish workspace dependencies");
  write(webManifest, { name: "fixture-web", devDependencies: { "left-pad": "~1.3.1" } });
  write(apiManifest, { name: "fixture-api", dependencies: { kleur: "^4.1.5" }, devDependencies: { vitest: "^4.1.0" } });
  const head = commit("Add, remove, update and move direct dependencies");
  return { directory, root, base, head, git, write, commit };
}
