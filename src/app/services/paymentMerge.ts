import { parseDateSafe } from "../firebase";

/**
 * Pure helper to merge cloud and local payment histories without losing records or duplicating.
 * Robustly matches records by explicit ID or fuzzy matches by amount + timestamp within 4000ms window.
 */
export function mergePaymentHistories(cloudPayments: any[] = [], localPayments: any[] = []): any[] {
  const paymentMap = new Map<string, any>();
  const paymentsList: any[] = [];

  const addPayment = (p: any) => {
    if (!p) return;
    const ts = parseDateSafe(p.timestamp);
    const amt = Number(p.amountPaid) || 0;
    if (amt <= 0) return;

    // 1. If explicit ID exists, deduplicate by ID
    if (p.id) {
      const idKey = String(p.id);
      if (paymentMap.has(idKey)) {
        return;
      }
      paymentMap.set(idKey, true);
      paymentsList.push({
        ...p,
        id: idKey,
        timestamp: ts,
        amountPaid: amt,
        remaining: p.remaining !== undefined ? Number(p.remaining) : undefined,
      });
      return;
    }

    // 2. Fuzzy match by amount & timestamp within 10000ms window to absorb serialization/clock differences
    const pTime = ts.getTime();
    const isDuplicate = paymentsList.some((existing) => {
      if (Math.abs(Number(existing.amountPaid) - amt) > 0.01) return false;
      const exTime = parseDateSafe(existing.timestamp).getTime();
      return Math.abs(exTime - pTime) <= 10000;
    });

    if (!isDuplicate) {
      const generatedId = `pay_${pTime}_${amt.toFixed(2)}`;
      paymentMap.set(generatedId, true);
      paymentsList.push({
        ...p,
        id: generatedId,
        timestamp: ts,
        amountPaid: amt,
        remaining: p.remaining !== undefined ? Number(p.remaining) : undefined,
      });
    }
  };

  cloudPayments.forEach(addPayment);
  localPayments.forEach(addPayment);

  return paymentsList.sort(
    (a, b) => parseDateSafe(a.timestamp).getTime() - parseDateSafe(b.timestamp).getTime(),
  );
}
