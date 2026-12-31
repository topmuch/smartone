"use client";

// ─────────────────────────────────────────────────────────────
// MODE DÉMO (principe 3) — génère des scans simulés réalistes du matin
// (entrées/sorties, personnel présent à 7h42, livreur passé, enfant pas
// encore rentré) pour les présentations. Interdit l'écran vide où tout
// le monde est « pas encore rentré ».
// ─────────────────────────────────────────────────────────────
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clapperboard, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export default function DemoButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [pending, startTransition] = useTransition();

  async function generer() {
    setLoading(true);
    try {
      const res = await fetch("/api/app/demo", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) {
        toast.error(data.error ?? "Mode démo indisponible.");
        return;
      }
      if (data.ok) {
        toast.success(data.message ?? "Journée démo générée.", { duration: 6000 });
        startTransition(() => router.refresh());
      } else {
        toast.info(data.message ?? "La journée est déjà remplie.", { duration: 6000 });
      }
    } catch {
      toast.error("Erreur réseau — réessayez.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5 border-stone-300 text-stone-600 hover:bg-muted"
      onClick={() => void generer()}
      disabled={loading || pending}
      aria-label="Générer une journée démo pour la présentation"
      title="Mode démo : scans simulés réalistes du matin (présentations)"
    >
      {loading || pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Clapperboard className="size-3.5" aria-hidden="true" />}
      <span className="hidden sm:inline">Mode démo</span>
    </Button>
  );
}
