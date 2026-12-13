import { describe, expect, it } from "vitest";
import { resolveAppTabAction } from "../app/lib/appNavigation";

describe("app navigation actions", () => {
  it.each(["vendas", "nova_venda"])("opens the sale form for the %s action", (tab) => {
    expect(resolveAppTabAction(tab)).toEqual({ type: "open-sale" });
  });

  it.each(["painel", "estoque", "dividas", "historico"])(
    "keeps %s as a renderable tab",
    (tab) => {
      expect(resolveAppTabAction(tab)).toEqual({ type: "change-tab", tab });
    },
  );

  it("opens the unified settings screen for legacy profile links", () => {
    expect(resolveAppTabAction("perfil")).toEqual({ type: "change-tab", tab: "configuracoes" });
  });
});
