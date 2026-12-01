import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Temporarily a warning, not an error. The remaining cases are data
      // fetching on mount (useSignedUrl, MediaPanel, LinkPreview, GifPicker,
      // useConversations, ...) and external-state sync (useE2E, socket, theme).
      // Fixing them properly means a data-fetching layer (M3) and the useE2E
      // rewrite (M2), both with component tests. Restore "error" after that.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
