import { beforeEach, describe, expect, it } from "vitest";
import {
  compareCollection,
  describePending,
  formatSyncMoment,
  isOutboxOperationPending,
  ownsOutboxOperation,
  readLastSyncAt,
  recordSyncSuccess,
  summarizePending,
} from "../app/services/syncStatus";
import { noteRunningBuild, versionFromBuild } from "../app/config/version";
import { decideUpdate } from "../app/lib/appUpdate";

const account = new Set(["owner-uid"]);

beforeEach(() => localStorage.clear());

describe("what counts as pending on the sync card", () => {
  it("never counts demo data, another account's work or ownerless operations", () => {
    expect(ownsOutboxOperation({ bancaId: "demo-mz", userId: "owner-uid" }, account)).toBe(false);
    expect(ownsOutboxOperation({ userId: "demo-uid-1" }, account)).toBe(false);
    expect(ownsOutboxOperation({ userId: "someone-else" }, account)).toBe(false);
    expect(ownsOutboxOperation({ collection: "products", docId: "1" }, account)).toBe(false);
    expect(ownsOutboxOperation({ userId: "owner-uid" }, account)).toBe(true);
    expect(isOutboxOperationPending({ userId: "owner-uid", state: "SYNCED" }, account)).toBe(false);
    expect(isOutboxOperationPending({ userId: "owner-uid", state: "PENDING" }, account)).toBe(true);
  });

  it("shows nothing pending when only already-sent or unmarked records exist", () => {
    const summary = summarizePending({
      outbox: [
        { collection: "sales", docId: "demo-1", bancaId: "demo-mz", state: "PENDING" },
        { collection: "debts", docId: "d-9", userId: "someone-else", state: "PENDING" },
        { collection: "sales", docId: "s-1", userId: "owner-uid", state: "SYNCED" },
      ],
      records: {
        sales: [{ id: 1, syncStatus: "synced" }, { id: 2 }],
        products: [{ id: 3, syncStatus: "pending", bancaId: "demo-mz" }, { id: 4, syncStatus: "pending", isDemo: true }],
      },
      deletions: [],
      accountUids: account,
    });
    expect(summary.total).toBe(0);
    expect(describePending(summary)).toBe("");
  });

  it("counts each unsent item once and names it", () => {
    const summary = summarizePending({
      outbox: [
        { collection: "sales", docId: "5", userId: "owner-uid", state: "PENDING" },
        { collection: "sales", docId: "5", userId: "owner-uid", state: "RETRYABLE_ERROR" },
        { collection: "products", docId: "7", userId: "owner-uid", state: "PENDING" },
      ],
      records: { sales: [{ id: 5, syncStatus: "pending" }, { id: 6, syncStatus: "error" }], debts: [{ id: 8, syncStatus: "quota_exceeded" }] },
      deletions: [{ collection: "history", id: "h-1" }],
      accountUids: account,
    });
    expect(summary).toEqual({ sales: 2, products: 1, debts: 1, other: 1, total: 5 });
    expect(describePending(summary)).toBe("2 vendas, 1 produto, 1 dívida, 1 outro registo");
  });
});

describe("date of the last sync", () => {
  it("is empty until the cloud answers, then holds that moment", () => {
    expect(readLastSyncAt()).toBeNull();
    recordSyncSuccess(1_800_000_000_000);
    expect(readLastSyncAt()).toBe(1_800_000_000_000);
  });

  it("says today, yesterday or the full date", () => {
    const now = new Date(2026, 11, 17, 15, 0).getTime();
    expect(formatSyncMoment(null, now)).toBe("Ainda não sincronizado neste aparelho");
    expect(formatSyncMoment(new Date(2026, 11, 17, 14, 32).getTime(), now)).toBe("hoje às 14:32");
    expect(formatSyncMoment(new Date(2026, 11, 16, 23, 59).getTime(), now)).toBe("ontem às 23:59");
    expect(formatSyncMoment(new Date(2026, 8, 3, 9, 5).getTime(), now)).toBe("03/09/2026 às 09:05");
  });
});

describe("checking this device against the cloud", () => {
  it("ignores what was deleted on this device, on both sides", () => {
    const result = compareCollection({
      local: [{ id: 1 }, { id: 2 }],
      cloudIds: ["1", "2", "3"],
      deletedIds: new Set(["2", "3"]),
    });
    expect(result).toEqual({ onlyLocal: 0, onlyCloud: 0 });
  });

  it("matches records by any of their ids and skips demo data", () => {
    const result = compareCollection({
      local: [{ id: 10, docId: "cloud-a" }, { id: 11, _docId: "cloud-b" }, { id: 12, bancaId: "demo-mz" }, { id: 13 }],
      cloudIds: ["cloud-a", "cloud-b", "cloud-c"],
      deletedIds: new Set(),
    });
    expect(result).toEqual({ onlyLocal: 1, onlyCloud: 1 });
  });
});

describe("app version", () => {
  it("comes from the build moment, in Maputo time", () => {
    expect(versionFromBuild(String(Date.UTC(2026, 11, 16, 12, 32)))).toBe("2026.12.16.1432");
    expect(versionFromBuild(Date.UTC(2026, 11, 31, 23, 5))).toBe("2027.01.01.0105");
    expect(versionFromBuild("")).toBe("0");
  });

  it("keeps the moment this device first ran the current version", () => {
    expect(noteRunningBuild(1000)).toBe(1000);
    expect(noteRunningBuild(9999)).toBe(1000);
  });
});

describe("looking for an update", () => {
  const base = { online: true, waiting: false, runningBuildId: "200", published: { buildId: "200" } };
  it("reports a waiting or newer published version as ready", () => {
    expect(decideUpdate({ ...base, waiting: true })).toBe("ready");
    expect(decideUpdate({ ...base, waiting: true, online: false })).toBe("ready");
    expect(decideUpdate({ ...base, published: { buildId: "201" } })).toBe("ready");
  });
  it("reports current, offline or unknown otherwise", () => {
    expect(decideUpdate(base)).toBe("current");
    expect(decideUpdate({ ...base, published: { buildId: "150" } })).toBe("current");
    expect(decideUpdate({ ...base, online: false })).toBe("offline");
    expect(decideUpdate({ ...base, published: null })).toBe("unknown");
  });
});
