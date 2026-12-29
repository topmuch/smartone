"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { Camera, Loader2, Lock, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SEJOUR_STATUT_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

type EtatLieuxDto = { id: string; type: string; photos: string[]; note: string | null; createdAt: string };
type SejourDto = {
  id: string;
  logementName: string;
  locataireName: string;
  locatairePhone: string | null;
  startDate: string;
  endDate: string;
  persons: number;
  wifiCode: string | null;
  caution: number;
  cautionStatut: string | null;
  statut: string;
  qrUrl: string | null;
  etatsDesLieux: EtatLieuxDto[];
  createdAt: string;
};

const STATUT_BADGES: Record<string, string> = {
  A_VENIR: "bg-sky-100 text-sky-800",
  EN_COURS: "bg-emerald-100 text-emerald-800",
  TERMINE: "bg-stone-100 text-stone-600",
  ANNULE: "bg-red-100 text-red-700",
};

export function RentalsClient() {
  const [data, setData] = useState<{ sejours: SejourDto[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState<SejourDto | null>(null);
  const [etatOpen, setEtatOpen] = useState<SejourDto | null>(null);
  const [etatType, setEtatType] = useState<"ENTREE" | "SORTIE">("ENTREE");
  const [etatNote, setEtatNote] = useState("");
  const [etatPhotos, setEtatPhotos] = useState<string[]>([]);

  // Form séjour
  const [locataireName, setLocataireName] = useState("");
  const [locatairePhone, setLocatairePhone] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [persons, setPersons] = useState("2");
  const [wifiCode, setWifiCode] = useState("");
  const [caution, setCaution] = useState("0");

  const load = useCallback(async () => {
    const res = await fetch("/api/app/rentals", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function compressPhoto(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, 800 / Math.max(img.width, img.height));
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

  async function onPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    for (const file of files) {
      try {
        const dataUrl = await compressPhoto(file);
        setEtatPhotos((prev) => [...prev, dataUrl].slice(0, 6));
      } catch {
        toast.error("Impossible de lire la photo");
      }
    }
  }

  async function createSejour() {
    setBusy("create");
    try {
      const res = await fetch("/api/app/rentals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locataireName,
          locatairePhone,
          startDate,
          endDate,
          persons: Number(persons),
          wifiCode,
          caution: Number(caution),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(`Séjour créé — ${locataireName} recevra un QR d'accès temporaire qui expire automatiquement le ${endDate}`);
      setCreateOpen(false);
      setLocataireName("");
      setLocatairePhone("");
      setStartDate("");
      setEndDate("");
      setWifiCode("");
      setCaution("0");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function submitEtatLieux() {
    if (!etatOpen) return;
    setBusy("etat");
    try {
      const res = await fetch("/api/app/rentals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: etatOpen.id, action: "etat-lieux", type: etatType, photos: etatPhotos, note: etatNote }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success("État des lieux enregistré");
      setEtatOpen(null);
      setEtatPhotos([]);
      setEtatNote("");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function setCautionStatut(sejour: SejourDto, statut: "RESTITUEE" | "DETTENUE") {
    setBusy(sejour.id);
    try {
      const res = await fetch("/api/app/rentals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sejour.id, action: "caution", statut }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(statut === "RESTITUEE" ? "Caution restituée" : "Caution retenue");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function reserveMenage(sejour: SejourDto) {
    setBusy(sejour.id);
    try {
      const res = await fetch("/api/app/rentals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sejour.id, action: "menage" }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(json.message ?? "Ménage demandé");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function cancelSejour(sejour: SejourDto) {
    setBusy(sejour.id);
    try {
      const res = await fetch("/api/app/rentals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sejour.id, action: "cancel" }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success("Séjour annulé — accès révoqués");
      await load();
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-stone-900">Locations & long séjours</h1>
          <p className="text-sm text-stone-500">Airbnb / meublé : accès temporaires qui expirent automatiquement</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)} className="bg-emerald-800 hover:bg-emerald-900">
          <Plus className="h-4 w-4" /> Nouveau séjour
        </Button>
      </div>

      {data.sejours.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-stone-500">
            Aucun séjour créé. Créez-en un pour donner à votre locataire un accès temporaire complet (QR entrée, piscine, wifi).
          </CardContent>
        </Card>
      )}

      {data.sejours.map((s) => (
        <Card key={s.id}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">
                {s.locataireName} — {s.logementName}
              </CardTitle>
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUT_BADGES[s.statut] ?? "bg-stone-100")}>
                {SEJOUR_STATUT_LABELS[s.statut] ?? s.statut}
              </span>
            </div>
            <CardDescription>
              Du {s.startDate} au {s.endDate} · {s.persons} personne(s)
              {s.caution > 0 ? ` · caution ${s.caution.toLocaleString("fr-FR")} FCFA${s.cautionStatut ? ` (${s.cautionStatut === "RESTITUEE" ? "restituée" : "retenue"})` : ""}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {s.wifiCode && (
              <p className="text-sm text-stone-600">
                <span className="font-medium">Wifi :</span> {s.wifiCode}
              </p>
            )}
            {["A_VENIR", "EN_COURS"].includes(s.statut) && s.qrUrl && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setQrOpen(s)}>
                  QR d'accès du locataire
                </Button>
                {s.locatairePhone && (
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={`https://wa.me/${s.locatairePhone.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
                        `Bonjour ${s.locataireName}, voici votre accès SmartOne pour ${s.logementName} du ${s.startDate} au ${s.endDate}. QR d'entrée à présenter à la guérite. Wifi : ${s.wifiCode ?? "(voir sur place)"}. Bon séjour !`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Envoyer au locataire (WhatsApp)
                    </a>
                  </Button>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setEtatOpen(s)}>
                <Camera className="h-3 w-3" /> État des lieux
              </Button>
              {s.statut === "TERMINE" && s.caution > 0 && !s.cautionStatut && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setCautionStatut(s, "RESTITUEE")} disabled={busy === s.id}>
                    Caution restituée
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setCautionStatut(s, "DETTENUE")} disabled={busy === s.id}>
                    Caution retenue
                  </Button>
                </>
              )}
              {s.statut === "TERMINE" && (
                <Button size="sm" onClick={() => reserveMenage(s)} disabled={busy === s.id} className="bg-emerald-800 hover:bg-emerald-900">
                  <Sparkles className="h-3 w-3" /> Réserver le ménage de sortie
                </Button>
              )}
              {["A_VENIR", "EN_COURS"].includes(s.statut) && (
                <Button size="sm" variant="ghost" onClick={() => cancelSejour(s)} disabled={busy === s.id} className="text-red-600">
                  <Lock className="h-3 w-3" /> Annuler & révoquer
                </Button>
              )}
            </div>
            {s.etatsDesLieux.length > 0 && (
              <div className="mt-1 flex flex-col gap-1.5">
                {s.etatsDesLieux.map((e) => (
                  <div key={e.id} className="rounded-lg border border-stone-100 bg-stone-50/60 p-2">
                    <p className="text-xs font-medium text-stone-700">
                      État des lieux {e.type === "ENTREE" ? "d'entrée" : "de sortie"} · {formatDateTime(e.createdAt)} · {e.photos.length} photo(s)
                    </p>
                    {e.note && <p className="text-xs text-stone-500">{e.note}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      {/* Création séjour */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nouveau séjour locataire</DialogTitle>
            <DialogDescription>
              Le locataire reçoit un QR d'accès complet (entrée, villa, piscine) qui expire automatiquement à la fin du séjour.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input value={locataireName} onChange={(e) => setLocataireName(e.target.value)} placeholder="Nom du locataire" />
            <Input value={locatairePhone} onChange={(e) => setLocatairePhone(e.target.value)} placeholder="Téléphone (WhatsApp), ex : +221770123456" />
            <div className="flex gap-2">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="flex-1" />
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="flex-1" />
            </div>
            <div className="flex gap-2">
              <Select value={persons} onValueChange={setPersons}>
                <SelectTrigger className="w-[110px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} pers.
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input value={caution} onChange={(e) => setCaution(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Caution FCFA (0 = aucune)" className="flex-1" />
            </div>
            <Input value={wifiCode} onChange={(e) => setWifiCode(e.target.value)} placeholder="Code wifi à partager (optionnel)" />
            <Button
              onClick={createSejour}
              disabled={busy === "create" || !locataireName.trim() || !startDate || !endDate || endDate <= startDate}
              className="bg-emerald-800 hover:bg-emerald-900"
            >
              {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer le séjour"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* QR séjour */}
      <Dialog open={Boolean(qrOpen)} onOpenChange={(open) => !open && setQrOpen(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>QR du locataire — {qrOpen?.locataireName}</DialogTitle>
            <DialogDescription>
              Valide du {qrOpen?.startDate} au {qrOpen?.endDate} uniquement. Les autres jours, la guérite refuse automatiquement l'accès.
            </DialogDescription>
          </DialogHeader>
          {qrOpen?.qrUrl && (
            <div className="flex justify-center">
              <Image src={qrOpen.qrUrl} alt="QR séjour" width={260} height={260} unoptimized className="rounded-xl border" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* État des lieux */}
      <Dialog open={Boolean(etatOpen)} onOpenChange={(open) => !open && setEtatOpen(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>État des lieux — {etatOpen?.locataireName}</DialogTitle>
            <DialogDescription>Photos datées de l'état de la villa, pour sécuriser la caution.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Select value={etatType} onValueChange={(v) => setEtatType(v as typeof etatType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ENTREE">État des lieux d'entrée</SelectItem>
                <SelectItem value="SORTIE">État des lieux de sortie</SelectItem>
              </SelectContent>
            </Select>
            <input type="file" accept="image/*" multiple onChange={onPhotoPick} className="text-sm" />
            {etatPhotos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {etatPhotos.map((p, i) => (
                  <Image key={i} src={p} alt={`Photo ${i + 1}`} width={64} height={64} unoptimized className="h-16 w-16 rounded-lg border object-cover" />
                ))}
              </div>
            )}
            <Textarea value={etatNote} onChange={(e) => setEtatNote(e.target.value)} placeholder="Note (ex : petit accroc canapé salon)" rows={2} />
            <Button onClick={submitEtatLieux} disabled={busy === "etat" || etatPhotos.length === 0} className="bg-emerald-800 hover:bg-emerald-900">
              {busy === "etat" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Enregistrer l'état des lieux"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
