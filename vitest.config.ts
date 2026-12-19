import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@agentmesh/ai": fileURLToPath(new URL("./packages/ai/src/index.ts", import.meta.url)),
      "@agentmesh/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@agentmesh/contracts": fileURLToPath(new URL("./packages/contracts/src/index.ts", import.meta.url)),
    },
  },
});
