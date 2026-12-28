"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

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
