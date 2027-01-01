"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Image as ImageIcon,
  Loader2,
  Megaphone,
  Mic,
  Square,
  Trash2,
  Type,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AudioRecorder, compressImage } from "../../school-client";
import { cn, formatDateTime } from "@/lib/utils";

type TypeAnnonce = "TEXTE" | "IMAGE" | "VOCALE";

type AnnonceRow = {
  id: string;
  type: TypeAnnonce;
  titre: string;
  texte: string | null;
  imageUrl: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  syntheseVocale: boolean;
  createdByName: string;
  createdAt: string;
};

const TYPES: { value: TypeAnnonce; label: string; icon: typeof Type; hint: string }[] = [
  { value: "TEXTE", label: "Texte", icon: Type, hint: "Bandeau écrit affiché sur le tableau de bord des parents." },
  { value: "IMAGE", label: "Image", icon: ImageIcon, hint: "Bandeau avec image (affiche, convocation, photo de classe…)." },
  { value: "VOCALE", label: "Vocale", icon: Mic, hint: "Message vocal enregistré par vous, ou lu automatiquement par synthèse vocale." },
];

/** Onglet Annonces du directeur : compose et diffuse des annonces
 *  (texte / image / vocale) à tous les élèves — elles s'affichent
 *  automatiquement sur le dashboard des parents à leur connexion. */
export function AnnoncesClient() {
  const [orgId, setOrgId] = useState("");
  const [annonces, setAnnonces] = useState<AnnonceRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [type, setType] = useState<TypeAnnonce>("TEXTE");
  const [titre, setTitre] = useState("");
  const [texte, setTexte] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [modeVocal, setModeVocal] = useState<"ENREGISTRE" | "SYNTHESE">("ENREGISTRE");
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // École active (première SCHOOL du compte directeur).
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/core/organisations");
        const json = (await res.json()) as {
          organisations?: { role: string; organisation: { id: string; type: string } }[];
        };
        const school = json.organisations?.find((o) => o.organisation.type === "SCHOOL");
        if (school) setOrgId(school.organisation.id);
        else toast.error("Aucune école active sur votre compte.");
      } catch {
        toast.error("Chargement impossible");
      }
    })();
  }, []);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/school/annonces?orgId=${encodeURIComponent(id)}`);
      const json = (await res.json()) as { annonces?: AnnonceRow[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Chargement impossible");
      setAnnonces(json.annonces ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (orgId) void load(orgId);
  }, [orgId, load]);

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
      setRecordedBlob(null);
      setRecordedUrl(null);
      timerRef.current = setInterval(() => {
        setRecordSec((s) => {
          if (s >= 180) {
            void stopRecording();
            return 180;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone indisponible — autorisez l'accès au micro.");
    }
  }

  async function stopRecording() {
    stopTimer();
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (!rec) return;
    try {
      const { blob } = await rec.stop();
      setRecordedBlob(blob);
      setRecordedUrl(URL.createObjectURL(blob));
    } catch {
      toast.error("Enregistrement annulé");
    }
  }

  useEffect(
    () => () => {
      stopTimer();
      recorderRef.current?.cancel();
    },
    []
  );

  async function pickImage(file: File | undefined) {
    if (!file) return;
    try {
      const compressed = await compressImage(file, 1200);
      setImageUrl(compressed);
    } catch {
      toast.error("Image illisible — choisissez un fichier image.");
    }
  }

  async function send() {
    if (!orgId) return;
    if (!titre.trim()) {
      toast.error("Donnez un titre à l'annonce.");
      return;
    }
    if (type === "TEXTE" && !texte.trim()) {
      toast.error("Écrivez le texte de l'annonce.");
      return;
    }
    if (type === "IMAGE" && !imageUrl) {
      toast.error("Choisissez une image.");
      return;
    }
    if (type === "VOCALE" && modeVocal === "SYNTHESE" && !texte.trim()) {
      toast.error("Écrivez le texte à lire aux parents.");
      return;
    }
    if (type === "VOCALE" && modeVocal === "ENREGISTRE" && !recordedBlob) {
      toast.error("Enregistrez votre message vocal.");
      return;
    }

    setSending(true);
    try {
      const form = new FormData();
      form.append("orgId", orgId);
      form.append("type", type);
      form.append("titre", titre.trim());
      if (texte.trim()) form.append("texte", texte.trim());
      if (type === "IMAGE" && imageUrl) form.append("imageUrl", imageUrl);
      if (type === "VOCALE") {
        form.append("syntheseVocale", modeVocal === "SYNTHESE" ? "1" : "0");
        if (modeVocal === "ENREGISTRE" && recordedBlob) {
          form.append("audio", new Blob([recordedBlob], { type: "audio/webm" }), "annonce.webm");
          form.append("durationSec", String(Math.max(1, recordSec)));
        }
      }
      const res = await fetch("/api/school/annonces", { method: "POST", body: form });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Envoi impossible");
        return;
      }
      toast.success("Annonce publiée — elle s'affiche sur le tableau de bord des parents.");
      setTitre("");
      setTexte("");
      setImageUrl(null);
      setRecordedBlob(null);
      setRecordedUrl(null);
      setRecordSec(0);
      await load(orgId);
    } finally {
      setSending(false);
    }
  }

  async function remove(id: string) {
    if (!orgId) return;
    const res = await fetch(`/api/school/annonces?orgId=${encodeURIComponent(orgId)}&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(json.error ?? "Suppression impossible");
      return;
    }
    toast.success("Annonce supprimée.");
    await load(orgId);
  }

  const typeConf = TYPES.find((t) => t.value === type);

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 lg:p-8">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#14532D]">
          <Megaphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#1C1917]">Annonces</h1>
          <p className="mt-1 text-sm text-[#78716C]">
            Publiez une annonce à tous les élèves : bandeau texte, image ou message vocal.
            Elle s&apos;affiche automatiquement sur le tableau de bord des parents à leur connexion.
          </p>
        </div>
      </div>

      <Card className="border-[#E7DFD3] shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
        <CardHeader className="pb-3">
          <CardTitle className="text-[17px] font-semibold text-[#1C1917]">Nouvelle annonce</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Type d'annonce */}
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setType(t.value)}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-sm font-semibold transition-colors",
                  type === t.value
                    ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]"
                    : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/40 hover:text-[#14532D]"
                )}
              >
                <t.icon className="h-4 w-4" aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
          <p className="text-sm text-[#78716C]">{typeConf?.hint}</p>

          <div className="space-y-1.5">
            <Label htmlFor="ann-titre">Titre</Label>
            <Input
              id="ann-titre"
              placeholder="Ex : Rentrée reportée au lundi 8 janvier"
              value={titre}
              onChange={(e) => setTitre(e.target.value)}
              maxLength={120}
            />
          </div>

          {type === "TEXTE" ? (
            <div className="space-y-1.5">
              <Label htmlFor="ann-texte">Texte de l&apos;annonce</Label>
              <Textarea
                id="ann-texte"
                rows={4}
                placeholder="Ex : Les cours reprennent lundi à 8h. Merci d'être ponctuels."
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
              />
            </div>
          ) : null}

          {type === "IMAGE" ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ann-image">Image (affiche, convocation…)</Label>
                <Input
                  id="ann-image"
                  type="file"
                  accept="image/*"
                  onChange={(e) => void pickImage(e.target.files?.[0])}
                  className="h-auto py-2"
                />
              </div>
              {imageUrl ? (
                <div className="relative">
                  {/* Aperçu compressé — même image que celle reçue par les parents. */}
                  <img
                    src={imageUrl}
                    alt="Aperçu de l'annonce"
                    className="max-h-72 w-full rounded-xl border border-[#E7DFD3] object-contain"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="absolute right-2 top-2 border-[#E7DFD3] bg-white text-[#DC2626] hover:bg-[#FEE2E2]"
                    onClick={() => setImageUrl(null)}
                  >
                    Retirer
                  </Button>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="ann-image-texte">Légende (optionnelle)</Label>
                <Input
                  id="ann-image-texte"
                  placeholder="Ex : Affiche de la rentrée"
                  value={texte}
                  onChange={(e) => setTexte(e.target.value)}
                />
              </div>
            </div>
          ) : null}

          {type === "VOCALE" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setModeVocal("ENREGISTRE")}
                  className={cn(
                    "flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors",
                    modeVocal === "ENREGISTRE"
                      ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]"
                      : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/40 hover:text-[#14532D]"
                  )}
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  Ma voix
                </button>
                <button
                  type="button"
                  onClick={() => setModeVocal("SYNTHESE")}
                  className={cn(
                    "flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors",
                    modeVocal === "SYNTHESE"
                      ? "border-[#14532D] bg-[#DCFCE7] text-[#14532D]"
                      : "border-[#E7DFD3] bg-white text-[#78716C] hover:border-[#14532D]/40 hover:text-[#14532D]"
                  )}
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Synthèse vocale
                </button>
              </div>

              {modeVocal === "ENREGISTRE" ? (
                <div className="rounded-xl border border-[#E7DFD3] bg-[#FAF6EF] p-4 text-center">
                  {recording ? (
                    <>
                      <p className="text-sm font-semibold text-[#DC2626]">
                        ● Enregistrement en cours — {Math.floor(recordSec / 60)}:
                        {String(recordSec % 60).padStart(2, "0")} / 3:00
                      </p>
                      <Button
                        type="button"
                        className="mt-3 h-12 min-w-36 border border-[#DC2626] bg-white text-[#DC2626] hover:bg-[#FEE2E2]"
                        onClick={() => void stopRecording()}
                      >
                        <Square className="mr-1.5 h-4 w-4" aria-hidden="true" />
                        Arrêter
                      </Button>
                    </>
                  ) : recordedUrl ? (
                    <>
                      <p className="text-sm font-semibold text-[#1C1917]">Message enregistré — écoutez-le :</p>
                      <audio controls preload="metadata" src={recordedUrl} className="mx-auto mt-2 h-10 w-full max-w-sm" />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 border-[#E7DFD3] text-[#DC2626] hover:bg-[#FEE2E2]"
                        onClick={() => {
                          setRecordedBlob(null);
                          setRecordedUrl(null);
                          setRecordSec(0);
                        }}
                      >
                        Réenregistrer
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-[#78716C]">3 minutes maximum. Parlez clairement, près du micro.</p>
                      <Button
                        type="button"
                        className="mt-3 h-12 min-w-36 bg-[#14532D] text-white hover:bg-[#0F3D22]"
                        onClick={() => void startRecording()}
                      >
                        <Mic className="mr-1.5 h-4 w-4" aria-hidden="true" />
                        Enregistrer
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="ann-tts">Texte à lire aux parents</Label>
                  <Textarea
                    id="ann-tts"
                    rows={4}
                    placeholder="Ex : Chers parents, la réunion de samedi est maintenue à 10 heures dans la cour."
                    value={texte}
                    onChange={(e) => setTexte(e.target.value)}
                  />
                  <p className="text-sm text-[#78716C]">
                    Le texte est lu à voix haute sur l&apos;appareil du parent (synthèse vocale) — aucun
                    enregistrement nécessaire.
                  </p>
                </div>
              )}
            </div>
          ) : null}

          <Button
            className="h-12 w-full bg-[#14532D] text-base font-semibold text-white hover:bg-[#0F3D22]"
            disabled={sending}
            onClick={() => void send()}
          >
            {sending ? <Loader2 className="mr-1.5 h-5 w-5 animate-spin" aria-hidden="true" /> : null}
            Publier l&apos;annonce
          </Button>
        </CardContent>
      </Card>

      {/* Historique des annonces */}
      <Card className="border-[#E7DFD3] shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
        <CardHeader className="pb-3">
          <CardTitle className="text-[17px] font-semibold text-[#1C1917]">
            Annonces envoyées {annonces.length > 0 ? `(${annonces.length})` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {loading ? (
            <p className="py-6 text-center text-sm text-[#78716C]">Chargement…</p>
          ) : annonces.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#78716C]">
              Aucune annonce pour le moment. Publiez la première — les parents la verront à leur connexion.
            </p>
          ) : (
            annonces.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-3 rounded-xl border border-[#E7DFD3] bg-white p-3.5">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#1C1917]">
                    {a.titre}
                    <span className="rounded-full bg-[#F5F0E8] px-2.5 py-0.5 text-xs font-semibold text-[#78716C]">
                      {a.type === "TEXTE" ? "Texte" : a.type === "IMAGE" ? "Image" : a.syntheseVocale ? "Vocale · synthèse" : "Vocale"}
                    </span>
                  </p>
                  {a.texte && a.type !== "VOCALE" ? (
                    <p className="mt-0.5 line-clamp-2 text-sm text-[#78716C]">{a.texte}</p>
                  ) : a.texte && a.syntheseVocale ? (
                    <p className="mt-0.5 line-clamp-2 text-sm text-[#78716C]">« {a.texte} »</p>
                  ) : null}
                  <p className="mt-1 text-xs text-[#78716C]">
                    {formatDateTime(a.createdAt)} · {a.createdByName}
                    {a.audioUrl && a.durationSec ? ` · ${a.durationSec} s` : ""}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 border-[#E7DFD3] text-[#DC2626] hover:bg-[#FEE2E2] hover:text-[#DC2626]"
                  onClick={() => void remove(a.id)}
                  aria-label={`Supprimer l'annonce ${a.titre}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
