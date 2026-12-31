"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarX2,
  Car,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  School,
  Siren,
  Square,
  Thermometer,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import {
  AudioRecorder,
  fetchSchoolOrgs,
  formatDateDakar,
  formatHeureDakar,
  loadStoredOrgId,
  storeOrgId,
  type SchoolOrg,
} from "../school-client";

type EnfantDto = {
  eleveId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  classeName: string;
  organisationId: string;
  organisationName: string;
  /** Sortie seul autorisée — activée UNIQUEMENT par les parents (cette bascule). */
  sortieAutonome: boolean;
  today: {
    statut: "ABSENT" | "PRESENT" | "SORTI";
    entreeAt: string | null;
    sortieAt: string | null;
    declareAbsence: boolean;
    motifAbsence: string | null;
  };
  jours: { date: string; entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; motif: string | null }[];
};

type MessageVocal = {
  id: string;
  title: string | null;
  durationSec: number;
  fileUrl: string;
  broadcast: string;
  senderName: string;
  listenedByMe: boolean;
  createdAt: string;
  reponses: { id: string; senderName: string; isMine: boolean; durationSec: number; fileUrl: string; createdAt: string }[];
};

type AlerteNonArriveDto = {
  id: string;
  eleveId: string;
  firstName: string;
  lastName: string;
  classeName: string;
  organisationId: string;
  organisationName: string;
  statut: "OUVERTE" | "JUSTIFIEE" | "ARRIVEE";
  motif: string | null;
  motifLabel: string | null;
  note: string | null;
  justifAudioUrl: string | null;
  triggeredAt: string;
  resolvedAt: string | null;
};

function etatDuJourLabel(enfant: EnfantDto): string {
  const t = enfant.today;
  if (t.declareAbsence) return "Absence déclarée";
  if (t.statut === "PRESENT" && t.entreeAt) return `Entré à ${formatHeureDakar(t.entreeAt)} — pas encore sorti`;
  if (t.statut === "SORTI") {
    return `Entré à ${formatHeureDakar(t.entreeAt)}, sorti à ${formatHeureDakar(t.sortieAt)}`;
  }
  return "Pas encore arrivé à l'école";
}

export default function ParentClient({ userName, moduleStates }: { userName: string; moduleStates?: Record<string, boolean> }) {
  const mod = (key: string, fallback = true) => moduleStates ? moduleStates[key] !== false : fallback;
  const modPresence = mod("presence");
  const modPrevenir = mod("prevenir");
  const modBoiteVocale = mod("boite_vocale");
  const modSortie = mod("sortie_autonome");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");

  const [enfants, setEnfants] = useState<EnfantDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [messages, setMessages] = useState<MessageVocal[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(true);

  // Alertes « enfant non arrivé » : confirmation en un clic
  const [alertes, setAlertes] = useState<AlerteNonArriveDto[]>([]);
  const [alerteNotes, setAlerteNotes] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Message vocal d'absence : enregistrement depuis l'onglet absence
  const [voiceAlerteFor, setVoiceAlerteFor] = useState<string | null>(null);
  const [voiceAlerteSec, setVoiceAlerteSec] = useState(0);
  const alerteRecorderRef = useRef<AudioRecorder | null>(null);
  const alerteTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Sortie autonome : bascule par enfant (parent uniquement)
  const [sortieAutonomeBusy, setSortieAutonomeBusy] = useState<string | null>(null);

  // Absence
  const [absenceOpen, setAbsenceOpen] = useState(false);
  const [absenceEnfant, setAbsenceEnfant] = useState<EnfantDto | null>(null);
  const [absenceDate, setAbsenceDate] = useState("");
  const [absenceMotif, setAbsenceMotif] = useState("");
  const [absenceSaving, setAbsenceSaving] = useState(false);

  // Réponse vocale
  const [replyingFor, setReplyingFor] = useState<string | null>(null);
  const [replySec, setReplySec] = useState(0);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["PARENT"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé aux parents d'élèves inscrits.");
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

  const [periode, setPeriode] = useState<"jour" | "semaine" | "mois" | "annee">("semaine");

  const loadJournal = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/parent/journal?orgId=${orgId}&periode=${periode}`);
      if (res.ok) {
        const json = (await res.json()) as { enfants: EnfantDto[] };
        setEnfants(json.enfants);
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, periode]);

  const loadMessages = useCallback(async () => {
    if (!orgId) return;
    setMessagesLoading(true);
    try {
      const res = await fetch(`/api/parent/messages-vocaux?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as { messages: MessageVocal[] };
        setMessages(json.messages);
      }
    } finally {
      setMessagesLoading(false);
    }
  }, [orgId]);

  const loadAlertes = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/parent/alertes?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as { alertes: AlerteNonArriveDto[] };
        setAlertes(json.alertes);
      }
    } catch {
      // best-effort : la carte d'alerte n'est pas bloquante
    }
  }, [orgId]);

  useEffect(() => {
    void loadJournal();
    void loadMessages();
    void loadAlertes();
  }, [loadJournal, loadMessages, loadAlertes]);

  async function declarerAbsence() {
    if (!orgId || !absenceEnfant) return;
    if (!absenceDate) {
      toast.error("Choisissez la date de l'absence.");
      return;
    }
    setAbsenceSaving(true);
    try {
      const res = await fetch("/api/school/absences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, eleveId: absenceEnfant.eleveId, date: absenceDate, motif: absenceMotif.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Déclaration impossible");
        return;
      }
      toast.success(`Absence de ${absenceEnfant.firstName} déclarée pour le ${formatDateDakar(absenceDate)}`);
      setAbsenceOpen(false);
      setAbsenceMotif("");
      void loadJournal();
    } finally {
      setAbsenceSaving(false);
    }
  }

  async function confirmerAlerte(alerte: AlerteNonArriveDto, motif: "MALADE" | "EN_ROUTE" | "URGENCE") {
    if (!orgId || confirmingId) return;
    setConfirmingId(`${alerte.id}:${motif}`);
    try {
      const res = await fetch("/api/parent/alertes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alerteId: alerte.id, motif, note: (alerteNotes[alerte.id] ?? "").trim() }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Confirmation impossible");
        return;
      }
      toast.success(`École informée : ${motif === "MALADE" ? "enfant malade" : motif === "EN_ROUTE" ? "en route / retard" : "urgence — l'enfant a quitté la maison"}`);
      setAlerteNotes((prev) => ({ ...prev, [alerte.id]: "" }));
      void loadAlertes();
      void loadJournal();
    } finally {
      setConfirmingId(null);
    }
  }

  /** Message vocal d'absence : l'enregistrement est envoyé à la direction. */
  async function startVoiceAlerte(alerteId: string) {
    try {
      const rec = new AudioRecorder();
      await rec.start();
      alerteRecorderRef.current = rec;
      setVoiceAlerteFor(alerteId);
      setVoiceAlerteSec(0);
      alerteTimerRef.current = setInterval(() => {
        setVoiceAlerteSec((s) => {
          if (s >= 120) {
            void stopVoiceAlerte();
            return 120;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopVoiceAlerte() {
    if (alerteTimerRef.current) {
      clearInterval(alerteTimerRef.current);
      alerteTimerRef.current = null;
    }
    const rec = alerteRecorderRef.current;
    const alerteId = voiceAlerteFor;
    alerteRecorderRef.current = null;
    setVoiceAlerteFor(null);
    if (!rec || !alerteId) return;
    try {
      const { blob } = await rec.stop();
      const form = new FormData();
      form.append("alerteId", alerteId);
      form.append("audio", new Blob([blob], { type: "audio/webm" }), "justification.webm");
      const res = await fetch("/api/parent/alertes/voix", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Envoi du message vocal impossible");
        return;
      }
      toast.success("Message vocal transmis à l'école — la direction pourra l'écouter");
      void loadAlertes();
    } catch {
      toast.error("Enregistrement annulé");
    } finally {
      setVoiceAlerteSec(0);
    }
  }

  /** Sortie autonome : activable uniquement par les parents (cette PWA). */
  async function toggleSortieAutonome(enfant: EnfantDto, active: boolean) {
    setSortieAutonomeBusy(enfant.eleveId);
    try {
      const res = await fetch("/api/parent/sortie-autonome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eleveId: enfant.eleveId, active }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Modification impossible");
        return;
      }
      setEnfants((prev) => prev.map((e) => (e.eleveId === enfant.eleveId ? { ...e, sortieAutonome: active } : e)));
      toast.success(
        active
          ? `Sortie autonome activée : ${enfant.firstName} pourra sortir seul (coche verte pour le gardien)`
          : `Sortie autonome désactivée : la sortie de ${enfant.firstName} sans adulte autorisé est bloquée`
      );
    } finally {
      setSortieAutonomeBusy(null);
    }
  }

  async function marquerEcoute(messageId: string) {
    if (!orgId) return;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, listenedByMe: true } : m)));
    try {
      await fetch("/api/parent/messages-vocaux", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, messageId, action: "listen" }),
      });
    } catch {
      // Le marquage sera refait à la prochaine écoute.
    }
  }

  async function startReply(messageId: string) {
    try {
      const rec = new AudioRecorder();
      await rec.start();
      recorderRef.current = rec;
      setReplyingFor(messageId);
      setReplySec(0);
      timerRef.current = setInterval(() => {
        setReplySec((s) => {
          if (s >= 180) {
            void stopReply();
            return 180;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopReply() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    const messageId = replyingFor;
    recorderRef.current = null;
    setReplyingFor(null);
    if (!rec || !messageId || !orgId) return;
    try {
      const { blob, durationSec } = await rec.stop();
      const form = new FormData();
      form.append("orgId", orgId);
      form.append("messageId", messageId);
      form.append("action", "reply");
      form.append("audio", new Blob([blob], { type: "audio/webm" }), "reponse.webm");
      form.append("durationSec", String(durationSec));
      const res = await fetch("/api/parent/messages-vocaux", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Envoi impossible");
        return;
      }
      toast.success("Réponse vocale envoyée à la direction");
      void loadMessages();
    } catch {
      toast.error("Enregistrement annulé");
    } finally {
      setReplySec(0);
    }
  }

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      if (alerteTimerRef.current) clearInterval(alerteTimerRef.current);
      alerteRecorderRef.current?.cancel();
    },
    []
  );

  if (!ready) {
    return <div className="mx-auto max-w-2xl p-6 text-sm text-muted-foreground">Chargement de votre espace parent…</div>;
  }

  const todayLabel = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Dakar",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <School className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            Espace parent
          </h1>
          <p className="mt-1 text-sm capitalize text-muted-foreground">{todayLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          {orgs.length > 1 ? (
            <Select value={orgId} onValueChange={(v) => { setOrgId(v); storeOrgId(v); }}>
              <SelectTrigger className="h-11 w-[210px]" aria-label="Choisir l'école">
                <SelectValue placeholder="École" />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((o) => (
                  <SelectItem key={o.organisation.id} value={o.organisation.id}>
                    {o.organisation.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-sm font-medium text-stone-600">{orgs[0]?.organisation.name ?? ""}</p>
          )}
          <LogoutIconButton
            label="Se déconnecter de l'espace parent"
            className="border border-stone-200 text-stone-500 hover:bg-red-50 hover:text-red-600"
          />
        </div>
      </div>

      {/* Sélecteur de période du tableau de présence */}
      <div className="flex items-center gap-1 rounded-xl border bg-white p-1" role="group" aria-label="Période du tableau de présence">
        {([
          { value: "jour", label: "Jour" },
          { value: "semaine", label: "Semaine" },
          { value: "mois", label: "Mois" },
          { value: "annee", label: "Année" },
        ] as const).map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => setPeriode(p.value)}
            className={cn(
              "h-9 flex-1 rounded-lg text-sm font-semibold transition-colors",
              periode === p.value ? "bg-emerald-600 text-white" : "text-stone-600 hover:bg-stone-100"
            )}
            aria-pressed={periode === p.value}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Alertes « enfant non arrivé » — confirmation en un clic */}
      {alertes.length > 0 && (
        <div className="space-y-3">
          {alertes
            .filter((a) => a.statut === "OUVERTE")
            .map((a) => (
              <Card key={a.id} className="border-red-300 bg-red-50">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-bold text-red-900">
                        Alerte : {a.firstName} {a.lastName} n&apos;est pas arrivé à l&apos;école
                      </p>
                      <p className="mt-0.5 text-xs text-red-800">
                        {a.classeName} · déclenchée à {formatHeureDakar(a.triggeredAt)} — aucune entrée scannée ce
                        matin et aucune absence déclarée. Merci de confirmer la situation en un clic :
                      </p>
                    </div>
                  </div>
                  <Input
                    value={alerteNotes[a.id] ?? ""}
                    onChange={(e) => setAlerteNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    placeholder="Précision (optionnelle) : rendez-vous médical, transport en retard…"
                    className="h-10 border-red-200 bg-white"
                    aria-label={`Précision pour ${a.firstName}`}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {voiceAlerteFor === a.id ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-10"
                        onClick={() => void stopVoiceAlerte()}
                      >
                        <Square className="size-4" aria-hidden="true" />
                        Arrêter et envoyer ({voiceAlerteSec} s)
                        <MicOff className="size-4 animate-pulse" aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 gap-1 border-red-200 bg-white"
                        disabled={voiceAlerteFor !== null || confirmingId !== null}
                        onClick={() => void startVoiceAlerte(a.id)}
                      >
                        <Mic className="size-4" aria-hidden="true" />
                        Message vocal à la direction
                      </Button>
                    )}
                    {a.justifAudioUrl ? (
                      <audio controls preload="none" src={a.justifAudioUrl} className="h-10 max-w-full flex-1" aria-label="Votre message vocal envoyé" />
                    ) : null}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Button
                      className="h-12 flex-col justify-center gap-0.5 bg-amber-500 px-1 text-white hover:bg-amber-600"
                      disabled={confirmingId !== null}
                      onClick={() => void confirmerAlerte(a, "MALADE")}
                    >
                      {confirmingId === `${a.id}:MALADE` ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Thermometer className="size-4" aria-hidden="true" />
                      )}
                      <span className="whitespace-normal text-center text-xs leading-tight">Enfant malade</span>
                    </Button>
                    <Button
                      className="h-12 flex-col justify-center gap-0.5 bg-sky-600 px-1 text-white hover:bg-sky-700"
                      disabled={confirmingId !== null}
                      onClick={() => void confirmerAlerte(a, "EN_ROUTE")}
                    >
                      {confirmingId === `${a.id}:EN_ROUTE` ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Car className="size-4" aria-hidden="true" />
                      )}
                      <span className="whitespace-normal text-center text-xs leading-tight">En route / Retard</span>
                    </Button>
                    <Button
                      variant="destructive"
                      className="h-12 flex-col justify-center gap-0.5 px-1"
                      disabled={confirmingId !== null}
                      onClick={() => void confirmerAlerte(a, "URGENCE")}
                    >
                      {confirmingId === `${a.id}:URGENCE` ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Siren className="size-4" aria-hidden="true" />
                      )}
                      <span className="whitespace-normal text-center text-[11px] leading-tight">Urgence : l&apos;enfant a quitté la maison</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          {alertes
            .filter((a) => a.statut !== "OUVERTE")
            .map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
              >
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>
                  {a.statut === "JUSTIFIEE"
                    ? `Confirmation transmise à l'école pour ${a.firstName} : « ${a.motifLabel ?? "motif précisé"} »${a.note ? ` — ${a.note}` : ""}.`
                    : `${a.firstName} ${a.lastName} est arrivé à l'école — alerte levée.`}
                </span>
              </div>
            ))}
        </div>
      )}

      {/* État du jour de chaque enfant */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      ) : enfants.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Aucun enfant lié à votre compte. Contactez la direction de l&apos;école pour rattacher votre téléphone au dossier de votre enfant.
          </CardContent>
        </Card>
      ) : (
        enfants.map((enfant) => (
          <Card key={enfant.eleveId}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2">
                  {enfant.photoUrl ? (
                    <img src={enfant.photoUrl} alt={`Photo de ${enfant.firstName}`} className="size-10 rounded-full object-cover ring-1 ring-stone-200" />
                  ) : (
                    <span className="flex size-10 items-center justify-center rounded-full bg-stone-200 text-xs font-bold text-stone-600">
                      {initials(`${enfant.firstName} ${enfant.lastName}`)}
                    </span>
                  )}
                  <span>
                    {enfant.firstName} {enfant.lastName}
                    <span className="ml-1 text-xs font-medium text-muted-foreground">{enfant.classeName}</span>
                  </span>
                </span>
                {modPrevenir && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 gap-1 text-amber-800 hover:bg-amber-50"
                  onClick={() => {
                    setAbsenceEnfant(enfant);
                    setAbsenceDate(new Date().toISOString().slice(0, 10));
                    setAbsenceOpen(true);
                  }}
                >
                  <CalendarX2 className="size-4" aria-hidden="true" />
                  Absence
                </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {modPresence && (
              <div
                className={cn(
                  "rounded-xl border p-3 text-sm font-semibold",
                  enfant.today.declareAbsence
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : enfant.today.statut === "PRESENT"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : enfant.today.statut === "SORTI"
                        ? "border-stone-200 bg-stone-50 text-stone-800"
                        : "border-red-200 bg-red-50 text-red-800"
                )}
              >
                {etatDuJourLabel(enfant)}
                {enfant.today.motifAbsence ? (
                  <span className="block text-xs font-normal">Motif déclaré : {enfant.today.motifAbsence}</span>
                ) : null}
              </div>
              )}

              {/* Sortie autonome — activable UNIQUEMENT par les parents (module « sortie_autonome ») */}
              {modSortie && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">
                    Sortie autonome
                    {enfant.sortieAutonome ? (
                      <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">Autorisée</Badge>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Pour les grands (collège / lycée) : autorisez {enfant.firstName} à sortir seul. Sans cette
                    autorisation, la sortie sans adulte autorisé est bloquée au portail (coche verte pour le gardien).
                  </p>
                </div>
                <Switch
                  checked={enfant.sortieAutonome}
                  onCheckedChange={(v) => void toggleSortieAutonome(enfant, v)}
                  disabled={sortieAutonomeBusy === enfant.eleveId}
                  aria-label={`Sortie autonome de ${enfant.firstName}`}
                />
              </div>
              )}

              <details className="rounded-xl border p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  {periode === "jour"
                    ? "Tableau de présence du jour"
                    : periode === "semaine"
                      ? "Tableau de présence de la semaine"
                      : periode === "mois"
                        ? "Tableau de présence du mois"
                        : "Tableau de présence de l'année"}
                </summary>
                {enfant.jours.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">Aucun passage enregistré sur la période.</p>
                ) : (
                  <ul className="mt-2 max-h-60 divide-y divide-stone-100 overflow-y-auto">
                    {enfant.jours.map((j) => (
                      <li key={j.date} className="flex items-center justify-between gap-2 py-2 text-sm">
                        <span className="capitalize text-stone-600">{formatDateDakar(j.date)}</span>
                        <span className="text-right text-xs font-medium text-stone-800">
                          {j.declareAbsence && !j.entreeAt ? (
                            <span className="text-amber-800">Absence déclarée{j.motif ? ` — ${j.motif}` : ""}</span>
                          ) : (
                            <>
                              {j.entreeAt ? `Entrée ${formatHeureDakar(j.entreeAt)}` : "Pas d'entrée"}
                              {j.sortieAt ? ` · Sortie ${formatHeureDakar(j.sortieAt)}` : ""}
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </CardContent>
          </Card>
        ))
      )}

      {/* Boîte vocale (module « boite_vocale ») */}
      {modBoiteVocale && (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Volume2 className="size-4 text-emerald-700" aria-hidden="true" />
            Boîte vocale de l&apos;école
          </CardTitle>
        </CardHeader>
        <CardContent>
          {messagesLoading ? (
            <div className="h-16 animate-pulse rounded-lg bg-stone-100" />
          ) : messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun message vocal de la direction pour le moment.</p>
          ) : (
            <ul className="max-h-96 space-y-3 overflow-y-auto">
              {messages.map((m) => (
                <li key={m.id} className={cn("rounded-xl border p-3", !m.listenedByMe && "border-emerald-300 bg-emerald-50/50")}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">
                      {m.title ?? "Message de la direction"}
                      {!m.listenedByMe ? (
                        <Badge className="ml-2 border-emerald-200 bg-emerald-100 text-emerald-800">Nouveau</Badge>
                      ) : null}
                    </p>
                    <span className="text-xs text-muted-foreground">
                      {formatDateDakar(m.createdAt)} · {m.durationSec} s
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Par {m.senderName} · {m.broadcast === "ALL" ? "toute l'école" : m.broadcast === "UNITE" ? "sa classe" : "à propos de votre enfant"}
                  </p>
                  <audio
                    controls
                    preload="none"
                    src={m.fileUrl}
                    className="mt-2 w-full"
                    onPlay={() => void marquerEcoute(m.id)}
                  />
                  {m.reponses.length > 0 ? (
                    <ul className="mt-2 space-y-2 border-t pt-2">
                      {m.reponses.map((r) => (
                        <li key={r.id} className="text-sm">
                          <p className="text-xs font-medium text-stone-700">
                            {r.isMine ? "Votre réponse" : `Autre réponse`} · {formatDateDakar(r.createdAt)} · {r.durationSec} s
                          </p>
                          <audio controls preload="none" src={r.fileUrl} className="mt-1 w-full" />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="mt-2 flex items-center gap-2">
                    {replyingFor === m.id ? (
                      <Button type="button" variant="destructive" size="sm" className="h-10" onClick={() => void stopReply()}>
                        <Square className="size-4" aria-hidden="true" />
                        Arrêter et envoyer ({replySec} s)
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" className="h-10 gap-1" onClick={() => void startReply(m.id)}>
                        <Mic className="size-4 text-emerald-700" aria-hidden="true" />
                        Répondre vocalement
                      </Button>
                    )}
                    {replyingFor === m.id ? <MicOff className="size-4 animate-pulse text-red-600" aria-hidden="true" /> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      )}

      {/* Dialog déclaration d'absence */}
      <Dialog open={absenceOpen} onOpenChange={setAbsenceOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Déclarer une absence</DialogTitle>
            <DialogDescription>
              {absenceEnfant ? `${absenceEnfant.firstName} ${absenceEnfant.lastName}` : ""} — l&apos;école sera informée et ne déclenchera pas d&apos;alerte « non arrivé ».
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="absence-date">Date de l&apos;absence</Label>
              <Input id="absence-date" type="date" value={absenceDate} onChange={(e) => setAbsenceDate(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="absence-motif">Motif (optionnel)</Label>
              <Textarea
                id="absence-motif"
                value={absenceMotif}
                onChange={(e) => setAbsenceMotif(e.target.value)}
                placeholder="Maladie, rendez-vous médical, voyage de famille…"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbsenceOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => void declarerAbsence()} disabled={absenceSaving} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {absenceSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Déclarer l&apos;absence
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
