import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".pleach/", "node_modules/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  // Size and complexity limits, as PMD's defaults on the Java side (agents tend to grow functions).
  {
    rules: {
      complexity: ["error", 10],
      "max-depth": ["error", 4],
      "max-lines": [
        "error",
        { max: 400, skipBlankLines: true, skipComments: true },
      ],
      "max-lines-per-function": [
        "error",
        { max: 60, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  // A test file is one long describe/test callback by design.
  {
    files: ["**/*.test.ts", "**/*.test.tsx"],
    rules: { "max-lines-per-function": "off" },
  },
);
