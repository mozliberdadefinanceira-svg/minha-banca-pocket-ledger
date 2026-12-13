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
