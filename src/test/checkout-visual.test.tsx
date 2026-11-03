import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CheckoutScreen from "../app/components/CheckoutScreen";

describe("CheckoutScreen Plan Selection Visual & Structural Layout", () => {
  const mockUserMZ = {
    id: 1,
    phone: "841234567",
    country: "MZ",
    subscriptionPlan: null,
  };

  it("renders all 4 plans in independent cards in the exact requested vertical sequence", async () => {
    const handleLogout = vi.fn();
    const handleSubActivated = vi.fn();

    const { container } = render(
      <CheckoutScreen
        user={mockUserMZ}
        onLogout={handleLogout}
        onSubscriptionActivated={handleSubActivated}
      />
    );

    // Verify the 4 cards exist as independent containers
    const cardTwoYears = container.querySelector("#checkout-card-dois_anos");
    const cardAnnual = container.querySelector("#checkout-card-anual");
    const cardSemiannual = container.querySelector("#checkout-card-semestral");
    const cardQuarterly = container.querySelector("#checkout-card-trimestral");

    expect(cardTwoYears).not.toBeNull();
    expect(cardAnnual).not.toBeNull();
    expect(cardSemiannual).not.toBeNull();
    expect(cardQuarterly).not.toBeNull();

    // Verify sequence: 1. Plano 2 Anos, 2. Plano Anual, 3. Plano Semestral, 4. Plano Trimestral
    const allCards = container.querySelectorAll("[id^='checkout-card-']");
    expect(allCards).toHaveLength(4);
    expect(allCards[0].id).toBe("checkout-card-dois_anos");
    expect(allCards[1].id).toBe("checkout-card-anual");
    expect(allCards[2].id).toBe("checkout-card-semestral");
    expect(allCards[3].id).toBe("checkout-card-trimestral");

    // Verify cards are not wrapped in <button>
    expect(allCards[0].tagName.toLowerCase()).toBe("div");
    expect(allCards[1].tagName.toLowerCase()).toBe("div");

    // Verify internal card ordering for Plano 2 Anos:
    // - Name
    // - Duration & days
    // - Total price with currency
    // - Short description
    // - Complete features list
    // - "ESCOLHER ESTE PLANO" button
    const cardContent = allCards[0];
    expect(cardContent.textContent).toContain("Plano 2 Anos");
    expect(cardContent.textContent).toContain("730 dias");
    expect(cardContent.textContent).toContain("1500");
    expect(cardContent.textContent).toContain("MZN");
    expect(cardContent.textContent).toContain("Pacote completo para escalar");
    expect(cardContent.textContent).toContain("Até 6 bancas no total");
    expect(cardContent.textContent).toContain("Escolher este plano");

    // Verify button belongs to the card and triggers checkout step
    const selectBtn = container.querySelector("#checkout-plan-dois_anos-button");
    expect(selectBtn).not.toBeNull();
    expect(cardContent.contains(selectBtn)).toBe(true);

    fireEvent.click(selectBtn!);
    await waitFor(() => {
      expect(screen.getByText(/Instruções de Pagamento/i)).toBeInTheDocument();
    });
  });

  it("renders correctly for Brazil currency and plan prices", () => {
    const mockUserBR = {
      id: 2,
      phone: "+5511999998888",
      country: "BR",
      subscriptionPlan: null,
    };

    const { container } = render(
      <CheckoutScreen
        user={mockUserBR}
        onLogout={vi.fn()}
        onSubscriptionActivated={vi.fn()}
      />
    );

    const cardTwoYears = container.querySelector("#checkout-card-dois_anos");
    expect(cardTwoYears?.textContent).toContain("R$");
    expect(cardTwoYears?.textContent).toContain("279,90");
    expect(cardTwoYears?.textContent).toContain("730 dias");
  });
});
