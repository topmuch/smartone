"use client";

// ─────────────────────────────────────────────────────────────
// PARENT PWA — de VRAIS onglets (Suivi · Prévenir l'école · Où est [prénom] ?
// · Messagerie · Cantine · Bus), affichés selon les modules actifs de l'école.
// Source de vérité unique : /api/parent/journal (même table que l'école).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bus,
  CalendarX2,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Eye,
  Link2,
  Loader2,
  MapPin,
  Megaphone,
  Mic,
  MicOff,
  Play,
  School,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Square,
  Thermometer,
  Trash2,
  Utensils,
  Volume2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { cn, formatPhone, initials } from "@/lib/utils";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import NotificationsBellParent from "./notifications-bell";
import {
  AudioRecorder,
  compressImage,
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
  sexe: string;
  photoUrl: string | null;
  classeName: string;
  organisationId: string;
  organisationName: string;
  organisationLogo?: string | null;
  sortieAutonome: boolean;
  sortieAutonomeEligible: boolean;
  sortieAutonomeSeuil: number;
  cantineInscrit?: boolean;
  busInscrit?: boolean;
  urgenceActive: boolean;
  urgenceSource: string | null;
  today: {
    statut: "ABSENT" | "PRESENT" | "SORTI" | "FERME";
    fermetureLabel?: string | null;
    entreeAt: string | null;
    sortieAt: string | null;
    declareAbsence: boolean;
    motifAbsence: string | null;
    declaration: { createdAt: string; vueAt: string | null; commentaire: string | null; audioUrl: string | null; declaredByName: string | null } | null;
  };
  jours: { date: string; entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; motif: string | null; ferme?: boolean; fermetureLabel?: string | null }[];
};

type MessageVocal = {
  id: string;
  title: string | null;
  durationSec: number;
  fileUrl: string;
  broadcast: string;
  senderName: string;
  senderRole?: string;
  isMine?: boolean;
  listenedByMe: boolean;
  /** MES envois : la direction a lu/écouté ? → « Vu par la direction ». */
  vuParDirection?: boolean;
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

type DeclarationDto = {
  id: string;
  eleveId: string;
  date: string;
  motif: string | null;
  commentaire: string | null;
  audioUrl: string | null;
  justificatifUrl?: string | null;
  statut: string;
  vueAt: string | null;
  createdAt: string;
  declaredByName: string | null;
};

type BandeauFermeture = {
  type: string;
  label: string;
  startDate: string;
  endDate: string;
  quand: "AUJOURDHUI" | "DEMAIN" | "A_VENIR";
};

/** Annonce de l'école (texte / image / vocale) affichée automatiquement sur
 *  le tableau de bord des parents à leur connexion. */
type AnnonceDto = {
  id: string;
  type: "TEXTE" | "IMAGE" | "VOCALE";
  titre: string;
  texte: string | null;
  imageUrl: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  syntheseVocale: boolean;
  createdByName: string;
  createdAt: string;
};

type EtapeFrise = { key: string; label: string; heure: string | null; iso: string | null; horsHoraires?: boolean };

type OuEstDto = {
  eleve: { firstName: string; sexe: string; classeName: string };
  date: string;
  ferme: { type: string; label: string } | null;
  frise: EtapeFrise[];
  /** Bloc « Dernier scan connu » : toutes dates confondues, avec mention hors horaires / jour fermé. */
  dernierScan: { label: string; at: string; jourFerme: boolean; horsHoraires: boolean } | null;
  busPosition: { lat: number; lng: number; heure: string; busName: string | null } | null;
  urgence: { active: boolean; source: string | null };
};

type TuteurUrgence = { id: string; name: string; relation: string; phone: string; isPrimary: boolean; urgenceContact: boolean; isMe: boolean };

const MOTIFS = [
  { value: "MALADE", label: "Enfant malade" },
  { value: "RDV_MEDICAL", label: "Rendez-vous médical" },
  { value: "RAISON_FAMILIALE", label: "Raison familiale" },
  { value: "EN_ROUTE", label: "En route / Retard" },
  { value: "URGENCE", label: "Urgence" },
  { value: "AUTRE", label: "Autre (précisez)" },
] as const;

const MOTIF_LABELS: Record<string, string> = Object.fromEntries(MOTIFS.map((m) => [m.value, m.label]));

function dakarToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Date courte Dakar : « 20 déc. » — pour la bande de fermeture. */
function dateCourte(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/** ISO YYYY-MM-DD + N jours. */
function addDaysIso(iso: string, days: number): string {
  return new Date(new Date(`${iso}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Élision française devant un nom : « d'Astou » (voyelle initiale),
 *  « de Moussa » sinon. Utilisé partout où un prénom suit « de ». */
function elisionDe(nom: string | null | undefined): string {
  const n = (nom ?? "").trim();
  if (!n) return "de";
  return /^[aeiouàâäéèêëîïôöùûü]/i.test(n) ? `d'${n}` : `de ${n}`;
}

/** État unique et cohérent de la carte enfant (une seule ligne d'état).
 *  École fermée (vacances, férié) : état GRIS — jamais « absent ». */
function etatCarteEnfant(enfant: EnfantDto): { label: string; className: string } {
  const t = enfant.today;
  if (t.statut === "FERME") {
    return {
      label: `École fermée — ${t.fermetureLabel ?? "vacances"} : pas de classe aujourd'hui, aucune absence comptée`,
      className: "border-[#E7DFD3] bg-[#F5F0E8] text-[#1C1917]",
    };
  }
  if (t.statut === "SORTI") {
    return {
      label: `Rentrée : sorti${enfant.sexe === "F" ? "e" : ""} de l'école à ${formatHeureDakar(t.sortieAt ?? t.entreeAt ?? "")}`,
      className: "border-[#E7DFD3] bg-[#F5F0E8] text-[#1C1917]",
    };
  }
  if (t.statut === "PRESENT") {
    return { label: `Présente : arrivé${enfant.sexe === "F" ? "e" : ""} à ${formatHeureDakar(t.entreeAt ?? "")}`, className: "border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]" };
  }
  if (t.declareAbsence) {
    const heure = t.declaration ? formatHeureDakar(t.declaration.createdAt) : "";
    return {
      label: `Absent${enfant.sexe === "F" ? "e" : ""} excusé${heure ? ` — déclarée à ${heure}` : ""}${t.motifAbsence ? ` — ${t.motifAbsence}` : ""}`,
      className: "border-[#D97706] bg-[#FEF3C7] text-[#D97706]",
    };
  }
  return { label: "Pas encore arrivé à l'école", className: "border-[#DC2626] bg-[#FEE2E2] text-[#DC2626]" };
}

export default function ParentClient({ userName, moduleStates }: { userName: string; moduleStates?: Record<string, boolean> }) {
  const mod = (key: string, fallback = true) => (moduleStates ? moduleStates[key] !== false : fallback);
  const modPresence = mod("presence");
  const modPrevenir = mod("prevenir");
  const modOuEst = mod("ou_est_enfant");
  const modBoiteVocale = mod("boite_vocale");
  const modCantine = mod("cantine");
  const modBus = mod("bus");
  const modSortie = mod("sortie_autonome");
  const router = useRouter();

  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [tab, setTab] = useState("suivi");

  const [enfants, setEnfants] = useState<EnfantDto[]>([]);
  const [selectedEleveId, setSelectedEleveId] = useState("");
  const [loading, setLoading] = useState(true);
  const [bandeau, setBandeau] = useState<BandeauFermeture | null>(null);
  /** Première charge du journal effectuée — ensuite, plus de squelette. */
  const journalChargeRef = useRef(false);

  // ── Annonces de l'école : affichées automatiquement à la connexion ──
  const [annonces, setAnnonces] = useState<AnnonceDto[]>([]);
  const [annoncesFermees, setAnnoncesFermees] = useState<string[]>([]);
  const [annonceEnLecture, setAnnonceEnLecture] = useState<string | null>(null);

  const [messages, setMessages] = useState<MessageVocal[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(true);

  const [alertes, setAlertes] = useState<AlerteNonArriveDto[]>([]);
  const [alerteNotes, setAlerteNotes] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const [periode, setPeriode] = useState<"jour" | "semaine" | "mois" | "annee">("semaine");

  // Prévenir l'école — déclaration anticipée
  const [declarations, setDeclarations] = useState<DeclarationDto[]>([]);
  const [declEnfantId, setDeclEnfantId] = useState("");
  const [declMotif, setDeclMotif] = useState<string>("MALADE");
  const [declTypeDate, setDeclTypeDate] = useState<"aujourdhui" | "demain" | "periode">("aujourdhui");
  const [declDu, setDeclDu] = useState(dakarToday());
  const [declAu, setDeclAu] = useState(dakarToday());
  const [declCommentaire, setDeclCommentaire] = useState("");
  const [declSending, setDeclSending] = useState(false);
  // Enregistrement vocal de la déclaration (≤ 2 min)
  const [declAudio, setDeclAudio] = useState<{ blob: Blob; sec: number; url: string } | null>(null);
  const [declRecording, setDeclRecording] = useState(false);
  const [declRecordSec, setDeclRecordSec] = useState(0);
  const declRecorderRef = useRef<AudioRecorder | null>(null);
  const declTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Justificatif PHOTO (ordonnance, certificat) — galerie ou appareil photo
  const [declPhoto, setDeclPhoto] = useState<string | null>(null);
  const declPhotoRef = useRef<HTMLInputElement | null>(null);
  // Services suspendus pendant l'absence : interrupteurs « Annuler la cantine /
  // le bus » — visibles uniquement pour les enfants inscrits à ces services.
  const [declAnnulerCantine, setDeclAnnulerCantine] = useState(true);
  const [declAnnulerBus, setDeclAnnulerBus] = useState(true);
  // Écran de confirmation après envoi : « L'école a bien reçu… »
  const [confirmationDecl, setConfirmationDecl] = useState<{
    prenom: string;
    sexe: string;
    du: string;
    au: string;
    motifLabel: string;
    avecVocal: boolean;
    avecPhoto: boolean;
    cantineConcernee: boolean;
    avecCantine: boolean;
    busConcerne: boolean;
    avecBus: boolean;
  } | null>(null);

  // Auto-rattachement : code de récupération de la carte de l'enfant
  const [codeRattachement, setCodeRattachement] = useState("");
  const [rattachementBusy, setRattachementBusy] = useState(false);

  // Où est l'enfant
  const [ouEst, setOuEst] = useState<OuEstDto | null>(null);
  const [ouEstLoading, setOuEstLoading] = useState(false);

  // Urgence caméléon
  const [tuteursUrgence, setTuteursUrgence] = useState<TuteurUrgence[]>([]);
  const [urgenceBusy, setUrgenceBusy] = useState(false);
  const [urgenceOffOpen, setUrgenceOffOpen] = useState(false);

  // Cantine / Bus
  const [cantine, setCantine] = useState<{ abonnements: { id: string; type: string; mois: string | null }[]; passages: { at: string; label: string }[] } | null>(null);
  const [busData, setBusData] = useState<{ bus: { name: string; chauffeur: string | null; phone: string | null; arret: string | null } | null; passages: { at: string; label: string }[]; busPosition: { lat: number; lng: number; heure: string } | null } | null>(null);

  // Réponse vocale à un message de l'école
  const [replyingFor, setReplyingFor] = useState<string | null>(null);
  const [replySec, setReplySec] = useState(0);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Envoi spontané parent → école
  const [sendingSpont, setSendingSpont] = useState(false);
  const [spontSec, setSpontSec] = useState(0);
  const spontRecorderRef = useRef<AudioRecorder | null>(null);
  const spontTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [sortieAutonomeBusy, setSortieAutonomeBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["PARENT"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé aux parents d'élèves inscrits.");
        router.replace("/organisations");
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

  const enfantSelectionne = useMemo(() => enfants.find((e) => e.eleveId === selectedEleveId) ?? enfants[0], [enfants, selectedEleveId]);
  const orgActuelle = orgs.find((o) => o.organisation.id === orgId) ?? orgs[0];

  const loadJournal = useCallback(async () => {
    if (!orgId) return;
    // Le squelette n'apparaît qu'au PREMIER chargement : les rafraîchissements
    // (polling 10 s) mettent à jour les cartes en place — la photo de l'enfant
    // ne doit jamais clignoter.
    if (!journalChargeRef.current) setLoading(true);
    try {
      const res = await fetch(`/api/parent/journal?orgId=${orgId}&periode=${periode}`);
      if (res.ok) {
        const json = (await res.json()) as { enfants: EnfantDto[]; bandeau: BandeauFermeture | null };
        setEnfants(json.enfants);
        setBandeau(json.bandeau ?? null);
        setSelectedEleveId((prev) => (json.enfants.some((e) => e.eleveId === prev) ? prev : (json.enfants[0]?.eleveId ?? "")));
        journalChargeRef.current = true;
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, periode]);

  const loadDeclarations = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/school/absences?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as { declarations: DeclarationDto[] };
        setDeclarations(json.declarations);
      }
    } catch {
      // best-effort
    }
  }, [orgId]);

  // ── Annonces de l'école : chargées une fois à l'ouverture du dashboard.
  //    Fermeture mémorisée localement (par annonce) — une annonce vue n'est
  //    pas re-affichée à chaque changement d'onglet.
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("smartone-annonces-fermees") ?? "[]") as unknown;
      if (Array.isArray(stored)) setAnnoncesFermees(stored.filter((v): v is string => typeof v === "string"));
    } catch {
      // pas de préférence enregistrée
    }
    (async () => {
      try {
        const res = await fetch("/api/parent/annonces");
        if (res.ok) {
          const json = (await res.json()) as { annonces: AnnonceDto[] };
          setAnnonces(json.annonces ?? []);
        }
      } catch {
        // best-effort : l'annonce n'est pas bloquante
      }
    })();
  }, []);

  function fermerAnnonce(id: string) {
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    setAnnonceEnLecture(null);
    setAnnoncesFermees((prev) => {
      const next = [...prev, id];
      try {
        localStorage.setItem("smartone-annonces-fermees", JSON.stringify(next));
      } catch {
        // stockage indisponible : la fermeture reste valable pour la session
      }
      return next;
    });
  }

  /** Synthèse vocale : lit l'annonce à voix haute sur l'appareil du parent
   *  (texte envoyé par le directeur, lu sans fichier audio). */
  function lireAnnonceVocale(a: AnnonceDto) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      toast.error("La lecture vocale n'est pas disponible sur cet appareil.");
      return;
    }
    if (annonceEnLecture === a.id) {
      window.speechSynthesis.cancel();
      setAnnonceEnLecture(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(`${a.titre}. ${a.texte ?? ""}`);
    utterance.lang = "fr-FR";
    utterance.rate = 1;
    const done = () => setAnnonceEnLecture(null);
    utterance.onend = done;
    utterance.onerror = done;
    setAnnonceEnLecture(a.id);
    window.speechSynthesis.speak(utterance);
  }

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

  const loadOuEst = useCallback(async (eleveId: string) => {
    if (!eleveId) return;
    setOuEstLoading(true);
    try {
      const res = await fetch(`/api/parent/ou-est?eleveId=${eleveId}`);
      if (res.ok) setOuEst((await res.json()) as OuEstDto);
    } finally {
      setOuEstLoading(false);
    }
  }, []);

  const loadCantine = useCallback(async (eleveId: string) => {
    if (!eleveId) return;
    try {
      const res = await fetch(`/api/parent/cantine?eleveId=${eleveId}`);
      if (res.ok) setCantine(await res.json());
    } catch {
      // best-effort
    }
  }, []);

  const loadBus = useCallback(async (eleveId: string) => {
    if (!eleveId) return;
    try {
      const res = await fetch(`/api/parent/bus?eleveId=${eleveId}`);
      if (res.ok) setBusData(await res.json());
    } catch {
      // best-effort
    }
  }, []);

  const loadUrgence = useCallback(async (eleveId: string) => {
    if (!eleveId) return;
    try {
      const res = await fetch(`/api/parent/urgence?eleveId=${eleveId}`);
      if (res.ok) {
        const json = (await res.json()) as { tuteurs: TuteurUrgence[] };
        setTuteursUrgence(json.tuteurs);
      }
    } catch {
      // best-effort
    }
  }, []);

  useEffect(() => {
    void loadJournal();
    void loadMessages();
    void loadAlertes();
    void loadDeclarations();
  }, [loadJournal, loadMessages, loadAlertes, loadDeclarations]);

  // École fermée aujourd'hui (vacances, férié) : « Aujourd'hui » n'est PAS
  // proposé dans le formulaire de déclaration — défaut : la rentrée.
  useEffect(() => {
    if (bandeau?.quand === "AUJOURDHUI") {
      const rentree = addDaysIso(bandeau.endDate, 1);
      setDeclTypeDate("periode");
      setDeclDu((prev) => (prev < rentree ? rentree : prev));
      setDeclAu((prev) => (prev < rentree ? rentree : prev));
    }
  }, [bandeau]);

  // Changement d'enfant : les services repartent sur « suspendus » (défaut).
  useEffect(() => {
    setDeclAnnulerCantine(true);
    setDeclAnnulerBus(true);
  }, [selectedEleveId]);

  // Rafraîchit les données de l'onglet actif toutes les 10 s
  useEffect(() => {
    const timer = setInterval(() => {
      if (tab === "suivi") {
        void loadJournal();
        void loadAlertes();
      } else if (tab === "prevenir") {
        void loadDeclarations();
      } else if (tab === "ou-est" && selectedEleveId) {
        void loadOuEst(selectedEleveId);
      } else if (tab === "messagerie") {
        void loadMessages();
      } else if (tab === "cantine" && selectedEleveId) {
        void loadCantine(selectedEleveId);
      } else if (tab === "bus" && selectedEleveId) {
        void loadBus(selectedEleveId);
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [tab, selectedEleveId, loadJournal, loadAlertes, loadDeclarations, loadMessages, loadOuEst, loadCantine, loadBus]);

  useEffect(() => {
    if (tab === "ou-est" && selectedEleveId) void loadOuEst(selectedEleveId);
    if (tab === "cantine" && selectedEleveId) void loadCantine(selectedEleveId);
    if (tab === "bus" && selectedEleveId) void loadBus(selectedEleveId);
    if (tab === "ou-est" && selectedEleveId) void loadUrgence(selectedEleveId);
  }, [tab, selectedEleveId]);

  // ── Déclaration anticipée : vocal ≤ 2 min ──
  async function startDeclRecord() {
    try {
      const rec = new AudioRecorder();
      await rec.start();
      declRecorderRef.current = rec;
      setDeclRecording(true);
      setDeclRecordSec(0);
      declTimerRef.current = setInterval(() => {
        setDeclRecordSec((s) => {
          if (s >= 120) {
            void stopDeclRecord();
            return 120;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopDeclRecord() {
    if (declTimerRef.current) {
      clearInterval(declTimerRef.current);
      declTimerRef.current = null;
    }
    const rec = declRecorderRef.current;
    declRecorderRef.current = null;
    setDeclRecording(false);
    if (!rec) return;
    try {
      const { blob, durationSec } = await rec.stop();
      setDeclAudio({ blob, sec: durationSec, url: URL.createObjectURL(blob) });
      toast.success(`Message vocal enregistré (${durationSec} s) — joignez-le à votre déclaration.`);
    } catch {
      toast.error("Enregistrement annulé");
    } finally {
      setDeclRecordSec(0);
    }
  }

  function supprimerDeclAudio() {
    declRecorderRef.current?.cancel();
    setDeclAudio(null);
  }

  async function envoyerDeclaration() {
    if (!orgId || !enfantSelectionne) return;
    const du = declTypeDate === "aujourdhui" ? dakarToday() : declTypeDate === "demain" ? dakarDemain() : declDu;
    const au = declTypeDate === "periode" ? declAu : du;
    if (!du) {
      toast.error("Choisissez la date de l'absence.");
      return;
    }
    if (declTypeDate === "periode" && au < du) {
      toast.error("Période invalide : la fin est avant le début.");
      return;
    }
    setDeclSending(true);
    try {
      const res = await fetch("/api/school/absences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, eleveId: enfantSelectionne.eleveId, du, au, motif: declMotif, commentaire: declCommentaire.trim(), annulerCantine: declAnnulerCantine, annulerBus: declAnnulerBus }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; declarations?: { id: string }[] } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Déclaration impossible");
        return;
      }
      const declarationIds = json?.declarations?.map((d) => d.id) ?? [];
      // Vocal joint si enregistré
      if (declAudio && declarationIds.length) {
        const form = new FormData();
        form.append("declarationIds", JSON.stringify(declarationIds));
        form.append("audio", new Blob([declAudio.blob], { type: "audio/webm" }), "declaration.webm");
        form.append("durationSec", String(declAudio.sec));
        const resV = await fetch("/api/school/absences/voix", { method: "POST", body: form });
        if (!resV.ok) {
          const jv = (await resV.json().catch(() => null)) as { error?: string } | null;
          toast.warning(`Déclaration envoyée, mais le vocal a été refusé : ${jv?.error ?? "erreur"}`);
        }
      }
      // Justificatif PHOTO joint si choisi (ordonnance, certificat…)
      if (declPhoto && declarationIds.length) {
        try {
          const bytes = await (await fetch(declPhoto)).blob();
          const formP = new FormData();
          formP.append("declarationIds", JSON.stringify(declarationIds));
          formP.append("photo", new Blob([bytes], { type: "image/jpeg" }), "justificatif.jpg");
          const resP = await fetch("/api/school/absences/photo", { method: "POST", body: formP });
          if (!resP.ok) {
            const jp = (await resP.json().catch(() => null)) as { error?: string } | null;
            toast.warning(`Déclaration envoyée, mais la photo a été refusée : ${jp?.error ?? "erreur"}`);
          }
        } catch {
          toast.warning("Déclaration envoyée, mais la photo n'a pas pu être transmise.");
        }
      }
      // Écran de confirmation avec récapitulatif (motif, cantine, bus).
      setConfirmationDecl({
        prenom: enfantSelectionne.firstName,
        sexe: enfantSelectionne.sexe,
        du,
        au,
        motifLabel: MOTIF_LABELS[declMotif] ?? declMotif,
        avecVocal: Boolean(declAudio),
        avecPhoto: Boolean(declPhoto),
        cantineConcernee: Boolean(modCantine && enfantSelectionne.cantineInscrit),
        avecCantine: declAnnulerCantine,
        busConcerne: Boolean(modBus && enfantSelectionne.busInscrit),
        avecBus: declAnnulerBus,
      });
      setDeclCommentaire("");
      setDeclAudio(null);
      setDeclPhoto(null);
      void loadDeclarations();
      void loadJournal();
    } finally {
      setDeclSending(false);
    }
  }

  /** Auto-rattachement : le parent relie son compte à la carte de son enfant. */
  async function rattacherViaCode() {
    if (!codeRattachement.trim() || rattachementBusy) return;
    setRattachementBusy(true);
    try {
      const res = await fetch("/api/parent/rattacher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeRattachement.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        dejaRattache?: boolean;
        eleve?: { firstName: string; classeName: string; organisationName: string };
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Rattachement impossible");
        return;
      }
      toast.success(
        json?.dejaRattache
          ? `Vous suivez déjà ${json.eleve?.firstName ?? "cet enfant"}.`
          : `Bravo : ${json?.eleve?.firstName ?? "votre enfant"} (${json?.eleve?.classeName ?? ""}) est maintenant rattaché à votre compte.`
      );
      setCodeRattachement("");
      void loadJournal();
    } catch {
      toast.error("Rattachement impossible");
    } finally {
      setRattachementBusy(false);
    }
  }

  async function annulerDeclaration(d: DeclarationDto) {
    try {
      const res = await fetch("/api/school/absences", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eleveId: d.eleveId, du: d.date, au: d.date }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Annulation impossible");
        return;
      }
      toast.success(`Déclaration annulée pour le ${formatDateDakar(d.date)} — l'école est notifiée.`);
      void loadDeclarations();
      void loadJournal();
    } catch {
      toast.error("Annulation impossible");
    }
  }

  function dakarDemain(): string {
    return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  }

  // ── Alertes non-arrivée (flux historique préservé : confirmation en 1 clic) ──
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

  // ── Messagerie : réponses + envoi spontané ──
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

  async function startSpont() {
    try {
      const rec = new AudioRecorder();
      await rec.start();
      spontRecorderRef.current = rec;
      setSendingSpont(true);
      setSpontSec(0);
      spontTimerRef.current = setInterval(() => {
        setSpontSec((s) => {
          if (s >= 180) {
            void stopSpont();
            return 180;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopSpont() {
    if (spontTimerRef.current) {
      clearInterval(spontTimerRef.current);
      spontTimerRef.current = null;
    }
    const rec = spontRecorderRef.current;
    spontRecorderRef.current = null;
    setSendingSpont(false);
    if (!rec || !orgId) return;
    try {
      const { blob, durationSec } = await rec.stop();
      const form = new FormData();
      form.append("orgId", orgId);
      form.append("action", "send");
      form.append("audio", new Blob([blob], { type: "audio/webm" }), "message.webm");
      form.append("durationSec", String(durationSec));
      if (selectedEleveId) form.append("eleveId", selectedEleveId);
      const res = await fetch("/api/parent/messages-vocaux", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Envoi impossible");
        return;
      }
      toast.success(`Message vocal envoyé à la direction (${durationSec} s)`);
      void loadMessages();
    } catch {
      toast.error("Enregistrement annulé");
    } finally {
      setSpontSec(0);
    }
  }

  // ── Sortie autonome (seulement si l'élève a l'âge/niveau requis) ──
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
          ? `Sortie autonome activée : ${enfant.firstName} pourra sortir seul${enfant.sexe === "F" ? "e" : ""} (coche verte pour le gardien)`
          : `Sortie autonome désactivée : la sortie ${elisionDe(enfant.firstName)} sans adulte autorisé est bloquée`
      );
    } finally {
      setSortieAutonomeBusy(null);
    }
  }

  // ── Urgence caméléon ──
  async function toggleUrgence(action: "active" | "rentré") {
    if (!enfantSelectionne || !orgId) return;
    setUrgenceBusy(true);
    try {
      const res = await fetch("/api/parent/urgence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eleveId: enfantSelectionne.eleveId, action }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Action impossible");
        return;
      }
      toast.success(
        action === "active"
          ? `Mode urgence activé : tout scan de la carte ${elisionDe(enfantSelectionne.firstName)} vous alerte immédiatement.`
          : `${enfantSelectionne.firstName} est rentré${enfantSelectionne.sexe === "F" ? "e" : ""} — la carte redevient normale immédiatement.`
      );
      void loadJournal();
      void loadOuEst(enfantSelectionne.eleveId);
    } finally {
      setUrgenceBusy(false);
    }
  }

  async function toggleUrgenceContact(tuteur: TuteurUrgence) {
    try {
      const res = await fetch("/api/parent/urgence-contact", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tuteurId: tuteur.id, urgenceContact: !tuteur.urgenceContact }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Modification impossible");
        return;
      }
      setTuteursUrgence((prev) => prev.map((t) => (t.id === tuteur.id ? { ...t, urgenceContact: !tuteur.urgenceContact } : t)));
      toast.success(
        !tuteur.urgenceContact
          ? "Autorisé : en cas d'urgence après l'heure limite, votre numéro et WhatsApp apparaîtront sur la carte de votre enfant."
          : "Autorisation retirée : la carte contactera l'école (ou le numéro d'astreinte)."
      );
    } catch {
      toast.error("Modification impossible");
    }
  }

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      if (spontTimerRef.current) clearInterval(spontTimerRef.current);
      spontRecorderRef.current?.cancel();
      if (declTimerRef.current) clearInterval(declTimerRef.current);
      declRecorderRef.current?.cancel();
    },
    []
  );

  if (!ready) {
    return <div className="mx-auto max-w-2xl p-6 text-sm text-muted-foreground">Chargement de votre espace parent…</div>;
  }

  // Onglets : uniquement les modules actifs de l'école.
  const onglets = [
    { key: "suivi", label: "Suivi", icon: School, visible: modPresence },
    { key: "prevenir", label: "Prévenir l'école", icon: CalendarX2, visible: modPrevenir },
    { key: "ou-est", label: enfantSelectionne ? `Où est ${enfantSelectionne.firstName} ?` : "Où est l'enfant ?", icon: MapPin, visible: modOuEst },
    { key: "messagerie", label: "Messagerie", icon: Mic, visible: modBoiteVocale },
    { key: "cantine", label: "Cantine", icon: Utensils, visible: modCantine },
    { key: "bus", label: "Bus", icon: Bus, visible: modBus },
  ].filter((o) => o.visible);
  const ongletActif = onglets.find((o) => o.key === tab) ?? onglets[0];
  const ongletKey = ongletActif?.key ?? "suivi";

  // École fermée aujourd'hui : « Aujourd'hui » retiré du formulaire, défaut
  // = jour de rentrée (fin de la fermeture + 1). Une seule bande par écran.
  const fermeAujourdhui = bandeau?.quand === "AUJOURDHUI";
  const dateRentreeFermeture = fermeAujourdhui && bandeau?.endDate ? addDaysIso(bandeau.endDate, 1) : null;
  const declCantineDispo = Boolean(modCantine && enfantSelectionne?.cantineInscrit);
  const declBusDispo = Boolean(modBus && enfantSelectionne?.busInscrit);

  const todayLabel = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Dakar",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="theme-ecole mx-auto min-h-screen max-w-2xl space-y-4 px-4 py-4 sm:px-0 sm:py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          {orgActuelle?.organisation.logo ? (
            <img
              src={orgActuelle.organisation.logo}
              alt={`Logo ${orgActuelle.organisation.name}`}
              className="size-12 shrink-0 rounded-xl border object-cover ring-1 ring-[#E7DFD3]"
            />
          ) : null}
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
              <School className="h-6 w-6 shrink-0 text-[#14532D]" aria-hidden="true" />
              Espace parent
            </h1>
            <p className="mt-1 text-sm capitalize text-muted-foreground">{todayLabel}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NotificationsBellParent />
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
            <p className="text-sm font-medium text-[#78716C]">{orgs[0]?.organisation.name ?? ""}</p>
          )}
          <LogoutIconButton
            label="Se déconnecter de l'espace parent"
            redirectTo="/selection-espace"
            className="border border-[#E7DFD3] text-[#78716C] hover:bg-[#FEE2E2] hover:text-[#DC2626]"
          />
        </div>
      </div>

      {/* Bandeau fermeture : UNE SEULE bande par écran (texte commun côté
          école et côté parent). Les cartes/onglets ne la répètent pas. */}
      {bandeau ? (
        <div className={cn(
          "rounded-xl border p-3 text-sm font-semibold",
          bandeau.quand === "AUJOURDHUI" ? "border-[#D97706] bg-[#FEF3C7] text-[#D97706]" : "border-[#E7DFD3] bg-[#F5F0E8] text-[#78716C]"
        )}>
          {bandeau.quand === "AUJOURDHUI"
            ? `École fermée : ${bandeau.label} (${dateCourte(bandeau.startDate)} au ${dateCourte(bandeau.endDate)}), aucune absence comptée.`
            : bandeau.quand === "DEMAIN"
              ? `École fermée demain — ${bandeau.label} (${dateCourte(bandeau.startDate)} au ${dateCourte(bandeau.endDate)}) : reprise normale le lendemain.`
              : `Prochaine fermeture : ${bandeau.label} (${dateCourte(bandeau.startDate)} au ${dateCourte(bandeau.endDate)}).`}
        </div>
      ) : null}

      {/* Annonces de l'école (texte / image / vocale) : affichées
          automatiquement à la connexion du parent. Fermeture mémorisée. */}
      {annonces.filter((a) => !annoncesFermees.includes(a.id)).length > 0 ? (
        <div className="space-y-3">
          {annonces
            .filter((a) => !annoncesFermees.includes(a.id))
            .map((a) => (
              <div
                key={a.id}
                className="rounded-2xl border border-[#14532D]/25 bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-[#14532D]">
                    <Megaphone className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{a.titre}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => fermerAnnonce(a.id)}
                    aria-label="Fermer l'annonce"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#78716C] transition-colors hover:bg-[#F5F0E8] hover:text-[#1C1917]"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {a.type === "TEXTE" && a.texte ? (
                  <p className="mt-2 text-sm leading-relaxed text-[#1C1917]">{a.texte}</p>
                ) : null}

                {a.type === "IMAGE" ? (
                  <div className="mt-2 space-y-2">
                    {a.imageUrl ? (
                      <img
                        src={a.imageUrl}
                        alt={`Annonce : ${a.titre}`}
                        className="w-full rounded-xl border border-[#E7DFD3] object-contain"
                      />
                    ) : null}
                    {a.texte ? <p className="text-sm leading-relaxed text-[#1C1917]">{a.texte}</p> : null}
                  </div>
                ) : null}

                {a.type === "VOCALE" ? (
                  a.audioUrl ? (
                    <audio controls preload="metadata" src={a.audioUrl} className="mt-2 h-10 w-full" />
                  ) : (
                    <Button
                      type="button"
                      className={cn(
                        "mt-2 h-12 min-w-44 gap-2 rounded-xl px-5 text-base font-semibold",
                        annonceEnLecture === a.id
                          ? "bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                          : "bg-[#14532D] text-white hover:bg-[#0F3D22]"
                      )}
                      onClick={() => lireAnnonceVocale(a)}
                    >
                      {annonceEnLecture === a.id ? (
                        <>
                          <Square className="size-4" aria-hidden="true" />
                          Arrêter la lecture
                        </>
                      ) : (
                        <>
                          <Volume2 className="size-4" aria-hidden="true" />
                          Écouter l&apos;annonce
                        </>
                      )}
                    </Button>
                  )
                ) : null}

                <p className="mt-2 text-xs text-[#78716C]">
                  Annonce de l&apos;école · {a.createdByName} · {formatDateDakar(a.createdAt)}
                </p>
              </div>
            ))}
        </div>
      ) : null}

      {/* Sélecteur d'enfant (si plusieurs) */}
      {enfants.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choisir l'enfant">
          {enfants.map((e) => (
            <button
              key={e.eleveId}
              type="button"
              onClick={() => setSelectedEleveId(e.eleveId)}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors",
                e.eleveId === selectedEleveId ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]" : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/50 hover:text-[#14532D]"
              )}
            >
              {e.firstName}
            </button>
          ))}
        </div>
      ) : null}

      {/* VRAIS ONGLETS */}
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="tablist" aria-label="Onglets de l'espace parent">
        {onglets.map((o) => (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={ongletKey === o.key}
            onClick={() => setTab(o.key)}
            className={cn(
              "flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-bold leading-tight transition-colors",
              ongletKey === o.key
                ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]"
                : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/50 hover:text-[#14532D]"
            )}
          >
            <o.icon className="size-4" aria-hidden="true" />
            <span className="text-center">{o.label}</span>
          </button>
        ))}
      </div>

      {/* ─────────── ONGLET SUIVI ─────────── */}
      {ongletKey === "suivi" ? (
        <div className="space-y-4">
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
                  periode === p.value ? "bg-[#DCFCE7] text-[#14532D]" : "text-[#78716C] hover:bg-[#F5F0E8]"
                )}
                aria-pressed={periode === p.value}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Alertes « enfant non arrivé » — confirmation en un clic (flux préservé) */}
          {alertes.filter((a) => a.statut === "OUVERTE").length > 0 && (
            <div className="space-y-3">
              {alertes
                .filter((a) => a.statut === "OUVERTE")
                .map((a) => (
                  <Card key={a.id} className="border-[#DC2626] bg-[#FEE2E2]">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="font-bold text-[#DC2626]">
                            Alerte : {a.firstName} {a.lastName} n&apos;est pas arrivé{a.firstName.toLowerCase().endsWith("e") && a.firstName !== "Fatou" ? "" : ""} à l&apos;école
                          </p>
                          <p className="mt-0.5 text-xs text-[#DC2626]">
                            {a.classeName} · déclenchée à {formatHeureDakar(a.triggeredAt)} — aucune entrée scannée ce matin et aucune absence déclarée. Merci de confirmer la situation en un clic :
                          </p>
                        </div>
                      </div>
                      <Input
                        value={alerteNotes[a.id] ?? ""}
                        onChange={(e) => setAlerteNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                        placeholder="Précision (optionnelle) : rendez-vous médical, transport en retard…"
                        className="h-10 border-[#DC2626] bg-white"
                        aria-label={`Précision pour ${a.firstName}`}
                      />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Button
                          className="h-12 flex-col justify-center gap-0.5 bg-[#D97706] px-1 text-white hover:bg-[#B45309]"
                          disabled={confirmingId !== null}
                          onClick={() => void confirmerAlerte(a, "MALADE")}
                        >
                          {confirmingId === `${a.id}:MALADE` ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Thermometer className="size-4" aria-hidden="true" />}
                          <span className="whitespace-normal text-center text-xs leading-tight">Enfant malade</span>
                        </Button>
                        <Button
                          className="h-12 flex-col justify-center gap-0.5 bg-[#14532D] px-1 text-white hover:bg-[#0F3D22]"
                          disabled={confirmingId !== null}
                          onClick={() => void confirmerAlerte(a, "EN_ROUTE")}
                        >
                          {confirmingId === `${a.id}:EN_ROUTE` ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Car className="size-4" aria-hidden="true" />}
                          <span className="whitespace-normal text-center text-xs leading-tight">En route / Retard</span>
                        </Button>
                        <Button
                          variant="destructive"
                          className="h-12 flex-col justify-center gap-0.5 px-1"
                          disabled={confirmingId !== null}
                          onClick={() => void confirmerAlerte(a, "URGENCE")}
                        >
                          {confirmingId === `${a.id}:URGENCE` ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Siren className="size-4" aria-hidden="true" />}
                          <span className="whitespace-normal text-center text-[11px] leading-tight">Urgence : l&apos;enfant a quitté la maison</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              {alertes
                .filter((a) => a.statut !== "OUVERTE")
                .map((a) => (
                  <div key={a.id} className="flex items-center gap-2 rounded-xl border border-[#DCFCE7] bg-[#DCFCE7] p-3 text-sm text-[#14532D]">
                    <CheckCircle2 className="size-4 shrink-0 text-[#14532D]" aria-hidden="true" />
                    <span>
                      {a.statut === "JUSTIFIEE"
                        ? `Confirmation transmise à l'école pour ${a.firstName} : « ${a.motifLabel ?? "motif précisé"} »${a.note ? ` — ${a.note}` : ""}.`
                        : `${a.firstName} ${a.lastName} est arrivé${a.firstName.toLowerCase().endsWith("e") ? "e" : ""} à l'école — alerte levée.`}
                    </span>
                  </div>
                ))}
            </div>
          )}

          {/* Cartes enfants — UN SEUL état cohérent */}
          {loading ? (
            <div className="space-y-3">
              {[0, 1].map((i) => (
                <div key={i} className="h-32 animate-pulse rounded-xl bg-[#F5F0E8]" />
              ))}
            </div>
          ) : enfants.length === 0 ? (
            <Card>
              <CardContent className="space-y-4 p-6 text-center text-sm text-muted-foreground">
                <p>
                  Aucun enfant n&apos;est encore rattaché à votre compte pour cette école. Deux options pour
                  rattacher votre téléphone au dossier de votre enfant :
                </p>
                <div className="rounded-xl border border-[#DCFCE7] bg-[#DCFCE7] p-3 text-left">
                  <p className="text-sm font-bold text-[#14532D]">Option 1 — Code de récupération (immédiat)</p>
                  <p className="mt-1 text-xs text-[#14532D]/80">
                    Saisissez le code <span className="font-mono font-semibold">ELV-XXXXXX</span> imprimé sur la carte QR de
                    votre enfant (ou collez le lien du QR /e/…). Vous êtes rattaché instantanément, sans passer par la
                    direction.
                  </p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={codeRattachement}
                      onChange={(e) => setCodeRattachement(e.target.value)}
                      placeholder="Ex : ELV-4K7M2P"
                      className="h-11 font-mono"
                      aria-label="Code de récupération de la carte"
                    />
                    <Button
                      className="h-11 bg-[#14532D] text-white hover:bg-[#0F3D22]"
                      disabled={rattachementBusy || !codeRattachement.trim()}
                      onClick={() => void rattacherViaCode()}
                    >
                      {rattachementBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
                      Rattacher mon enfant
                    </Button>
                  </div>
                </div>
                <div className="rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3 text-left">
                  <p className="text-sm font-bold text-[#1C1917]">Option 2 — Contacter la direction</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    La direction ajoute votre numéro au dossier de votre enfant ; vos enfants apparaîtront
                    automatiquement ici à la prochaine connexion.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            enfants.map((enfant) => {
              const etat = etatCarteEnfant(enfant);
              return (
                <Card key={enfant.eleveId}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-base">
                      <span className="flex items-center gap-2">
                        {enfant.photoUrl ? (
                          <img src={enfant.photoUrl} alt={`Photo ${elisionDe(enfant.firstName)}`} className="size-10 rounded-full object-cover ring-1 ring-[#E7DFD3]" />
                        ) : (
                          <span className="flex size-10 items-center justify-center rounded-full bg-[#E7DFD3] text-xs font-bold text-[#78716C]">
                            {initials(`${enfant.firstName} ${enfant.lastName}`)}
                          </span>
                        )}
                        <span>
                          {enfant.firstName} {enfant.lastName}
                          <span className="ml-1 text-xs font-medium text-muted-foreground">{enfant.classeName}</span>
                        </span>
                      </span>
                      {modPrevenir ? (
                        <Button size="sm" variant="outline" className="h-9 gap-1 text-[#D97706] hover:bg-[#FEF3C7]" onClick={() => { setSelectedEleveId(enfant.eleveId); setTab("prevenir"); }}>
                          <CalendarX2 className="size-4" aria-hidden="true" />
                          Prévenir
                        </Button>
                      ) : null}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {enfant.today.statut === "FERME" ? (
                      /* École fermée : la bande (en haut de l'écran) ne se
                         répète PAS dans la carte — une simple ligne discrète. */
                      <p className="text-sm text-[#78716C]">
                        Vacances — aucun suivi de présence aujourd&apos;hui.
                      </p>
                    ) : (
                      <div className={cn("rounded-xl border p-3 text-sm font-semibold", etat.className)}>
                        {etat.label}
                        {enfant.today.declaration?.vueAt ? (
                          <span className="mt-1 block text-xs font-normal text-[#14532D]">
                            <Eye className="mr-1 inline size-3" aria-hidden="true" />
                            Vue par l&apos;école à {formatHeureDakar(enfant.today.declaration.vueAt)}
                          </span>
                        ) : enfant.today.declaration ? (
                          <span className="mt-1 block text-xs font-normal text-[#78716C]">
                            Envoyée à {formatHeureDakar(enfant.today.declaration.createdAt)} — en attente de lecture par l&apos;école
                          </span>
                        ) : null}
                      </div>
                    )}

                    {/* Sortie autonome : seulement si l'élève a l'âge/niveau requis par l'école */}
                    {modSortie && enfant.sortieAutonomeEligible ? (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-sm font-semibold">
                            Sortie autonome
                            {enfant.sortieAutonome ? <Badge className="border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]">Autorisée</Badge> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Pour les grands : autorisez {enfant.firstName} à sortir seul{enfant.sexe === "F" ? "e" : ""}. Sans cette autorisation, la sortie sans adulte autorisé est bloquée au portail.
                          </p>
                        </div>
                        <Switch
                          checked={enfant.sortieAutonome}
                          onCheckedChange={(v) => void toggleSortieAutonome(enfant, v)}
                          disabled={sortieAutonomeBusy === enfant.eleveId}
                          aria-label={`Sortie autonome ${elisionDe(enfant.firstName)}`}
                        />
                      </div>
                    ) : null}

                    <details className="rounded-xl border p-3">
                      <summary className="cursor-pointer text-sm font-semibold">
                        {periode === "jour" ? "Tableau de présence du jour" : periode === "semaine" ? "Tableau de présence de la semaine" : periode === "mois" ? "Tableau de présence du mois" : "Tableau de présence de l'année"}
                      </summary>
                      {enfant.jours.length === 0 ? (
                        <p className="mt-2 text-xs text-muted-foreground">Aucun passage enregistré sur la période.</p>
                      ) : (
                        <ul className="mt-2 max-h-60 divide-y divide-[#E7DFD3] overflow-y-auto">
                          {enfant.jours.map((j) => (
                            <li key={j.date} className={cn("flex items-center justify-between gap-2 py-2 text-sm", j.ferme && "text-[#78716C]")}>
                              <span className="capitalize text-[#78716C]">{formatDateDakar(j.date)}</span>
                              <span className="text-right text-xs font-medium text-[#1C1917]">
                                {j.ferme ? (
                                  // Jour de fermeture (vacances, férié, week-end) : GRIS,
                                  // jamais rouge « absent ».
                                  <span className="text-[#78716C]">{j.fermetureLabel ?? "École fermée"} — pas de classe</span>
                                ) : j.declareAbsence && !j.entreeAt ? (
                                  // Absence déclarée par le parent : « Excusé » en orange,
                                  // distincte de l'absence non justifiée (rouge).
                                  <span className="font-semibold text-[#D97706]">Excusé{j.motif ? ` — ${j.motif}` : ""}</span>
                                ) : !j.entreeAt && j.date <= dakarToday() ? (
                                  // Absence non justifiée (jour d'école passé) : ROUGE.
                                  <span className="font-semibold text-[#DC2626]">Absent</span>
                                ) : !j.entreeAt ? (
                                  <span className="text-[#78716C]">Jour à venir</span>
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
              );
            })
          )}
        </div>
      ) : null}

      {/* ─────────── ONGLET PRÉVENIR L'ÉCOLE ─────────── */}
      {ongletKey === "prevenir" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Déclarer en avance — sans attendre une alerte</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {confirmationDecl ? (
                /* ÉCRAN DE CONFIRMATION après envoi — récapitulatif complet */
                <div className="rounded-xl border border-[#DCFCE7] bg-[#DCFCE7] p-4 text-center">
                  <CheckCircle2 className="mx-auto size-10 text-[#14532D]" aria-hidden="true" />
                  <p className="mt-2 text-base font-bold text-[#14532D]">
                    L&apos;école a bien reçu. {confirmationDecl.prenom} est excusé{confirmationDecl.sexe === "F" ? "e" : ""} du {formatDateDakar(confirmationDecl.du)}
                    {confirmationDecl.au !== confirmationDecl.du ? ` au ${formatDateDakar(confirmationDecl.au)}` : ""}.
                  </p>
                  <ul className="mx-auto mt-3 max-w-sm space-y-1.5 text-left text-sm text-[#14532D]/90">
                    <li className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                      <span>Motif</span>
                      <span className="font-semibold">{confirmationDecl.motifLabel}</span>
                    </li>
                    {confirmationDecl.cantineConcernee ? (
                      <li className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                        <span>Cantine</span>
                        <span className="font-semibold">{confirmationDecl.avecCantine ? "Pas de repas servi — rien de facturé" : "Repas maintenu"}</span>
                      </li>
                    ) : null}
                    {confirmationDecl.busConcerne ? (
                      <li className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                        <span>Bus</span>
                        <span className="font-semibold">{confirmationDecl.avecBus ? "Trajets suspendus pendant la période" : "Trajets maintenus"}</span>
                      </li>
                    ) : null}
                    <li className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                      <span>Pièces jointes</span>
                      <span className="font-semibold">
                        {confirmationDecl.avecVocal ? "vocal" : ""}
                        {confirmationDecl.avecVocal && confirmationDecl.avecPhoto ? " + " : ""}
                        {confirmationDecl.avecPhoto ? "photo" : ""}
                        {!confirmationDecl.avecVocal && !confirmationDecl.avecPhoto ? "aucune" : ""}
                      </span>
                    </li>
                  </ul>
                  <p className="mt-3 text-xs text-[#14532D]/80">
                    Aucune alerte « non arrivé » ne sera déclenchée. La direction voit la déclaration en temps réel et vous
                    confirmera sa lecture (horodatage serveur).
                  </p>
                  <Button className="mt-3 h-11 bg-[#14532D] text-white hover:bg-[#0F3D22]" onClick={() => setConfirmationDecl(null)}>
                    Terminer
                  </Button>
                </div>
              ) : enfants.length > 0 ? (
                <>
                  <div className="space-y-1.5">
                    <Label>Enfant concerné</Label>
                    <Select value={selectedEleveId} onValueChange={setSelectedEleveId}>
                      <SelectTrigger className="h-11 w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {enfants.map((e) => (
                          <SelectItem key={e.eleveId} value={e.eleveId}>
                            {e.firstName} {e.lastName} ({e.classeName})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Motif</Label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {MOTIFS.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          onClick={() => setDeclMotif(m.value)}
                          className={cn(
                            "rounded-lg border px-2 py-2 text-xs font-bold transition-colors",
                            declMotif === m.value ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]" : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/50 hover:text-[#14532D]"
                          )}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {declMotif === "AUTRE" ? (
                    <Input placeholder="Précisez le motif (texte libre)…" value={declCommentaire} onChange={(e) => setDeclCommentaire(e.target.value)} className="h-11" />
                  ) : null}

                  <div className="space-y-1.5">
                    <Label>Date</Label>
                    {dateRentreeFermeture ? (
                      /* École fermée aujourd'hui : « Aujourd'hui » n'est PAS
                         proposé — la déclaration démarre au jour de rentrée. */
                      <>
                        <div className="rounded-xl border border-[#D97706] bg-[#FEF3C7] p-3 text-sm font-semibold text-[#D97706]">
                          École fermée, vous pouvez déclarer dès maintenant pour la rentrée du {formatDateDakar(dateRentreeFermeture)}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label htmlFor="decl-du" className="text-xs">Du</Label>
                            <Input id="decl-du" type="date" min={dateRentreeFermeture} value={declDu} onChange={(e) => setDeclDu(e.target.value)} className="h-11" />
                          </div>
                          <div>
                            <Label htmlFor="decl-au" className="text-xs">Au</Label>
                            <Input id="decl-au" type="date" min={dateRentreeFermeture} value={declAu} onChange={(e) => setDeclAu(e.target.value)} className="h-11" />
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="grid grid-cols-3 gap-2">
                          {([
                            { value: "aujourdhui", label: "Aujourd'hui" },
                            { value: "demain", label: "Demain" },
                            { value: "periode", label: "Du… au…" },
                          ] as const).map((t) => (
                            <button
                              key={t.value}
                              type="button"
                              onClick={() => setDeclTypeDate(t.value)}
                              className={cn(
                                "rounded-lg border px-2 py-2 text-xs font-bold transition-colors",
                                declTypeDate === t.value ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]" : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/50 hover:text-[#14532D]"
                              )}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                        {declTypeDate === "periode" ? (
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <div>
                              <Label htmlFor="decl-du" className="text-xs">Du</Label>
                              <Input id="decl-du" type="date" value={declDu} onChange={(e) => setDeclDu(e.target.value)} className="h-11" />
                            </div>
                            <div>
                              <Label htmlFor="decl-au" className="text-xs">Au</Label>
                              <Input id="decl-au" type="date" value={declAu} onChange={(e) => setDeclAu(e.target.value)} className="h-11" />
                            </div>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>

                  {/* Services suspendus pendant l'absence : interrupteurs visibles
                      uniquement pour les enfants INSCRITS à la cantine / au bus. */}
                  {declCantineDispo || declBusDispo ? (
                    <div className="space-y-2 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                      <p className="text-sm font-semibold">Services de l&apos;école pendant l&apos;absence</p>
                      {declCantineDispo ? (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">Annuler la cantine</p>
                            <p className="text-xs text-muted-foreground">Aucun repas servi pendant l&apos;absence — rien de facturé.</p>
                          </div>
                          <Switch checked={declAnnulerCantine} onCheckedChange={setDeclAnnulerCantine} aria-label="Annuler la cantine pendant l'absence" />
                        </div>
                      ) : null}
                      {declBusDispo ? (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">Annuler le bus</p>
                            <p className="text-xs text-muted-foreground">Trajets suspendus pendant l&apos;absence.</p>
                          </div>
                          <Switch checked={declAnnulerBus} onCheckedChange={setDeclAnnulerBus} aria-label="Annuler le bus pendant l'absence" />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {declMotif !== "AUTRE" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="decl-commentaire">Commentaire (facultatif)</Label>
                      <Textarea id="decl-commentaire" value={declCommentaire} onChange={(e) => setDeclCommentaire(e.target.value)} placeholder="Ex : température élevée ce matin, rendez-vous ophtalmo à 9h…" rows={2} />
                    </div>
                  ) : null}

                  <div className="space-y-2 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Mic className="size-4 text-[#14532D]" aria-hidden="true" />
                      Message vocal (facultatif — 2 minutes maximum)
                    </p>
                    {declRecording ? (
                      <Button type="button" variant="destructive" className="h-11 w-full" onClick={() => void stopDeclRecord()}>
                        <Square className="size-4" aria-hidden="true" />
                        Arrêter l&apos;enregistrement ({declRecordSec} s)
                        <MicOff className="size-4 animate-pulse" aria-hidden="true" />
                      </Button>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" className="h-11" onClick={() => void startDeclRecord()} disabled={Boolean(declAudio)}>
                          <Mic className="size-4 text-[#14532D]" aria-hidden="true" />
                          Enregistrer
                        </Button>
                        {declAudio ? (
                          <>
                            <Button type="button" variant="outline" className="h-11" onClick={supprimerDeclAudio}>
                              <Trash2 className="size-4 text-[#DC2626]" aria-hidden="true" />
                              Supprimer
                            </Button>
                            <audio controls preload="metadata" src={declAudio.url} className="col-span-2 h-10 w-full" aria-label="Réécouter votre message" />
                          </>
                        ) : null}
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">L&apos;école reçoit votre déclaration et le vocal ensemble.</p>
                  </div>

                  {/* Justificatif photo : galerie ou appareil photo (ordonnance, certificat…) */}
                  <div className="space-y-2 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Camera className="size-4 text-[#14532D]" aria-hidden="true" />
                      Justificatif photo (facultatif)
                    </p>
                    <p className="text-xs text-muted-foreground">Ordonnance, certificat médical, convocation… depuis la galerie ou l&apos;appareil photo.</p>
                    {declPhoto ? (
                      <div className="flex items-center gap-3">
                        <img src={declPhoto} alt="Justificatif choisi" className="size-16 rounded-lg border object-cover" />
                        <Button type="button" variant="outline" className="h-10" onClick={() => setDeclPhoto(null)}>
                          <Trash2 className="size-4 text-[#DC2626]" aria-hidden="true" />
                          Retirer
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" className="h-11 w-full" onClick={() => declPhotoRef.current?.click()}>
                        <Camera className="size-4 text-[#14532D]" aria-hidden="true" />
                        Joindre une photo
                      </Button>
                    )}
                    <input
                      ref={declPhotoRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      aria-label="Joindre un justificatif photo"
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        try {
                          setDeclPhoto(await compressImage(file));
                        } catch {
                          toast.error("Impossible de lire cette image.");
                        }
                      }}
                    />
                  </div>

                  <Button onClick={() => void envoyerDeclaration()} disabled={declSending} className="h-12 w-full bg-[#14532D] text-base font-bold text-white hover:bg-[#0F3D22]">
                    {declSending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                    Envoyer la déclaration à l&apos;école
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Aucun enfant rattaché à votre compte pour cette école.</p>
              )}
            </CardContent>
          </Card>

          {/* Mes déclarations : état horodaté (source de vérité partagée) */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Mes déclarations</CardTitle>
            </CardHeader>
            <CardContent>
              {declarations.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune déclaration pour le moment.</p>
              ) : (
                <ul className="space-y-2">
                  {declarations.slice(0, 20).map((d) => {
                    const enfant = enfants.find((e) => e.eleveId === d.eleveId);
                    const annulable = d.statut === "ACTIVE" && d.date >= dakarToday();
                    return (
                      <li key={d.id} className={cn("rounded-xl border p-3", d.statut === "ANNULEE" ? "border-[#E7DFD3] bg-[#F5F0E8] opacity-70" : "border-[#E7DFD3] bg-white")}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold">
                            {formatDateDakar(d.date)} — {enfant?.firstName ?? "Enfant"}
                            {d.statut === "ANNULEE" ? <Badge className="ml-2 border-[#E7DFD3] bg-[#F5F0E8] text-[#78716C]">Annulée</Badge> : null}
                          </p>
                          <span className="text-xs text-muted-foreground">{MOTIF_LABELS[d.motif ?? ""] ?? d.motif}</span>
                        </div>
                        <p className="mt-1 text-xs text-[#1C1917]">
                          Envoyée à {formatHeureDakar(d.createdAt)}
                          {d.vueAt ? (
                            <span className="ml-1 font-semibold text-[#14532D]">· Vue par l&apos;école à {formatHeureDakar(d.vueAt)}</span>
                          ) : (
                            <span className="ml-1 text-[#D97706]">· en attente de lecture</span>
                          )}
                        </p>
                        {d.commentaire ? <p className="mt-0.5 text-xs italic text-muted-foreground">« {d.commentaire} »</p> : null}
                        {d.justificatifUrl ? <img src={d.justificatifUrl} alt="Justificatif envoyé" className="mt-1.5 size-20 rounded-lg border object-cover" /> : null}
                        {d.audioUrl ? <audio controls preload="none" src={d.audioUrl} className="mt-1.5 h-9 w-full" aria-label="Votre message vocal" /> : null}
                        {annulable ? (
                          <Button type="button" variant="outline" size="sm" className="mt-2 h-9 text-[#DC2626] hover:bg-[#FEE2E2]" onClick={() => void annulerDeclaration(d)}>
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Annuler cette déclaration
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* ─────────── ONGLET OÙ EST [PRÉNOM] ? ─────────── */}
      {ongletKey === "ou-est" ? (
        <div className="space-y-4">
          {ouEstLoading && !ouEst ? (
            <div className="h-64 animate-pulse rounded-xl bg-[#F5F0E8]" />
          ) : ouEst ? (
            <>
              {/* La bande de fermeture est déjà affichée EN HAUT de l'écran :
                  pas de seconde bande ici. Un jour de fermeture, la frise est
                  remplacée par « Pas d'école aujourd'hui ». */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Journée {elisionDe(ouEst.eleve.firstName)} — frise horodatée des scans réels</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Bloc « Dernier scan connu » : date, heure et type — même si
                      ce scan ne date pas du jour même (ex. Sortie le 31 déc. à 22h31). */}
                  <div className="rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                    <p className="text-sm font-semibold">Dernier scan connu</p>
                    {ouEst.dernierScan ? (
                      <p className="mt-1 text-sm text-[#1C1917]">
                        {ouEst.dernierScan.label} le {formatDateDakar(ouEst.dernierScan.at)} à {formatHeureDakar(ouEst.dernierScan.at)}
                        {ouEst.dernierScan.jourFerme ? (
                          <span className="ml-1 font-semibold text-[#D97706]">(jour de fermeture)</span>
                        ) : ouEst.dernierScan.horsHoraires ? (
                          <span className="ml-1 font-semibold text-[#D97706]">(hors horaires d&apos;école)</span>
                        ) : null}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-[#78716C]">Aucun scan enregistré pour le moment.</p>
                    )}
                  </div>

                  {ouEst.ferme ? (
                    /* Jour de fermeture : PAS de frise « en attente » — un seul
                       message clair. La bande de fermeture est en haut de l'écran. */
                    <div className="rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-4 text-center">
                      <p className="text-sm font-bold text-[#1C1917]">Pas d&apos;école aujourd&apos;hui</p>
                      <p className="mt-1 text-xs text-[#78716C]">
                        {ouEst.ferme.label} — aucune étape de journée (pas de classe, pas de cantine, pas de bus).
                      </p>
                    </div>
                  ) : ouEst.frise.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucune étape de suivi activée pour cette journée.</p>
                  ) : (
                    <ol className="space-y-0">
                      {ouEst.frise.map((etape, i) => (
                        <li key={etape.key} className="relative flex gap-3 pb-4 last:pb-0">
                          {i < ouEst.frise.length - 1 ? <span className="absolute left-[13px] top-7 h-full w-0.5 bg-[#E7DFD3]" aria-hidden="true" /> : null}
                          <span className={cn(
                            "z-10 flex size-7 shrink-0 items-center justify-center rounded-full border-2",
                            etape.heure ? "border-[#14532D] bg-[#14532D] text-white" : "border-[#E7DFD3] bg-white text-[#78716C]"
                          )}>
                            {etape.heure ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <Clock className="size-3.5" aria-hidden="true" />}
                          </span>
                          <div className="min-w-0 flex-1 pt-0.5">
                            <p className={cn("text-sm", etape.heure ? "font-semibold text-[#1C1917]" : "text-muted-foreground")}>{etape.label}</p>
                            <p className={cn("text-xs", etape.heure ? "font-bold text-[#14532D]" : "text-[#78716C]")}>
                              {etape.heure ?? "en attente"}
                              {/* Scan réalisé hors jour d'école / hors horaires : explicite */}
                              {etape.heure && etape.horsHoraires ? <span className="ml-1 font-semibold text-[#D97706]">(hors horaires d&apos;école)</span> : null}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>

              {/* Bus GPS : uniquement si le module bus est actif et une position récente existe */}
              {ouEst.busPosition ? (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Bus className="size-4 text-[#14532D]" aria-hidden="true" />
                      Position du bus {ouEst.busPosition.busName ? `— ${ouEst.busPosition.busName}` : ""} (à {ouEst.busPosition.heure})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <iframe
                      title="Position du bus scolaire"
                      src={`https://maps.google.com/maps?q=${ouEst.busPosition.lat},${ouEst.busPosition.lng}&z=15&output=embed`}
                      className="h-56 w-full rounded-xl border"
                      loading="lazy"
                    />
                  </CardContent>
                </Card>
              ) : null}

              {/* Urgence caméléon : état + réglage autorisation */}
              <Card className={ouEst.urgence.active ? "border-[#DC2626] bg-[#FEE2E2]" : ""}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldAlert className={cn("size-4", ouEst.urgence.active ? "text-[#DC2626]" : "text-[#78716C]")} aria-hidden="true" />
                    Carte caméléon — urgence
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {ouEst.urgence.active ? (
                    <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] p-3">
                      <p className="text-sm font-bold text-[#DC2626]">
                        Mode urgence ACTIVÉ {ouEst.urgence.source === "AUTO" ? "automatiquement (pas de scan de sortie après l'heure limite)" : "manuellement"}.
                      </p>
                      <p className="mt-1 text-xs text-[#DC2626]">La carte affiche maintenant un contact direct. Dès qu&apos;un scan arrive, le mode se coupe.</p>
                      {/* Désactivation IMMÉDIATE avec confirmation — le parent n'attend
                          jamais l'expiration automatique si l'enfant est retrouvé. */}
                      <AlertDialog open={urgenceOffOpen} onOpenChange={setUrgenceOffOpen}>
                        <AlertDialogTrigger asChild>
                          <Button variant="destructive" className="mt-2 h-11 w-full" disabled={urgenceBusy}>
                            {urgenceBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="size-4" aria-hidden="true" />}
                            Désactiver le mode urgence
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Désactiver le mode urgence {elisionDe(ouEst.eleve.firstName)} ?</AlertDialogTitle>
                            <AlertDialogDescription>
                              La carte redevient immédiatement normale (contacts habituels). À activer uniquement si
                              votre enfant est retrouvé ou rentré à la maison.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                              onClick={() => void toggleUrgence("rentré")}
                            >
                              Désactiver maintenant
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  ) : (
                    <Button variant="outline" className="h-11 w-full border-[#DC2626] text-[#DC2626] hover:bg-[#FEE2E2]" disabled={urgenceBusy} onClick={() => void toggleUrgence("active")}>
                      <Siren className="size-4" aria-hidden="true" />
                      Déclencher le mode urgence maintenant
                    </Button>
                  )}

                  <div className="rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3">
                    <p className="text-sm font-semibold">En cas d&apos;urgence après l&apos;heure limite</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Cochez pour autoriser l&apos;affichage de votre numéro et de votre WhatsApp sur la carte {elisionDe(ouEst.eleve.firstName)}. C&apos;est ce qui permet à une personne de bonne foi de vous contacter DIRECTEMENT si l&apos;enfant est perdu après l&apos;école. Sinon, la carte contacte l&apos;école.
                    </p>
                    <ul className="mt-2 space-y-2">
                      {tuteursUrgence.map((t) => (
                        <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border bg-white p-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {t.name} {t.isMe ? <Badge className="ml-1 border-[#DCFCE7] bg-[#DCFCE7] text-[10px] text-[#14532D]">vous</Badge> : null}
                            </p>
                            <p className="text-xs text-muted-foreground">{formatPhone(t.phone)}</p>
                          </div>
                          <Switch checked={t.urgenceContact} onCheckedChange={() => void toggleUrgenceContact(t)} disabled={!t.isMe} aria-label={`Autorisation urgence ${elisionDe(t.name)}`} />
                        </li>
                      ))}
                      {tuteursUrgence.length === 0 ? <p className="text-xs text-muted-foreground">Chargement des réglages…</p> : null}
                    </ul>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sélectionnez un enfant pour voir sa journée.</CardContent></Card>
          )}
        </div>
      ) : null}

      {/* ─────────── ONGLET MESSAGERIE ─────────── */}
      {ongletKey === "messagerie" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Volume2 className="size-4 text-[#14532D]" aria-hidden="true" />
                Envoyer un vocal à la direction
              </CardTitle>
            </CardHeader>
            <CardContent>
              {sendingSpont ? (
                <Button type="button" variant="destructive" className="h-12 w-full" onClick={() => void stopSpont()}>
                  <Square className="size-4" aria-hidden="true" />
                  Arrêter et envoyer ({spontSec} s)
                </Button>
              ) : (
                <Button type="button" className="h-12 w-full bg-[#14532D] text-white hover:bg-[#0F3D22]" onClick={() => void startSpont()}>
                  <Mic className="size-4" aria-hidden="true" />
                  Enregistrer un message vocal
                </Button>
              )}
              <p className="mt-2 text-xs text-muted-foreground">La direction reçoit, écoute et peut vous répondre. Historique complet ci-dessous.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Historique des vocaux</CardTitle>
            </CardHeader>
            <CardContent>
              {messagesLoading ? (
                <div className="h-16 animate-pulse rounded-lg bg-[#F5F0E8]" />
              ) : messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun message vocal pour le moment.</p>
              ) : (
                <ul className="max-h-96 space-y-3 overflow-y-auto">
                  {messages.map((m) => (
                    <li key={m.id} className={cn("rounded-xl border p-3", !m.listenedByMe && !m.isMine ? "border-[#DCFCE7] bg-[#DCFCE7]/50" : m.isMine ? "border-[#E7DFD3] bg-[#F5F0E8]/50" : "border-[#E7DFD3]")}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">
                          {m.isMine ? "Votre message vocal" : (m.title ?? "Message de la direction")}
                          {m.isMine ? (
                            /* Accusé de réception : Envoyé → Vu par la direction */
                            m.vuParDirection ? (
                              <Badge className="ml-2 border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]">Vu par la direction</Badge>
                            ) : (
                              <Badge className="ml-2 border-[#E7DFD3] bg-[#F5F0E8] text-[#78716C]">Envoyé</Badge>
                            )
                          ) : !m.listenedByMe ? (
                            <Badge className="ml-2 border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]">Nouveau</Badge>
                          ) : null}
                        </p>
                        <span className="text-xs text-muted-foreground">
                          {formatDateDakar(m.createdAt)} · {m.durationSec} s
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {m.isMine ? "Envoyé à la direction" : `Par ${m.senderName}`} · {m.senderRole === "PARENT" && !m.isMine ? "parent" : m.broadcast === "ALL" ? "toute l'école" : m.broadcast === "UNITE" ? "sa classe" : "à propos de votre enfant"}
                      </p>
                      <audio controls preload="none" src={m.fileUrl} className="mt-2 w-full" onPlay={() => !m.isMine && void marquerEcoute(m.id)} />
                      {m.reponses.length > 0 ? (
                        <ul className="mt-2 space-y-2 border-t pt-2">
                          {m.reponses.map((r) => (
                            <li key={r.id} className="text-sm">
                              <p className="text-xs font-medium text-[#1C1917]">
                                {r.isMine ? "Votre réponse" : `Réponse ${elisionDe(r.senderName)}`} · {formatDateDakar(r.createdAt)} · {r.durationSec} s
                              </p>
                              <audio controls preload="none" src={r.fileUrl} className="mt-1 w-full" />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {!m.isMine ? (
                        <div className="mt-2 flex items-center gap-2">
                          {replyingFor === m.id ? (
                            <Button type="button" variant="destructive" size="sm" className="h-10" onClick={() => void stopReply()}>
                              <Square className="size-4" aria-hidden="true" />
                              Arrêter et envoyer ({replySec} s)
                            </Button>
                          ) : (
                            <Button type="button" variant="outline" size="sm" className="h-10 gap-1" onClick={() => void startReply(m.id)}>
                              <Mic className="size-4 text-[#14532D]" aria-hidden="true" />
                              Répondre vocalement
                            </Button>
                          )}
                          {replyingFor === m.id ? <MicOff className="size-4 animate-pulse text-[#DC2626]" aria-hidden="true" /> : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* ─────────── ONGLET CANTINE ─────────── */}
      {ongletKey === "cantine" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Utensils className="size-4 text-[#14532D]" aria-hidden="true" />
                Abonnement cantine — {enfantSelectionne?.firstName}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {cantine && cantine.abonnements.length > 0 ? (
                <ul className="space-y-1.5">
                  {cantine.abonnements.map((a) => (
                    <li key={a.id} className="flex items-center justify-between rounded-lg border bg-[#F5F0E8] px-3 py-2 text-sm">
                      <span className="font-semibold">{a.type === "MENSUEL" ? `Mensuel (${a.mois ?? ""})` : "Journalier"}</span>
                      <Badge className="border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]">Actif</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Aucun abonnement cantine actif pour le moment.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Passages de la semaine</CardTitle></CardHeader>
            <CardContent>
              {cantine && cantine.passages.length > 0 ? (
                <ul className="space-y-1">
                  {cantine.passages.map((p) => (
                    <li key={p.at} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                      <CheckCircle2 className="size-4 text-[#14532D]" aria-hidden="true" />
                      <span className="capitalize">{p.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Aucun passage cantine enregistré cette semaine.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* ─────────── ONGLET BUS ─────────── */}
      {ongletKey === "bus" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bus className="size-4 text-[#14532D]" aria-hidden="true" />
                Bus {elisionDe(enfantSelectionne?.firstName)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {busData?.bus ? (
                <div className="space-y-1 text-sm">
                  <p className="font-semibold">{busData.bus.name}</p>
                  {busData.bus.chauffeur ? <p className="text-muted-foreground">Chauffeur : {busData.bus.chauffeur}</p> : null}
                  {busData.bus.arret ? <p className="text-muted-foreground">Arrêt : {busData.bus.arret}</p> : null}
                  {busData.bus.phone ? (
                    <a href={`tel:${busData.bus.phone}`} className="mt-1 inline-flex items-center gap-1 font-semibold text-[#14532D] underline">
                      <Play className="size-3" aria-hidden="true" />
                      Appeler le chauffeur — {formatPhone(busData.bus.phone)}
                    </a>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{enfantSelectionne?.firstName} n&apos;est pas affecté{enfantSelectionne?.sexe === "F" ? "e" : ""} à un bus pour le moment.</p>
              )}
            </CardContent>
          </Card>
          {busData?.busPosition ? (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Position du bus ({busData.busPosition.heure})</CardTitle></CardHeader>
              <CardContent>
                <iframe
                  title="Position du bus"
                  src={`https://maps.google.com/maps?q=${busData.busPosition.lat},${busData.busPosition.lng}&z=15&output=embed`}
                  className="h-56 w-full rounded-xl border"
                  loading="lazy"
                />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Montées / descentes récentes</CardTitle></CardHeader>
            <CardContent>
              {busData && busData.passages.length > 0 ? (
                <ul className="space-y-1">
                  {busData.passages.map((p) => (
                    <li key={p.at} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm capitalize">
                      <CheckCircle2 className="size-4 text-[#14532D]" aria-hidden="true" />
                      {p.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Aucun scan bus enregistré récemment.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <p className="pb-4 text-center text-xs text-muted-foreground">
        <ShieldCheck className="mr-1 inline size-3" aria-hidden="true" />
        Chaque déclaration, vocal et accusé est horodaté serveur et journalisé.
      </p>
    </div>
  );
}
