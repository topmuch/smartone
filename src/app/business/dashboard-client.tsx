"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  ClipboardList,
  Clock,
  DoorClosed,
  DoorOpen,
  Download,
  FileText,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  MapPinOff,
  RefreshCw,
  Settings,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cn,
  formatDate,
  formatDistance,
  formatDuree,
  formatNomPropre,
  formatTime,
  timeAgo,
} from "@/lib/utils";
import { useBusinessOrg } from "./use-orgs";
import ParametresClient from "./parametres-client";
import IndisponibiliteDialog, { type IndispoExistante } from "@/components/smartone/IndisponibiliteDialog";

type BoutiqueJour = {
  id: string;
  name: string;
  statut: string;
  openedAt: string | null;
  openedByName: string | null;
  closedAt: string | null;
  employesPresents: string[];
  horaireDuJour: { openHour: number; closeHour: number } | null;
  /** Jour de fermeture hebdomadaire (défini dans Paramètres) : scan refusé toute la journée. */
  fermeeAujourdhui: boolean;
  lat: number | null;
  lng: number | null;
  rayonM: number;
  alerte: string | null;
};

type EmployeJour = {
  id: string;
  name: string;
  poste: string | null;
  statut: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR" | "AUTORISE";
  entreeAt: string | null;
  sortieAt: string | null;
  retardMinutes: number;
  indispoId: string | null;
  indispoType: string | null;
  indispoLabel: string | null;
  indispoNote: string | null;
  horaire: { startHour: number; endHour: number } | null;
};

/** Scan enrichi : identique côté journal et côté alertes du jour. */
type ScanJournal = {
  id: string;
  serverTime: string;
  direction: string;
  result: string;
  reason: string | null;
  method: string;
  personName: string;
  employeId?: string;
  uniteName: string | null;
  uniteLat?: number | null;
  uniteLng?: number | null;
  geoOk: boolean | null;
  gpsLat: number | null;
  gpsLng: number | null;
  distanceM: number | null;
  retardMinutes: number | null;
  horsHoraire: boolean;
  dureeMinutes: number | null;
  supMinutes: number | null;
  hasSelfie: boolean;
  scannerName: string | null;
};

type DashboardData = {
  jour: string;
  boutiques: BoutiqueJour[];
  employesDuJour: EmployeJour[];
  scansAlertes: ScanJournal[];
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

/** Presets de période du journal : aujourd'hui, 7 derniers jours, mois courant. */
function periodePreset(kind: "jour" | "semaine" | "mois"): { du: string; au: string } {
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (kind === "jour") return { du: iso(today), au: iso(today) };
  if (kind === "semaine") return { du: iso(new Date(today.getTime() - 6 * 86_400_000)), au: iso(today) };
  return { du: iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))), au: iso(today) };
}

const STATUT_EMPLOYE: Record<EmployeJour["statut"], { label: string; className: string }> = {
  PRESENT: { label: "Présent", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SORTI: { label: "Sorti", className: "bg-stone-100 text-stone-700 border-stone-200" },
  ABSENT: { label: "Absent", className: "bg-red-100 text-red-800 border-red-200" },
  A_VENIR: { label: "À venir", className: "bg-amber-100 text-amber-800 border-amber-200" },
  // Jour autorisé (permission/congé/maladie/férié) : ni absent, ni alerté — libellé exact via indispoLabel.
  AUTORISE: { label: "Autorisé", className: "bg-violet-100 text-violet-800 border-violet-200" },
};

const REASON_LABELS: Record<string, string> = {
  HORS_ZONE: "Hors zone GPS",
  SELFIE_REQUIS: "Selfie manquant",
  GPS_REQUIS: "GPS indisponible",
  QR_EXPIRE: "QR périmé",
  EMPLOYE_INCONNU: "Employé inconnu",
  EMPLOYE_INACTIF: "Employé désactivé",
  BOUTIQUE_FERMEE: "Boutique fermée (hors horaires)",
};

type AlerteKind = "ouverte" | "fermee" | "probleme";

/** Couleur des alertes : ouverture normale = ✅ vert, fermeture = gris/bleu,
 *  problème réel (retard, absence, boutique non ouverte) = ⚠️ jaune/rouge. */
function alerteKind(title: string): AlerteKind {
  if (/toujours fermée|toujours pas ouverte|pas pointé|absence au pointage|chaîne rompue/i.test(title)) return "probleme";
  if (/fermée à/i.test(title)) return "fermee";
  if (/ouverte à/i.test(title)) return "ouverte";
  return "probleme";
}

const ALERTE_STYLES: Record<AlerteKind, { card: string; icon: React.ReactNode; title: string; body: string; time: string }> = {
  ouverte: {
    card: "border-emerald-200 bg-emerald-50",
    icon: <DoorOpen className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />,
    title: "text-emerald-900",
    body: "text-emerald-800/80",
    time: "text-emerald-700/70",
  },
  fermee: {
    card: "border-slate-200 bg-slate-50",
    icon: <DoorClosed className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />,
    title: "text-slate-800",
    body: "text-slate-600/90",
    time: "text-slate-500/80",
  },
  probleme: {
    card: "border-amber-300 bg-amber-50",
    icon: <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />,
    title: "text-amber-900",
    body: "text-amber-800/90",
    time: "text-amber-700/80",
  },
};

/** KPI multicolore : fond plein de la couleur du compteur, texte et icône
 *  blancs — même langage visuel que les autres dashboards SmartOne. */
function Compteur({ label, value, icon: Icon, color }: { label: string; value: number | string; icon: React.ComponentType<{ className?: string }>; color: string }) {
  return (
    <Card className="border-none p-5" style={{ backgroundColor: color }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold uppercase tracking-wide text-white/80">{label}</p>
          <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{value}</p>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
    </Card>
  );
}

/** Horaire du jour : « 9h – 18h ». L'API renvoie toujours l'horaire défini
 *  dans Employés & boutiques — « Horaire non défini » n'apparaît que si AUCUN
 *  horaire n'existe réellement (ni boutique, ni affectation). */
function horaireLabel(h: { openHour: number; closeHour: number } | null): string {
  if (!h) return "Aucun horaire planifié aujourd'hui";
  return `${h.openHour}h – ${h.closeHour}h`;
}

/** Statut GPS d'un scan : badge vert « GPS validé - 12 m » ou rouge « GPS refusé ». */
function gpsBadge(s: ScanJournal): { ok: boolean; label: string; clickable: boolean } | null {
  if (s.gpsLat != null && s.geoOk === true)
    return { ok: true, label: `GPS validé - ${formatDistance(s.distanceM)}`, clickable: true };
  if (s.gpsLat != null && s.geoOk === false)
    return { ok: false, label: `GPS refusé - ${formatDistance(s.distanceM ?? 0)}`, clickable: true };
  if (s.gpsLat == null && s.result === "REFUSED")
    return { ok: false, label: "GPS refusé", clickable: false };
  return null;
}

/** Statut selfie d'un scan : badge vert « Selfie validé » ou rouge « Selfie refusé ». */
function selfieBadge(s: ScanJournal): { ok: boolean; clickable: boolean } | null {
  if (s.result === "REFUSED") return { ok: false, clickable: false };
  if (s.hasSelfie) return { ok: true, clickable: true };
  return null;
}

/** Carte OSM centrée entre la position du scan et celle de la boutique. */
function osmEmbedUrl(lat: number, lng: number, bLat: number | null, bLng: number | null): string {
  const lats = [lat, ...(bLat != null ? [bLat] : [])];
  const lngs = [lng, ...(bLng != null ? [bLng] : [])];
  const pad = 0.0025;
  const minLat = Math.min(...lats) - pad;
  const maxLat = Math.max(...lats) + pad;
  const minLng = Math.min(...lngs) - pad;
  const maxLng = Math.max(...lngs) + pad;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng}%2C${minLat}%2C${maxLng}%2C${maxLat}&layer=mapnik&marker=${lat}%2C${lng}`;
}

/** Miniature selfie d'une alerte de pointage : photo chargée à la demande (lazy, une requête par scan). */
function SelfieThumb({ orgId, scanId, nom }: { orgId: string; scanId: string; nom: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let actif = true;
    fetch(`/api/business/journal/selfie?orgId=${orgId}&scanId=${scanId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { selfieUrl?: string } | null) => {
        if (actif) setUrl(j?.selfieUrl ?? null);
      })
      .catch(() => actif && setUrl(null));
    return () => {
      actif = false;
    };
  }, [orgId, scanId]);
  if (url) {
    return <img src={url} alt={`Selfie de pointage de ${formatNomPropre(nom)}`} className="size-11 shrink-0 rounded-full border border-stone-200 object-cover" />;
  }
  return (
    <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-stone-200 bg-stone-100">
      {url === undefined ? <Loader2 className="size-4 animate-spin text-stone-400" aria-hidden="true" /> : <Camera className="size-4 text-stone-400" aria-hidden="true" />}
    </span>
  );
}

export default function DashboardClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["PATRON", "MANAGER"]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("boutiques");

  // Journal
  const [journal, setJournal] = useState<ScanJournal[]>([]);
  const [journalLoading, setJournalLoading] = useState(false);
  const [filtreUnite, setFiltreUnite] = useState<string>("all");
  const [filtreEmploye, setFiltreEmploye] = useState<string>("all");
  const [du, setDu] = useState(() => periodePreset("semaine").du);
  const [au, setAu] = useState(() => periodePreset("semaine").au);
  // Selfies consultés (lazy : photo par photo via /api/business/journal/selfie)
  const [selfies, setSelfies] = useState<Record<string, string | null>>({});
  const [selfieOuvert, setSelfieOuvert] = useState<{ scanId: string; nom: string } | null>(null);
  // Détail d'un scan (alerte de pointage cliquée) + carte GPS
  const [scanDetail, setScanDetail] = useState<ScanJournal | null>(null);
  const [carte, setCarte] = useState<ScanJournal | null>(null);
  // Marquer Permission / Congé / Maladie / Jour férié pour un employé du jour
  const [indispoDialog, setIndispoDialog] = useState<{ employe: { id: string; name: string }; existante: IndispoExistante | null } | null>(null);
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
      const json = (await res.json().catch(() => null)) as { scans?: ScanJournal[] } | null;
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

  /** Charge le selfie d'un pointage à la demande (photo par photo, jamais dans la liste). */
  const chargerSelfie = useCallback(
    async (scanId: string) => {
      if (!orgId || selfies[scanId] !== undefined) return;
      setSelfies((prev) => ({ ...prev, [scanId]: null }));
      try {
        const res = await fetch(`/api/business/journal/selfie?orgId=${orgId}&scanId=${scanId}`);
        const json = (await res.json().catch(() => null)) as { selfieUrl?: string } | null;
        setSelfies((prev) => ({ ...prev, [scanId]: res.ok && json?.selfieUrl ? json.selfieUrl : null }));
      } catch {
        setSelfies((prev) => ({ ...prev, [scanId]: null }));
      }
    },
    [orgId, selfies]
  );

  /** Ouvre le détail d'un scan : charge sa photo en arrière-plan. */
  function ouvrirDetail(s: ScanJournal) {
    setScanDetail(s);
    if (s.hasSelfie) void chargerSelfie(s.id);
  }

  async function copierLienExport(format: "csv" | "pdf") {
    if (!orgId) return;
    const params = new URLSearchParams({ orgId, du, au, format });
    if (filtreUnite !== "all") params.set("uniteId", filtreUnite);
    if (filtreEmploye !== "all") params.set("employeId", filtreEmploye);
    window.open(`/api/business/export?${params.toString()}`, "_blank");
  }

  if (orgsLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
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

  // Agrégats de la période affichée (comptés sur les lignes chargées du journal).
  const agregats = {
    entrees: journal.filter((s) => s.result === "ACCEPTED" && s.direction === "ENTRY").length,
    sorties: journal.filter((s) => s.result === "ACCEPTED" && s.direction === "EXIT").length,
    refus: journal.filter((s) => s.result === "REFUSED").length,
    retards: journal.filter((s) => s.result === "ACCEPTED" && s.direction === "ENTRY" && (s.retardMinutes ?? 0) > 0).length,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-6">
      {/* En-tête — même gabarit que le tableau de bord syndic */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tableau de bord</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {orgName} — boutiques, pointages et alertes du jour, actualisés en direct.
          </p>
        </div>
        {orgs.length > 1 ? (
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger aria-label="Changer d'organisation" className="h-11 w-full sm:w-72">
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
        ) : null}
      </div>

      {/* Onglets */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid w-full grid-cols-4">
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
          <TabsTrigger value="parametres" className="gap-1.5">
            <Settings className="size-4" aria-hidden="true" />
            Paramètres
          </TabsTrigger>
        </TabsList>

        {/* Grille des boutiques — les compteurs et alertes du jour n'apparaissent QUE ici */}
        <TabsContent value="boutiques" className="mt-3 space-y-3">
          <section aria-label="Compteurs du jour" className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Compteur label="Boutiques ouvertes" value={`${data?.compteurs.boutiquesOuvertes ?? 0}/${data?.compteurs.boutiquesTotal ?? 0}`} icon={DoorOpen} color="#14532D" />
            <Compteur label="Employés présents" value={`${data?.compteurs.employesPresents ?? 0}/${data?.compteurs.employesTotal ?? 0}`} icon={Users} color="#1D4ED8" />
            <Compteur label="Retards du jour" value={data?.compteurs.retards ?? 0} icon={Clock} color="#D97706" />
            <Compteur label="Absences non autorisées" value={data?.compteurs.absences ?? 0} icon={UserRound} color="#DC2626" />
          </section>

          {/* Dernières alertes — vert = ouverture normale, gris = fermeture, jaune/rouge = problème */}
          {data && data.alertes.length > 0 ? (
            <section aria-label="Dernières alertes" className="space-y-2">
              <h2 className="text-sm font-bold">Dernières alertes</h2>
              {data.alertes.map((a) => {
                const st = ALERTE_STYLES[alerteKind(a.title)];
                // Les alertes absence / ouverture arrivent déjà préfixées (⚠️ / 🚨) — pas de double emoji.
                const prefixe =
                  alerteKind(a.title) === "ouverte"
                    ? "✅ "
                    : alerteKind(a.title) === "probleme" && !/^[⚠️🚨]/u.test(a.title)
                      ? "⚠️ "
                      : "";
                return (
                  <Card key={a.id} className={cn("py-3", st.card)}>
                    <CardContent className="flex items-start gap-2.5 px-4">
                      {st.icon}
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-sm font-semibold", st.title)}>
                          {prefixe}
                          {a.title}
                        </p>
                        <p className={cn("text-xs", st.body)}>{a.body}</p>
                        <p className={cn("mt-0.5 text-[11px]", st.time)}>{timeAgo(a.createdAt)}</p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ) : null}

          {/* Alertes de pointage du jour : photo miniature + statut GPS, clic = détail du scan */}
          {data && data.scansAlertes.length > 0 ? (
            <section aria-label="Alertes de pointage" className="space-y-2">
              <h2 className="text-sm font-bold">Pointages du jour</h2>
              {data.scansAlertes.map((s) => {
                const refuse = s.result === "REFUSED";
                const gps = gpsBadge(s);
                const selfie = selfieBadge(s);
                return (
                  <Card
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => ouvrirDetail(s)}
                    onKeyDown={(e) => e.key === "Enter" && ouvrirDetail(s)}
                    className={cn(
                      "cursor-pointer py-2.5 transition-colors hover:border-emerald-400",
                      refuse && "border-red-200 bg-red-50/60"
                    )}
                  >
                    <CardContent className="flex items-center gap-3 px-4">
                      {/* Miniature selfie (lazy : photo réelle chargée à la demande) */}
                      {s.hasSelfie ? (
                        <SelfieThumb orgId={orgId} scanId={s.id} nom={s.personName} />
                      ) : (
                        <span className={cn(
                          "flex size-11 shrink-0 items-center justify-center rounded-full",
                          refuse ? "bg-red-100 text-red-600" : s.direction === "ENTRY" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"
                        )}>
                          {refuse ? <ShieldAlert className="size-4" aria-hidden="true" /> : s.direction === "ENTRY" ? <LogIn className="size-4" aria-hidden="true" /> : <LogOut className="size-4" aria-hidden="true" />}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{formatNomPropre(s.personName)}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {refuse ? (
                            <span className="font-semibold text-red-700">⚠️ Pointage refusé : {REASON_LABELS[s.reason ?? ""] ?? s.reason}</span>
                          ) : (
                            <>
                              {s.direction === "ENTRY" ? "Entrée à " : "Sortie à "}
                              <span className="font-semibold text-foreground">{formatTime(s.serverTime)}</span>
                              {s.uniteName ? ` · ${s.uniteName}` : ""}
                              {s.horsHoraire ? (
                                <span className="ml-1 font-semibold text-red-700">⚠️ Arrivée hors horaire</span>
                              ) : s.retardMinutes && s.retardMinutes > 0 ? (
                                <span className="ml-1 font-semibold text-amber-700">⚠️ Retard de {formatDuree(s.retardMinutes)}</span>
                              ) : null}
                            </>
                          )}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              refuse
                                ? "border-red-200 bg-red-50 text-red-700"
                                : s.direction === "ENTRY"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-slate-200 bg-slate-100 text-slate-600"
                            )}
                          >
                            {refuse ? "❌ Refusé" : s.direction === "ENTRY" ? "✅ Entrée" : "✅ Sortie"} · {formatTime(s.serverTime)}
                          </span>
                          {gps ? (
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                gps.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"
                              )}
                            >
                              {gps.ok ? "✅ " : "❌ "}
                              {gps.label}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ) : null}

          {loading && !data ? (
            <div className="space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
              ))}
            </div>
          ) : data && data.boutiques.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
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
                    ouverte
                      ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30"
                      : probleme
                        ? "border-red-400 bg-red-50/60 dark:bg-red-950/30"
                        : "border-border"
                  )}
                >
                  <CardContent className="space-y-2 px-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-base font-bold">{b.name}</h3>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          className={cn(
                            "gap-1",
                            ouverte ? "border-emerald-300 bg-emerald-600 text-white" : probleme ? "border-red-300 bg-red-600 text-white" : "border-stone-300 bg-stone-200 text-stone-700"
                          )}
                        >
                          {ouverte ? <DoorOpen className="size-3.5" aria-hidden="true" /> : <DoorClosed className="size-3.5" aria-hidden="true" />}
                          {ouverte ? "Ouverte" : "Fermée"}
                        </Badge>
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-8"
                          aria-label={`Paramètres de la boutique ${b.name}`}
                          title="Paramètres de la boutique (localisation, rayon)"
                          onClick={() => setTab("parametres")}
                        >
                          <Settings className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {ouverte && b.openedAt
                        ? `Ouverte à ${formatTime(b.openedAt)}${b.openedByName ? ` par ${formatNomPropre(b.openedByName)}` : ""}`
                        : b.closedAt
                          ? `Fermée à ${formatTime(b.closedAt)}`
                          : "Pas encore ouverte aujourd'hui"}
                      {" · "}
                      {b.fermeeAujourdhui ? "Fermée aujourd'hui (jour de fermeture)" : horaireLabel(b.horaireDuJour)}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {b.lat != null && b.lng != null ? (
                        <>
                          <MapPin className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                          Pointage GPS actif — refus au-delà de {b.rayonM} m
                        </>
                      ) : (
                        <>
                          <MapPinOff className="size-3.5 shrink-0" aria-hidden="true" />
                          Pointage sans contrôle GPS — à configurer dans Paramètres
                        </>
                      )}
                    </p>
                    {b.employesPresents.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {b.employesPresents.map((n) => (
                          <span key={n} className="rounded-full border border-emerald-200 bg-card px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                            {formatNomPropre(n)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">Personne dans la boutique</p>
                    )}
                    {b.alerte ? (
                      <p className="flex items-center gap-1.5 rounded-lg bg-red-100 px-2.5 py-1.5 text-xs font-semibold text-red-800">
                        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                        ⚠️ {b.name} {b.alerte.toLowerCase()}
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
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Aucun employé enregistré. Créez vos employés depuis l&apos;écran Employés.
            </p>
          ) : (
            data?.employesDuJour.map((e) => {
              const badge = STATUT_EMPLOYE[e.statut];
              const autorise = e.statut === "AUTORISE";
              return (
                <Card key={e.id} className={cn("py-3", autorise && "border-violet-200 bg-violet-50/40")}>
                  <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">
                        {formatNomPropre(e.name)}
                        {e.poste ? <span className="font-normal text-muted-foreground"> · {e.poste}</span> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {e.horaire ? `Horaire ${e.horaire.startHour}h – ${e.horaire.endHour}h · ` : ""}
                        {e.entreeAt ? (
                          <>
                            <LogIn className="mr-0.5 inline size-3" aria-hidden="true" />
                            {formatTime(e.entreeAt)}
                          </>
                        ) : autorise ? (
                          "Jour autorisé — pas de pointage attendu"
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
                      {autorise && e.indispoNote ? (
                        <p className="mt-0.5 text-xs italic text-violet-700">« {e.indispoNote} »</p>
                      ) : null}
                    </div>
                    {e.retardMinutes > 0 ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                        Retard {formatDuree(e.retardMinutes)}
                      </span>
                    ) : null}
                    <Badge variant="outline" className={cn("shrink-0", badge.className)}>
                      {autorise ? (e.indispoLabel ?? "Autorisé") : badge.label}
                    </Badge>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn("h-8 gap-1.5", autorise && "border-violet-300 text-violet-800")}
                      aria-label={`Marquer permission, congé, maladie ou jour férié pour ${formatNomPropre(e.name)}`}
                      onClick={() =>
                        setIndispoDialog({
                          employe: { id: e.id, name: e.name },
                          existante: e.indispoId
                            ? { id: e.indispoId, type: e.indispoType ?? "PERMISSION", note: e.indispoNote, date: data?.jour ?? new Date().toISOString().slice(0, 10) }
                            : null,
                        })
                      }
                    >
                      <CalendarClock className="size-3.5" aria-hidden="true" />
                      {autorise ? "Modifier" : "Marquer"}
                    </Button>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Paramètres — localisation des boutiques (géofence du pointage) */}
        <TabsContent value="parametres" className="mt-3">
          <ParametresClient orgId={orgId} role={orgs.find((o) => o.id === orgId)?.role ?? "MANAGER"} />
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
            <CardContent className="space-y-2 px-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                        {formatNomPropre(e.name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input type="date" value={du} onChange={(e) => setDu(e.target.value)} aria-label="Date de début" className="h-10" />
                <Input type="date" value={au} onChange={(e) => setAu(e.target.value)} aria-label="Date de fin" className="h-10" />
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Périodes rapides">
                {([
                  { kind: "jour" as const, label: "Aujourd'hui" },
                  { kind: "semaine" as const, label: "7 derniers jours" },
                  { kind: "mois" as const, label: "Ce mois" },
                ]).map((p) => {
                  const preset = periodePreset(p.kind);
                  const actif = du === preset.du && au === preset.au;
                  return (
                    <button
                      key={p.kind}
                      type="button"
                      aria-pressed={actif}
                      onClick={() => {
                        setDu(preset.du);
                        setAu(preset.au);
                      }}
                      className={cn(
                        "h-8 rounded-full border px-3 text-xs font-semibold transition-colors",
                        actif ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{journal.length} entrée(s) — refus inclus comme preuves anti-triche</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void copierLienExport("csv")} className="h-9 gap-1.5">
                <Download className="size-4" aria-hidden="true" />
                Excel (CSV)
              </Button>
              <Button variant="outline" size="sm" onClick={() => void copierLienExport("pdf")} className="h-9 gap-1.5">
                <FileText className="size-4" aria-hidden="true" />
                PDF
              </Button>
              <Button variant="outline" size="sm" onClick={() => refreshJournalRef.current()} className="h-9 gap-1.5">
                {journalLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
                Actualiser
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Récapitulatif de la période">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{agregats.entrees} entrée(s)</p>
            <p className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700">{agregats.sorties} sortie(s)</p>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{agregats.retards} retard(s)</p>
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">{agregats.refus} refus anti-triche</p>
          </div>

          {journalLoading && journal.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />
              ))}
            </div>
          ) : journal.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Aucun scan sur cette période — les pointages et refus apparaîtront ici.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {journal.map((s) => {
                const refuse = s.result === "REFUSED";
                const gps = gpsBadge(s);
                const selfie = selfieBadge(s);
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
                      <p className="truncate text-sm font-semibold">{formatNomPropre(s.personName)}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {s.uniteName ?? "Boutique"} · {formatDate(s.serverTime)} {formatTime(s.serverTime)} · {s.method === "QR_ROTATIF" ? "Pointeuse" : s.method === "QR_UNITE" ? "Téléphone (QR boutique)" : s.method}
                        {s.scannerName ? ` · par ${formatNomPropre(s.scannerName)}` : ""}
                      </p>
                      {refuse && s.reason ? (
                        <p className="mt-1 text-xs font-semibold text-red-700">Refusé : {REASON_LABELS[s.reason] ?? s.reason}</p>
                      ) : s.horsHoraire ? (
                        <p className="mt-1 text-xs font-bold text-red-700">⚠️ Arrivée hors horaire</p>
                      ) : s.retardMinutes && s.retardMinutes > 0 ? (
                        <p className="mt-1 text-xs font-medium text-amber-700">Retard de {formatDuree(s.retardMinutes)}</p>
                      ) : null}
                      {/* Ligne de sortie : durée travaillée du jour + heures sup */}
                      {s.direction === "EXIT" && s.result === "ACCEPTED" && s.dureeMinutes != null ? (
                        <p className="mt-1 text-xs font-medium text-stone-700">
                          Durée : <span className="font-bold">{formatDuree(s.dureeMinutes)}</span>
                          {s.supMinutes != null && s.supMinutes > 0 ? (
                            <span className="ml-2 text-emerald-700">Sup : {formatDuree(s.supMinutes)}</span>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {/* Badge Selfie : vert validé / rouge refusé — clic = photo en grand */}
                      {selfie ? (
                        selfie.ok ? (
                          <button
                            type="button"
                            aria-label={`Voir le selfie de ${formatNomPropre(s.personName)}`}
                            onClick={() => {
                              setSelfieOuvert({ scanId: s.id, nom: formatNomPropre(s.personName) });
                              void chargerSelfie(s.id);
                            }}
                            className="flex h-8 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:border-emerald-400"
                          >
                            <Camera className="size-3.5" aria-hidden="true" />
                            ✅ Selfie validé
                          </button>
                        ) : (
                          <span className="flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700">
                            <Camera className="size-3.5" aria-hidden="true" />
                            ❌ Selfie refusé
                          </span>
                        )
                      ) : null}
                      {/* Badge GPS : vert validé / rouge refusé — clic = carte des positions */}
                      {gps ? (
                        gps.clickable ? (
                          <button
                            type="button"
                            aria-label={`Voir la carte de la position de ${formatNomPropre(s.personName)}`}
                            onClick={() => setCarte(s)}
                            className={cn(
                              "flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors",
                              gps.ok
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400"
                                : "border-red-200 bg-red-50 text-red-800 hover:border-red-400"
                            )}
                          >
                            <MapPin className="size-3.5" aria-hidden="true" />
                            {gps.ok ? "✅ " : "❌ "}
                            {gps.label}
                          </button>
                        ) : (
                          <span className="flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700">
                            <MapPinOff className="size-3.5" aria-hidden="true" />
                            ❌ {gps.label}
                          </span>
                        )
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialog détail du scan (alerte de pointage cliquée) : photo + GPS + horodatage */}
      <Dialog open={scanDetail !== null} onOpenChange={(v) => !v && setScanDetail(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pointage de {scanDetail ? formatNomPropre(scanDetail.personName) : ""}</DialogTitle>
            <DialogDescription>
              Scan horodaté par le serveur et scellé dans le journal infalsifiable.
            </DialogDescription>
          </DialogHeader>
          {scanDetail ? (
            <div className="space-y-3">
              {scanDetail.hasSelfie ? (
                selfies[scanDetail.id] ? (
                  <img src={selfies[scanDetail.id]!} alt={`Selfie de pointage de ${formatNomPropre(scanDetail.personName)}`} className="w-full rounded-xl border border-stone-200" />
                ) : (
                  <div className="flex h-56 items-center justify-center rounded-xl bg-stone-100">
                    <Loader2 className="size-7 animate-spin text-stone-400" aria-hidden="true" />
                  </div>
                )
              ) : (
                <p className="flex items-center justify-center gap-2 rounded-xl bg-red-50 px-3 py-6 text-sm font-semibold text-red-700">
                  <Camera className="size-4" aria-hidden="true" />
                  ❌ Aucun selfie — pointage refusé sans photo
                </p>
              )}
              <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm">
                <p className="flex items-center gap-2">
                  {scanDetail.result === "REFUSED" ? (
                    <span className="font-bold text-red-700">❌ Pointage refusé : {REASON_LABELS[scanDetail.reason ?? ""] ?? scanDetail.reason}</span>
                  ) : (
                    <span className="font-bold">
                      {scanDetail.direction === "ENTRY" ? "✅ Entrée" : "✅ Sortie"} à {formatTime(scanDetail.serverTime)}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{formatDate(scanDetail.serverTime)} · {scanDetail.uniteName ?? "Boutique"} · {scanDetail.method === "QR_ROTATIF" ? "Pointeuse" : "Téléphone (QR boutique)"}</p>
                {scanDetail.horsHoraire ? (
                  <p className="text-xs font-bold text-red-700">⚠️ Arrivée hors horaire (au-delà de 2 h après l&apos;ouverture)</p>
                ) : scanDetail.retardMinutes && scanDetail.retardMinutes > 0 ? (
                  <p className="text-xs font-semibold text-amber-700">⚠️ Retard de {formatDuree(scanDetail.retardMinutes)}</p>
                ) : null}
                {(() => {
                  const gps = gpsBadge(scanDetail);
                  return gps ? (
                    <p className={cn("text-xs font-semibold", gps.ok ? "text-emerald-700" : "text-red-700")}>
                      {gps.ok ? "✅ " : "❌ "}
                      {gps.label}
                    </p>
                  ) : null;
                })()}
                {scanDetail.gpsLat != null && scanDetail.gpsLng != null ? (
                  <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => { setCarte(scanDetail); setScanDetail(null); }}>
                    <MapPin className="size-3.5" aria-hidden="true" />
                    Voir sur la carte
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Dialog carte GPS : position exacte du scan + position de la boutique */}
      <Dialog open={carte !== null} onOpenChange={(v) => !v && setCarte(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Position du pointage — {carte ? formatNomPropre(carte.personName) : ""}</DialogTitle>
            <DialogDescription>
              La carte montre la position exacte du scan et la position de la boutique.
            </DialogDescription>
          </DialogHeader>
          {carte && carte.gpsLat != null && carte.gpsLng != null ? (
            <div className="space-y-3">
              <iframe
                title={`Carte de la position de ${formatNomPropre(carte.personName)}`}
                src={osmEmbedUrl(carte.gpsLat, carte.gpsLng, carte.uniteLat ?? null, carte.uniteLng ?? null)}
                className="h-72 w-full rounded-xl border border-stone-200"
                loading="lazy"
              />
              <div className="space-y-1 text-xs">
                <p className="font-semibold">📍 Position du scan : {carte.gpsLat.toFixed(5)}, {carte.gpsLng.toFixed(5)}</p>
                {carte.uniteLat != null && carte.uniteLng != null ? (
                  <p className="font-semibold">🏪 Boutique ({carte.uniteName ?? ""}) : {carte.uniteLat.toFixed(5)}, {carte.uniteLng.toFixed(5)}</p>
                ) : null}
                {carte.distanceM != null ? (
                  <p className={cn("font-semibold", carte.geoOk ? "text-emerald-700" : "text-red-700")}>
                    Distance : {formatDistance(carte.distanceM)}
                    {carte.geoOk ? " — dans la zone" : " — hors zone"}
                  </p>
                ) : null}
              </div>
              <a
                href={`https://www.google.com/maps/dir/?api=1&origin=${carte.gpsLat},${carte.gpsLng}&destination=${carte.uniteLat ?? carte.gpsLat},${carte.uniteLng ?? carte.gpsLng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <MapPin className="size-4" aria-hidden="true" />
                Ouvrir dans Google Maps
              </a>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Dialog selfie du pointage (preuve photo) */}
      <Dialog open={selfieOuvert !== null} onOpenChange={(v) => !v && setSelfieOuvert(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Selfie de {selfieOuvert?.nom}</DialogTitle>
            <DialogDescription>Photo prise au moment du pointage, horodatée par le serveur et scellée dans le journal.</DialogDescription>
          </DialogHeader>
          {selfieOuvert && selfies[selfieOuvert.scanId] ? (
            <img src={selfies[selfieOuvert.scanId]!} alt={`Selfie de pointage de ${selfieOuvert.nom}`} className="w-full rounded-xl border border-stone-200" />
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl bg-stone-100">
              <Loader2 className="size-7 animate-spin text-stone-400" aria-hidden="true" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Permission / Congé / Maladie / Jour férié (bouton « Marquer » par employé) */}
      <IndisponibiliteDialog
        orgId={orgId}
        employe={indispoDialog?.employe ?? null}
        open={indispoDialog !== null}
        onOpenChange={(v) => !v && setIndispoDialog(null)}
        existante={indispoDialog?.existante ?? null}
        onSaved={() => void loadDashboard()}
      />
    </div>
  );
}
