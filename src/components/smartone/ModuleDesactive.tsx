import Link from "next/link";
import { Puzzle } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Écran propre affiché quand un module n'est pas activé pour l'organisation
 * (accès direct par URL ou lien resté en favori). Jamais une erreur technique :
 * les données existent toujours et réapparaîtront à la réactivation.
 */
export function ModuleDesactive({
  moduleLabel,
  backHref = "/app",
  backLabel = "Retour à l'accueil",
}: {
  moduleLabel?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-stone-100">
        <Puzzle className="h-8 w-8 text-stone-400" aria-hidden="true" />
      </span>
      <h1 className="text-xl font-bold text-foreground">Module non activé pour votre organisation</h1>
      <p className="text-sm text-muted-foreground">
        {moduleLabel ? `La fonctionnalité « ${moduleLabel} » n'est pas activée` : "Cette fonctionnalité n'est pas activée"}{" "}
        pour votre résidence / organisation par l&apos;administrateur SmartOne. Vos données liées à ce module sont
        conservées : tout réapparaîtra dès son activation.
      </p>
      <Button asChild variant="outline" className="mt-2">
        <Link href={backHref}>{backLabel}</Link>
      </Button>
    </div>
  );
}
