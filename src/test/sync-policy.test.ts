import { describe, expect, it } from "vitest";
import { FULL_PULL_INTERVAL_MS, shouldFullCollectionPull } from "../app/services/syncPolicy";

const now = 1_800_000_000_000;
const policy = (overrides: Partial<Parameters<typeof shouldFullCollectionPull>[0]> = {}) =>
  shouldFullCollectionPull({
    forceFull: false,
    localCount: 100,
    isReconciled: true,
    lastFullPullAt: now - 60_000,
    now,
    ...overrides,
  });

describe("incremental cloud pull policy", () => {
  it("uses deltas between periodic full reconciliations", () => {
    expect(policy()).toBe(false);
  });

  it("forces an initial full pull for empty or unreconciled collections", () => {
    expect(policy({ localCount: 0 })).toBe(true);
    expect(policy({ isReconciled: false })).toBe(true);
  });

  it("retains manual full pulls and periodic deletion reconciliation", () => {
    expect(policy({ forceFull: true })).toBe(true);
    expect(policy({ lastFullPullAt: now - FULL_PULL_INTERVAL_MS })).toBe(true);
  });
});
