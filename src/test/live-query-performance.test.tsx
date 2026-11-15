import "fake-indexeddb/auto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, useLiveQuery } from "../app/db/db";

describe("live query refresh behavior", () => {
  beforeEach(async () => {
    await db.products.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not rerun every query for a redundant global sync event", async () => {
    const querier = vi.fn(() => db.products.toArray());
    const { result } = renderHook(() => useLiveQuery(querier, [], [] as any[]));
    await waitFor(() => expect(querier).toHaveBeenCalled());
    const callsAfterInitialRead = querier.mock.calls.length;

    window.dispatchEvent(new CustomEvent("dexie-sync-completed"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(querier).toHaveBeenCalledTimes(callsAfterInitialRead);
  });

  it("still reflects a local database write immediately", async () => {
    const { result } = renderHook(() => useLiveQuery(() => db.products.toArray(), [], [] as any[]));
    await waitFor(() => expect(result.current).toEqual([]));

    await act(async () => {
      await db.products.add({ name: "Produto imediato", quantity: 2 } as any);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(result.current).toHaveLength(1);
    expect(result.current[0].name).toBe("Produto imediato");
  });
});
