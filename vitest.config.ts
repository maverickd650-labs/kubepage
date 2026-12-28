import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    coverage: {
      // Always on in CI, where the cluster tests run too. The limits can't be met without those.
      enabled: Boolean(process.env.CI),
      include: ["src/**/*.{ts,tsx}"],
      // Only declares fields. CI checks that the CRDs match it.
      exclude: ["src/crds/**"],
      reporter: ["text", "lcovonly"],
      thresholds: { statements: 97, branches: 92, functions: 97, lines: 97 },
    },
  },
});
