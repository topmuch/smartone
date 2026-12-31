"use client";

// ─────────────────────────────────────────────────────────────
// SCHOOL — utilitaires client partagés (sélecteur d'école, horaires Dakar,
// compression photo, enregistrement audio natif MediaRecorder).
// ─────────────────────────────────────────────────────────────

export type SchoolOrg = {
  membreId: string;
  role: string;
  roleLabel: string;
  /** Fiche tuteur d'élève liée dans cette école — accès parent indépendant du
   *  rôle d'appartenance (un directeur-parent garde la direction ET l'espace
   *  parent). Renseigné par /api/core/organisations. */
  isTuteur?: boolean;
  organisation: {
    id: string;
    name: string;
    type: string;
    logo: string | null;
    neighborhood: string | null;
    address: string | null;
    config: {
      theme?: { primary?: string; accent?: string; name?: string };
      horaires?: { debutClasseHour?: number; finClasseHour?: number };
      alertes?: { nonArriveHour?: number; nonArriveMinute?: number };
    };
  };
};

const ORG_KEY = "smartone-school-org";

/** Écoles où l'utilisateur a l'un des rôles demandés (via /api/core/organisations).
 *  « PARENT » accepte AUSSI les écoles où l'utilisateur a une fiche tuteur
 *  (isTuteur) : l'accès parent suit la fiche tuteur, pas le rôle d'appartenance. */
export async function fetchSchoolOrgs(roles?: string[]): Promise<SchoolOrg[]> {
  try {
    const res = await fetch("/api/core/organisations");
    if (!res.ok) return [];
    const data = (await res.json()) as { organisations?: SchoolOrg[] };
    return (data.organisations ?? []).filter(
      (o) =>
        o.organisation?.type === "SCHOOL" &&
        (!roles ||
          roles.length === 0 ||
          roles.includes(o.role) ||
          (roles.includes("PARENT") && o.isTuteur === true))
    );
  } catch {
    return [];
  }
}

export function loadStoredOrgId(): string | null {
  try {
    return window.localStorage.getItem(ORG_KEY);
  } catch {
    return null;
  }
}

export function storeOrgId(orgId: string) {
  try {
    window.localStorage.setItem(ORG_KEY, orgId);
  } catch {
    // localStorage indisponible : on ignore silencieusement.
  }
}

/** « 8h03 » en heure de Dakar. */
export function formatHeureDakar(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Dakar",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const h = parts.find((p) => p.type === "hour")?.value ?? "0";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${Number(h)}h${m}`;
}

/** Date lisible « lun. 12 mars » (heure Dakar). */
export function formatDateDakar(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" && iso.length === 10 ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}

/** Photo compressée en dataURL (même pattern que les petites annonces). */
export function compressImage(file: File, maxSize = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Enregistreur audio natif (MediaRecorder) — aucun module externe. */
export class AudioRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private startedAt = 0;

  get isRecording(): boolean {
    return this.recorder !== null;
  }

  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.startedAt = Date.now();
    this.recorder.start();
  }

  async stop(): Promise<{ blob: Blob; durationSec: number }> {
    return new Promise((resolve, reject) => {
      const recorder = this.recorder;
      if (!recorder) {
        reject(new Error("Aucun enregistrement en cours"));
        return;
      }
      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: recorder.mimeType || "audio/webm" });
        this.stream?.getTracks().forEach((t) => t.stop());
        this.recorder = null;
        this.stream = null;
        resolve({ blob, durationSec: Math.max(1, Math.round((Date.now() - this.startedAt) / 1000)) });
      };
      recorder.stop();
    });
  }

  cancel() {
    this.recorder?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
  }
}

/** Bip court (feedback scan) — silencieux si l'audio n'est pas disponible. */
export function playTone(frequency: number, durationMs: number, type: OscillatorType = "sine") {
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(now + durationMs / 1000);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Audio indisponible : on ignore.
  }
}

/** Message d'erreur caméra lisible (même grille que le scanner gardien). */
export function cameraErrorText(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || /permission/i.test(message)) {
    return "Accès caméra refusé. Autorisez la caméra dans les réglages du navigateur, puis réessayez.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || /no camera|not found/i.test(message)) {
    return "Aucune caméra détectée sur cet appareil.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "La caméra est déjà utilisée par une autre application.";
  }
  return "Impossible d'activer la caméra. Utilisez la saisie manuelle ci-dessous.";
}
