"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SmartOneLogo } from "@/components/smartone/Logo";

/** Écran bloquant : le mot de passe temporaire doit être remplacé avant
 *  d'accéder à n'importe quel espace. */
export function ChangePasswordClient({ userName }: { userName: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/organisations";

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (!currentPassword || !newPassword) {
      toast.error("Renseignez le mot de passe temporaire et le nouveau mot de passe.");
      return;
    }
    if (newPassword !== confirm) {
      toast.error("Les deux nouveaux mots de passe ne correspondent pas.");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("Le nouveau mot de passe doit être différent du mot de passe temporaire.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; next?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Changement impossible");
        return;
      }
      toast.success("Mot de passe défini — bienvenue !");
      // Arrivée DIRECTE dans l'espace de la personne : l'API renvoie la
      // destination (accueil école / commerce / cité) — jamais « Mes
      // organisations » pour un espace unique. Le paramètre ?next= de la
      // connexion (déjà l'espace du compte) reste prioritaire.
      const destination = next ?? json?.next ?? "/organisations";
      router.replace(destination);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          <SmartOneLogo />
          <span className="mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Sécurité du compte
          </span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Définissez votre nouveau mot de passe</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Bonjour {userName}. Vous vous connectez avec un mot de passe temporaire : il doit être remplacé
            avant d&apos;accéder à votre espace. Aucun écran n&apos;est accessible tant que ce n&apos;est pas fait.
          </p>
        </div>

        <div className="mt-8 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cp-current">Mot de passe temporaire (actuel)</Label>
            <Input
              id="cp-current"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-12"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cp-new">Nouveau mot de passe</Label>
            <Input
              id="cp-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-12"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cp-confirm">Confirmez le nouveau mot de passe</Label>
            <Input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              className="h-12"
            />
          </div>
          <Button
            className="h-12 w-full bg-emerald-700 font-bold text-white hover:bg-emerald-800"
            disabled={loading || !currentPassword || !newPassword || !confirm}
            onClick={() => void submit()}
          >
            {loading ? <Loader2 className="h-5 animate-spin" aria-hidden="true" /> : <KeyRound className="h-5" aria-hidden="true" />}
            Définir mon mot de passe
          </Button>
        </div>
      </div>
    </div>
  );
}
