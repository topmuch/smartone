"use client";

// ─────────────────────────────────────────────────────────────
// SCHOOL — POSTE DE VIGILE (bloc 2). Flux corrigé, sans toucher au core :
//   • Détection AUTOMATIQUE entrée/sortie (pt 1) — ENTRÉE/SORTIE réduits en
//     mode secours pour corriger une erreur.
//   • Caméra démarrée automatiquement à l'ouverture, active en continu (pt 2).
//   • Bips sonores : aigu court = validé, grave double = refusé/bloqué (pt 3).
//   • Le vigile ne voit que SON école — sélecteur réservé au SuperAdmin (pt 4).
//   • Résultat ACCEPTED → retour caméra automatique après 2 s (pt 5/16).
//   • Une seule ligne d'heure + statut à l'heure / retard / hors horaire (pt 6),
//     couleurs vert / jaune / orange (pt 7), preuve d'alerte parents (pt 8).
//   • Attente du tuteur : bouton rouge refus de sortie, annulation, rappel 5 min
//     (pt 9/10/11). Remise : téléphones masqués (pt 12), QR TUT- direct (pt 13).
//   • Sortie confirmée : encadré vert ✅, accords récupéré(e) (pt 14/15).
//   • Cantine plein écran (solde / déjà scanné) et bus montée/descente auto
//     avec alerte parents (pt 17/18).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Html5Qrcode } from "html5-qrcode";
import {
  AlertTriangle,
  BusFront,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  ScanLine,
  ScanSearch,
  ShieldCheck,
  ShieldX,
  Timer,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import { buildVoiceGreetingSchool, speakFrench } from "@/lib/speech";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import {
  cameraErrorText,
  fetchSchoolOrgs,
  formatHeureDakar,
  loadStoredOrgId,
  playTone,
  storeOrgId,
  type SchoolOrg,
} from "../school-client";

type Direction = "ENTRY" | "EXIT";
type Mode = "standard" | "cantine" | "bus";
type EntryStatut = "A_L_HEURE" | "RETARD" | "HORS_HORAIRE";

type AlerteParentProof = { envoyee: boolean; tuteur: string | null; heure: string };

type ScanApiResponse = {
  status?: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
  reason?: string;
  annulee?: boolean;
  eleve?: {
    id: string;
    firstName: string;
    lastName: string;
    sexe: "M" | "F";
    photoUrl: string | null;
    classeName: string;
    carteCode: string;
    sortieAutonome?: boolean;
  } | null;
  jour?: { entreeAt: string | null; sortieAt: string | null };
  entryStatut?: EntryStatut;
  retardMin?: number;
  alerteParent?: AlerteParentProof | null;
  recuperateur?: { type: "TUTEUR" | "AUTORISE"; id: string; name: string; photoUrl: string; relation: string } | null;
  tuteurs?: { id: string; name: string; phone: string; relation: string; photoUrl: string; peutRecuperer: boolean }[];
  personnes?: PersonneRecup[];
  abonnement?: { type: string; mois: string | null } | null;
  repasAt?: string;
  repasRestants?: number | null;
  dejaAt?: string;
  bus?: { id: string; name: string } | null;
  arret?: string | null;
  sens?: "MONTÉE" | "DESCENTE";
  scanAt?: string;
  alerts?: string[];
  error?: string;
};

type PersonneRecup = { type: "TUTEUR" | "AUTORISE"; id: string; name: string; relation: string; photoUrl: string; phone?: string };

type SessionLog = {
  key: number;
  time: string;
  label: string;
  detail: string;
  status: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
};

type PendingExit = {
  eleveId: string;
  eleveName: string;
  elevePhoto: string | null;
  personnes: PersonneRecup[];
  since: number; // Date.now de l'ouverture de l'attente (rappel 5 min, pt 11)
};

const SCAN_THROTTLE_MS = 3000;
const RESULT_AUTO_MS = 2000; // pt 5/16 : retour caméra automatique
const ATTENTE_AUTO_MS = 3000; // l'attente reste visible en bannière après fermeture

/** Bip court AIGU — scan validé (pt 3). */
function beepOk() {
  playTone(920, 110, "sine");
}

/** Bip grave DOUBLE — carte bloquée, inconnue ou refusée (pt 3). */
function beepRefus() {
  playTone(190, 170, "square");
  window.setTimeout(() => playTone(190, 170, "square"), 240);
}

/** Bip neutre — attente du tuteur / annulation. */
function beepAttente() {
  playTone(620, 160, "sine");
}

export default function VigileClient({ moduleStates }: { moduleStates?: Record<string, boolean> }) {
  // Modes de scan filtrés par les modules actifs de l'école (cantine, bus).
  const vigileModes = (
    [
      { key: "standard", label: "Entrée / Sortie", Icon: ScanLine, moduleKey: undefined },
      { key: "cantine", label: "Cantine", Icon: Utensils, moduleKey: "cantine" },
      { key: "bus", label: "Bus", Icon: BusFront, moduleKey: "bus" },
    ] as const
  ).filter(({ moduleKey }) => !moduleKey || !moduleStates || moduleStates[moduleKey] !== false);
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [orgName, setOrgName] = useState("");
  /** Pt 4 — le sélecteur d'école n'existe que pour le SuperAdmin plateforme. */
  const [isSuperadmin, setIsSuperadmin] = useState(false);

  const [mode, setMode] = useState<Mode>("standard");
  const [buses, setBuses] = useState<{ id: string; name: string }[]>([]);
  const [busId, setBusId] = useState("");
  const [pending, setPending] = useState<PendingExit | null>(null);
  const [pendingElapsedMin, setPendingElapsedMin] = useState(0);
  // Pt 1 — direction forcée uniquement en mode secours (null = détection auto).
  const [secoursDirection, setSecoursDirection] = useState<Direction | null>(null);
  // Validation de remise (règle 18) : sélection manuelle au visage — le vigile
  // touche la photo de la personne présente, puis confirme (pt 13).
  const [remiseTuteur, setRemiseTuteur] = useState<PersonneRecup | null>(null);
  const [remiseBusy, setRemiseBusy] = useState(false);
  // Alerte rouge (pt 9) : personne NON autorisée — refus de sortie.
  const [alerteRouge, setAlerteRouge] = useState(false);
  const [alerteNom, setAlerteNom] = useState("");
  const [alerteBusy, setAlerteBusy] = useState(false);
  // Annulation de la sortie en attente (pt 10).
  const [annuleBusy, setAnnuleBusy] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ScanApiResponse | null>(null);
  const [resultDirection, setResultDirection] = useState<Direction>("ENTRY");
  const [logs, setLogs] = useState<SessionLog[]>([]);
  // Annonce vocale des élèves (même préférence que la guérite cité) —
  // « Bonjour Mademoiselle Diop, bonne journée ! » / « Bonsoir, bon retour ! ».
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraStartingRef = useRef(false);
  const lastScanAtRef = useRef(0);
  const resultOpenRef = useRef(false);
  const submittingRef = useRef(false);
  const unmountedRef = useRef(false);
  const pendingRef = useRef<PendingExit | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const submitScanRef = useRef<(code: string, method: "QR_STATIQUE" | "MANUEL") => void>(() => undefined);
  const handleDecodeRef = useRef<(text: string) => void>(() => undefined);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  // Préférence vocale conservée sur l'appareil du poste de vigile + précharge
  // la liste des voix (async sur Chrome) pour éviter la première voix par défaut.
  useEffect(() => {
    const saved = window.localStorage.getItem("smartone-voice");
    if (saved === "off") setVoiceEnabled(false);
    window.speechSynthesis?.getVoices();
  }, []);

  function toggleVoice() {
    setVoiceEnabled((prev) => {
      const next = !prev;
      window.localStorage.setItem("smartone-voice", next ? "on" : "off");
      if (next) {
        // La première utterance doit suivre un geste utilisateur (iOS/Chrome).
        speakFrench("Assistant vocal activé. Bienvenue à l'école !");
      } else {
        window.speechSynthesis?.cancel();
      }
      return next;
    });
  }

  // Sécurité écran : GARDIEN ou DIRECTEUR d'une école. Pt 4 : le vigile ne
  // voit que sa propre école — le sélecteur n'est rendu que pour le SuperAdmin.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [list, meRes] = await Promise.all([
        fetchSchoolOrgs(["GARDIEN", "DIRECTEUR"]),
        fetch("/api/me").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé au gardien ou au directeur d'une école.");
        router.replace("/");
        return;
      }
      setIsSuperadmin(meRes?.role === "SUPERADMIN");
      setOrgs(list);
      const stored = loadStoredOrgId();
      const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
      if (initial) {
        setOrgId(initial.organisation.id);
        setOrgName(initial.organisation.name);
      }
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const currentOrg = orgs.find((o) => o.organisation.id === orgId);

  const pushLog = useCallback((log: Omit<SessionLog, "key" | "time">) => {
    setLogs((prev) =>
      [{ ...log, key: Date.now() + Math.random(), time: formatHeureDakar(new Date().toISOString()) }, ...prev].slice(0, 12)
    );
  }, []);

  // Rappel visuel « en attente depuis X min » (pt 11) — tick léger tant qu'une
  // sortie attend un tuteur.
  useEffect(() => {
    if (!pending) {
      setPendingElapsedMin(0);
      return;
    }
    const tick = () => {
      setPendingElapsedMin(Math.max(0, Math.floor((Date.now() - pending.since) / 60000)));
    };
    tick();
    const t = window.setInterval(tick, 5000);
    return () => window.clearInterval(t);
  }, [pending]);

  // Liste des buses (mode Bus) — le gardien lit la flotte, le directeur la gère.
  useEffect(() => {
    if (mode !== "bus" || !orgId) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/school/bus?orgId=${orgId}`);
        if (!res.ok || !alive) return;
        const data = (await res.json()) as { buses: { id: string; name: string }[] };
        setBuses(data.buses ?? []);
        setBusId((current) => (data.buses.some((b) => b.id === current) ? current : (data.buses[0]?.id ?? "")));
      } catch {
        // Silencieux : réessai au prochain changement de mode.
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, orgId]);

  const endpointOf = useCallback((m: Mode): string => {
    if (m === "cantine") return "/api/school/scan-cantine";
    if (m === "bus") return "/api/school/scan-bus";
    return "/api/school/scan";
  }, []);

  const submitScan = useCallback(
    async (rawCode: string, method: "QR_STATIQUE" | "MANUEL") => {
      const code = rawCode.trim();
      if (!code) {
        toast.error("Saisissez un code à vérifier.");
        return;
      }
      if (submittingRef.current) return;
      const currentPending = pendingRef.current;
      // Pendant une sortie en attente, seul le QR du tuteur (TUT-… / AUT-…)
      // finalise la remise — un QR élève rescanné serait ignoré (sinon la
      // détection auto réinitialiserait l'attente en boucle).
      if (currentPending && !/^(TUT|AUT)-/i.test(code)) {
        toast.info(`Sortie en attente de ${currentPending.eleveName} — scannez le QR du tuteur (TUT-…) ou touchez sa photo.`);
        return;
      }
      if (resultOpenRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      const activeMode: Mode = currentPending ? "standard" : mode;
      // Pt 1 — direction AUTO par défaut (détection serveur), ENTRY/EXIT
      // uniquement si le vigile a activé le mode secours.
      const direction = currentPending ? "AUTO" : (secoursDirection ?? "AUTO");
      const payload =
        activeMode === "cantine"
          ? { orgId, code, method }
          : activeMode === "bus"
            ? { orgId, code, method, busId }
            : {
                orgId,
                code,
                direction,
                ...(currentPending ? { eleveId: currentPending.eleveId } : {}),
                method,
              };
      try {
        const res = await fetch(endpointOf(activeMode), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
        if (!res.ok || !data?.status) {
          toast.error(data?.error ?? "Erreur lors de la vérification du code.");
          return;
        }
        lastScanAtRef.current = Date.now();
        // Direction affichée : attente/remise = EXIT ; sinon mode secours forcé,
        // sinon réponse serveur (entryStatut = entrée, jour.sortieAt = sortie).
        const effDir: Direction = currentPending
          ? "EXIT"
          : secoursDirection ?? (data.entryStatut !== undefined ? "ENTRY" : data.jour?.sortieAt ? "EXIT" : "ENTRY");
        setResult(data);
        setResultDirection(effDir);
        resultOpenRef.current = true;

        const statutEntreeLabel =
          data.entryStatut === "RETARD"
            ? "En retard"
            : data.entryStatut === "HORS_HORAIRE"
              ? "Hors horaire"
              : "À l'heure";
        const label = data.eleve ? `${data.eleve.firstName} ${data.eleve.lastName}` : code.slice(0, 20);
        const detail =
          data.annulee
            ? "Sortie annulée — élève reste présent"
            : data.status === "ACCEPTED"
              ? activeMode === "cantine"
                ? `Repas validé${typeof data.repasRestants === "number" ? ` — reste ${data.repasRestants} repas` : ""}`
                : activeMode === "bus"
                  ? `Bus ${data.bus?.name ?? ""} · ${data.sens ?? ""}`.trim()
                  : effDir === "ENTRY"
                    ? `Entrée enregistrée — ${statutEntreeLabel}`
                    : "Sortie confirmée"
              : data.status === "ATTENTE_TUTEUR"
                ? "Sortie en attente du tuteur"
                : (data.reason ?? "Refusé");
        pushLog({ label, detail, status: data.status });

        if (data.status === "ATTENTE_TUTEUR" && data.eleve) {
          const personnes: PersonneRecup[] =
            data.personnes ??
            (data.tuteurs ?? []).map((t) => ({
              type: "TUTEUR" as const,
              id: t.id,
              name: t.name,
              relation: t.relation,
              photoUrl: t.photoUrl,
              phone: t.phone,
            }));
          setPending({
            eleveId: data.eleve.id,
            eleveName: `${data.eleve.firstName} ${data.eleve.lastName}`,
            elevePhoto: data.eleve.photoUrl,
            personnes,
            since: Date.now(),
          });
        }
        if (data.status === "ACCEPTED") setPending(null);
      } catch {
        toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
      } finally {
        submittingRef.current = false;
        if (!unmountedRef.current) setSubmitting(false);
      }
    },
    [busId, endpointOf, mode, orgId, pushLog, secoursDirection]
  );

  useEffect(() => {
    submitScanRef.current = (code, method) => {
      void submitScan(code, method);
    };
  }, [submitScan]);

  const handleDecode = useCallback((decodedText: string) => {
    const now = Date.now();
    if (now - lastScanAtRef.current < SCAN_THROTTLE_MS) return;
    if (resultOpenRef.current || submittingRef.current) return;
    lastScanAtRef.current = now;
    submitScanRef.current(decodedText, "QR_STATIQUE");
  }, []);

  useEffect(() => {
    handleDecodeRef.current = handleDecode;
  }, [handleDecode]);

  /** Pt 2 — la caméra démarre automatiquement à l'ouverture du poste et reste
   *  active en continu, scan après scan (aucun bouton « Activer la caméra »). */
  const startCamera = useCallback(async () => {
    if (scannerRef.current || cameraStartingRef.current) return;
    cameraStartingRef.current = true;
    setCameraError(null);
    setCameraStarting(true);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("vigile-reader", { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText: string) => handleDecodeRef.current(decodedText),
        () => undefined
      );
      if (unmountedRef.current || scannerRef.current !== scanner) {
        await scanner.stop().catch(() => undefined);
        scanner.clear();
        if (scannerRef.current === scanner) scannerRef.current = null;
        return;
      }
      setCameraActive(true);
    } catch (err) {
      scannerRef.current = null;
      if (!unmountedRef.current) setCameraError(cameraErrorText(err));
    } finally {
      cameraStartingRef.current = false;
      if (!unmountedRef.current) setCameraStarting(false);
    }
  }, []);

  useEffect(() => {
    if (!ready || !orgId) return;
    void startCamera();
  }, [ready, orgId, startCamera]);

  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    if (!scanner) return;
    try {
      await scanner.stop();
      scanner.clear();
    } catch {
      // Caméra déjà arrêtée.
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => undefined);
      }
    };
  }, []);

  const closeResult = useCallback(() => {
    setResult(null);
    resultOpenRef.current = false;
    window.setTimeout(() => manualInputRef.current?.focus(), 60);
  }, []);

  /** Pt 10 — « Annuler la sortie » : l'élève reste Présent, trace au journal. */
  async function annulerSortie() {
    if (!pending || annuleBusy) return;
    setAnnuleBusy(true);
    try {
      const res = await fetch("/api/school/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, action: "ANNULER_SORTIE", eleveId: pending.eleveId, method: "MANUEL" }),
      });
      const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
      if (!res.ok || !data?.status) {
        toast.error(data?.error ?? "Annulation impossible");
        return;
      }
      setResult(data);
      setResultDirection("EXIT");
      resultOpenRef.current = true;
      pushLog({
        label: pending.eleveName,
        detail: "Sortie annulée — élève reste présent (trace journal)",
        status: "ACCEPTED",
      });
      setPending(null);
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
    } finally {
      setAnnuleBusy(false);
    }
  }

  /** Validation de remise : sortie finalisée pour la personne (tuteur ou
   *  personne autorisée — règle 18) choisie par le gardien au visage.
   *  Pt 13 : le scan direct du QR TUT- passe SANS cet écran. */
  async function validateRemise() {
    if (!pending || !remiseTuteur || remiseBusy) return;
    setRemiseBusy(true);
    try {
      const prefix = remiseTuteur.type === "TUTEUR" ? "TUT" : "AUT";
      const res = await fetch("/api/school/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          direction: "AUTO",
          code: `${prefix}-${remiseTuteur.id}`,
          eleveId: pending.eleveId,
          method: "MANUEL",
        }),
      });
      const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
      if (!res.ok || !data?.status) {
        toast.error(data?.error ?? "Validation de la remise impossible");
        return;
      }
      lastScanAtRef.current = Date.now();
      setResult(data);
      setResultDirection("EXIT");
      resultOpenRef.current = true;
      pushLog({
        label: pending.eleveName,
        detail:
          data.status === "ACCEPTED"
            ? `Sortie confirmée — remise à ${remiseTuteur.name} (${remiseTuteur.type === "TUTEUR" ? "tuteur" : "personne autorisée"})`
            : (data.reason ?? "Refusé"),
        status: data.status,
      });
      if (data.status === "ACCEPTED") setPending(null);
      setRemiseTuteur(null);
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
    } finally {
      setRemiseBusy(false);
    }
  }

  /** Pt 9 — alerte rouge : la personne présente n'est PAS dans la liste.
   *  Sortie NON validée, directeur + parents alertés, journal REFUSED. */
  async function declencherAlerteRouge() {
    if (!pending || alerteBusy) return;
    setAlerteBusy(true);
    try {
      const res = await fetch("/api/school/alerte-recuperateur", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, eleveId: pending.eleveId, nomDeclare: alerteNom.trim() || undefined }),
      });
      const data = (await res.json().catch(() => null)) as { status?: string; reason?: string; error?: string } | null;
      if (!res.ok || !data?.status) {
        toast.error(data?.error ?? "Envoi de l'alerte impossible");
        return;
      }
      setResult({
        status: "REFUSED",
        reason: data.reason ?? "Récupérateur non autorisé — sortie bloquée, directeur et parents alertés",
        eleve: { id: pending.eleveId, firstName: pending.eleveName, lastName: "", sexe: "F", photoUrl: pending.elevePhoto, classeName: "", carteCode: "" },
        alerts: ["Directeur et parents alertés — la sortie n'est pas validée"],
      });
      setResultDirection("EXIT");
      resultOpenRef.current = true;
      pushLog({
        label: pending.eleveName,
        detail: `REFUS DE SORTIE — personne non autorisée${alerteNom.trim() ? ` : ${alerteNom.trim()}` : ""}`,
        status: "REFUSED",
      });
      setPending(null);
      setAlerteRouge(false);
      setAlerteNom("");
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
    } finally {
      setAlerteBusy(false);
    }
  }

  if (!ready) {
    return <div className="mx-auto max-w-2xl p-6 text-sm text-muted-foreground">Chargement du poste de vigile…</div>;
  }

  return (
    <div className="theme-ecole mx-auto min-h-screen max-w-2xl space-y-4 px-4 py-4 sm:px-0 sm:py-6">
      {/* En-tête + école — logo de l'école (Paramètres) — pt 4 : pas de sélecteur pour le vigile */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {currentOrg?.organisation.logo ? (
            <img
              src={currentOrg.organisation.logo}
              alt={`Logo ${orgName}`}
              className="size-12 shrink-0 rounded-xl border object-cover ring-1 ring-[#E7DFD3]"
            />
          ) : null}
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold tracking-tight">Poste de vigile</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {pending
                ? `Sortie en attente : ${pending.eleveName} — scannez le QR du tuteur`
                : `École : ${orgName || "—"}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleVoice}
            aria-pressed={voiceEnabled}
            aria-label={voiceEnabled ? "Désactiver l'annonce vocale" : "Activer l'annonce vocale"}
            className={cn(
              "h-10 gap-1.5 border-[#E7DFD3] px-3 text-xs font-bold",
              voiceEnabled && "border-[#DCFCE7] bg-[#DCFCE7] text-[#14532D]"
            )}
          >
            {voiceEnabled ? (
              <Volume2 className="size-4" aria-hidden="true" />
            ) : (
              <VolumeX className="size-4" aria-hidden="true" />
            )}
            Voix
          </Button>
          {isSuperadmin && orgs.length > 1 ? (
            <Select
              value={orgId}
              onValueChange={(v) => {
                if (pendingRef.current) {
                  toast.error("Terminez d'abord la sortie en attente.");
                  return;
                }
                setOrgId(v);
                storeOrgId(v);
                setOrgName(orgs.find((o) => o.organisation.id === v)?.organisation.name ?? "");
              }}
            >
              <SelectTrigger className="h-11 w-[200px]" aria-label="Choisir l'école (SuperAdmin)">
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
          ) : null}
          <LogoutIconButton
            label="Se déconnecter du poste de vigile"
            redirectTo="/selection-espace"
            className="border border-[#E7DFD3] text-[#78716C] hover:bg-[#FEE2E2] hover:text-[#DC2626]"
          />
        </div>
      </div>

      {/* Mode de scan : standard (détection auto), cantine, bus — modes filtrés
          par les modules actifs de l'école (cantine, bus). */}
      <div className={cn("grid gap-2", vigileModes.length === 3 ? "grid-cols-3" : "grid-cols-2")} role="group" aria-label="Mode du scan">
        {vigileModes.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              if (pendingRef.current) {
                toast.error("Terminez d'abord la sortie en attente.");
                return;
              }
              setMode(key);
            }}
            disabled={Boolean(pending)}
            aria-pressed={!pending && mode === key}
            className={cn(
              "flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-xs font-bold transition-colors disabled:opacity-50",
              !pending && mode === key
                ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]"
                : "border-[#E7DFD3] bg-white text-[#78716C] hover:bg-[#F5F0E8]"
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {mode === "bus" && !pending ? (
        <Card className="gap-3 py-4">
          <CardContent className="px-4">
            <div className="flex items-center gap-3">
              <BusFront className="size-5 shrink-0 text-[#14532D]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">Bus scanné</p>
                <p className="text-xs text-muted-foreground">
                  Montée / descente détectées automatiquement (pt 18) — parents alertés à chaque scan.
                </p>
              </div>
            </div>
            {buses.length === 0 ? (
              <p className="mt-2 text-sm text-[#D97706]">
                Aucun bus créé — le directeur doit ajouter la flotte dans « Cantine &amp; Bus ».
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {buses.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBusId(b.id)}
                    aria-pressed={busId === b.id}
                    className={cn(
                      "rounded-full border-2 px-3 py-1.5 text-sm font-bold transition-colors",
                      busId === b.id
                        ? "border-[#14532D] bg-[#14532D] text-white"
                        : "border-[#E7DFD3] bg-white text-[#78716C]"
                    )}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {mode === "cantine" && !pending ? (
        <div className="rounded-xl border border-[#D97706] bg-[#FEF3C7] p-3 text-sm text-[#D97706]">
          <p className="font-bold">Mode cantine</p>
          <p className="text-xs">
            Repas validé si l&apos;élève a un abonnement actif et n&apos;a pas déjà été servi aujourd&apos;hui — solde affiché plein écran.
          </p>
        </div>
      ) : null}

      {/* Pt 1 — mode secours : petites touches ENTRÉE / SORTIE pour corriger
          une erreur. Par défaut, tout est automatique. */}
      {mode === "standard" ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#1C1917]">Détection automatique activée</p>
            <p className="truncate text-[11px] text-[#78716C]">
              Pas d&apos;entrée aujourd&apos;hui → ENTRÉE · déjà présent → SORTIE. Secours :
            </p>
          </div>
          <div className="flex shrink-0 gap-1" role="group" aria-label="Mode secours">
            {(
              [
                { key: null, label: "Auto", Icon: ScanLine },
                { key: "ENTRY" as Direction, label: "Entrée", Icon: LogIn },
                { key: "EXIT" as Direction, label: "Sortie", Icon: LogOut },
              ]
            ).map(({ key, label, Icon }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  if (pendingRef.current) {
                    toast.error("Terminez d'abord la sortie en attente.");
                    return;
                  }
                  setSecoursDirection(key);
                }}
                disabled={Boolean(pending)}
                aria-pressed={secoursDirection === key}
                title={key === null ? "Détection automatique" : `Forcer la prochaine scan en ${label.toLowerCase()}`}
                className={cn(
                  "flex h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-colors disabled:opacity-50",
                  secoursDirection === key
                    ? key === "EXIT"
                      ? "border-[#14532D] bg-[#14532D] text-white"
                      : "border-[#14532D] bg-[#14532D] text-white"
                    : "border-[#E7DFD3] bg-white text-[#78716C] hover:bg-[#F5F0E8]"
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {pending ? (
        <div className="rounded-xl border border-[#D97706] bg-[#FEF3C7] p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-[#D97706]">
                Attente du tuteur — {pending.eleveName}
              </p>
              <p className="text-xs text-[#D97706]">
                Scannez le QR « TUT-… » du tuteur, ou touchez sa photo pour valider la remise au visage.
              </p>
              {pendingElapsedMin >= 5 ? (
                <p
                  className="mt-1 inline-flex animate-pulse items-center gap-1 rounded-md bg-[#FEF3C7] px-2 py-0.5 text-xs font-bold text-[#D97706]"
                  role="status"
                >
                  <Timer className="size-3.5" aria-hidden="true" />
                  En attente depuis {pendingElapsedMin} min
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void annulerSortie()}
              disabled={annuleBusy || alerteBusy}
              className="shrink-0"
            >
              {annuleBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />}
              Annuler la sortie
            </Button>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Personnes autorisées">
            {pending.personnes.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setRemiseTuteur(t)}
                  className="flex w-full flex-col items-center rounded-lg bg-white p-2 text-center ring-1 ring-[#D97706] transition hover:ring-2 hover:ring-[#14532D] active:scale-[0.98]"
                  aria-label={`Valider la remise à ${t.name}`}
                >
                  <img src={t.photoUrl} alt={`Photo de ${t.name}`} className="size-16 rounded-full object-cover ring-1 ring-[#E7DFD3]" />
                  <p className="mt-1 truncate text-xs font-bold">{t.name}</p>
                  <p className="text-[10px] text-[#78716C]">{t.relation}</p>
                </button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            onClick={() => {
              setAlerteNom("");
              setAlerteRouge(true);
            }}
            className="mt-3 h-11 w-full bg-[#DC2626] text-sm font-bold text-white hover:bg-[#B91C1C]"
            aria-label="Personne non autorisée — refuser la sortie"
          >
            <ShieldX className="size-4" aria-hidden="true" />
            Personne non autorisée — Refuser la sortie
          </Button>
        </div>
      ) : null}

      {/* Validation de remise : confirmation visuelle par le gardien (au visage)
          — pt 12 : téléphone masqué ; pt 13 : ne concerne que la sélection manuelle */}
      <Dialog open={remiseTuteur !== null} onOpenChange={(v) => !v && setRemiseTuteur(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Valider la remise de {pending?.eleveName}</DialogTitle>
            <DialogDescription>
              Confirmez que la personne ci-dessous est bien présente devant vous et récupère l&apos;enfant.
            </DialogDescription>
          </DialogHeader>
          {remiseTuteur ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <img
                src={remiseTuteur.photoUrl}
                alt={`Photo de ${remiseTuteur.name}`}
                className="size-28 rounded-2xl object-cover ring-2 ring-[#14532D]"
              />
              <p className="text-base font-bold">{remiseTuteur.name}</p>
              <p className="text-xs text-muted-foreground">
                {remiseTuteur.relation}
                {remiseTuteur.phone ? ` · ${remiseTuteur.phone}` : ""}
                {" · "}
                {remiseTuteur.type === "TUTEUR" ? "tuteur légal" : "personne autorisée"}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemiseTuteur(null)} disabled={remiseBusy}>
              Annuler
            </Button>
            <Button
              onClick={() => void validateRemise()}
              disabled={remiseBusy}
              className="bg-[#14532D] text-white hover:bg-[#0F3D22]"
            >
              {remiseBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
              Valider la remise
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alerte rouge (pt 9) : récupérateur hors liste */}
      <Dialog open={alerteRouge} onOpenChange={(v) => !alerteBusy && setAlerteRouge(v)}>
        <DialogContent className="max-w-sm border-[#DC2626]">
          <DialogHeader>
            <DialogTitle className="text-[#DC2626]">Personne non autorisée ?</DialogTitle>
            <DialogDescription>
              La sortie sera REFUSÉE, l&apos;alerte part immédiatement au directeur et aux parents, et l&apos;événement est
              enregistré dans le journal avec l&apos;heure et votre nom. Inscrivez le nom de la personne si vous le connaissez
              (facultatif).
            </DialogDescription>
          </DialogHeader>
          <Input
            value={alerteNom}
            onChange={(e) => setAlerteNom(e.target.value)}
            placeholder="Nom de la personne (facultatif)"
            aria-label="Nom de la personne non autorisée"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAlerteRouge(false)} disabled={alerteBusy}>
              Retour
            </Button>
            <Button
              onClick={() => void declencherAlerteRouge()}
              disabled={alerteBusy}
              className="bg-[#DC2626] text-white hover:bg-[#B91C1C]"
            >
              {alerteBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ShieldX className="size-4" aria-hidden="true" />}
              Refuser la sortie et alerter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Caméra — démarrage automatique (pt 2), active en continu */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#14532D]">
            <div id="vigile-reader" className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
            {!cameraActive ? (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#14532D] p-5 text-center">
                {cameraStarting ? (
                  <>
                    <Loader2 className="size-8 animate-spin text-[#DCFCE7]" aria-hidden="true" />
                    <p className="text-sm font-medium text-white/85">Démarrage de la caméra…</p>
                  </>
                ) : cameraError ? (
                  <>
                    <AlertTriangle className="size-8 text-[#FEF3C7]" aria-hidden="true" />
                    <p className="max-w-xs text-sm font-medium text-white/85">{cameraError}</p>
                    <Button type="button" onClick={() => void startCamera()} className="h-11 px-5 font-semibold">
                      <Camera className="size-4" aria-hidden="true" />
                      Réessayer
                    </Button>
                  </>
                ) : (
                  <>
                    <Loader2 className="size-8 animate-spin text-[#DCFCE7]" aria-hidden="true" />
                    <p className="max-w-xs text-sm text-white/85">Préparation du lecteur QR…</p>
                  </>
                )}
              </div>
            ) : null}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
              {cameraActive
                ? mode === "cantine"
                  ? "Caméra active — carte élève (cantine)"
                  : mode === "bus"
                    ? `Caméra active — montée/descente auto · bus ${buses.find((b) => b.id === busId)?.name ?? ""}`.trim()
                    : "Caméra active — détection auto entrée/sortie · TUT- pour la remise"
                : "Caméra désactivée"}
            </p>
            {cameraActive ? (
              <Button type="button" variant="outline" onClick={() => void stopCamera()} className="h-9 px-3 text-xs font-semibold">
                <CameraOff className="size-3.5" aria-hidden="true" />
                Arrêter
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Saisie manuelle */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void submitScan(manualCode, "MANUEL");
              setManualCode("");
            }}
          >
            <Input
              ref={manualInputRef}
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="ELV-4X9K2Q ou TUT-… (saisie manuelle)"
              aria-label={mode === "cantine" ? "Code carte élève (cantine)" : mode === "bus" ? "Code carte élève (bus)" : "Code carte élève ou QR tuteur"}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 flex-1 text-base"
            />
            <Button type="submit" disabled={submitting || manualCode.trim().length === 0} className="h-12 px-6 text-base font-semibold">
              {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ScanSearch className="size-4" aria-hidden="true" />}
              Vérifier
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Journal de session */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <h2 className="text-sm font-bold">Scans de cette session</h2>
          {logs.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">Aucun scan — le premier passage apparaîtra ici.</p>
          ) : (
            <ul className="mt-1 max-h-60 divide-y divide-[#E7DFD3] overflow-y-auto">
              {logs.map((l) => (
                <li key={l.key} className="flex items-center gap-3 py-2 text-sm">
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full",
                      l.status === "ACCEPTED"
                        ? "bg-[#DCFCE7] text-[#14532D]"
                        : l.status === "ATTENTE_TUTEUR"
                          ? "bg-[#FEF3C7] text-[#D97706]"
                          : "bg-[#FEE2E2] text-[#DC2626]"
                    )}
                    aria-hidden="true"
                  >
                    {l.status === "ACCEPTED" ? <ShieldCheck className="size-4" /> : <ShieldX className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{l.label}</p>
                    <p className="truncate text-xs text-muted-foreground">{l.detail}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{l.time}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Résultat plein écran */}
      {result ? (
        <ResultScreen
          result={result}
          direction={resultDirection}
          mode={pending ? "standard" : mode}
          voiceEnabled={voiceEnabled}
          schoolName={orgName}
          onClose={closeResult}
          onSelectPersonne={(t) => {
            closeResult();
            setRemiseTuteur(t);
          }}
          onAlerteRouge={() => {
            closeResult();
            setAlerteNom("");
            setAlerteRouge(true);
          }}
          onAnnulerSortie={() => void annulerSortie()}
        />
      ) : null}
    </div>
  );
}

function entryStatutInfo(statut: EntryStatut | undefined, retardMin: number | undefined): { label: string; cls: string } {
  void retardMin; // jamais de compteur de minutes brutes à l'écran
  switch (statut) {
    case "RETARD":
      return { label: "En retard", cls: "border-[#D97706] bg-[#FEF3C7] text-[#D97706]" };
    case "HORS_HORAIRE":
      return { label: "Hors horaire", cls: "border-[#D97706] bg-[#FEF3C7] text-[#D97706]" };
    default:
      return { label: "À l'heure", cls: "border-[#14532D] bg-[#DCFCE7] text-[#14532D]" };
  }
}

function ResultScreen({
  result,
  direction,
  mode,
  voiceEnabled,
  schoolName,
  onClose,
  onSelectPersonne,
  onAlerteRouge,
  onAnnulerSortie,
}: {
  result: ScanApiResponse;
  direction: Direction;
  mode: Mode;
  voiceEnabled: boolean;
  schoolName: string;
  onClose: () => void;
  onSelectPersonne: (t: PersonneRecup) => void;
  onAlerteRouge: () => void;
  onAnnulerSortie: () => void;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Pt 3 — bips : aigu court = validé · grave double = refusé/bloqué/inconnue.
  useEffect(() => {
    if (result.annulee) {
      navigator.vibrate?.(120);
      beepAttente();
      return;
    }
    if (result.status === "ACCEPTED") {
      navigator.vibrate?.(80);
      beepOk();
    } else if (result.status === "REFUSED") {
      navigator.vibrate?.(300);
      beepRefus();
    } else {
      navigator.vibrate?.(180);
      beepAttente();
    }
    // Annonce vocale de l'élève (mode standard uniquement — cantine/bus gardent
    // leurs bips dédiés) : « Bonjour Mademoiselle Diop, bonne journée ! »,
    // « Bonsoir Mademoiselle Diop, bon retour ! », « Accès refusé. ».
    if (voiceEnabled && mode === "standard" && result.eleve) {
      const dir: "ENTRY" | "EXIT" = result.status === "ATTENTE_TUTEUR" ? "EXIT" : direction;
      window.setTimeout(
        () =>
          speakFrench(
            buildVoiceGreetingSchool({
              firstName: result.eleve!.firstName,
              lastName: result.eleve!.lastName,
              sexe: result.eleve!.sexe,
              direction: dir,
              status: result.status ?? "REFUSED",
            })
          ),
        420
      );
    }
  }, [result, voiceEnabled, mode, direction]);

  // Pt 5/16 — retour caméra automatique après 2 s quand le résultat est
  // définitif (entrée/sortie validée, annulation) ou que l'attente est reprise
  // en bannière. REFUS : l'écran reste ouvert pour être lu.
  useEffect(() => {
    let ms: number | null = null;
    if (result.annulee || result.status === "ACCEPTED") ms = RESULT_AUTO_MS;
    else if (result.status === "ATTENTE_TUTEUR") ms = ATTENTE_AUTO_MS;
    if (ms === null) return;
    const t = window.setTimeout(() => onCloseRef.current(), ms);
    return () => window.clearTimeout(t);
  }, [result]);

  const autoClose = result.annulee || result.status !== "REFUSED";

  // Pt 7 — couleur selon le statut : vert à l'heure, jaune/orange retard,
  // orange hors horaire. Une entrée hors horaire n'est JAMAIS verte.
  const theme = (() => {
    if (result.annulee) {
      return { wrap: "border-[#14532D] bg-[#DCFCE7]", icon: "bg-[#14532D]", title: "text-[#14532D]", titleText: "Sortie annulée", Icon: RotateCcw };
    }
    if (result.status === "ACCEPTED") {
      if (mode === "standard" && direction === "ENTRY" && result.entryStatut === "RETARD") {
        return { wrap: "border-[#D97706] bg-[#FEF3C7]", icon: "bg-[#D97706]", title: "text-[#D97706]", titleText: "Entrée en retard", Icon: AlertTriangle };
      }
      if (mode === "standard" && direction === "ENTRY" && result.entryStatut === "HORS_HORAIRE") {
        return { wrap: "border-[#D97706] bg-[#FEF3C7]", icon: "bg-[#D97706]", title: "text-[#D97706]", titleText: "⚠️ Entrée hors horaire", Icon: AlertTriangle };
      }
      return { wrap: "border-[#14532D] bg-[#DCFCE7]", icon: "bg-[#14532D]", title: "text-[#14532D]", titleText: mode === "cantine" ? "Repas validé" : mode === "bus" ? (result.sens === "DESCENTE" ? "Descente enregistrée" : "Montée enregistrée") : direction === "ENTRY" ? "Entrée enregistrée" : "Sortie confirmée", Icon: ShieldCheck };
    }
    if (result.status === "ATTENTE_TUTEUR") {
      return { wrap: "border-[#D97706] bg-[#FEF3C7]", icon: "bg-[#D97706]", title: "text-[#D97706]", titleText: "Attente du tuteur", Icon: AlertTriangle };
    }
    return { wrap: "border-[#DC2626] bg-[#FEE2E2]", icon: "bg-[#DC2626]", title: "text-[#DC2626]", titleText: mode === "standard" ? "Accès refusé" : "Scan refusé", Icon: ShieldX };
  })();

  const eleve = result.eleve;
  const name = eleve ? `${eleve.firstName} ${eleve.lastName}` : "Élève inconnu";
  // Pt 13 — sortie confirmée par QR tuteur : la photo du récupérateur est
  // affichée directement (pas de sélection manuelle pour ce cas).
  const photoAffichee = result.recuperateur ? result.recuperateur.photoUrl : eleve?.photoUrl ?? null;
  const nomAffiche = result.recuperateur ? result.recuperateur.name : name;

  // Heure unique de l'événement (une seule ligne — pt 6).
  const heureEvenement = formatHeureDakar(
    mode === "cantine"
      ? result.repasAt ?? null
      : mode === "bus"
        ? result.scanAt ?? null
        : direction === "ENTRY"
          ? result.jour?.entreeAt ?? null
          : result.jour?.sortieAt ?? null
  );
  const ef = eleve ? (eleve.sexe === "F" ? "e" : "") : "e"; // pt 15 — accord
  // Pt 8/16 — preuve d'alerte parents.
  const preuveAlerte = (() => {
    const ap = result.alerteParent;
    if (result.status !== "ACCEPTED" || result.annulee) return null;
    if (mode === "standard" && direction === "ENTRY") {
      if (!ap) return null;
      return ap.envoyee
        ? { ok: true, text: `📲 ${ap.tuteur ?? "Parent"} alerté(e) à ${ap.heure}` }
        : { ok: false, text: "⚠️ Alerte parent non envoyée" };
    }
    if (mode === "standard" && direction === "EXIT") {
      if (!ap) return null;
      const qui = result.recuperateur ? result.recuperateur.name : eleve?.sortieAutonome ? "lui-même (sortie autonome)" : null;
      const phrase = qui ? `Sortie à ${heureEvenement}, récupéré${ef} par ${qui}` : `Sortie à ${heureEvenement}`;
      return ap.envoyee
        ? { ok: true, text: `📲 Parents alertés à ${ap.heure} — ${phrase}` }
        : { ok: false, text: `⚠️ Alerte parent non envoyée — ${phrase}` };
    }
    if (mode === "bus") {
      if (!ap) return null;
      return ap.envoyee
        ? { ok: true, text: `📲 Parents alertés à ${ap.heure}` }
        : { ok: false, text: "⚠️ Alerte parent non envoyée" };
    }
    return null;
  })();

  // Pt 17 — cantine : statut repas plein écran.
  const cantineStatus = (() => {
    if (mode !== "cantine") return null;
    if (result.status === "ACCEPTED") {
      const reste = typeof result.repasRestants === "number" ? result.repasRestants : null;
      return {
        cls: "bg-[#DCFCE7] text-[#14532D] ring-[#14532D]",
        text: `✅ Repas validé${reste !== null ? ` — Solde restant : ${reste} repas` : ""}`,
      };
    }
    if (result.dejaAt) {
      return {
        cls: "bg-[#FEF3C7] text-[#D97706] ring-[#D97706]",
        text: `⚠️ Déjà scanné aujourd'hui à ${formatHeureDakar(result.dejaAt)}`,
      };
    }
    return { cls: "bg-[#FEE2E2] text-[#DC2626] ring-[#DC2626]", text: "❌ Solde insuffisant" };
  })();

  // Pt 18 — bus : montée/descente détectées automatiquement.
  const busStatus = (() => {
    if (mode !== "bus" || result.status !== "ACCEPTED") return null;
    return {
      text: `🚌 ${result.sens === "DESCENTE" ? "Descente bus" : "Montée bus"} à ${heureEvenement}`,
    };
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Résultat du scan">
      <style>{`@keyframes vigilePop { from { opacity: 0; transform: scale(0.92) translateY(14px); } to { opacity: 1; transform: scale(1) translateY(0); } }`}</style>
      <div
        className={cn("vigile-result-card w-full max-w-md rounded-2xl border-2 p-6 shadow-2xl", theme.wrap)}
        style={{ animation: "vigilePop 220ms ease-out" }}
      >
        <div className="flex flex-col items-center">
          <span className={cn("flex h-14 w-14 items-center justify-center rounded-full text-white shadow-md", theme.icon)}>
            <theme.Icon className="size-8" aria-hidden="true" />
          </span>
          <p className={cn("mt-2 text-center text-lg font-extrabold uppercase tracking-widest", theme.title)}>{theme.titleText}</p>

          {photoAffichee ? (
            <div className="relative mt-4">
              <img
                src={photoAffichee}
                alt={`Photo de ${nomAffiche}`}
                className="size-36 rounded-2xl object-cover ring-4 ring-white shadow-lg"
              />
              {/* Filigrane école : empêche la réutilisation de la photo ailleurs */}
              <span className="absolute inset-x-0 bottom-0 rounded-b-2xl bg-black/45 px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wide text-white">
                {schoolName || "École"}
              </span>
            </div>
          ) : (
            <span className="mt-4 flex size-36 items-center justify-center rounded-2xl bg-white text-3xl font-bold text-[#78716C] shadow-lg">
              {initials(nomAffiche)}
            </span>
          )}

          {result.recuperateur ? (
            // Pt 13 — sortie confirmée avec la photo du récupérateur
            <>
              <p className="mt-3 text-center text-2xl font-bold leading-tight text-[#1C1917]">{nomAffiche}</p>
              <p className="text-center text-sm font-medium text-[#78716C]">
                Récupère {name}
                {eleve ? ` · ${eleve.classeName}` : ""}
              </p>
            </>
          ) : (
            <>
              <p className="mt-3 text-center text-3xl font-bold leading-tight text-[#1C1917]">{name}</p>
              {eleve ? <p className="text-sm font-medium text-[#78716C]">{eleve.classeName}</p> : null}
            </>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {/* Pt 6 — une seule ligne d'heure + statut d'entrée */}
            {mode !== "cantine" || result.status !== "REFUSED" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#1C1917]">
                {mode === "cantine" ? (
                  <Utensils className="size-3.5" aria-hidden="true" />
                ) : mode === "bus" ? (
                  <BusFront className="size-3.5" aria-hidden="true" />
                ) : direction === "ENTRY" ? (
                  <LogIn className="size-3.5" aria-hidden="true" />
                ) : (
                  <LogOut className="size-3.5" aria-hidden="true" />
                )}
                {mode === "cantine"
                  ? `Cantine · ${heureEvenement}`
                  : mode === "bus"
                    ? `${result.bus?.name ?? "Bus"} · ${heureEvenement}`
                    : `${direction === "ENTRY" ? "Entrée" : "Sortie"} · ${heureEvenement}`}
              </span>
            ) : null}
            {/* Pt 7 — statut coloré de l'entrée */}
            {mode === "standard" && direction === "ENTRY" && result.status === "ACCEPTED" && result.entryStatut ? (
              <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold", entryStatutInfo(result.entryStatut, result.retardMin).cls)}>
                {entryStatutInfo(result.entryStatut, result.retardMin).label}
              </span>
            ) : null}
            {eleve?.carteCode ? (
              <span className="rounded-full border border-[#E7DFD3] bg-white px-2.5 py-0.5 font-mono text-xs text-[#78716C]">
                {eleve.carteCode}
              </span>
            ) : null}
            {direction === "EXIT" && eleve?.sortieAutonome && !result.recuperateur ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#14532D] bg-[#DCFCE7] px-2.5 py-1 text-xs font-bold text-[#14532D]">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Sortie autonome autorisée (parent)
              </span>
            ) : null}
          </div>

          {mode === "cantine" && result.status === "ACCEPTED" && result.abonnement ? (
            <p className="mt-1 text-xs font-medium text-[#78716C]">
              Abonnement {result.abonnement.type === "MENSUEL" ? `mensuel (${result.abonnement.mois})` : "journalier"}
            </p>
          ) : null}
          {mode === "bus" && result.arret ? (
            <p className="mt-1 text-xs font-medium text-[#78716C]">Arrêt : {result.arret}</p>
          ) : null}

          {/* Pt 17 — statut repas plein écran (vert / rouge / déjà scanné) */}
          {cantineStatus ? (
            <p className={cn("mt-3 w-full rounded-xl p-3 text-center text-base font-bold ring-2", cantineStatus.cls)}>
              {cantineStatus.text}
            </p>
          ) : null}
          {/* Pt 18 — 🚌 montée / descente */}
          {busStatus ? (
            <p className="mt-3 w-full rounded-xl bg-[#DCFCE7] p-3 text-center text-base font-bold text-[#14532D] ring-2 ring-[#14532D]">
              {busStatus.text}
            </p>
          ) : null}

          {result.status === "REFUSED" && result.reason && !cantineStatus ? (
            <p className="mt-3 rounded-lg bg-white p-3 text-center text-base font-semibold text-[#DC2626] ring-1 ring-[#DC2626]">
              {result.reason}
            </p>
          ) : null}
          {result.status === "REFUSED" && cantineStatus ? (
            <p className="mt-2 text-center text-xs font-medium text-[#78716C]">{result.reason}</p>
          ) : null}

          {result.status === "ATTENTE_TUTEUR" ? (
            (() => {
              const personnes: PersonneRecup[] =
                result.personnes ??
                (result.tuteurs ?? []).map((t) => ({
                  type: "TUTEUR" as const,
                  id: t.id,
                  name: t.name,
                  relation: t.relation,
                  photoUrl: t.photoUrl,
                  phone: t.phone,
                }));
              return (
                <div className="mt-3 w-full rounded-xl bg-white p-3 ring-1 ring-[#D97706]">
                  <p className="mb-2 text-center text-sm font-bold text-[#D97706]">
                    Personnes autorisées à récupérer — vérifiez la photo
                  </p>
                  {personnes.length > 0 ? (
                    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {personnes.map((p) => (
                        <li key={`${p.type}-${p.id}`}>
                          <button
                            type="button"
                            onClick={() => onSelectPersonne(p)}
                            className="flex w-full flex-col items-center rounded-lg bg-[#FEF3C7] p-2 text-center ring-1 ring-[#D97706] transition hover:ring-2 hover:ring-[#14532D] active:scale-[0.98]"
                            aria-label={`Valider la remise à ${p.name}`}
                          >
                            <img
                              src={p.photoUrl}
                              alt={`Photo de ${p.name}`}
                              className="size-20 rounded-full object-cover ring-1 ring-[#D97706]"
                            />
                            <p className="mt-1 truncate text-xs font-bold">{p.name}</p>
                            <p className="text-[10px] text-[#78716C]">
                              {p.relation}
                              {p.phone ? ` · ${p.phone}` : ""}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-center text-sm font-medium text-[#DC2626]">
                      Aucune personne autorisée enregistrée pour cet élève.
                    </p>
                  )}
                  <p className="mt-2 text-center text-xs font-bold text-[#D97706]">
                    Sortie bloquée : touchez la photo de la personne présente, ou scannez son QR « TUT-… » (remise directe).
                  </p>
                  <Button
                    type="button"
                    onClick={onAlerteRouge}
                    className="mt-2 h-11 w-full bg-[#DC2626] text-base font-bold text-white hover:bg-[#B91C1C]"
                    aria-label="Personne non autorisée — refuser la sortie"
                  >
                    <ShieldX className="size-4" aria-hidden="true" />
                    Personne non autorisée — Refuser la sortie
                  </Button>
                </div>
              );
            })()
          ) : null}

          {result.alerts && result.alerts.length > 0 ? (
            <ul className="mt-3 w-full space-y-2">
              {result.alerts.map((a) => (
                <li
                  key={a}
                  className={cn(
                    "flex items-start gap-2 rounded-lg p-3 text-left text-sm font-medium",
                    result.status === "ACCEPTED"
                      ? "bg-white text-[#14532D] ring-1 ring-[#14532D]" // pt 14 — pas de jaune pour une sortie normale
                      : "bg-[#FEF3C7] text-[#D97706]"
                  )}
                >
                  {result.status === "ACCEPTED" ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#14532D]" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                  )}
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {/* Pt 8/16 — preuve d'alerte parents, en bas de l'écran */}
          {preuveAlerte ? (
            <p
              className={cn(
                "mt-3 w-full rounded-lg p-2.5 text-center text-sm font-semibold",
                preuveAlerte.ok ? "bg-[#DCFCE7] text-[#14532D]" : "bg-[#FEE2E2] text-[#DC2626]"
              )}
            >
              {preuveAlerte.text}
            </p>
          ) : null}

          {autoClose ? (
            <p className="mt-2 text-center text-[11px] font-medium text-[#78716C]">
              Retour caméra automatique… ({RESULT_AUTO_MS / 1000} s)
            </p>
          ) : null}

          <Button type="button" onClick={onClose} className="mt-3 h-12 w-full text-base font-bold">
            <RotateCcw className="size-4" aria-hidden="true" />
            Nouveau scan
          </Button>
          {result.status === "ATTENTE_TUTEUR" ? (
            <Button
              type="button"
              variant="outline"
              onClick={onAnnulerSortie}
              className="mt-2 h-11 w-full text-sm font-bold text-[#1C1917]"
            >
              <X className="size-4" aria-hidden="true" />
              Annuler la sortie
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
