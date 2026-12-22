import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "release/**", "**/templates.gen.ts", ".claude/**", "**/test-results/**", "**/playwright-report/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["scripts/**", "tests/**", "tools/**"], languageOptions: { globals: { console: "readonly", URL: "readonly", process: "readonly", Buffer: "readonly", performance: "readonly" } } },
);
