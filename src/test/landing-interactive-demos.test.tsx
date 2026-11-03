import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import SalesLanding from "../app/components/SalesLanding";
import InteractiveDemoPhones from "../app/components/landing/InteractiveDemoPhones";

describe("Landing Page Interactive Demos with Original App", () => {
  it("renders both Mozambique and Brazil cell phone simulators embedding the original app", () => {
    const onRegister = vi.fn();
    render(<InteractiveDemoPhones onRegister={onRegister} />);

    // Check title and descriptions
    expect(screen.getByText(/Conheça o Minha Banca por dentro/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Moçambique \(MT\)/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Brasil \(R\$\)/i })).toBeInTheDocument();

    // Verify both original demo iframes are embedded
    const iframeMZ = document.querySelector('iframe[src*="country=MZ"][src*="embed=1"]');
    const iframeBR = document.querySelector('iframe[src*="country=BR"][src*="embed=1"]');
    expect(iframeMZ).not.toBeNull();
    expect(iframeBR).not.toBeNull();

    // Verify there is NO logout or "sair" button visible inside the simulators
    expect(screen.queryByRole("button", { name: /sair/i })).toBeNull();
  });

  it("allows adjusting the zoom in the phone simulators", () => {
    const onRegister = vi.fn();
    render(<InteractiveDemoPhones onRegister={onRegister} />);

    // Find zoom in button
    const zoomInButtons = screen.getAllByTitle(/Aumentar zoom/i);
    expect(zoomInButtons.length).toBe(2);

    fireEvent.click(zoomInButtons[0]);
    // Zoom should increase from 100% to 115%
    expect(screen.getByText("115%")).toBeInTheDocument();

    // Zoom out button
    const zoomOutButtons = screen.getAllByTitle(/Reduzir zoom/i);
    fireEvent.click(zoomOutButtons[0]);
    expect(screen.getAllByText("100%")).toHaveLength(2);
  });

  it("verifies that old demonstration videos and old title are removed from SalesLanding", () => {
    const onRegister = vi.fn();
    const onLogin = vi.fn();
    render(<SalesLanding onRegister={onRegister} onLogin={onLogin} />);

    // The old video tag sources should NOT be present
    expect(document.querySelector('source[src*="kontrolo-cotacoes.mp4"]')).toBeNull();
    expect(document.querySelector('source[src*="kontrolo-dividas.mp4"]')).toBeNull();

    // Old title should NOT be present
    expect(screen.queryByText(/30 segundos e percebes/i)).toBeNull();

    // New interactive phones should be present inside SalesLanding
    expect(screen.getByText(/Conheça o Minha Banca por dentro/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Moçambique \(MT\)/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Brasil \(R\$\)/i })).toBeInTheDocument();
  });
});
