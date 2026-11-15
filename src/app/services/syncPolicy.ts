export const FULL_PULL_INTERVAL_MS = 5 * 60 * 1000;

interface FullPullPolicy {
  forceFull: boolean;
  localCount: number;
  isReconciled: boolean;
  lastFullPullAt: number;
  now: number;
}

/**
 * Full pulls reconcile deletions, but are expensive on large accounts.
 * Routine cycles use updatedAt deltas; a periodic full pull remains as a safety net.
 */
export function shouldFullCollectionPull({
  forceFull,
  localCount,
  isReconciled,
  lastFullPullAt,
  now,
}: FullPullPolicy): boolean {
  if (forceFull || localCount === 0 || !isReconciled) return true;
  if (!Number.isFinite(lastFullPullAt) || lastFullPullAt <= 0) return true;
  return now - lastFullPullAt >= FULL_PULL_INTERVAL_MS;
}
