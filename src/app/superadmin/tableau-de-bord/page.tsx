import Link from "next/link";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBanniereSysteme } from "@/lib/settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  Building2,
  Clock,
  CreditCard,
  GraduationCap,
  ScanLine,
  ShieldAlert,
  Store,
  Users,
} from "lucide-react";
import { CroissanceChart, TypesChart, type MoisStat, type TypeStat } from "./charts";

export const metadata = { title: "Tableau de bord global — Administration" };

/** KPI multicolore : fond plein de la couleur du compteur, texte et icône
 *  blancs — même langage visuel que les autres dashboards SmartOne. */
function kpi(label: string, value: string | number, icon: React.ReactNode, sub?: string, color = "#14532D") {
  return (
    <Card key={label} className="border-none py-4" style={{ backgroundColor: color }}>
      <CardContent className="flex items-center gap-3 px-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[28px] font-extrabold leading-none text-white">{value}</p>
          <p className="mt-1 truncate text-xs font-semibold uppercase tracking-wide text-white/80">{label}</p>
          {sub ? <p className="truncate text-[11px] text-white/70">{sub}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

function moisFrancais(date: Date): string {
  return date.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "");
}

export default async function TableauDeBordPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const anneePasse = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const moisIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const in30d = new Date(startOfToday.getTime() - 30 * 24 * 60 * 60 * 1000);
  const in7d = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    residences,
    orgs,
    totalUsers,
    blockedUsers,
    scansToday,
    scansLegacyToday,
    alertesJour,
    sosJour,
    boutiquesAlertesJour,
    paymentsMois,
    commissionsMois,
    facturesOrgMois,
    orgs12m,
    users12m,
    scans12m,
    refused7d,
    impayes,
    dernierScanParOrg,
  ] = await Promise.all([
    db.residence.findMany({ select: { id: true, name: true, status: true, neighborhood: true, createdAt: true } }),
    db.organisation.findMany({
      select: { id: true, name: true, type: true, status: true, neighborhood: true, createdAt: true, config: true },
    }),
    db.user.count(),
    db.user.count({ where: { blocked: true } }),
    db.scans.count({ where: { serverTime: { gte: startOfToday } } }),
    db.scan.count({ where: { createdAt: { gte: startOfToday } } }),
    db.alerteNonArrive.count({ where: { date: todayIso } }),
    db.sosAlerte.count({ where: { createdAt: { gte: startOfToday } } }),
    db.statutBoutiqueJour.count({ where: { date: todayIso, OR: [{ alerteOuverture: true }, { alerteAbsence: true }] } }),
    db.payment.aggregate({ _sum: { montant: true }, where: { status: "PAID", paidAt: { gte: monthStart } } }),
    db.commande.aggregate({
      _sum: { commission: true },
      where: { createdAt: { gte: monthStart }, statut: { in: ["CONFIRMED", "DONE"] } },
    }),
    db.factureOrg.aggregate({ _sum: { montant: true }, where: { mois: moisIso, status: "PAYE" } }),
    db.organisation.findMany({ where: { createdAt: { gte: anneePasse } }, select: { createdAt: true, type: true } }),
    db.user.findMany({ where: { createdAt: { gte: anneePasse } }, select: { createdAt: true } }),
    db.scans.findMany({ where: { serverTime: { gte: anneePasse } }, select: { serverTime: true } }),
    db.scans.count({ where: { result: "REFUSED", serverTime: { gte: in7d } } }),
    db.factureOrg.findMany({
      where: { status: "IMPAYE", dueAt: { lt: now } },
      include: { organisation: { select: { name: true, type: true } } },
      orderBy: { dueAt: "asc" },
    }),
    db.scans.groupBy({ by: ["organisationId"], _max: { serverTime: true } }),
  ]);

  // ── Compteurs produits ──────────────────────────────────────────
  const citéActives = residences.filter((r) => r.status === "ACTIVE").length;
  const citéSuspendues = residences.filter((r) => r.status !== "ACTIVE").length;
  const schools = orgs.filter((o) => o.type === "SCHOOL");
  const boutiques = orgs.filter((o) => o.type === "BUSINESS");
  const pendingAll = orgs.filter((o) => o.status === "PENDING");

  // ── CA du mois ──────────────────────────────────────────────────
  const caPaiements = paymentsMois._sum.montant ?? 0;
  const caCommissions = commissionsMois._sum.commission ?? 0;
  const caAbonnements = facturesOrgMois._sum.montant ?? 0;
  const caTotal = caPaiements + caCommissions + caAbonnements;

  // ── Croissance sur 12 mois ──────────────────────────────────────
  const moisLabels: string[] = [];
  const moisCles: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    moisCles.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    moisLabels.push(moisFrancais(d));
  }
  const croissance: MoisStat[] = moisCles.map((cle, idx) => ({
    label: moisLabels[idx] ?? "",
    organisations: orgs12m.filter((o) => `${o.createdAt.getFullYear()}-${String(o.createdAt.getMonth() + 1).padStart(2, "0")}` === cle).length,
    utilisateurs: users12m.filter((u) => `${u.createdAt.getFullYear()}-${String(u.createdAt.getMonth() + 1).padStart(2, "0")}` === cle).length,
    scans: scans12m.filter((s) => `${s.serverTime.getFullYear()}-${String(s.serverTime.getMonth() + 1).padStart(2, "0")}` === cle).length,
  }));

  // Répartition par ville (neighborhood) × type — top 6 villes
  const villes = new Map<string, { cité: number; écoles: number; boutiques: number }>();
  for (const r of residences) {
    const ville = r.neighborhood || "Non précisé";
    const entry = villes.get(ville) ?? { cité: 0, écoles: 0, boutiques: 0 };
    entry.cité += 1;
    villes.set(ville, entry);
  }
  for (const o of orgs) {
    const ville = o.neighborhood || "Non précisé";
    const entry = villes.get(ville) ?? { cité: 0, écoles: 0, boutiques: 0 };
    if (o.type === "SCHOOL") entry.écoles += 1;
    else if (o.type === "BUSINESS") entry.boutiques += 1;
    villes.set(ville, entry);
  }
  const topVilles = [...villes.entries()].sort((a, b) => b[1].cité + b[1].écoles + b[1].boutiques - (a[1].cité + a[1].écoles + a[1].boutiques)).slice(0, 6);
  const repartition: TypeStat[] = topVilles.map(([ville, v]) => ({ label: ville, ...v }));

  // ── Alertes système ─────────────────────────────────────────────
  const dernierScan = new Map(dernierScanParOrg.map((g) => [g.organisationId, g._max.serverTime]));
  const orgsInactives = orgs.filter((o) => {
    if (o.status !== "ACTIVE") return false;
    const last = dernierScan.get(o.id);
    return !last || last < in30d;
  });
  const suspendedOrgs = orgs.filter((o) => o.status === "SUSPENDED");
  const now15 = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);
  const impayesCritiques = impayes.filter((f) => f.dueAt < now15);

  const alertesSysteme: { label: string; detail: string; href: string; tone: "danger" | "warning" | "info" }[] = [
    pendingAll.length > 0
      ? {
          label: `${pendingAll.length} inscription${pendingAll.length > 1 ? "s" : ""} à valider`,
          detail: pendingAll.map((o) => `${o.name} (${o.type === "SCHOOL" ? "école" : "boutique"})`).join(", ").slice(0, 120),
          href: "/superadmin/boutiques",
          tone: "warning" as const,
        }
      : null,
    impayes.length > 0
      ? {
          label: `${impayes.length} facture${impayes.length > 1 ? "s" : ""} impayée${impayes.length > 1 ? "s" : ""}`,
          detail: impayesCritiques.length
            ? `${impayesCritiques.map((f) => `${f.organisation.name} (J+15 dépassé)`).join(", ").slice(0, 100)} — accès suspendu automatiquement`
            : impayes.map((f) => `${f.organisation.name} — ${f.mois}`).join(", ").slice(0, 120),
          href: "/superadmin/subscriptions",
          tone: (impayesCritiques.length ? "danger" : "warning") as "danger" | "warning",
        }
      : null,
    refused7d > 0
      ? {
          label: `${refused7d} scan${refused7d > 1 ? "s" : ""} refusé${refused7d > 1 ? "s" : ""} en 7 jours`,
          detail: "Vérifiez la supervision : selfie non conforme, GPS hors zone, QR frauduleux.",
          href: "/superadmin/scans",
          tone: "danger" as const,
        }
      : null,
    orgsInactives.length > 0
      ? {
          label: `${orgsInactives.length} organisation${orgsInactives.length > 1 ? "s" : ""} inactive${orgsInactives.length > 1 ? "s" : ""} (30 j)`,
          detail: orgsInactives.map((o) => o.name).join(", ").slice(0, 120),
          href: "/superadmin/ecoles",
          tone: "info" as const,
        }
      : null,
    suspendedOrgs.length + citéSuspendues > 0
      ? {
          label: `${suspendedOrgs.length + citéSuspendues} organisation${suspendedOrgs.length + citéSuspendues > 1 ? "s" : ""} suspendue${suspendedOrgs.length + citéSuspendues > 1 ? "s" : ""}`,
          detail: [...suspendedOrgs.map((o) => o.name)].join(", ").slice(0, 120),
          href: "/superadmin/ecoles",
          tone: "info" as const,
        }
      : null,
    blockedUsers > 0
      ? {
          label: `${blockedUsers} compte${blockedUsers > 1 ? "s" : ""} utilisateur${blockedUsers > 1 ? "s" : ""} bloqué${blockedUsers > 1 ? "s" : ""}`,
          detail: "Comptes désactivés par la plateforme.",
          href: "/superadmin/users",
          tone: "info" as const,
        }
      : null,
  ].filter((a): a is { label: string; detail: string; href: string; tone: "danger" | "warning" | "info" } => a !== null);

  const alertesJourTotal = alertesJour + sosJour + boutiquesAlertesJour;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tableau de bord global</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Vue en direct des 3 produits SmartOne — mise à jour en temps réel.
          </p>
        </div>
        <Link href="/superadmin" className="text-sm font-semibold text-emerald-700 underline">
          Gérer les résidences
        </Link>
      </div>

      {/* ── KPIs produits ── */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpi("Résidences Smart Cité", citéActives, <Building2 className="h-5 w-5" aria-hidden="true" />, citéSuspendues ? `${citéSuspendues} suspendue(s)` : "toutes actives", "#14532D")}
        {kpi("Écoles Smart School", schools.filter((s) => s.status === "ACTIVE").length, <GraduationCap className="h-5 w-5" aria-hidden="true" />, `${schools.filter((s) => s.status === "PENDING").length} à valider`, "#1D4ED8")}
        {kpi("Boutiques Smart Business", boutiques.filter((b) => b.status === "ACTIVE").length, <Store className="h-5 w-5" aria-hidden="true" />, `${boutiques.filter((b) => b.status === "PENDING").length} à valider`, "#D97706")}
        {kpi("Utilisateurs totaux", totalUsers, <Users className="h-5 w-5" aria-hidden="true" />, blockedUsers ? `${blockedUsers} bloqué(s)` : undefined, "#7C3AED")}
        {kpi("Scans du jour", scansToday + scansLegacyToday, <ScanLine className="h-5 w-5" aria-hidden="true" />, "3 produits confondus", "#16A34A")}
        {kpi("Alertes du jour", alertesJourTotal, <AlertTriangle className="h-5 w-5" aria-hidden="true" />, `${alertesJour} école · ${sosJour} SOS · ${boutiquesAlertesJour} boutique`, "#DC2626")}
      </div>

      {/* ── CA du mois ── */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" />
            Chiffre d&apos;affaires du mois
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <p className="text-3xl font-extrabold text-stone-900">{caTotal.toLocaleString("fr-FR")} F</p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-emerald-50 px-2 py-2.5">
              <p className="text-sm font-extrabold text-emerald-800">{caAbonnements.toLocaleString("fr-FR")} F</p>
              <p className="text-[11px] font-medium text-emerald-700/80">Abonnements (facturé)</p>
            </div>
            <div className="rounded-xl bg-stone-50 px-2 py-2.5">
              <p className="text-sm font-extrabold text-stone-800">{caCommissions.toLocaleString("fr-FR")} F</p>
              <p className="text-[11px] font-medium text-stone-600">Commissions marketplace</p>
            </div>
            <div className="rounded-xl bg-stone-50 px-2 py-2.5">
              <p className="text-sm font-extrabold text-stone-800">{caPaiements.toLocaleString("fr-FR")} F</p>
              <p className="text-[11px] font-medium text-stone-600">Paiements encaissés</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Graphiques ── */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="py-4 lg:col-span-3">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-base">Croissance sur 12 mois</CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            <CroissanceChart data={croissance} />
          </CardContent>
        </Card>
        <Card className="py-4 lg:col-span-2">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-base">Répartition par ville et par type</CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            <TypesChart data={repartition} />
          </CardContent>
        </Card>
      </div>

      {/* ── Alertes système ── */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4.5 w-4.5 text-amber-600" aria-hidden="true" />
            Alertes système
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4">
          {alertesSysteme.length === 0 ? (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              Tout est normal — aucune alerte système.
            </p>
          ) : (
            alertesSysteme.map((a) => (
              <Link
                key={a.label}
                href={a.href}
                className={`flex items-start gap-3 rounded-xl border p-3 transition-colors hover:bg-stone-50 ${
                  a.tone === "danger" ? "border-red-200 bg-red-50/60" : a.tone === "warning" ? "border-amber-200 bg-amber-50/60" : "border-stone-200 bg-white"
                }`}
              >
                <Clock className={`mt-0.5 size-4 shrink-0 ${a.tone === "danger" ? "text-red-600" : a.tone === "warning" ? "text-amber-600" : "text-stone-400"}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-stone-900">{a.label}</p>
                  <p className="truncate text-xs text-muted-foreground">{a.detail}</p>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">Ouvrir</Badge>
              </Link>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
