"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Déconnexion réelle : POST /api/auth/logout détruit la session côté serveur
 *  (table Session + cookie `smartone_session`), puis retour à l'écran de connexion
 *  (ou à la page de sélection d'espace pour les portails école / admin). */
export function useLogout({ redirectTo = "/login" }: { redirectTo?: string } = {}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function logout() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("logout failed");
      router.replace(redirectTo);
      router.refresh();
    } catch {
      toast.error("Déconnexion impossible. Réessayez.");
    } finally {
      setLoading(false);
    }
  }

  return { logout, loading };
}

/** Bouton texte « Se déconnecter » — pieds de sidebar des shells pro et console. */
export function LogoutButton({
  className,
  redirectTo,
}: {
  className?: string;
  redirectTo?: string;
}) {
  const { logout, loading } = useLogout({ redirectTo });

  return (
    <Button
      variant="ghost"
      onClick={logout}
      disabled={loading}
      className={cn(
        "w-full justify-start gap-2 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        className,
      )}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="h-4 w-4" aria-hidden="true" />
      )}
      {loading ? "Déconnexion…" : "Se déconnecter"}
    </Button>
  );
}

/** Bouton compact (icône seule) pour les entêtes mobiles et barres sombres. */
export function LogoutIconButton({
  className,
  label = "Se déconnecter",
  redirectTo,
}: {
  className?: string;
  label?: string;
  redirectTo?: string;
}) {
  const { logout, loading } = useLogout({ redirectTo });

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={logout}
      disabled={loading}
      aria-label={label}
      title={label}
      className={cn(
        "size-9 shrink-0 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        className,
      )}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}
