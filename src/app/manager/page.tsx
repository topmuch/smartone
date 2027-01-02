import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  DoorOpen,
  LogIn,
  LogOut,
  MailCheck,
  Users,
} from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { runSweep } from "@/lib/sweep";
import { formatPhone, timeAgo } from "@/lib/utils";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const metadata = { title: "Tableau de bord syndic" };

/** KPI multicolore : fond plein de la couleur du compteur, texte et icône
 *  blancs — même langage visuel que les autres dashboards SmartOne. */
function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  /** Fond plein de la carte. */
  color: string;
}) {
  return (
    <Card className="border-none p-5" style={{ backgroundColor: color }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/80">{label}</p>
          <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{value}</p>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </Card>
  );
}

export default async function ManagerDashboardPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  // Planificateur : rappels réservations, relances factures, expiration annonces, alertes personnel
  void runSweep().catch(() => undefined);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [
    housingsCount,
    residentsCount,
    entriesToday,
    activeInvitations,
    openReports,
    pendingResidents,
    recentScans,
    recentReports,
  ] = await Promise.all([
    db.logement.count({ where: { residenceId } }),
    db.user.count({ where: { memberships: { some: { logement: { residenceId } } } } }),
    db.scan.count({ where: { logement: { residenceId }, direction: "ENTRY", createdAt: { gte: startOfToday } } }),
    db.invitation.count({ where: { logement: { residenceId }, status: "ACTIVE", endAt: { gt: now } } }),
    db.report.count({ where: { residenceId, status: { in: ["RECEIVED", "IN_PROGRESS"] } } }),
    db.user.findMany({
      where: { isVerified: false, memberships: { some: { logement: { residenceId } } } },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    db.scan.findMany({
      where: { logement: { residenceId } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        personName: true,
        personType: true,
        direction: true,
        result: true,
        createdAt: true,
        logement: { select: { name: true } },
      },
    }),
    db.report.findMany({
      where: { residenceId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        location: true,
        status: true,
        createdAt: true,
        author: { select: { name: true } },
        logement: { select: { name: true } },
      },
    }),
  ]);

  const stats = [
    { label: "Logements", value: housingsCount, icon: DoorOpen, color: "#14532D" },
    { label: "Résidents", value: residentsCount, icon: Users, color: "#1D4ED8" },
    { label: "Entrées aujourd'hui", value: entriesToday, icon: LogIn, color: "#16A34A" },
    { label: "Invitations actives", value: activeInvitations, icon: MailCheck, color: "#D97706" },
    { label: "Signalements ouverts", value: openReports, icon: ClipboardList, color: "#DC2626" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Tableau de bord</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Vue d&apos;ensemble de votre résidence — accès, résidents et vie de la résidence.
        </p>
      </div>

      <section aria-label="Statistiques clés" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={s.value} icon={s.icon} color={s.color} />
        ))}
      </section>

      {pendingResidents.length > 0 && (
        <section aria-label="Résidents à valider">
          <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold text-amber-900">
                  {pendingResidents.length} résident{pendingResidents.length > 1 ? "s" : ""} à valider
                </p>
                <p className="mt-0.5 text-sm text-amber-800">
                  {pendingResidents
                    .slice(0, 3)
                    .map((r) => r.name)
                    .join(", ")}
                  {pendingResidents.length > 3 ? "…" : ""} attend{pendingResidents.length > 1 ? "ent" : ""} votre
                  validation pour accéder à l&apos;application.
                </p>
              </div>
            </div>
            <Button asChild className="shrink-0 bg-emerald-600 text-white hover:bg-emerald-700">
              <Link href="/manager/housings">
                Valider maintenant
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>
      )}

      <section aria-label="Activité récente" className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">Derniers scans d&apos;accès</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            {recentScans.length === 0 ? (
              <p className="px-6 pb-4 text-sm text-muted-foreground">
                Aucun scan enregistré pour le moment. Les passages commenceront dès que le gardien
                utilisera le scanner.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Personne</TableHead>
                    <TableHead>Logement</TableHead>
                    <TableHead>Sens</TableHead>
                    <TableHead className="text-right">Heure</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentScans.map((scan) => {
                    const entry = scan.direction === "ENTRY";
                    return (
                      <TableRow key={scan.id}>
                        <TableCell>
                          <span className="font-medium">{scan.personName}</span>
                          <span className="ml-2">
                            <StatusBadge status={scan.result} />
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{scan.logement.name}</TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              entry ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
                            }`}
                          >
                            {entry ? <LogIn className="h-3.5 w-3.5" /> : <LogOut className="h-3.5 w-3.5" />}
                            {entry ? "Entrée" : "Sortie"}
                          </span>
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {timeAgo(scan.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-4">
            <CardTitle className="text-base">Derniers signalements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentReports.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aucun signalement reçu. Les incidents signalés par les résidents apparaîtront ici.
              </p>
            ) : (
              recentReports.map((report) => (
                <div key={report.id} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold">{report.location}</p>
                    <StatusBadge status={report.status} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {report.author.name}
                    {report.logement ? ` · ${report.logement.name}` : ""} · {timeAgo(report.createdAt)}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      <p className="text-center text-xs text-muted-foreground">
        Connecté en tant que syndic — {formatPhone(user.phone)}
      </p>
    </div>
  );
}
