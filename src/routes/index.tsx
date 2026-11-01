import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";

const ClientApp = lazy(() => import("../app/ClientApp"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Minha Banca - Gestão de Lojas" },
      {
        name: "description",
        content:
          "Controle o seu negócio na palma da mão, com ou sem internet. Feito para bancas, quiosques, lojas e comerciantes moçambicanos.",
      },
      { property: "og:title", content: "Minha Banca - Gestão Comercial Inteligente" },
      {
        property: "og:description",
        content:
          "Controle o seu negócio na palma da mão, com ou sem internet. Feito para bancas, quiosques, lojas e comerciantes moçambicanos.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
    </div>
  );
}

function Index() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <Loading />;
  return (
    <Suspense fallback={<Loading />}>
      <ClientApp />
    </Suspense>
  );
}
