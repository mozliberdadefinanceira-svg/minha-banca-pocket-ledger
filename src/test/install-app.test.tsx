import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useInstallApp } from "../app/components/InstallPrompt";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));

describe("browser installation", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    localStorage.setItem("minha_banca_pwa_dismissed", "true");
  });

  it("captures the prompt even after an older dismissal and consumes it once", async () => {
    const { result, unmount } = renderHook(useInstallApp);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
    act(() => { window.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    expect(result.current.canPrompt).toBe(true);
    await act(() => result.current.install());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(result.current.installed).toBe(false);
    await act(() => result.current.install());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(result.current.showGuide).toBe(true);
    act(() => { window.dispatchEvent(new Event("appinstalled")); });
    expect(result.current.installed).toBe(true);
    unmount();
  });

  it("keeps installation available after closing instructions", async () => {
    const { result, unmount } = renderHook(useInstallApp);
    await act(() => result.current.install());
    expect(result.current.showGuide).toBe(true);
    act(() => result.current.setShowGuide(false));
    expect(result.current.installed).toBe(false);
    await act(() => result.current.install());
    expect(result.current.showGuide).toBe(true);
    unmount();
  });

  it("falls back to instructions if the browser refuses the prompt", async () => {
    const { result, unmount } = renderHook(useInstallApp);
    const event = Object.assign(new Event("beforeinstallprompt"), { prompt: vi.fn().mockRejectedValue(new Error("Unavailable")), userChoice: Promise.resolve({ outcome: "dismissed" }) });
    act(() => { window.dispatchEvent(event); });
    await act(() => result.current.install());
    await waitFor(() => expect(result.current.showGuide).toBe(true));
    expect(result.current.busy).toBe(false);
    unmount();
  });
});