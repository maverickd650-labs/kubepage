import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "server",
          include: ["test/**/*.test.ts"],
          exclude: ["test/web.test.ts"],
        },
      },
      // Apart, because Solid's plugin picks the browser's version of every package.
      {
        plugins: [solid()],
        test: {
          name: "page",
          include: ["test/page.test.tsx", "test/web.test.ts"],
        },
      },
    ],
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
