import { LogIn, TrendingUp } from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeManagerStats } from "../stats-lib";
import { StatsChart } from "./stats-chart";

export const metadata = { title: "Statistiques — Espace syndic" };

export default async function ManagerStatsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;

  const stats = await computeManagerStats(user.residenceId);
  const totalByType = stats.byType.reduce((sum, t) => sum + t.count, 0) || 1;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Statistiques</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Mouvements des 7 derniers jours dans la résidence (accès autorisés).
        </p>
      </div>

      <section aria-label="Indicateurs 7 jours" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Entrées 7 jours
              </p>
              <p className="mt-1.5 text-3xl font-bold tracking-tight">{stats.totalEntries}</p>
            </div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <LogIn className="h-5 w-5" />
            </span>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Moyenne / jour
              </p>
              <p className="mt-1.5 text-3xl font-bold tracking-tight">{stats.averagePerDay}</p>
            </div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
              <TrendingUp className="h-5 w-5" />
            </span>
          </div>
        </Card>
        <Card className="p-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Top logement
            </p>
            {stats.topLogement ? (
              <>
                <p className="mt-1.5 truncate text-xl font-bold tracking-tight">
                  {stats.topLogement.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  {stats.topLogement.count} entrée{stats.topLogement.count > 1 ? "s" : ""}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xl font-bold text-muted-foreground">—</p>
            )}
          </div>
        </Card>
        <Card className="p-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Total mouvements
            </p>
            <p className="mt-1.5 text-3xl font-bold tracking-tight">{stats.totalAuthorized}</p>
            <p className="text-sm text-muted-foreground">
              dont {stats.totalExits} sortie{stats.totalExits > 1 ? "s" : ""}
            </p>
          </div>
        </Card>
      </section>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Entrées et sorties par jour</CardTitle>
        </CardHeader>
        <CardContent>
          <StatsChart days={stats.days} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Répartition des visiteurs par type</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {stats.byType.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Aucun mouvement autorisé enregistré sur les 7 derniers jours.
            </p>
          ) : (
            stats.byType.map((t) => (
              <div key={t.type}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-medium">{t.label}</span>
                  <span className="text-muted-foreground">
                    {t.count} ({Math.round((t.count / totalByType) * 100)}%)
                  </span>
                </div>
                <Progress value={Math.round((t.count / totalByType) * 100)} className="h-2.5" />
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
