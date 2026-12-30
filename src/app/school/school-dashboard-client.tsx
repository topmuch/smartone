"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BadgeCheck,
  BookOpen,
  CalendarClock,
  Car,
  CheckCircle2,
  FileDown,
  Link2Off,
  LogOut,
  Mic,
  PauseCircle,
  Save,
  ScanLine,
  ShieldCheck,
  ShieldX,
  Siren,
  Square,
  Thermometer,
  UserX,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import {
  AudioRecorder,
  fetchSchoolOrgs,
  formatDateDakar,
  formatHeureDakar,
  loadStoredOrgId,
  storeOrgId,
  type SchoolOrg,
} from "./school-client";

type EleveRow = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  statut: "ABSENT" | "PRESENT" | "RETARD" | "SORTI";
  statutDetail?: string;
  retardMin?: number;
  heureEntree?: string | null;
  motifAbsence?: string | null;
  entreeAt: string | null;
  sortieAt: string | null;
  declareAbsence: boolean;
};

type DashboardData = {
  date: string;
  classes: { classeId: string; classeName: string; eleves: EleveRow[] }[];
  compteurs: { total: number; presents: number; absents: number; sortis: number };
  integrity: { total: number; intact: boolean; brokenAt: string | null };
};

type JournalLigne = {
  id: string;
  serverTime: string;
  direction: string;
  personName: string;
  result: string;
  reason: string | null;
  scannerName: string | null;
  method: string;
  payloadHash: string | null;
  prevHash: string | null;
  classeName: string | null;
};

type MessageVocal = {
  id: string;
  title: string | null;
  durationSec: number;
  fileUrl: string;
  broadcast: string;
  targetLabel: string;
  listenedCount: number;
  createdAt: string;
  reponses: { id: string; senderName: string; durationSec: number; fileUrl: string; createdAt: string }[];
};

type HoraireJourDto = { day: number; label: string; ouvert: boolean; ouverture: string; fermeture: string };

type HorairesData = {
  horaires: {
    jours: HoraireJourDto[];
    delaiBasculeMin: number;
    toleranceMin: number;
    /** true → heure fixe configurée ; false → alerte à début des cours + tolérance. */
    alerteFixe: boolean;
    alerteHour: number;
    alerteMinute: number;
    contactPhone: string | null;
  };
  classes: { id: string; name: string; horaires: { ouverture: string; fermeture: string } | null }[];
};

type AlerteNonArriveDto = {
  id: string;
  eleveId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  classeName: string;
  statut: "OUVERTE" | "JUSTIFIEE" | "ARRIVEE";
  motif: string | null;
  motifLabel: string | null;
  note: string | null;
  /** Message vocal de justification envoyé par le parent depuis sa PWA. */
  justifAudioUrl: string | null;
  triggeredAt: string;
  resolvedAt: string | null;
};

const STATUT_ALERTE_LABELS: Record<AlerteNonArriveDto["statut"], string> = {
  OUVERTE: "Absence non justifiée",
  JUSTIFIEE: "Justifiée par le parent",
  ARRIVEE: "Alerte levée — arrivé",
};

const STATUT_LABELS: Record<string, string> = {
  ABSENT: "Absent",
  PRESENT: "Présent",
  RETARD: "En retard",
  SORTI: "Sorti",
};

function StatCard({
  label,
  value,
  icon: Icon,
  accent,
  valueClass,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  valueClass?: string;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className={cn("mt-1.5 text-3xl font-bold tracking-tight", valueClass)}>{value}</p>
        </div>
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${accent}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </Card>
  );
}

function StatutBadge({ eleve }: { eleve: EleveRow }) {
  if (eleve.declareAbsence) return <Badge className="bg-amber-100 text-amber-800 border-amber-200">Absence déclarée</Badge>;
  const cls =
    eleve.statut === "PRESENT"
      ? "bg-emerald-100 text-emerald-800 border-emerald-200"
      : eleve.statut === "RETARD"
        ? "bg-yellow-100 text-yellow-800 border-yellow-300"
        : eleve.statut === "SORTI"
          ? "bg-stone-100 text-stone-700 border-stone-200"
          : "bg-red-100 text-red-700 border-red-200";
  const retardSuffix =
    eleve.statut === "RETARD" && eleve.retardMin ? ` (+${eleve.retardMin} min)` : "";
  return <Badge className={cls}>{STATUT_LABELS[eleve.statut] ?? eleve.statut}{retardSuffix}</Badge>;
}

function PhotoAvatar({ photoUrl, name, size = "size-10" }: { photoUrl: string | null; name: string; size?: string }) {
  if (photoUrl) {
    return (
      <img src={photoUrl} alt={`Photo de ${name}`} className={cn(size, "shrink-0 rounded-full object-cover ring-1 ring-stone-200")} />
    );
  }
  return (
    <span className={cn(size, "flex shrink-0 items-center justify-center rounded-full bg-stone-200 text-xs font-bold text-stone-600")}>
      {initials(name)}
    </span>
  );
}

export default function SchoolDashboardClient({ userName }: { userName: string }) {
  const router = useRouter();
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // Journal
  const [classeFilter, setClasseFilter] = useState("ALL");
  const [eleveFilter, setEleveFilter] = useState("ALL");
  const [lignes, setLignes] = useState<JournalLigne[]>([]);
  const [journalLoading, setJournalLoading] = useState(false);

  // Messagerie vocale
  const [messages, setMessages] = useState<MessageVocal[]>([]);
  const [msgTitle, setMsgTitle] = useState("");
  const [broadcast, setBroadcast] = useState<"ALL" | "UNITE" | "ELEVE">("ALL");
  const [targetId, setTargetId] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [sending, setSending] = useState(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Emplois du temps (directeur) + rapports PDF
  const [horairesData, setHorairesData] = useState<HorairesData | null>(null);
  const [horairesSaving, setHorairesSaving] = useState(false);
  const [classeHorairesState, setClasseHorairesState] = useState<Record<string, { enabled: boolean; ouverture: string; fermeture: string }>>({});
  const [rapportPeriode, setRapportPeriode] = useState<"jour" | "semaine" | "mois" | "annee">("semaine");
  const [rapportDate, setRapportDate] = useState("");
  const [rapportClasse, setRapportClasse] = useState("ALL");

  // Sécurité écran : rôles DIRECTEUR / ENSEIGNANT d'une école, sinon retour accueil.
  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["DIRECTEUR", "ENSEIGNANT"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé aux membres d'une école (directeur ou enseignant).");
        router.replace("/");
        return;
      }
      setOrgs(list);
      const stored = loadStoredOrgId();
      const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
      if (initial) setOrgId(initial.organisation.id);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const loadDashboard = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/school/dashboard?orgId=${id}`);
      if (res.ok) setData((await res.json()) as DashboardData);
    } catch {
      // Polling silencieux : la prochaine tentative rafraîchira les données.
    } finally {
      setLoading(false);
    }
  }, []);

  // Alertes « enfant non arrivé » — rafraîchies avec le polling du dashboard
  const [alertesData, setAlertesData] = useState<{
    compteurs: { ouvertes: number; justifiees: number; arrivees: number };
    alertes: AlerteNonArriveDto[];
  } | null>(null);
  const loadAlertes = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/school/alertes?orgId=${id}`);
      if (res.ok) {
        const json = (await res.json()) as {
          compteurs: { ouvertes: number; justifiees: number; arrivees: number };
          alertes: AlerteNonArriveDto[];
        };
        setAlertesData(json);
      }
    } catch {
      // Silencieux : le panneau alertes n'est pas bloquant.
    }
  }, []);

  // Temps réel : polling 10 s (dashboard + alertes « enfant non arrivé »)
  useEffect(() => {
    if (!orgId) return;
    setLoading(true);
    void loadDashboard(orgId);
    void loadAlertes(orgId);
    const timer = setInterval(() => {
      void loadDashboard(orgId);
      void loadAlertes(orgId);
    }, 10_000);
    return () => clearInterval(timer);
  }, [orgId, loadDashboard, loadAlertes]);

  const loadJournal = useCallback(async () => {
    if (!orgId) return;
    setJournalLoading(true);
    try {
      const params = new URLSearchParams({ orgId, limit: "150" });
      if (classeFilter !== "ALL") params.set("classeId", classeFilter);
      if (eleveFilter !== "ALL") params.set("eleveId", eleveFilter);
      const res = await fetch(`/api/school/journal?${params.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as { lignes: JournalLigne[] };
        setLignes(json.lignes);
      }
    } finally {
      setJournalLoading(false);
    }
  }, [orgId, classeFilter, eleveFilter]);

  const loadMessages = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/school/messages-vocaux?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as { messages: MessageVocal[] };
        setMessages(json.messages);
      }
    } catch {
      // Silencieux.
    }
  }, [orgId]);

  const loadHoraires = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/school/horaires?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as HorairesData;
        setHorairesData(json);
        const st: Record<string, { enabled: boolean; ouverture: string; fermeture: string }> = {};
        for (const c of json.classes) {
          st[c.id] = c.horaires
            ? { enabled: true, ouverture: c.horaires.ouverture, fermeture: c.horaires.fermeture }
            : { enabled: false, ouverture: "08:00", fermeture: "17:00" };
        }
        setClasseHorairesState(st);
      }
    } catch {
      // Silencieux.
    }
  }, [orgId]);

  const allEleves = useMemo(() => {
    if (!data) return [];
    return data.classes.flatMap((c) => c.eleves.map((e) => ({ ...e, classeName: c.classeName })));
  }, [data]);

  const currentOrg = orgs.find((o) => o.organisation.id === orgId);
  const isDirecteur = currentOrg?.role !== "ENSEIGNANT";

  useEffect(() => {
    if (orgId && isDirecteur) void loadHoraires();
  }, [orgId, isDirecteur, loadHoraires]);

  function updateJour(day: number, patch: Partial<HoraireJourDto>) {
    setHorairesData((prev) =>
      prev
        ? {
            ...prev,
            horaires: {
              ...prev.horaires,
              jours: prev.horaires.jours.map((j) => (j.day === day ? { ...j, ...patch } : j)),
            },
          }
        : prev
    );
  }

  async function saveHoraires() {
    if (!orgId || !horairesData) return;
    for (const j of horairesData.horaires.jours) {
      if (j.ouvert && (!/^\d{2}:\d{2}$/.test(j.ouverture) || !/^\d{2}:\d{2}$/.test(j.fermeture))) {
        toast.error(`Horaires invalides pour le ${j.label}.`);
        return;
      }
    }
    setHorairesSaving(true);
    try {
      const jours: Record<string, { ouvert: boolean; ouverture?: string; fermeture?: string }> = {};
      for (const j of horairesData.horaires.jours) {
        jours[String(j.day)] = j.ouvert ? { ouvert: true, ouverture: j.ouverture, fermeture: j.fermeture } : { ouvert: false };
      }
      const classeHoraires = horairesData.classes.map((c) => {
        const st = classeHorairesState[c.id];
        return st?.enabled
          ? { classeId: c.id, ouverture: st.ouverture, fermeture: st.fermeture }
          : { classeId: c.id, ouverture: null, fermeture: null };
      });
      const res = await fetch("/api/school/horaires", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          jours,
          delaiBasculeMin: horairesData.horaires.delaiBasculeMin,
          toleranceMin: horairesData.horaires.toleranceMin,
          alerteHour: horairesData.horaires.alerteFixe ? horairesData.horaires.alerteHour : null,
          alerteMinute: horairesData.horaires.alerteFixe ? horairesData.horaires.alerteMinute : null,
          contactPhone: horairesData.horaires.contactPhone ?? "",
          classeHoraires,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success("Emplois du temps enregistrés");
      void loadHoraires();
    } finally {
      setHorairesSaving(false);
    }
  }

  function downloadRapport() {
    if (!orgId) return;
    const params = new URLSearchParams({ orgId, periode: rapportPeriode });
    if (rapportDate) params.set("date", rapportDate);
    if (rapportClasse !== "ALL") params.set("classeId", rapportClasse);
    window.open(`/api/school/rapports/pdf?${params.toString()}`, "_blank");
  }

  // ── Messagerie vocale : enregistrement natif ──
  function stopTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function startRecording() {
    try {
      const rec = new AudioRecorder();
      await rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setRecordSec(0);
      timerRef.current = setInterval(() => {
        setRecordSec((s) => {
          if (s >= 180) {
            void stopRecording(true);
            return 180;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopRecording(auto = false) {
    stopTimer();
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (!rec) return;
    try {
      const { blob, durationSec } = await rec.stop();
      if (auto) toast.info("Durée maximale de 3 minutes atteinte — message prêt à envoyer.");
      // Envoi immédiat
      if (!orgId) return;
      setSending(true);
      const form = new FormData();
      form.append("orgId", orgId);
      form.append("audio", new Blob([blob], { type: "audio/webm" }), "message.webm");
      form.append("durationSec", String(durationSec));
      form.append("broadcast", broadcast);
      if (broadcast !== "ALL" && targetId) form.append("targetId", targetId);
      if (msgTitle.trim()) form.append("title", msgTitle.trim());
      const res = await fetch("/api/school/messages-vocaux", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Envoi impossible");
        return;
      }
      toast.success("Message vocal envoyé");
      setMsgTitle("");
      setTargetId("");
      void loadMessages();
    } catch {
      toast.error("Enregistrement annulé");
    } finally {
      setSending(false);
      setRecordSec(0);
    }
  }

  useEffect(() => () => {
    stopTimer();
    recorderRef.current?.cancel();
  }, []);

  if (!ready) {
    return <div className="mx-auto max-w-6xl p-6 text-sm text-muted-foreground">Chargement de votre école…</div>;
  }

  const orgOptions = orgs.map((o) => ({ id: o.organisation.id, name: o.organisation.name }));
  const integrity = data?.integrity;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* En-tête — même gabarit que le tableau de bord syndic */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tableau de bord</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {currentOrg?.organisation.name ?? "Votre école"} — présences en temps réel, journal et messagerie.
            {currentOrg?.role === "ENSEIGNANT" ? " Vue consultation." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={orgId}
            onValueChange={(v) => {
              setOrgId(v);
              storeOrgId(v);
              setClasseFilter("ALL");
              setEleveFilter("ALL");
            }}
          >
            <SelectTrigger className="h-11 w-[210px]" aria-label="Choisir l'école">
              <SelectValue placeholder="École" />
            </SelectTrigger>
            <SelectContent>
              {orgOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button asChild className="h-11 bg-emerald-600 text-white hover:bg-emerald-700">
            <Link href="/school/vigile">
              <ScanLine className="size-4" aria-hidden="true" />
              Scanner
            </Link>
          </Button>
        </div>
      </div>

      {/* Compteurs — cartes statistiques type syndic */}
      <section aria-label="Compteurs du jour" className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Élèves" value={data?.compteurs.total ?? "—"} icon={Users} accent="bg-stone-100 text-stone-700" />
        <StatCard
          label="Présents"
          value={data?.compteurs.presents ?? "—"}
          icon={BadgeCheck}
          accent="bg-emerald-100 text-emerald-700"
          valueClass="text-emerald-700 dark:text-emerald-400"
        />
        <StatCard
          label="Absents"
          value={data?.compteurs.absents ?? "—"}
          icon={UserX}
          accent="bg-red-100 text-red-700"
          valueClass="text-red-700 dark:text-red-400"
        />
        <StatCard label="Sortis" value={data?.compteurs.sortis ?? "—"} icon={LogOut} accent="bg-amber-100 text-amber-700" />
        <StatCard
          label="Alertes non-arrivée"
          value={alertesData?.compteurs.ouvertes ?? 0}
          icon={Siren}
          accent="bg-red-100 text-red-700"
          valueClass={cn("dark:text-red-400", (alertesData?.compteurs.ouvertes ?? 0) === 0 && "text-stone-600 dark:text-stone-400")}
        />
      </section>

      <div className="flex items-center justify-between gap-2 rounded-xl border p-3">
        <p className="text-xs text-muted-foreground">
          Journal unifié horodaté serveur — {integrity?.total ?? 0} ligne{integrity?.total === 1 ? "" : "s"}
        </p>
        {integrity ? (
          integrity.intact ? (
            <Badge className="gap-1 border-emerald-200 bg-emerald-100 text-emerald-800">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              Chaîne vérifiée
            </Badge>
          ) : (
            <Badge className="gap-1 border-red-200 bg-red-100 text-red-800">
              <Link2Off className="size-3.5" aria-hidden="true" />
              Chaîne cassée
            </Badge>
          )
        ) : null}
      </div>

      {/* Onglets */}
      <Tabs defaultValue="temps">
        <TabsList className={cn("grid w-full grid-cols-3", isDirecteur ? "sm:grid-cols-6" : "sm:grid-cols-5")}>
          <TabsTrigger value="temps" className="gap-1.5">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Temps réel
          </TabsTrigger>
          <TabsTrigger value="alertes" className="gap-1.5">
            <Siren className="size-4" aria-hidden="true" />
            Alertes
            {(alertesData?.compteurs.ouvertes ?? 0) > 0 ? (
              <Badge className="ml-1 h-5 border-red-200 bg-red-100 px-1.5 text-red-800">{alertesData!.compteurs.ouvertes}</Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="journal" className="gap-1.5">
            <BookOpen className="size-4" aria-hidden="true" />
            Journal
          </TabsTrigger>
          <TabsTrigger value="rapports" className="gap-1.5">
            <FileDown className="size-4" aria-hidden="true" />
            Rapports
          </TabsTrigger>
          <TabsTrigger value="messagerie" className="gap-1.5">
            <Mic className="size-4" aria-hidden="true" />
            Messagerie
          </TabsTrigger>
          {isDirecteur ? (
            <TabsTrigger value="horaires" className="gap-1.5">
              <CalendarClock className="size-4" aria-hidden="true" />
              Horaires
            </TabsTrigger>
          ) : null}
        </TabsList>

        {/* Temps réel par classe */}
        <TabsContent value="temps" className="mt-4 space-y-4">
          {loading && !data ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : (data?.classes.length ?? 0) === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                Aucune classe créée pour le moment. Créez vos classes depuis l&apos;écran Élèves.
              </CardContent>
            </Card>
          ) : (
            data?.classes.map((classe) => (
              <Card key={classe.classeId}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>{classe.classeName}</span>
                    <span className="text-xs font-medium text-muted-foreground">
                      {classe.eleves.filter((e) => e.statut === "PRESENT").length}/{classe.eleves.length} présents
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {classe.eleves.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucun élève inscrit dans cette classe.</p>
                  ) : (
                    <ul className="divide-y divide-stone-100">
                      {classe.eleves.map((eleve) => (
                        <li key={eleve.id} className="flex items-center gap-3 py-2.5">
                          <PhotoAvatar photoUrl={eleve.photoUrl} name={`${eleve.firstName} ${eleve.lastName}`} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold">
                              {eleve.firstName} {eleve.lastName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {eleve.entreeAt ? `Entrée ${formatHeureDakar(eleve.entreeAt)}` : "Pas d'entrée"}
                              {eleve.sortieAt ? ` · Sortie ${formatHeureDakar(eleve.sortieAt)}` : ""}
                            </p>
                          </div>
                          <StatutBadge eleve={eleve} />
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        {/* Alertes « enfant non arrivé » */}
        <TabsContent value="alertes" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1 border-red-200 bg-red-100 text-red-800">
              <Siren className="size-3.5" aria-hidden="true" />
              {alertesData?.compteurs.ouvertes ?? 0} non justifiée{(alertesData?.compteurs.ouvertes ?? 0) === 1 ? "" : "s"}
            </Badge>
            <Badge className="gap-1 border-amber-200 bg-amber-100 text-amber-800">
              <Thermometer className="size-3.5" aria-hidden="true" />
              {alertesData?.compteurs.justifiees ?? 0} justifiée{(alertesData?.compteurs.justifiees ?? 0) === 1 ? "" : "s"}
            </Badge>
            <Badge className="gap-1 border-emerald-200 bg-emerald-100 text-emerald-800">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {alertesData?.compteurs.arrivees ?? 0} arrivé{(alertesData?.compteurs.arrivees ?? 0) === 1 ? "" : "e"}{(alertesData?.compteurs.arrivees ?? 0) === 1 ? "" : "s"}
            </Badge>
          </div>

          {!alertesData || alertesData.alertes.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                Aucune alerte aujourd&apos;hui. Une alerte « enfant non arrivé » est déclenchée
                automatiquement quand aucun scan d&apos;entrée n&apos;a été enregistré après le début des
                cours + délai de tolérance (configurable dans l&apos;onglet Horaires) et qu&apos;aucune
                absence n&apos;a été déclarée par les parents.
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Alertes « enfant non arrivé » du jour</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-stone-100">
                  {alertesData.alertes.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 py-3">
                      <PhotoAvatar photoUrl={a.photoUrl} name={`${a.firstName} ${a.lastName}`} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {a.firstName} {a.lastName}
                          <span className="ml-1.5 text-xs font-medium text-muted-foreground">{a.classeName}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Déclenchée à {formatHeureDakar(a.triggeredAt)}
                          {a.statut === "JUSTIFIEE"
                            ? ` · confirmée à ${a.resolvedAt ? formatHeureDakar(a.resolvedAt) : "—"}`
                            : a.statut === "ARRIVEE" && a.resolvedAt
                              ? ` · levée à ${formatHeureDakar(a.resolvedAt)}`
                              : ""}
                        </p>
                        {a.statut === "JUSTIFIEE" && (a.motifLabel || a.note) ? (
                          <p className="mt-0.5 text-xs font-medium text-amber-800">
                            « {a.motifLabel ?? "motif précisé"} »{a.note ? ` — ${a.note}` : ""}
                          </p>
                        ) : null}
                        {a.justifAudioUrl ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <Mic className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                            <audio
                              controls
                              preload="none"
                              src={a.justifAudioUrl}
                              className="h-8 max-w-[260px]"
                              aria-label={`Message vocal de ${a.firstName} ${a.lastName}`}
                            />
                          </div>
                        ) : null}
                      </div>
                      <Badge
                        className={cn(
                          "shrink-0 gap-1",
                          a.statut === "OUVERTE"
                            ? "border-red-200 bg-red-100 text-red-800"
                            : a.statut === "JUSTIFIEE"
                              ? "border-amber-200 bg-amber-100 text-amber-800"
                              : "border-emerald-200 bg-emerald-100 text-emerald-800"
                        )}
                      >
                        {a.statut === "OUVERTE" ? (
                          <Siren className="size-3.5" aria-hidden="true" />
                        ) : a.statut === "JUSTIFIEE" ? (
                          <Thermometer className="size-3.5" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        )}
                        {STATUT_ALERTE_LABELS[a.statut]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Journal filtré */}
        <TabsContent value="journal" className="mt-4 space-y-4">
          <Card>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="journal-classe">Classe</Label>
                <Select value={classeFilter} onValueChange={setClasseFilter}>
                  <SelectTrigger id="journal-classe" className="h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Toutes les classes</SelectItem>
                    {data?.classes.map((c) => (
                      <SelectItem key={c.classeId} value={c.classeId}>
                        {c.classeName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="journal-eleve">Élève</Label>
                <Select value={eleveFilter} onValueChange={setEleveFilter}>
                  <SelectTrigger id="journal-eleve" className="h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Tous les élèves</SelectItem>
                    {allEleves.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.firstName} {e.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end">
                <Button type="button" onClick={() => void loadJournal()} className="h-11 w-full" disabled={journalLoading}>
                  {journalLoading ? "Chargement…" : "Afficher le journal"}
                </Button>
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full"
                  disabled={eleveFilter === "ALL"}
                  title="Journal infalsifiable : horodatage serveur, ID du gardien, personne de remise, chaîne de hash et QR de vérification d'authenticité"
                  onClick={() => {
                    const params = new URLSearchParams({ orgId, eleveId: eleveFilter });
                    window.open(`/api/school/journal/pdf?${params.toString()}`, "_blank");
                  }}
                >
                  Export PDF (QR d&apos;authenticité)
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Journal des scans {lignes.length > 0 ? `(${lignes.length} lignes)` : ""}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {lignes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucune ligne — cliquez sur « Afficher le journal » après avoir choisi vos filtres.
                </p>
              ) : (
                <ul className="max-h-96 divide-y divide-stone-100 overflow-y-auto">
                  {lignes.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 py-2.5 text-sm">
                      <span
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-full",
                          l.direction === "ENTRY" ? "bg-emerald-100 text-emerald-700" : "bg-stone-200 text-stone-600"
                        )}
                        aria-hidden="true"
                      >
                        {l.direction === "ENTRY" ? "→" : "←"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {l.personName}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            {l.classeName ?? ""} · {formatHeureDakar(l.serverTime)} · {formatDateDakar(l.serverTime)}
                          </span>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {l.result === "ACCEPTED" ? "Accepté" : `Refusé : ${l.reason ?? "—"}`} · scan {l.scannerName ?? "—"}
                          {l.payloadHash ? ` · preuve ${l.payloadHash.slice(0, 10)}…` : ""}
                        </p>
                      </div>
                      <Badge
                        className={cn(
                          l.result === "ACCEPTED"
                            ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                            : "border-red-200 bg-red-100 text-red-800"
                        )}
                      >
                        {l.result === "ACCEPTED" ? "OK" : "Refus"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Messagerie vocale */}
        <TabsContent value="messagerie" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Nouveau message vocal (3 minutes max)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="msg-title">Titre (optionnel)</Label>
                  <Input id="msg-title" value={msgTitle} onChange={(e) => setMsgTitle(e.target.value)} placeholder="Réunion de rentrée" className="h-11" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="msg-broadcast">Diffusion</Label>
                  <Select value={broadcast} onValueChange={(v) => { setBroadcast(v as "ALL" | "UNITE" | "ELEVE"); setTargetId(""); }}>
                    <SelectTrigger id="msg-broadcast" className="h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Toute l&apos;école</SelectItem>
                      <SelectItem value="UNITE">Une classe</SelectItem>
                      <SelectItem value="ELEVE">Un élève</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {broadcast !== "ALL" ? (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="msg-target">{broadcast === "UNITE" ? "Classe cible" : "Élève cible"}</Label>
                    <Select value={targetId} onValueChange={setTargetId}>
                      <SelectTrigger id="msg-target" className="h-11">
                        <SelectValue placeholder="Choisir…" />
                      </SelectTrigger>
                      <SelectContent>
                        {broadcast === "UNITE"
                          ? data?.classes.map((c) => (
                              <SelectItem key={c.classeId} value={c.classeId}>
                                {c.classeName}
                              </SelectItem>
                            ))
                          : allEleves.map((e) => (
                              <SelectItem key={e.id} value={e.id}>
                                {e.firstName} {e.lastName} ({e.classeName})
                              </SelectItem>
                            ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {recording ? (
                  <Button type="button" variant="destructive" onClick={() => void stopRecording()} className="h-12">
                    <Square className="size-4" aria-hidden="true" />
                    Arrêter et envoyer ({recordSec} s / 180 s)
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void startRecording()}
                    className="h-12 bg-emerald-600 text-white hover:bg-emerald-700"
                    disabled={sending}
                  >
                    <Mic className="size-4" aria-hidden="true" />
                    {sending ? "Envoi en cours…" : "Enregistrer un message"}
                  </Button>
                )}
                {recording ? <PauseCircle className="size-5 animate-pulse text-red-600" aria-hidden="true" /> : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Messages envoyés et réponses reçues</CardTitle>
            </CardHeader>
            <CardContent>
              {messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun message vocal envoyé pour le moment.
                </p>
              ) : (
                <ul className="max-h-96 space-y-3 overflow-y-auto">
                  {messages.map((m) => (
                    <li key={m.id} className="rounded-xl border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">{m.title ?? "Message vocal"}</p>
                        <Badge className="border-stone-200 bg-stone-100 text-stone-700">{m.targetLabel}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateDakar(m.createdAt)} à {formatHeureDakar(m.createdAt)} · {m.durationSec} s · écouté {m.listenedCount} fois
                      </p>
                      <audio controls preload="none" src={m.fileUrl} className="mt-2 w-full" />
                      {m.reponses.length > 0 ? (
                        <ul className="mt-2 space-y-2 border-t pt-2">
                          {m.reponses.map((r) => (
                            <li key={r.id} className="text-sm">
                              <p className="text-xs font-medium text-stone-700">
                                Réponse de {r.senderName} · {formatDateDakar(r.createdAt)} · {r.durationSec} s
                              </p>
                              <audio controls preload="none" src={r.fileUrl} className="mt-1 w-full" />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Rapports de présence PDF */}
        <TabsContent value="rapports" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Rapports de présence PDF</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Rapport journalier, hebdomadaire, mensuel ou annuel : liste des élèves présents et absents
                (les absents apparaissent en rouge), heures d&apos;arrivée et de sortie, statistiques de présence
                par classe.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Période</Label>
                  <Select value={rapportPeriode} onValueChange={(v) => setRapportPeriode(v as typeof rapportPeriode)}>
                    <SelectTrigger className="h-11" aria-label="Période du rapport">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="jour">Journalier</SelectItem>
                      <SelectItem value="semaine">Hebdomadaire</SelectItem>
                      <SelectItem value="mois">Mensuel</SelectItem>
                      <SelectItem value="annee">Annuel</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rapport-date">Date de référence</Label>
                  <Input
                    id="rapport-date"
                    type="date"
                    value={rapportDate}
                    onChange={(e) => setRapportDate(e.target.value)}
                    className="h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Classe</Label>
                  <Select value={rapportClasse} onValueChange={setRapportClasse}>
                    <SelectTrigger className="h-11" aria-label="Classe du rapport">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Toutes les classes</SelectItem>
                      {data?.classes.map((c) => (
                        <SelectItem key={c.classeId} value={c.classeId}>
                          {c.classeName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button
                type="button"
                className="h-11 bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={downloadRapport}
              >
                <FileDown className="size-4" aria-hidden="true" />
                Télécharger le rapport PDF
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Emplois du temps (directeur) */}
        {isDirecteur ? (
          <TabsContent value="horaires" className="mt-4 space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Horaires de fonctionnement de l&apos;école</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Ces horaires pilotent le mode du QR élève (fiche école pendant les cours, fiche de secours
                  avec contacts des parents après la fermeture et le délai configuré) ainsi que l&apos;heure
                  limite de détection automatique des absences.
                </p>
                {horairesData ? (
                  <>
                    <ul className="divide-y divide-stone-100">
                      {horairesData.horaires.jours.map((j) => (
                        <li key={j.day} className="flex flex-wrap items-center gap-3 py-2.5">
                          <span className="w-24 text-sm font-semibold">{j.label}</span>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={j.ouvert}
                              onCheckedChange={(v) => updateJour(j.day, { ouvert: v })}
                              aria-label={`${j.label} ouvert`}
                            />
                            <span className="w-14 text-xs text-muted-foreground">{j.ouvert ? "Ouvert" : "Fermé"}</span>
                          </div>
                          {j.ouvert ? (
                            <div className="flex items-center gap-2">
                              <Input
                                type="time"
                                value={j.ouverture}
                                onChange={(e) => updateJour(j.day, { ouverture: e.target.value })}
                                className="h-10 w-[130px]"
                                aria-label={`Ouverture ${j.label}`}
                              />
                              <span className="text-xs text-muted-foreground">→</span>
                              <Input
                                type="time"
                                value={j.fermeture}
                                onChange={(e) => updateJour(j.day, { fermeture: e.target.value })}
                                className="h-10 w-[130px]"
                                aria-label={`Fermeture ${j.label}`}
                              />
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="delai-bascule">Délai de bascule du QR (minutes)</Label>
                        <Input
                          id="delai-bascule"
                          type="number"
                          min={0}
                          max={720}
                          value={horairesData.horaires.delaiBasculeMin}
                          onChange={(e) =>
                            setHorairesData({
                              ...horairesData,
                              horaires: { ...horairesData.horaires, delaiBasculeMin: Number(e.target.value) || 0 },
                            })
                          }
                          className="h-11"
                        />
                        <p className="text-xs text-muted-foreground">
                          Après la fermeture, la carte affiche encore la fiche école pendant ce délai, puis
                          bascule en fiche de secours.
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="alerte-absence">
                          {horairesData.horaires.alerteFixe ? "Heure fixe d'alerte absence" : "Alerte absence : début des cours + tolérance"}
                        </Label>
                        {horairesData.horaires.alerteFixe ? (
                          <Input
                            id="alerte-absence"
                            type="time"
                            value={`${String(horairesData.horaires.alerteHour).padStart(2, "0")}:${String(horairesData.horaires.alerteMinute).padStart(2, "0")}`}
                            onChange={(e) => {
                              const [h, m] = e.target.value.split(":");
                              setHorairesData({
                                ...horairesData,
                                horaires: {
                                  ...horairesData.horaires,
                                  alerteHour: h === undefined ? 8 : Number(h),
                                  alerteMinute: m === undefined ? 30 : Number(m),
                                },
                              });
                            }}
                            className="h-11"
                          />
                        ) : (
                          <Input
                            id="tolerance-absence"
                            type="number"
                            min={0}
                            max={120}
                            value={horairesData.horaires.toleranceMin}
                            onChange={(e) =>
                              setHorairesData({
                                ...horairesData,
                                horaires: { ...horairesData.horaires, toleranceMin: Number(e.target.value) || 0 },
                              })
                            }
                            className="h-11"
                            aria-label="Tolérance d'alerte absence en minutes"
                          />
                        )}
                        <p className="text-xs text-muted-foreground">
                          {horairesData.horaires.alerteFixe
                            ? "Au-delà de cette heure fixe sans scan d'arrivée ni justificatif, une alerte « enfant non arrivé » est envoyée aux parents."
                            : `Passé ce délai de tolérance (minutes après le début des cours du jour, ex. 15 à 20) sans scan d'arrivée ni justificatif, une alerte « enfant non arrivé » est envoyée automatiquement aux parents et à la direction.`}
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1 text-emerald-700"
                          onClick={() =>
                            setHorairesData({
                              ...horairesData,
                              horaires: { ...horairesData.horaires, alerteFixe: !horairesData.horaires.alerteFixe },
                            })
                          }
                        >
                          {horairesData.horaires.alerteFixe
                            ? "Suivre le début des cours + tolérance"
                            : "Définir une heure fixe"}
                        </Button>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="contact-phone">Téléphone de l&apos;école (affiché sur le QR)</Label>
                        <Input
                          id="contact-phone"
                          value={horairesData.horaires.contactPhone ?? ""}
                          onChange={(e) =>
                            setHorairesData({
                              ...horairesData,
                              horaires: { ...horairesData.horaires, contactPhone: e.target.value },
                            })
                          }
                          placeholder="77 000 00 00"
                          className="h-11"
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      className="h-11 bg-emerald-600 text-white hover:bg-emerald-700"
                      disabled={horairesSaving}
                      onClick={() => void saveHoraires()}
                    >
                      <Save className="size-4" aria-hidden="true" />
                      {horairesSaving ? "Enregistrement…" : "Enregistrer les horaires"}
                    </Button>
                  </>
                ) : (
                  <div className="h-24 animate-pulse rounded-xl bg-stone-100" />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Horaires spécifiques par classe (optionnel)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Exemple : une classe de maternelle qui finit plus tôt. Ses horaires remplacent ceux de
                  l&apos;école pour le QR de ses élèves.
                </p>
                {horairesData ? (
                  horairesData.classes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Aucune classe créée — créez vos classes depuis l&apos;écran Élèves.
                    </p>
                  ) : (
                    <ul className="divide-y divide-stone-100">
                      {horairesData.classes.map((c) => {
                        const st = classeHorairesState[c.id] ?? { enabled: false, ouverture: "08:00", fermeture: "17:00" };
                        return (
                          <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                            <span className="w-32 text-sm font-semibold">{c.name}</span>
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={st.enabled}
                                onCheckedChange={(v) =>
                                  setClasseHorairesState({ ...classeHorairesState, [c.id]: { ...st, enabled: v } })
                                }
                                aria-label={`Horaires spécifiques ${c.name}`}
                              />
                              <span className="text-xs text-muted-foreground">Horaires spécifiques</span>
                            </div>
                            {st.enabled ? (
                              <div className="flex items-center gap-2">
                                <Input
                                  type="time"
                                  value={st.ouverture}
                                  onChange={(e) =>
                                    setClasseHorairesState({ ...classeHorairesState, [c.id]: { ...st, ouverture: e.target.value } })
                                  }
                                  className="h-10 w-[130px]"
                                  aria-label={`Ouverture ${c.name}`}
                                />
                                <span className="text-xs text-muted-foreground">→</span>
                                <Input
                                  type="time"
                                  value={st.fermeture}
                                  onChange={(e) =>
                                    setClasseHorairesState({ ...classeHorairesState, [c.id]: { ...st, fermeture: e.target.value } })
                                  }
                                  className="h-10 w-[130px]"
                                  aria-label={`Fermeture ${c.name}`}
                                />
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">suit les horaires de l&apos;école</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>

      {!integrity?.intact && integrity ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <ShieldX className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            La chaîne d&apos;intégrité du journal est cassée (ligne {integrity.brokenAt}). Contactez le support SmartOne.
          </span>
        </div>
      ) : null}
    </div>
  );
}
