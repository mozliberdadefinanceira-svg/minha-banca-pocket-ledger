export default function RejectionWhatsAppButton({ user }: { user: any }) {
  const text = `Olá, sou ${user?.fullName || user?.shopName || "cliente"} (Telefone: ${user?.phone || ""}). O meu comprovativo foi rejeitado com o motivo: "${user?.lastCancellationReason || ""}". Tenho uma dúvida.`;
  return (
    <a
      href={`https://wa.me/258840773823?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-primary-foreground"
    >
      Falar no WhatsApp
    </a>
  );
}
