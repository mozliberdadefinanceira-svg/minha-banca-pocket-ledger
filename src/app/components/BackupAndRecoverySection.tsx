import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Cloud, RefreshCw, ShieldCheck } from "lucide-react";
import { useLiveQuery, db as dexieDb, getPendingDeletions } from "../db/db";
import { auth } from "../firebase";
import { executeSyncCycle, getTargetSyncUid } from "../services/syncEngine";
import { verifyAgainstCloud } from "../services/syncVerify";
import {
  SYNC_STATUS_EVENT,
  describePending,
  formatSyncMoment,
  readLastSyncAt,
  summarizePending,
} from "../services/syncStatus";
import { getRelativeTime } from "../lib/deviceUtils";
import { User } from "../types";

interface BackupAndRecoverySectionProps {
  user: User;
  onUserUpdate?: (updatedUser: User) => void;
}

type Feedback = { tone: "ok" | "warn" | "error"; message: string };

const EMPTY = { sales: 0, products: 0, debts: 0, other: 0, total: 0 };

async function loadPending(accountUids: string[]) {
  const [outbox, sales, products, debts, history, documents] = await Promise.all([
    dexieDb.outbox.toArray(),
    dexieDb.sales.toArray(),
    dexieDb.products.toArray(),
    dexieDb.debts.toArray(),
    dexieDb.history.toArray(),
    dexieDb.documents.toArray(),
  ]);
  return summarizePending({
    outbox,
    records: { sales, products, debts, history, documents },
    deletions: getPendingDeletions(),
    accountUids: new Set(accountUids),
  });
}

export const BackupAndRecoverySection: React.FC<BackupAndRecoverySectionProps> = ({ user }) => {
  const [busy, setBusy] = useState<"sync" | "verify" | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => readLastSyncAt());
  const [refresh, setRefresh] = useState(0);
  const [canonicalUid, setCanonicalUid] = useState("");

  // Keeps "há 5 minutos" moving and picks up syncs that ran in the background.
  useEffect(() => {
    const update = () => {
      setLastSyncAt(readLastSyncAt());
      setRefresh((value) => value + 1);
    };
    const timer = setInterval(update, 30000);
    window.addEventListener(SYNC_STATUS_EVENT, update);
    window.addEventListener("dexie-sync-completed", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener(SYNC_STATUS_EVENT, update);
      window.removeEventListener("dexie-sync-completed", update);
    };
  }, []);

  useEffect(() => {
    let active = true;
    getTargetSyncUid()
      .then((uid) => {
        if (active && uid) setCanonicalUid(uid);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.firebaseUid]);

  const accountUids = useMemo(
    () => [user.firebaseUid, auth.currentUser?.uid, canonicalUid].filter((uid): uid is string => Boolean(uid)).sort(),
    [user.firebaseUid, canonicalUid],
  );

  const pending = useLiveQuery(
    async () => {
      try {
        return await loadPending(accountUids);
      } catch {
        return EMPTY;
      }
    },
    [accountUids.join("|"), refresh],
    EMPTY,
  );

  const handleSyncNow = async () => {
    if (busy) return;
    setFeedback(null);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setFeedback({ tone: "warn", message: "Sem internet. Os seus dados ficam guardados e são enviados quando a ligação voltar." });
      return;
    }
    setBusy("sync");
    try {
      const pendingBefore = pending.total;
      const startedAt = Date.now();
      const result = await executeSyncCycle(true);
      // Items already being sent when the button was pressed finish a moment after
      // the cycle; wait for them so the answer matches what the card then shows.
      let left = result.remainingCount === -1 ? -1 : (await loadPending(accountUids).catch(() => EMPTY)).total;
      for (let tries = 0; left > 0 && result.failedCount === 0 && tries < 10; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        left = (await loadPending(accountUids).catch(() => EMPTY)).total;
      }
      const reached = readLastSyncAt();
      setLastSyncAt(reached);
      setRefresh((value) => value + 1);
      // Only a cycle the cloud really answered may be reported as synchronized.
      const reachedCloud = (reached ?? 0) >= startedAt;
      if (reachedCloud && (result.success || (left === 0 && result.failedCount === 0))) {
        const sent = Math.max(result.pushedCount, pendingBefore - Math.max(left, 0), 0);
        setFeedback({
          tone: "ok",
          message: sent + result.pulledCount > 0 ? `Sincronizado: ${sent} enviados, ${result.pulledCount} recebidos.` : "Sincronizado. Não havia nada novo.",
        });
      } else if (left > 0 || result.failedCount > 0) {
        setFeedback({ tone: "warn", message: "Nem tudo foi enviado. O app volta a tentar sozinho; pode tentar de novo daqui a pouco." });
      } else {
        setFeedback({ tone: "error", message: "Não foi possível sincronizar agora. Verifique a internet e tente de novo." });
      }
    } catch {
      setFeedback({ tone: "error", message: "Não foi possível sincronizar agora. Verifique a internet e tente de novo." });
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async () => {
    if (busy) return;
    setFeedback(null);
    setBusy("verify");
    try {
      const result = await verifyAgainstCloud();
      setLastSyncAt(readLastSyncAt());
      setRefresh((value) => value + 1);
      setFeedback({ tone: result.status === "ok" ? "ok" : result.status === "error" ? "error" : "warn", message: result.message });
    } finally {
      setBusy(null);
    }
  };

  const upToDate = pending.total === 0;
  const feedbackStyle = { ok: "bg-emerald-50 text-emerald-800", warn: "bg-amber-50 text-amber-800", error: "bg-red-50 text-red-800" } as const;

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs" id="sync-card">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${upToDate ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}>
            <Cloud className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-neutral-900">Sincronização</h3>
            <p className="truncate text-[11px] text-neutral-500" data-testid="sync-last">
              {lastSyncAt ? `Última: ${formatSyncMoment(lastSyncAt)} · ${getRelativeTime(lastSyncAt)}` : formatSyncMoment(null)}
            </p>
          </div>
        </div>
        <span
          data-testid="sync-pill"
          className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black ${upToDate ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
        >
          {upToDate ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
          {upToDate ? "Tudo enviado" : `${pending.total} por enviar`}
        </span>
      </div>

      {!upToDate && (
        <p className="mt-3 text-xs font-medium text-amber-800" data-testid="sync-pending">
          Por enviar: {describePending(pending)}.
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleSyncNow}
          disabled={busy !== null}
          className="flex items-center justify-center gap-2 rounded-xl bg-[#F97316] px-3 py-2.5 text-xs font-black text-white transition-colors hover:bg-[#EA580C] disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${busy === "sync" ? "animate-spin" : ""}`} />
          {busy === "sync" ? "A sincronizar..." : "Sincronizar agora"}
        </button>
        <button
          type="button"
          onClick={handleVerify}
          disabled={busy !== null}
          className="flex items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-xs font-black text-neutral-800 transition-colors hover:bg-neutral-50 disabled:opacity-60 cursor-pointer"
        >
          <ShieldCheck className={`h-4 w-4 ${busy === "verify" ? "animate-pulse" : ""}`} />
          {busy === "verify" ? "A verificar..." : "Verificar"}
        </button>
      </div>

      {feedback && (
        <p role="status" className={`mt-3 rounded-xl px-3 py-2 text-xs font-medium ${feedbackStyle[feedback.tone]}`}>
          {feedback.message}
        </p>
      )}
    </div>
  );
};
