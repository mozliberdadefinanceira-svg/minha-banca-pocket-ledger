/**
 * Dispatches a custom event to show the official animated processing logo
 * integrates with the page layout smoothly without blocking interactions.
 */
export function triggerProcessing(
  message = "A processar...",
  duration = 2500,
  type: "success" | "error" | "warning" | "info" = "info",
) {
  window.dispatchEvent(
    new CustomEvent("banca-processing", {
      detail: { message, duration, type },
    }),
  );
}
