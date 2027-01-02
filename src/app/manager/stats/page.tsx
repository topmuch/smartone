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
        {/* KPI multicolores : fond plein, texte et icône blancs. */}
        <Card className="border-none p-5" style={{ backgroundColor: "#14532D" }}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-white/80">
                Entrées 7 jours
              </p>
              <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{stats.totalEntries}</p>
            </div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20 text-white">
              <LogIn className="h-5 w-5" />
            </span>
          </div>
        </Card>
        <Card className="border-none p-5" style={{ backgroundColor: "#1D4ED8" }}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-white/80">
                Moyenne / jour
              </p>
              <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{stats.averagePerDay}</p>
            </div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20 text-white">
              <TrendingUp className="h-5 w-5" />
            </span>
          </div>
        </Card>
        <Card className="border-none p-5" style={{ backgroundColor: "#D97706" }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-white/80">
              Top logement
            </p>
            {stats.topLogement ? (
              <>
                <p className="mt-1.5 truncate text-xl font-extrabold tracking-tight text-white">
                  {stats.topLogement.name}
                </p>
                <p className="text-sm text-white/80">
                  {stats.topLogement.count} entrée{stats.topLogement.count > 1 ? "s" : ""}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xl font-extrabold text-white/70">—</p>
            )}
          </div>
        </Card>
        <Card className="border-none p-5" style={{ backgroundColor: "#16A34A" }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-white/80">
              Total mouvements
            </p>
            <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{stats.totalAuthorized}</p>
            <p className="text-sm text-white/80">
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
