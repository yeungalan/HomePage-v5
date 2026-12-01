import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // React Compiler rules added by eslint-plugin-react-hooks v7. The site doesn't
    // use the compiler, and the flagged code (three.js uniform updates, latest-callback
    // refs, hydration-safe effects) is intentional, so report these without failing.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
    },
  },
  globalIgnores([
    "node_modules/**",
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Third-party worker files copied by scripts/copy-vendor.mjs.
    "public/vendor/**",
    // Sony's NFC Port Library (minified), used by the IC card reader.
    "src/components/tools/ic/vendor/**",
  ]),
]);

export default eslintConfig;
