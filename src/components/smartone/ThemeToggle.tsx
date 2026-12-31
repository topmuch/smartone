"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Bascule mode clair / sombre : ajoute ou retire la classe `dark` sur <html>
 * et mémorise le choix dans localStorage (`smartone-theme`).
 * Le script anti-FOUC du layout racine applique la classe avant le premier rendu.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      localStorage.setItem("smartone-theme", next ? "dark" : "light");
    } catch {
      // Stockage indisponible (navigation privée) : la classe reste pour la session.
    }
    setDark(next);
  }

  const label = dark ? "Passer en mode clair" : "Passer en mode sombre";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={toggle}
      className={cn("shrink-0", className)}
    >
      {mounted && dark ? (
        <Sun className="size-4.5" aria-hidden="true" />
      ) : (
        <Moon className="size-4.5" aria-hidden="true" />
      )}
    </Button>
  );
}
