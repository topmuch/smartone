"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CameraIcon, ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { timeAgo } from "@/lib/utils";

export type ReportRow = {
  id: string;
  description: string;
  location: string;
  photo: string | null;
  status: string;
  logementName: string | null;
  createdAt: string;
};

const MAX_PHOTO_WIDTH = 480;
const JPEG_QUALITY = 0.7;

/** Compresse une photo via canvas : largeur max 480 px, JPEG qualité 0.7, retourne une data URL. */
async function compressPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Lecture de la photo impossible."));
    reader.readAsDataURL(file);
  });

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Photo illisible."));
    image.src = dataUrl;
  });

  const scale = Math.min(1, MAX_PHOTO_WIDTH / Math.max(image.width, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Traitement de la photo impossible sur cet appareil.");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

export default function ReportsClient({ reports }: { reports: ReportRow[] }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Camera className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Mes signalements
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Suivi de vos demandes auprès du syndic</p>
        </div>
        <NewReportDialog />
      </div>

      {reports.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <Camera className="h-8 w-8 text-stone-400" aria-hidden="true" />
          <p className="text-sm font-semibold">Aucun signalement pour le moment</p>
          <p className="text-xs text-muted-foreground">
            Un problème dans la résidence ? Prenez une photo et signalez-le : le syndic est notifié immédiatement.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {reports.map((r) => (
            <Card key={r.id}>
              <CardContent className="flex gap-3 p-4">
                {r.photo && (
                  <img
                    src={r.photo}
                    alt={`Photo du signalement : ${r.location}`}
                    className="h-20 w-20 shrink-0 rounded-xl border border-border object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold leading-snug">{r.location}</p>
                    <StatusBadge status={r.status} className="shrink-0" />
                  </div>
                  <p className="mt-1 text-sm text-foreground/90">{r.description}</p>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    {r.logementName ? `${r.logementName} · ` : ""}
                    {timeAgo(r.createdAt)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function NewReportDialog() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    setProcessing(true);
    try {
      const compressed = await compressPhoto(file);
      setPhoto(compressed);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Photo impossible à charger.");
    } finally {
      setProcessing(false);
    }
  }

  async function submit() {
    if (location.trim().length < 2) {
      toast.error("Indiquez le lieu du problème.");
      return;
    }
    if (description.trim().length < 5) {
      toast.error("Décrivez le problème en quelques mots.");
      return;
    }
    setLoading(true);
    try {
      await callApi("/api/app/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photo: photo ?? undefined, location: location.trim(), description: description.trim() }),
      });
      toast.success("Signalement envoyé : le syndic vient d'être notifié.");
      setOpen(false);
      setPhoto(null);
      setLocation("");
      setDescription("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Envoi impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="gap-1.5">
          <CameraIcon className="h-4 w-4" aria-hidden="true" /> Signaler
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Signaler un problème</DialogTitle>
          <DialogDescription>
            Photo, lieu et description : le syndic de votre résidence est notifié en temps réel.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label>Photo (optionnelle)</Label>
            <div className="flex items-center gap-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={processing}
                className="gap-1.5"
              >
                {processing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                )}
                {photo ? "Changer la photo" : "Prendre / choisir une photo"}
              </Button>
              {photo && (
                <div className="relative">
                  <img
                    src={photo}
                    alt="Aperçu du signalement"
                    className="h-20 w-20 rounded-xl border border-border object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhoto(null)}
                    className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow"
                    aria-label="Retirer la photo"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-location">Lieu du problème</Label>
            <Input
              id="report-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Ex. Villa 12 — devant le garage"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-description">Description</Label>
            <Textarea
              id="report-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex. Fuite d'eau au niveau du compteur, l'eau s'écoule en continu depuis ce matin."
              rows={4}
            />
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={loading}>
              Annuler
            </Button>
          </DialogClose>
          <Button onClick={submit} disabled={loading} className="gap-1.5">
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Envoyer le signalement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
