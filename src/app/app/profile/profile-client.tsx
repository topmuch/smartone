"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, KeyRound, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Active les notifications navigateur réelles (Notification API). */
export function NotificationPermissionButton() {
  const [loading, setLoading] = useState(false);

  async function requestPermission() {
    if (typeof Notification === "undefined") {
      toast.error("Les notifications ne sont pas prises en charge sur cet appareil.");
      return;
    }
    setLoading(true);
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        toast.success("Alertes activées : « enfant rentré » et alertes sécurité arriveront sur votre téléphone.");
        // Notification de confirmation réelle pour vérifier le fonctionnement.
        new Notification("SmartOne", { body: "Les alertes SmartOne sont activées sur cet appareil." });
      } else if (result === "denied") {
        toast.error("Alertes refusées. Vous pouvez les réactiver dans les réglages du navigateur.");
      } else {
        toast.info("Alertes ignorées pour le moment. Vous pourrez les activer plus tard.");
      }
    } catch {
      toast.error("Impossible d'activer les alertes sur cet appareil.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="outline" onClick={requestPermission} disabled={loading} className="min-h-[44px] gap-2">
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <BellRing className="h-4 w-4" aria-hidden="true" />}
      Activer les alertes navigateur
    </Button>
  );
}

/** Définit ou modifie l'email + mot de passe de connexion (API réelle : /api/auth/password). */
export function PasswordSetupForm({ initialEmail, hasPassword }: { initialEmail: string | null; hasPassword: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  async function save() {
    if (newPassword !== confirm) {
      toast.error("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(hasPassword ? "Mot de passe modifié." : "Email et mot de passe activés — vous pouvez vous connecter avec.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  const canSave = email.trim().length > 0 && newPassword.length >= 8 && (!hasPassword || currentPassword.length > 0);

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="acc-email">Adresse email de connexion</Label>
        <Input
          id="acc-email"
          type="email"
          autoComplete="email"
          placeholder="vous@exemple.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      {hasPassword && (
        <div className="space-y-2">
          <Label htmlFor="acc-current">Mot de passe actuel</Label>
          <Input
            id="acc-current"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="acc-new">{hasPassword ? "Nouveau mot de passe" : "Mot de passe"}</Label>
        <Input
          id="acc-new"
          type="password"
          autoComplete="new-password"
          placeholder="8 caractères minimum, lettres + chiffres"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="acc-confirm">Confirmer le mot de passe</Label>
        <Input
          id="acc-confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      <Button onClick={save} disabled={loading || !canSave} className="min-h-[44px] w-full gap-2">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
        {hasPassword ? "Modifier mes identifiants" : "Activer la connexion par email"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Une fois activée, connectez-vous avec votre email et ce mot de passe depuis l&apos;écran de connexion.
      </p>
    </div>
  );
}

/** Déconnexion réelle : POST /api/auth/logout puis redirection vers /login. */
export function LogoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function logout() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error();
      router.replace("/login");
    } catch {
      toast.error("Déconnexion impossible. Réessayez.");
      setLoading(false);
    }
  }

  return (
    <Button
      variant="outline"
      onClick={logout}
      disabled={loading}
      className="min-h-[44px] w-full gap-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
      Se déconnecter
    </Button>
  );
}
