export type AppTabAction =
  | { type: "open-sale" }
  | { type: "change-tab"; tab: string };

/**
 * Alerts and navigation menus use two historical names for the sale action.
 * Neither is a renderable tab: treating them as tabs leaves the main area blank.
 */
export function resolveAppTabAction(tab: string): AppTabAction {
  if (tab === "vendas" || tab === "nova_venda") {
    return { type: "open-sale" };
  }
  if (tab === "perfil") {
    return { type: "change-tab", tab: "configuracoes" };
  }
  return { type: "change-tab", tab };
}

/** Home-screen shortcuts of the installed app (manifest "shortcuts") open their screen. */
export function resolveShortcutAction(search: string): AppTabAction | null {
  const shortcut = new URLSearchParams(search).get("shortcut");
  if (shortcut === "new-sale") return { type: "open-sale" };
  if (shortcut === "stock") return { type: "change-tab", tab: "estoque" };
  return null;
}

/** The same address without the shortcut, so a reload does not reopen it. */
export function withoutShortcut(pathname: string, search: string, hash = ""): string {
  const params = new URLSearchParams(search);
  params.delete("shortcut");
  const rest = params.toString();
  return `${pathname}${rest ? `?${rest}` : ""}${hash}`;
}
