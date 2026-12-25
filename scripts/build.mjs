import { spawnSync } from "node:child_process";
import { error } from "node:console";
import path from "node:path";
import { env, execPath as nodeExecPath, exit, platform } from "node:process";

const args = ["-r", "run", "build"];
const npmExecPath = env.npm_execpath;
const isPnpm =
  typeof npmExecPath === "string" &&
  path.basename(npmExecPath).toLowerCase().includes("pnpm");

let result;
if (isPnpm && /\.[cm]?js$/i.test(npmExecPath)) {
  result = spawnSync(nodeExecPath, [npmExecPath, ...args], { stdio: "inherit" });
} else if (isPnpm && !(platform === "win32" && /\.(cmd|bat)$/i.test(npmExecPath))) {
  result = spawnSync(npmExecPath, args, { stdio: "inherit" });
} else if (platform === "win32") {
  result = spawnSync("cmd.exe", ["/d", "/s", "/c", "pnpm -r run build"], {
    stdio: "inherit",
  });
} else {
  result = spawnSync("pnpm", args, { stdio: "inherit" });
}

if (result.error) {
  error(result.error.message);
  exit(1);
}
exit(result.status ?? 1);
