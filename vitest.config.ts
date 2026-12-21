import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Real Git fixture tests on Windows spawn several processes per case.
    testTimeout: process.platform === "win32" ? 20_000 : 5_000,
    // Disposable repos (fixtures, benchmark runs) live git-ignored under
    // .agentmesh/; never treat their sources as suites.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.agentmesh/**",
      "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build}.config.*",
    ],
  },
  resolve: {
    alias: {
      "@agentmesh/ai": fileURLToPath(new URL("./packages/ai/src/index.ts", import.meta.url)),
      "@agentmesh/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@agentmesh/contracts": fileURLToPath(new URL("./packages/contracts/src/index.ts", import.meta.url)),
    },
  },
});
