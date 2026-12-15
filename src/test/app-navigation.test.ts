import { describe, expect, it } from "vitest";
import { resolveAppTabAction, resolveShortcutAction, withoutShortcut } from "../app/lib/appNavigation";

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

describe("installed-app shortcuts", () => {
  it("opens the sale form for the Nova Venda shortcut", () => {
    expect(resolveShortcutAction("?shortcut=new-sale")).toEqual({ type: "open-sale" });
  });

  it("opens the stock screen for the Estoque shortcut", () => {
    expect(resolveShortcutAction("?shortcut=stock")).toEqual({ type: "change-tab", tab: "estoque" });
  });

  it("opens the start screen when there is no known shortcut", () => {
    expect(resolveShortcutAction("")).toBeNull();
    expect(resolveShortcutAction("?shortcut=other")).toBeNull();
  });

  it("drops only the shortcut from the address", () => {
    expect(withoutShortcut("/", "?shortcut=stock")).toBe("/");
    expect(withoutShortcut("/", "?demo=1&shortcut=new-sale", "#x")).toBe("/?demo=1#x");
  });
});
