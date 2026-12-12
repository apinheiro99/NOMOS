import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "release/**", ".claude/**", "**/test-results/**", "**/playwright-report/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["scripts/**", "tests/**"], languageOptions: { globals: { console: "readonly", URL: "readonly" } } },
);
