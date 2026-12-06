import { configDefaults, defineConfig } from "vitest/config";

/**
 * The Human Model checks (ADR 0009): deterministic but CPU-heavy, minutes on a laptop. They run in
 * CI (`npm test`), not in the pre-commit hook (`npm run test:fast`).
 */
const HUMAN_MODEL_CHECKS = [
  "packages/shared/src/fairness*.test.ts",
  "packages/shared/src/piece-gate.test.ts",
  "packages/shared/src/piece-checks.test.ts",
  "packages/shared/src/teeth.test.ts",
  "packages/shared/src/sweep.test.ts",
];

export default defineConfig({
  test: {
    // A slow Human Model check means a busy machine, never a different result. One limit here
    // instead of one per describe block.
    testTimeout: 60_000,
    projects: [
      { extends: true, test: { name: "fast", exclude: [...configDefaults.exclude, ...HUMAN_MODEL_CHECKS] } },
      { extends: true, test: { name: "human-model", include: HUMAN_MODEL_CHECKS } },
    ],
  },
});
