import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/coverage/**", "**/.agentmesh/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
