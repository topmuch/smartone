"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BadgeCheck,
  Inbox,
  Loader2,
  BookOpen,
  CalendarClock,
  Car,
  CheckCircle2,
  FileDown,
  Image as ImageIcon,
  Link2Off,
  LogOut,
  Mic,
  PauseCircle,
  Save,
  ScanLine,
  Settings,
  ShieldCheck,
  ShieldX,
  Siren,
  Square,
  Trash2,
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
import { OrgLogoCard } from "@/components/smartone/OrgLogoCard";
import {
  AudioRecorder,
  fetchSchoolOrgs,
  formatDateDakar,
  formatHeureDakar,
  loadStoredOrgId,
  storeOrgId,
  type SchoolOrg,
} from "./school-client";

type DashboardData = {
  date: string;
  classes: { classeId: string; classeName: string; eleves: EleveRow[] }[];
  compteurs: {
    total: number;
    presents: number;
    absents: number;
    sortis: number;
    enRetard?: number;
    justifies?: number;
    alertes?: number;
    /** École fermée aujourd'hui (vacances, férié, fermeture) : AUCUN absent. */
    ecoleFermee?: boolean;
    fermetureType?: string | null;
    fermetureLabel?: string | null;
    fermetureTypeLabel?: string | null;
  };
  integrity: { total: number; intact: boolean; brokenAt: string | null };
  bandeau?: { type: string; label: string; startDate: string; endDate: string; quand: "AUJOURDHUI" | "DEMAIN" | "A_VENIR" } | null;
  ferme?: { type: string; label: string; quand: string } | null;
};

type EleveRow = {
  id: string;
  firstName: string;
  lastName: string;
  sexe?: "M" | "F";
  photoUrl: string | null;
  statut: "ABSENT" | "PRESENT" | "RETARD" | "SORTI" | "FERME";
  statutDetail?: string;
  retardMin?: number;
  heureEntree?: string | null;
  motifAbsence?: string | null;
  entreeAt: string | null;
  sortieAt: string | null;
  declareAbsence: boolean;
  /** Source de vérité : « déclarée par sa mère à 06:12 — motif : malade ». */
  declarationInfo?: string | null;
  declarationVue?: boolean;
};

type DeclarationRow = {
  id: string;
  eleveId: string;
  eleveName: string;
  sexe: string;
  photoUrl: string | null; // photo de l'élève
  classeName: string;
  date: string;
  motif: string | null;
  motifLabel?: string | null;
  commentaire: string | null;
  audioUrl: string | null;
  justificatifUrl?: string | null; // justificatif photo joint par le parent
  declaredByName: string;
  createdAt: string;
  vueAt: string | null;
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
  senderRole?: string;
  senderName?: string;
  /** Vocal spontané d'un parent : écouté par la direction ? */
  heard?: boolean;
  listenedCount: number;
  createdAt: string;
  reponses: { id: string; senderName: string; durationSec: number; fileUrl: string; createdAt: string }[];
};

type HoraireJourDto = { day: number; label: string; ouvert: boolean; ouverture: string; fermeture: string };

type FermetureRow = { id: string; type: string; typeLabel: string; label: string; startDate: string; endDate: string };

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
    sortieAutonomeMinAge?: number;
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
  FERME: "École fermée",
};

/** Libellé de classe affichable — jamais « C1 » / « C2 » (CI1, CI2, CP A…). */
function libelleClasse(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  const m = n.match(/^C([1-9])$/i);
  return m?.[1] ? `CI${m[1]}` : n;
}

/** Téléphone affiché avec indicatif : « +221 77 135 13 54 ». */
function formatPhoneSn(phone: string | null | undefined): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("221") && digits.length > 9) digits = digits.slice(3);
  if (digits.length === 9) return `+221 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
  return raw;
}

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

function StatutBadge({ eleve, fermetureTypeLabel }: { eleve: EleveRow; fermetureTypeLabel?: string | null }) {
  // École fermée : statut GRIS « Vacances / Jour férié / École fermée » —
  // jamais rouge « absent » un jour de fermeture.
  if (eleve.statut === "FERME") {
    return <Badge className="border-stone-200 bg-stone-100 text-stone-600">{fermetureTypeLabel ?? "École fermée"}</Badge>;
  }
  if (eleve.declareAbsence) {
    return (
      <Badge className="bg-amber-100 text-amber-800 border-amber-200">
        {eleve.sexe === "F" ? "Absente excusée" : "Absent excusé"}
      </Badge>
    );
  }
  const cls =
    eleve.statut === "PRESENT"
      ? "bg-emerald-100 text-emerald-800 border-emerald-200"
      : eleve.statut === "RETARD"
        ? "bg-yellow-100 text-yellow-800 border-yellow-300"
        : eleve.statut === "SORTI"
          ? "bg-stone-100 text-stone-700 border-stone-200"
          : "bg-red-100 text-red-700 border-red-200";
  // Jamais de compteur de minutes brutes : « En retard » ou l'heure d'arrivée.
  return <Badge className={cls}>{STATUT_LABELS[eleve.statut] ?? eleve.statut}</Badge>;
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

  // Calendrier des fermetures (fériés, fêtes religieuses, vacances, exceptionnel)
  const [fermetures, setFermetures] = useState<FermetureRow[]>([]);
  const [feriesFixes, setFeriesFixes] = useState<{ month: number; day: number; label: string }[]>([]);
  const [fetesProposees, setFetesProposees] = useState<string[]>([]);
  const [fermType, setFermType] = useState<"RELIGIEUX" | "VACANCES" | "EXCEPTIONNEL" | "FERIE">("VACANCES");
  const [fermLabel, setFermLabel] = useState("");
  const [fermDu, setFermDu] = useState("");
  const [fermAu, setFermAu] = useState("");
  const [fermSaving, setFermSaving] = useState(false);
  const [seuilSortie, setSeuilSortie] = useState<number>(15);

  const loadFermetures = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/school/fermetures?orgId=${id}`);
      if (res.ok) {
        const json = (await res.json()) as { fermetures: FermetureRow[]; feriesFixes: { month: number; day: number; label: string }[]; fetesProposees: string[] };
        setFermetures(json.fermetures);
        setFeriesFixes(json.feriesFixes ?? []);
        setFetesProposees(json.fetesProposees ?? []);
      }
    } catch {
      // Silencieux.
    }
  }, []);

  async function prechargerFeries() {
    if (!orgId) return;
    const res = await fetch("/api/school/fermetures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, precharger: true, type: "FERIE", label: "", startDate: "" }),
    });
    const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    if (!res.ok) {
      toast.error(json?.error ?? "Préchargement impossible");
      return;
    }
    toast.success(json?.message ?? "Jours fériés préchargés");
    void loadFermetures(orgId);
  }

  async function ajouterFermeture() {
    if (!orgId) return;
    if (!fermLabel.trim() || !fermDu || (fermType !== "FERIE" && !fermAu)) {
      toast.error("Label et dates requis.");
      return;
    }
    setFermSaving(true);
    try {
      const res = await fetch("/api/school/fermetures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, type: fermType, label: fermLabel.trim(), startDate: fermDu, endDate: fermType === "FERIE" ? fermDu : fermAu }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Ajout impossible");
        return;
      }
      toast.success(
        fermType === "EXCEPTIONNEL"
          ? "Fermeture exceptionnelle enregistrée — parents notifiés IMMÉDIATEMENT."
          : `« ${fermLabel.trim()} » ajouté au calendrier — les parents seront notifiés la veille.`
      );
      setFermLabel("");
      setFermDu("");
      setFermAu("");
      void loadFermetures(orgId);
    } finally {
      setFermSaving(false);
    }
  }

  async function supprimerFermeture(id: string) {
    if (!orgId) return;
    const res = await fetch("/api/school/fermetures", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      toast.error("Suppression impossible");
      return;
    }
    toast.success("Fermeture retirée du calendrier");
    void loadFermetures(orgId);
  }

  async function saveSeuilSortie() {
    if (!orgId) return;
    const res = await fetch("/api/school/horaires", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, sortieAutonomeMinAge: seuilSortie }),
    });
    if (!res.ok) {
      toast.error("Enregistrement du seuil impossible");
      return;
    }
    toast.success(`Seuil de sortie autonome enregistré : ${seuilSortie} ans minimum.`);
  }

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

  // Boîte de réception des déclarations (source de vérité partagée)
  const [declarations, setDeclarations] = useState<DeclarationRow[]>([]);
  const [nonVues, setNonVues] = useState(0);
  const loadDeclarations = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/school/declarations?orgId=${id}`);
      if (res.ok) {
        const json = (await res.json()) as { nonVues: number; declarations: DeclarationRow[] };
        setDeclarations(json.declarations);
        setNonVues(json.nonVues);
      }
    } catch {
      // Silencieux : le panneau déclarations n'est pas bloquant.
    }
  }, []);

  async function marquerDeclarationVue(declarationId: string) {
    const res = await fetch("/api/school/declarations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ declarationId, action: "vue" }),
    });
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      toast.error(json?.error ?? "Action impossible");
      return;
    }
    toast.success("Accusé de réception envoyé au parent (heure incluse)");
    void loadDeclarations(orgId);
  }

  /** Écoute d'un vocal parent : horodaté + accusé « Vu par la direction » chez le parent. */
  async function marquerVocalEcoute(messageId: string) {
    if (!orgId) return;
    try {
      const res = await fetch("/api/school/messages-vocaux", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, messageId }),
      });
      if (res.ok) void loadMessages();
    } catch {
      // best-effort : le marquage sera refait à la prochaine écoute
    }
  }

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
    void loadDeclarations(orgId);
    const timer = setInterval(() => {
      void loadDashboard(orgId);
      void loadAlertes(orgId);
      void loadDeclarations(orgId);
    }, 10_000);
    return () => clearInterval(timer);
  }, [orgId, loadDashboard, loadAlertes, loadDeclarations]);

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

  // Rappel de début d'année : les fêtes religieuses à date variable non
  // confirmées par la direction (Tabaski, Korité) → bandeau + préremplissage.
  const fetesAConfirmer = useMemo(
    () => ["Tabaski", "Korité"].filter((f) => !fermetures.some((x) => x.type === "RELIGIEUX" && x.label.toLowerCase().includes(f.toLowerCase()))),
    [fermetures]
  );

  const currentOrg = orgs.find((o) => o.organisation.id === orgId);
  const isDirecteur = currentOrg?.role !== "ENSEIGNANT";

  useEffect(() => {
    if (orgId && isDirecteur) {
      void loadHoraires();
      void loadFermetures(orgId);
    }
  }, [orgId, isDirecteur, loadHoraires, loadFermetures]);

  // Seuil sortie autonome : synchronisé avec la valeur de l'école.
  useEffect(() => {
    if (horairesData) setSeuilSortie(horairesData.horaires.sortieAutonomeMinAge ?? 15);
  }, [horairesData]);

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
          sortieAutonomeMinAge: seuilSortie,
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
        <div className="flex min-w-0 items-center gap-3">
          {currentOrg?.organisation.logo ? (
            <img
              src={currentOrg.organisation.logo}
              alt={`Logo ${currentOrg.organisation.name}`}
              className="size-14 shrink-0 rounded-xl border object-cover ring-1 ring-stone-200"
            />
          ) : null}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">Tableau de bord</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {currentOrg?.organisation.name ?? "Votre école"} — présences en temps réel, journal et messagerie.
              {currentOrg?.role === "ENSEIGNANT" ? " Vue consultation." : ""}
            </p>
          </div>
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

      {/* Compteurs — cartes statistiques type syndic. École fermée : AUCUN
          élève n'est « absent » — les compteurs affichent « École fermée ». */}
      <section aria-label="Compteurs du jour" className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Élèves" value={data?.compteurs.total ?? "—"} icon={Users} accent="bg-stone-100 text-stone-700" />
        <StatCard
          label="Présents"
          value={data?.compteurs.presents ?? "—"}
          icon={BadgeCheck}
          accent="bg-emerald-100 text-emerald-700"
          valueClass="text-emerald-700 dark:text-emerald-400"
        />
        {data?.compteurs.ecoleFermee ? (
          <StatCard
            label={data.compteurs.fermetureTypeLabel ?? "École fermée"}
            value={data.compteurs.fermetureLabel ?? "Fermée"}
            icon={CalendarClock}
            accent="bg-stone-100 text-stone-600"
            valueClass="text-base font-semibold text-stone-600"
          />
        ) : (
          <StatCard
            label="Absents"
            value={data?.compteurs.absents ?? "—"}
            icon={UserX}
            accent="bg-red-100 text-red-700"
            valueClass="text-red-700 dark:text-red-400"
          />
        )}
        <StatCard label="Sortis" value={data?.compteurs.sortis ?? "—"} icon={LogOut} accent="bg-amber-100 text-amber-700" />
        <StatCard
          label="Alertes non-arrivée"
          value={data?.compteurs.ecoleFermee ? 0 : (alertesData?.compteurs.ouvertes ?? 0)}
          icon={Siren}
          accent="bg-red-100 text-red-700"
          valueClass={cn("dark:text-red-400", (data?.compteurs.ecoleFermee ? 0 : (alertesData?.compteurs.ouvertes ?? 0)) === 0 && "text-stone-600 dark:text-stone-400")}
        />
      </section>

      {/* Bandeau fermeture : même source que la PWA parent */}
      {data?.bandeau ? (
        <div className={cn(
          "rounded-xl border p-3 text-sm font-semibold",
          data.bandeau.quand === "AUJOURDHUI" ? "border-amber-300 bg-amber-100 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900"
        )}>
          {data.bandeau.quand === "AUJOURDHUI"
            ? `École fermée aujourd'hui — ${data.bandeau.label} : aucune alerte non-arrivée, aucun absent comptabilisé, pas de cantine, pas de bus.`
            : data.bandeau.quand === "DEMAIN"
              ? `École fermée demain, ${data.bandeau.label} — reprise normale le lendemain. Les parents ont été notifiés.`
              : `Prochaine fermeture : ${data.bandeau.label} du ${data.bandeau.startDate} au ${data.bandeau.endDate}.`}
        </div>
      ) : null}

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

      {/* Onglet PARAMÈTRES — regroupe les 7 écrans du directeur :
          Temps réel · Déclarations · Alertes · Journal · Rapports · Messagerie ·
          Horaires — plus le logo de l'école (visible sur le scanner, les
          dashboards et la carte QR). */}
      <Tabs defaultValue="parametres">
        <TabsList className="grid w-full grid-cols-1 sm:grid-cols-3">
          <TabsTrigger value="parametres" className="gap-1.5">
            <Settings className="size-4" aria-hidden="true" />
            Paramètres
          </TabsTrigger>
        </TabsList>

        <TabsContent value="parametres" className="mt-4">
          {isDirecteur && orgId ? (
            <div className="mb-4">
              <OrgLogoCard
                orgId={orgId}
                initialLogo={currentOrg?.organisation.logo ?? null}
                label="Logo de l'école"
                hint="Affiché sur le scanner vigile, le dashboard école, l'espace parent et la carte QR publique."
              />
            </div>
          ) : null}

          <Tabs defaultValue="temps">
        <TabsList className={cn("grid w-full grid-cols-4", isDirecteur ? "sm:grid-cols-7" : "sm:grid-cols-6")}>
          <TabsTrigger value="temps" className="gap-1.5">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Temps réel
          </TabsTrigger>
          <TabsTrigger value="declarations" className="gap-1.5">
            <Inbox className="size-4" aria-hidden="true" />
            Déclarations
            {nonVues > 0 ? (
              <Badge className="ml-1 h-5 border-amber-200 bg-amber-100 px-1.5 text-amber-900">{nonVues}</Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="alertes" className="gap-1.5">
            <Siren className="size-4" aria-hidden="true" />
            Alertes
            {!data?.compteurs.ecoleFermee && (alertesData?.compteurs.ouvertes ?? 0) > 0 ? (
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

        {/* Boîte de réception des déclarations parentales */}
        <TabsContent value="declarations" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1 border-amber-200 bg-amber-100 text-amber-900">
              <Inbox className="size-3.5" aria-hidden="true" />
              {nonVues} non vue{nonVues === 1 ? "" : "s"}
            </Badge>
            <Badge className="gap-1 border-stone-200 bg-stone-100 text-stone-700">
              {declarations.length} déclaration{declarations.length === 1 ? "" : "s"} du jour et à venir
            </Badge>
          </div>
          {declarations.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                Aucune déclaration parentale pour aujourd&apos;hui ou les jours à venir. Les déclarations des parents
                arrivent ici en temps réel : motif, période, parent déclarant, message vocal — avec accusé de
                réception horodaté pour le parent quand vous marquez comme vu.
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Déclarations reçues (source de vérité partagée avec les parents)</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-stone-100">
                  {declarations.map((d) => (
                    <li key={d.id} className={cn("flex flex-col gap-2 py-3 sm:flex-row sm:items-center", !d.vueAt && "bg-amber-50/40")}>
                      <PhotoAvatar photoUrl={d.photoUrl} name={d.eleveName} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {d.eleveName}
                          <span className="ml-1.5 text-xs font-medium text-muted-foreground">{d.classeName} · {d.date}</span>
                          {!d.vueAt ? <Badge className="ml-2 border-amber-200 bg-amber-100 text-[10px] text-amber-900">Non vue</Badge> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Déclarée par {d.declaredByName} à {formatHeureDakar(d.createdAt)} — motif : {d.motifLabel ?? d.motif ?? "précisé"}
                          {d.commentaire ? ` — « ${d.commentaire} »` : ""}
                        </p>
                        {d.justificatifUrl ? (
                          <a
                            href={d.justificatifUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 p-1 text-xs font-semibold text-emerald-700 hover:border-emerald-300"
                            title="Justificatif photo envoyé par le parent (ordonnance, certificat…)"
                          >
                            <img src={d.justificatifUrl} alt="Justificatif" className="size-12 rounded-md object-cover ring-1 ring-stone-200" />
                            <span className="flex items-center gap-1 pr-1">
                              <ImageIcon className="size-3.5" aria-hidden="true" />
                              Justificatif photo
                            </span>
                          </a>
                        ) : null}
                        {d.audioUrl ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <Mic className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                            <audio
                              controls
                              preload="none"
                              src={d.audioUrl}
                              className="h-8 max-w-[280px]"
                              onPlay={() => {
                                if (!d.vueAt) void marquerDeclarationVue(d.id);
                              }}
                              aria-label={`Message vocal de ${d.declaredByName}`}
                            />
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {d.vueAt ? (
                          <Badge className="gap-1 border-emerald-200 bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            Vue à {formatHeureDakar(d.vueAt)}
                          </Badge>
                        ) : (
                          <Button variant="outline" size="sm" className="h-9 gap-1 border-emerald-200 text-emerald-800 hover:bg-emerald-50" onClick={() => void marquerDeclarationVue(d.id)}>
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                            Marquer comme vu
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </TabsContent>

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
                              {eleve.declareAbsence && eleve.declarationInfo ? (
                                <span className="font-medium text-amber-800">
                                  Absent{eleve.sexe === "F" ? "e" : ""}, {eleve.declarationInfo}
                                  {eleve.declarationVue ? " — vue" : ""}
                                </span>
                              ) : eleve.statut === "FERME" ? (
                                <span className="text-stone-500">
                                  {eleve.entreeAt ? `Scan constaté à ${formatHeureDakar(eleve.entreeAt)}` : "Aucun passage attendu"}
                                  {eleve.sortieAt ? ` · Sortie ${formatHeureDakar(eleve.sortieAt)}` : ""}
                                </span>
                              ) : (
                                <>
                                  {eleve.entreeAt ? `Entrée ${formatHeureDakar(eleve.entreeAt)}` : "Pas encore arrivé"}
                                  {eleve.sortieAt ? ` · Sortie ${formatHeureDakar(eleve.sortieAt)}` : ""}
                                </>
                              )}
                            </p>
                          </div>
                          <StatutBadge eleve={eleve} fermetureTypeLabel={data?.compteurs.fermetureTypeLabel} />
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
            {data?.compteurs.ecoleFermee ? (
              // Jour de fermeture : aucune alerte ne s'affiche ni ne se déclenche.
              <Badge className="gap-1 border-stone-200 bg-stone-100 text-stone-700">
                <CalendarClock className="size-3.5" aria-hidden="true" />
                École fermée aujourd'hui — {data.compteurs.fermetureLabel} : aucune alerte non-arrivée.
              </Badge>
            ) : (
              <>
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
              </>
            )}
          </div>

          {!data?.compteurs.ecoleFermee && (!alertesData || alertesData.alertes.length === 0) ? (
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
                  {alertesData?.alertes.map((a) => (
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
                    <li key={m.id} className={cn("rounded-xl border p-3", m.senderRole === "PARENT" && !m.heard ? "border-amber-300 bg-amber-50/60" : "border-stone-200")}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">
                          {m.senderRole === "PARENT"
                            ? `Vocal du parent — ${m.senderName ?? "parent"}`
                            : (m.title ?? "Message vocal")}
                          {m.senderRole === "PARENT" ? (
                            m.heard ? (
                              <Badge className="ml-2 border-emerald-200 bg-emerald-100 text-emerald-800">Écouté</Badge>
                            ) : (
                              <Badge className="ml-2 border-amber-200 bg-amber-100 text-amber-900">À écouter</Badge>
                            )
                          ) : null}
                        </p>
                        <Badge className="border-stone-200 bg-stone-100 text-stone-700">
                          {m.senderRole === "PARENT" ? "Parent → école" : m.targetLabel}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateDakar(m.createdAt)} à {formatHeureDakar(m.createdAt)} · {m.durationSec} s
                        {m.senderRole === "PARENT" ? " · l'écoute est signalée au parent (« Vu par la direction »)" : ` · écouté ${m.listenedCount} fois`}
                      </p>
                      <audio
                        controls
                        preload="none"
                        src={m.fileUrl}
                        className="mt-2 w-full"
                        onPlay={() => {
                          if (m.senderRole === "PARENT" && !m.heard) void marquerVocalEcoute(m.id);
                        }}
                      />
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
                          placeholder="+221 77 135 13 54"
                          className="h-11"
                        />
                        <p className="text-xs text-muted-foreground">
                          Indicatif + espaces, affiché partout : {formatPhoneSn(horairesData.horaires.contactPhone) || "exemple : +221 77 135 13 54"}
                        </p>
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

                {/* Seuil de sortie autonome (âge minimal) */}
                <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3">
                  <div>
                    <Label htmlFor="seuil-sortie" className="text-xs">Sortie autonome — âge minimal (ans)</Label>
                    <Input
                      id="seuil-sortie"
                      type="number"
                      min={1}
                      max={25}
                      value={seuilSortie}
                      onChange={(e) => setSeuilSortie(Number(e.target.value) || 15)}
                      className="h-10 w-28"
                    />
                  </div>
                  <Button variant="outline" className="h-10" onClick={() => void saveSeuilSortie()}>
                    <Save className="size-4" aria-hidden="true" />
                    Enregistrer le seuil
                  </Button>
                  <p className="max-w-md text-xs text-muted-foreground">
                    L&apos;interrupteur « sortie autonome » n&apos;apparaît chez les parents QUE pour les élèves de cet âge
                    minimum — pas d&apos;interrupteur de sortie seule pour un élève de primaire.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* ── Calendrier des jours de fermeture (propre à l'école) ── */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Calendrier des jours de fermeture</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Jours fériés du Sénégal préchargés, fêtes religieuses à date variable (ajustables), vacances
                  scolaires et fermetures exceptionnelles. Un jour fermé : aucune alerte non-arrivée, aucun absent
                  comptabilisé, pas de cantine facturée, pas de bus — bandeau affiché des deux côtés et notification
                  aux parents la veille (immédiate pour une fermeture exceptionnelle).
                </p>

                {fetesAConfirmer.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                    <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
                    <span className="font-semibold">
                      Confirmez les dates de {fetesAConfirmer.join(" et de ")}
                    </span>
                    {fetesAConfirmer.map((f) => (
                      <Button
                        key={f}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => {
                          setFermType("RELIGIEUX");
                          setFermLabel(f);
                        }}
                      >
                        Saisir {f}
                      </Button>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" className="h-9 gap-1" onClick={() => void prechargerFeries()}>
                    <CalendarClock className="size-3.5" aria-hidden="true" />
                    Précharger les fériés du Sénégal
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    1er janvier · 4 avril · 1er mai · 15 août · 1er novembre · 25 décembre
                  </span>
                </div>

                <div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Type</Label>
                    <Select value={fermType} onValueChange={(v) => setFermType(v as typeof fermType)}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RELIGIEUX">Fête religieuse (Korité, Tabaski, Tamkharit, Maouloud, Magal de Touba…)</SelectItem>
                        <SelectItem value="VACANCES">Vacances scolaires (du… au…)</SelectItem>
                        <SelectItem value="EXCEPTIONNEL">Fermeture exceptionnelle (grève, intempéries, événement)</SelectItem>
                        <SelectItem value="FERIE">Jour férié</SelectItem>
                      </SelectContent>
                    </Select>
                    {fermType === "RELIGIEUX" && fetesProposees.length > 0 ? (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {fetesProposees.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setFermLabel(f)}
                            className="rounded-full border border-stone-300 px-2 py-0.5 text-[11px] font-semibold text-stone-600 hover:border-emerald-600 hover:text-emerald-700"
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Libellé</Label>
                    <Input value={fermLabel} onChange={(e) => setFermLabel(e.target.value)} placeholder="Ex : Tabaski, Vacances de Noël…" className="h-10" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Du</Label>
                    <Input type="date" value={fermDu} onChange={(e) => setFermDu(e.target.value)} className="h-10" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Au {fermType === "FERIE" ? "(jour unique)" : ""}</Label>
                    <Input type="date" value={fermType === "FERIE" ? fermDu : fermAu} onChange={(e) => (fermType === "FERIE" ? setFermDu(e.target.value) : setFermAu(e.target.value))} disabled={fermType === "FERIE"} className="h-10" />
                  </div>
                  <div className="sm:col-span-2">
                    <Button className="h-10 bg-emerald-600 text-white hover:bg-emerald-700" disabled={fermSaving} onClick={() => void ajouterFermeture()}>
                      {fermSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                      Ajouter au calendrier
                    </Button>
                  </div>
                </div>

                {fermetures.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucun jour de fermeture enregistré — l&apos;école est ouverte selon ses horaires habituels.</p>
                ) : (
                  <ul className="divide-y divide-stone-100">
                    {fermetures.map((f) => (
                      <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">
                            {f.label}
                            <Badge className={cn(
                              "ml-2 text-[10px]",
                              f.type === "EXCEPTIONNEL" ? "border-red-200 bg-red-100 text-red-800" :
                              f.type === "VACANCES" ? "border-sky-200 bg-sky-100 text-sky-800" :
                              f.type === "RELIGIEUX" ? "border-emerald-200 bg-emerald-100 text-emerald-800" :
                              "border-amber-200 bg-amber-100 text-amber-900"
                            )}>{f.typeLabel}</Badge>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {f.startDate === f.endDate ? f.startDate : `du ${f.startDate} au ${f.endDate}`}
                          </p>
                        </div>
                        <Button variant="outline" size="sm" className="h-8 text-red-700 hover:bg-red-50" onClick={() => void supprimerFermeture(f.id)}>
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Retirer
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
          </Tabs>
        </TabsContent>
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
