"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarRange,
  ClipboardList,
  Clock,
  DoorClosed,
  DoorOpen,
  Loader2,
  LogIn,
  LogOut,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Store,
  UserRound,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, formatTime, timeAgo } from "@/lib/utils";
import { useBusinessOrg } from "./use-orgs";

type BoutiqueJour = {
  id: string;
  name: string;
  statut: string;
  openedAt: string | null;
  openedByName: string | null;
  closedAt: string | null;
  employesPresents: string[];
  horaireDuJour: { openHour: number; closeHour: number } | null;
  alerte: string | null;
};

type EmployeJour = {
  id: string;
  name: string;
  poste: string | null;
  statut: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR";
  entreeAt: string | null;
  sortieAt: string | null;
  retardMinutes: number;
};

type DashboardData = {
  jour: string;
  boutiques: BoutiqueJour[];
  employesDuJour: EmployeJour[];
  compteurs: {
    boutiquesTotal: number;
    boutiquesOuvertes: number;
    employesPresents: number;
    employesTotal: number;
    retards: number;
    absences: number;
  };
  integrity: { total: number; intact: boolean; brokenAt: string | null };
  alertes: { id: string; title: string; body: string; createdAt: string; read: boolean }[];
};

type JournalScan = {
  id: string;
  serverTime: string;
  direction: string;
  result: string;
  reason: string | null;
  method: string;
  personName: string;
  uniteName: string | null;
  geoOk: boolean | null;
  retardMinutes: number | null;
  hasSelfie: boolean;
  scannerName: string | null;
};

const STATUT_EMPLOYE: Record<EmployeJour["statut"], { label: string; className: string }> = {
  PRESENT: { label: "Présent", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SORTI: { label: "Sorti", className: "bg-stone-100 text-stone-700 border-stone-200" },
  ABSENT: { label: "Absent", className: "bg-red-100 text-red-800 border-red-200" },
  A_VENIR: { label: "À venir", className: "bg-amber-100 text-amber-800 border-amber-200" },
};

const REASON_LABELS: Record<string, string> = {
  HORS_ZONE: "Hors zone GPS",
  SELFIE_REQUIS: "Selfie manquant",
  GPS_REQUIS: "GPS indisponible",
  QR_EXPIRE: "QR périmé",
  EMPLOYE_INCONNU: "Employé inconnu",
  EMPLOYE_INACTIF: "Employé désactivé",
};

function Compteur({ label, value, icon: Icon, accent }: { label: string; value: number | string; icon: React.ComponentType<{ className?: string }>; accent: string }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-center gap-3 px-4">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", accent)}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="text-2xl font-bold leading-tight">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function horaireLabel(h: { openHour: number; closeHour: number } | null): string {
  if (!h) return "Horaire non défini";
  return `${h.openHour}h – ${h.closeHour}h`;
}

export default function DashboardClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["PATRON", "MANAGER"]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("boutiques");

  // Journal
  const [journal, setJournal] = useState<JournalScan[]>([]);
  const [journalLoading, setJournalLoading] = useState(false);
  const [filtreUnite, setFiltreUnite] = useState<string>("all");
  const [filtreEmploye, setFiltreEmploye] = useState<string>("all");
  const [du, setDu] = useState(() => new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10));
  const [au, setAu] = useState(() => new Date().toISOString().slice(0, 10));
  const refreshJournalRef = useRef<() => void>(() => undefined);

  const loadDashboard = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/business/dashboard?orgId=${orgId}`);
      const json = (await res.json().catch(() => null)) as DashboardData | { error: string } | null;
      if (!res.ok || !json || "error" in json) return;
      setData(json);
    } catch {
      // Le poll suivant réessaiera silencieusement.
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  const loadJournal = useCallback(async () => {
    if (!orgId) return;
    setJournalLoading(true);
    try {
      const params = new URLSearchParams({ orgId, du, au });
      if (filtreUnite !== "all") params.set("uniteId", filtreUnite);
      if (filtreEmploye !== "all") params.set("employeId", filtreEmploye);
      const res = await fetch(`/api/business/journal?${params.toString()}`);
      const json = (await res.json().catch(() => null)) as { scans?: JournalScan[] } | null;
      if (res.ok && json?.scans) setJournal(json.scans);
    } catch {
      toast.error("Chargement du journal impossible");
    } finally {
      setJournalLoading(false);
    }
  }, [orgId, filtreUnite, filtreEmploye, du, au]);

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => void loadDashboard(), 10_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  useEffect(() => {
    refreshJournalRef.current = () => void loadJournal();
    if (tab === "journal") void loadJournal();
  }, [loadJournal, tab]);

  if (orgsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Card className="max-w-md py-6">
          <CardContent className="space-y-2 text-center">
            <ShieldAlert className="mx-auto size-10 text-amber-600" aria-hidden="true" />
            <h1 className="text-lg font-bold">Accès Smart Business</h1>
            <p className="text-sm text-muted-foreground">
              Aucune organisation Smart Business trouvée pour votre compte avec le rôle Patron ou Manager.
              Demandez au créateur de l&apos;organisation de vous ajouter.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const orgName = orgs.find((o) => o.id === orgId)?.name ?? "";

  return (
    <div className="min-h-screen bg-white pb-10">
      {/* En-tête */}
      <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-5xl px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                <Store className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-base font-extrabold leading-tight">Smart Business</h1>
                <p className="truncate text-xs text-muted-foreground">{orgName}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <nav aria-label="Sections du module" className="flex items-center gap-1.5">
                <Button asChild variant="outline" size="sm" className="h-9 gap-1.5">
                  <Link href="/business/employes">
                    <Users className="size-4" aria-hidden="true" />
                    Employés
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="h-9 gap-1.5">
                  <Link href="/business/paie">
                    <ReceiptText className="size-4" aria-hidden="true" />
                    Paie
                  </Link>
                </Button>
              </nav>
            </div>
          </div>
          {orgs.length > 1 ? (
            <div className="mt-2.5">
              <Select value={orgId} onValueChange={setOrgId}>
                <SelectTrigger aria-label="Changer d'organisation" className="h-9 w-full sm:w-72">
                  <SelectValue placeholder="Organisation" />
                </SelectTrigger>
                <SelectContent>
                  {orgs.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.name} ({o.roleLabel})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 pt-4">
        {/* Compteurs */}
        <section aria-label="Compteurs du jour" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Compteur label="Boutiques ouvertes" value={`${data?.compteurs.boutiquesOuvertes ?? 0}/${data?.compteurs.boutiquesTotal ?? 0}`} icon={DoorOpen} accent="bg-emerald-100 text-emerald-700" />
          <Compteur label="Employés présents" value={`${data?.compteurs.employesPresents ?? 0}/${data?.compteurs.employesTotal ?? 0}`} icon={Users} accent="bg-emerald-100 text-emerald-700" />
          <Compteur label="Retards du jour" value={data?.compteurs.retards ?? 0} icon={Clock} accent="bg-amber-100 text-amber-700" />
          <Compteur label="Absences du jour" value={data?.compteurs.absences ?? 0} icon={UserRound} accent="bg-red-100 text-red-700" />
        </section>

        {/* Dernières alertes */}
        {data && data.alertes.length > 0 ? (
          <section aria-label="Dernières alertes" className="space-y-2">
            <h2 className="text-sm font-bold text-stone-900">Dernières alertes</h2>
            {data.alertes.map((a) => (
              <Card key={a.id} className="border-amber-200 bg-amber-50 py-3">
                <CardContent className="flex items-start gap-2.5 px-4">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-amber-900">{a.title}</p>
                    <p className="text-xs text-amber-800/80">{a.body}</p>
                    <p className="mt-0.5 text-[11px] text-amber-700/70">{timeAgo(a.createdAt)}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        ) : null}

        {/* Onglets */}
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="boutiques" className="gap-1.5">
              <Store className="size-4" aria-hidden="true" />
              Boutiques
            </TabsTrigger>
            <TabsTrigger value="employes" className="gap-1.5">
              <Users className="size-4" aria-hidden="true" />
              Employés
            </TabsTrigger>
            <TabsTrigger value="journal" className="gap-1.5">
              <ClipboardList className="size-4" aria-hidden="true" />
              Journal
            </TabsTrigger>
          </TabsList>

          {/* Grille des boutiques */}
          <TabsContent value="boutiques" className="mt-3 space-y-3">
            {loading && !data ? (
              <div className="space-y-2">
                {[0, 1].map((i) => (
                  <div key={i} className="h-28 animate-pulse rounded-xl bg-stone-100" />
                ))}
              </div>
            ) : data && data.boutiques.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
                Aucune boutique pour le moment. Ajoutez vos boutiques depuis l&apos;écran Employés ou demandez au créateur de l&apos;organisation.
              </p>
            ) : (
              data?.boutiques.map((b) => {
                const ouverte = b.statut === "OUVERTE";
                const probleme = Boolean(b.alerte);
                return (
                  <Card
                    key={b.id}
                    className={cn(
                      "border-2 py-4 transition-colors",
                      ouverte ? "border-emerald-500 bg-emerald-50/60" : probleme ? "border-red-400 bg-red-50/60" : "border-stone-200"
                    )}
                  >
                    <CardContent className="space-y-2 px-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-base font-bold text-stone-900">{b.name}</h3>
                        <Badge
                          className={cn(
                            "shrink-0 gap-1",
                            ouverte ? "border-emerald-300 bg-emerald-600 text-white" : probleme ? "border-red-300 bg-red-600 text-white" : "border-stone-300 bg-stone-200 text-stone-700"
                          )}
                        >
                          {ouverte ? <DoorOpen className="size-3.5" aria-hidden="true" /> : <DoorClosed className="size-3.5" aria-hidden="true" />}
                          {ouverte ? "Ouverte" : "Fermée"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {ouverte && b.openedAt
                          ? `Ouverte à ${formatTime(b.openedAt)}${b.openedByName ? ` par ${b.openedByName}` : ""}`
                          : b.closedAt
                            ? `Fermée à ${formatTime(b.closedAt)}`
                            : "Pas encore ouverte aujourd'hui"}
                        {" · "}
                        {horaireLabel(b.horaireDuJour)}
                      </p>
                      {b.employesPresents.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {b.employesPresents.map((n) => (
                            <span key={n} className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                              {n}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-stone-500">Personne dans la boutique</p>
                      )}
                      {b.alerte ? (
                        <p className="flex items-center gap-1.5 rounded-lg bg-red-100 px-2.5 py-1.5 text-xs font-semibold text-red-800">
                          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                          {b.alerte}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })
            )}
            <p className="text-center text-[11px] text-muted-foreground">Actualisation automatique toutes les 10 secondes</p>
          </TabsContent>

          {/* Employés du jour */}
          <TabsContent value="employes" className="mt-3 space-y-2">
            {data && data.employesDuJour.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
                Aucun employé enregistré. Créez vos employés depuis l&apos;écran Employés.
              </p>
            ) : (
              data?.employesDuJour.map((e) => {
                const badge = STATUT_EMPLOYE[e.statut];
                return (
                  <Card key={e.id} className="py-3">
                    <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-stone-900">
                          {e.name}
                          {e.poste ? <span className="font-normal text-muted-foreground"> · {e.poste}</span> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {e.entreeAt ? (
                            <>
                              <LogIn className="mr-0.5 inline size-3" aria-hidden="true" />
                              {formatTime(e.entreeAt)}
                            </>
                          ) : (
                            "Pas d'entrée"
                          )}
                          {e.sortieAt ? (
                            <>
                              {" → "}
                              <LogOut className="mr-0.5 inline size-3" aria-hidden="true" />
                              {formatTime(e.sortieAt)}
                            </>
                          ) : null}
                        </p>
                      </div>
                      {e.retardMinutes > 0 ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                          Retard {e.retardMinutes} min
                        </span>
                      ) : null}
                      <Badge variant="outline" className={cn("shrink-0", badge.className)}>
                        {badge.label}
                      </Badge>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </TabsContent>

          {/* Journal unifié */}
          <TabsContent value="journal" className="mt-3 space-y-3">
            {data ? (
              <Card className="py-3">
                <CardContent className="flex flex-wrap items-center gap-2 px-4">
                  {data.integrity.intact ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                      <ShieldCheck className="size-3.5" aria-hidden="true" />
                      Journal infalsifiable — {data.integrity.total} scans, chaîne intacte
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">
                      <ShieldAlert className="size-3.5" aria-hidden="true" />
                      Chaîne rompue — vérification immédiate requise
                    </span>
                  )}
                </CardContent>
              </Card>
            ) : null}

            <Card className="py-3">
              <CardContent className="grid grid-cols-2 gap-2 px-4 sm:grid-cols-4">
                <Select value={filtreUnite} onValueChange={setFiltreUnite}>
                  <SelectTrigger aria-label="Filtrer par boutique" className="h-10">
                    <SelectValue placeholder="Boutique" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Toutes les boutiques</SelectItem>
                    {data?.boutiques.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filtreEmploye} onValueChange={setFiltreEmploye}>
                  <SelectTrigger aria-label="Filtrer par employé" className="h-10">
                    <SelectValue placeholder="Employé" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les employés</SelectItem>
                    {data?.employesDuJour.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input type="date" value={du} onChange={(e) => setDu(e.target.value)} aria-label="Date de début" className="h-10" />
                <Input type="date" value={au} onChange={(e) => setAu(e.target.value)} aria-label="Date de fin" className="h-10" />
              </CardContent>
            </Card>

            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">{journal.length} entrée(s) — refus inclus comme preuves anti-triche</p>
              <Button variant="outline" size="sm" onClick={() => refreshJournalRef.current()} className="h-9 gap-1.5">
                {journalLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
                Actualiser
              </Button>
            </div>

            {journalLoading && journal.length === 0 ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
                ))}
              </div>
            ) : journal.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
                Aucun scan sur cette période — les pointages et refus apparaîtront ici.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200">
                {journal.map((s) => {
                  const refuse = s.result === "REFUSED";
                  return (
                    <li key={s.id} className={cn("flex items-start gap-3 p-3", refuse && "bg-red-50/50")}>
                      <span
                        className={cn(
                          "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                          refuse ? "bg-red-100 text-red-700" : s.direction === "ENTRY" ? "bg-emerald-100 text-emerald-700" : "bg-stone-200 text-stone-600"
                        )}
                      >
                        {refuse ? (
                          <ShieldAlert className="size-4" aria-hidden="true" />
                        ) : s.direction === "ENTRY" ? (
                          <LogIn className="size-4" aria-hidden="true" />
                        ) : (
                          <LogOut className="size-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-stone-900">{s.personName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {s.uniteName ?? "Boutique"} · {formatTime(s.serverTime)} · {s.method === "QR_ROTATIF" ? "Pointeuse" : s.method === "QR_UNITE" ? "Téléphone" : s.method}
                          {s.scannerName ? ` · par ${s.scannerName}` : ""}
                        </p>
                        {refuse && s.reason ? (
                          <p className="mt-1 text-xs font-semibold text-red-700">Refusé : {REASON_LABELS[s.reason] ?? s.reason}</p>
                        ) : s.retardMinutes && s.retardMinutes > 0 ? (
                          <p className="mt-1 text-xs font-medium text-amber-700">Retard de {s.retardMinutes} min</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </TabsContent>
        </Tabs>

        {/* Accès patron aux autres écrans */}
        <section className="grid grid-cols-2 gap-3 pt-2">
          <Button asChild variant="outline" className="h-12 justify-start gap-2">
            <Link href="/business/employes">
              <Users className="size-4" aria-hidden="true" />
              Gérer les employés
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-12 justify-start gap-2">
            <Link href="/business/paie">
              <CalendarRange className="size-4" aria-hidden="true" />
              Paie du mois
            </Link>
          </Button>
        </section>
      </main>
    </div>
  );
}
