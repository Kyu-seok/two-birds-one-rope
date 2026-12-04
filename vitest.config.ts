import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The Human Model checks (ADR 0009) are deterministic but CPU-heavy: a slow run means a busy
    // machine, never a different result. One limit here instead of one per describe block.
    testTimeout: 60_000,
  },
});
