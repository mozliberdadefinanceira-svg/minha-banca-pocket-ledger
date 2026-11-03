/**
 * Utility to manage body & main viewport scroll lock
 * Prevents stuck scroll lock states across all devices (PWA, mobile, desktop)
 */

export function forceUnlockScroll() {
  try {
    document.body.classList.remove("modal-open");
    document.documentElement.classList.remove("modal-open");

    document.body.style.overflow = "";
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.width = "";
    document.body.style.height = "";
    document.documentElement.style.overflow = "";
    document.documentElement.style.height = "";

    const mainEl = document.getElementById("app-main-viewport");
    if (mainEl) {
      mainEl.classList.remove("modal-open");
      mainEl.style.overflow = "";
      mainEl.style.overflowY = "auto";
    }

    const appLayout = document.getElementById("app-view-layout");
    if (appLayout) {
      appLayout.style.overflow = "";
    }

    // Force a light reflow to re-enable touch scrolling on mobile WebKit/Blink engines
    window.dispatchEvent(new Event("resize"));
  } catch (e) {
    console.error("Error unlocking scroll:", e);
  }
}
