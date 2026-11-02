import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";

const ClientApp = lazy(() => import("../app/ClientApp"));

export const Route = createFileRoute("/demo")({
  head: () => ({
    meta: [
      { title: "Minha Banca - Demonstração" },
      {
        name: "description",
        content:
          "Explore o Minha Banca em modo de demonstração: produtos, vendas, dívidas e histórico de caixa já preenchidos.",
      },
      { property: "og:title", content: "Minha Banca - Demonstração" },
      {
        property: "og:description",
        content:
          "Explore o Minha Banca em modo de demonstração: produtos, vendas, dívidas e histórico de caixa já preenchidos.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DemoPage,
});

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
    </div>
  );
}

function DemoPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <Loading />;
  return (
    <Suspense fallback={<Loading />}>
      <ClientApp />
    </Suspense>
  );
}
