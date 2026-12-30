import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { runSweep } from "@/lib/sweep";
import { Clock, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import DashboardClient from "../dashboard-client";

export const metadata = { title: "Smart Business" };

/**
 * Dashboard patron / manager du module boutique — session vérifiée serveur,
 * rôle membre vérifié par les API. Le passage sur cette page déclenche le
 * planificateur (throttlé) : alertes ouverture / absence de pointage.
 * Une boutique auto-inscrite reste à l'écran « en attente de validation »
 * tant que le superadmin n'a pas validé l'organisation (statut PENDING).
 */
export default async function BusinessPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business");

  // Planificateur : alertes Smart Business + autres modules (throttle interne).
  void runSweep().catch(() => undefined);

  const membres = await db.membreOrganisation.findMany({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "BUSINESS" } },
    include: { organisation: { select: { id: true, name: true, status: true } } },
  });
  const actives = membres.filter((m) => m.organisation.status === "ACTIVE");
  const pending = membres.filter((m) => m.organisation.status === "PENDING");

  // Uniquement des boutiques en attente de validation → écran d'accueil dédié.
  if (actives.length === 0 && pending.length > 0) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Card className="border-amber-300 py-6">
          <CardContent className="flex flex-col items-center gap-3 px-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100">
              <Clock className="h-8 w-8 text-amber-600" aria-hidden="true" />
            </span>
            <p className="text-lg font-bold text-stone-900">Inscription en attente de validation</p>
            <p className="text-sm text-muted-foreground">
              {pending.length === 1 && pending[0]
                ? `Votre boutique « ${pending[0].organisation.name} »`
                : `Vos boutiques ${pending.map((m) => `« ${m.organisation.name} »`).join(", ")}`}{" "}
              a bien été créée sur la plateforme SmartOne. Elle sera activée dès que le superadmin
              l&apos;aura vérifiée — généralement sous 24 h ouvrées.
            </p>
            <ul className="space-y-1.5 text-left text-xs text-muted-foreground">
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                Vous recevrez une notification dès la validation.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                Vos employés, le GPS de la boutique et le QR mural restent préparables dès l&apos;activation.
              </li>
            </ul>
            <p className="text-xs font-medium text-amber-800">
              Besoin d&apos;une activation plus rapide ? Contactez le support SmartOne au 77 123 45 67.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <DashboardClient />;
}
