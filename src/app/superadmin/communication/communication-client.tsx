"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, Megaphone, Send, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

type Data = {
  comptages: { tous: number; cite: number; school: number; business: number };
  villes: string[];
  banniere: { actif: boolean; type: "INFO" | "MAINTENANCE" | "PROMO"; message: string };
  responsables: { nom: string; role: string; espace: string; phone: string }[];
};

export default function CommunicationClient() {
  const [data, setData] = useState<Data | null>(null);
  const [cible, setCible] = useState("TOUS");
  const [ville, setVille] = useState("");
  const [titre, setTitre] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [banActif, setBanActif] = useState(false);
  const [banType, setBanType] = useState<"INFO" | "MAINTENANCE" | "PROMO">("INFO");
  const [banMessage, setBanMessage] = useState("");
  const [banBusy, setBanBusy] = useState(false);
  const [waTexte, setWaTexte] = useState("Message important de SmartOne : ");

  const load = useCallback(async () => {
    const res = await fetch("/api/superadmin/communication");
    const json = await res.json().catch(() => null);
    if (res.ok && json) {
      setData(json);
      setBanActif(json.banniere.actif);
      setBanType(json.banniere.type);
      setBanMessage(json.banniere.message);
    } else toast.error(json?.error ?? "Chargement impossible");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function envoyer() {
    setBusy(true);
    try {
      const res = await fetch("/api/superadmin/communication", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cible, titre, message, ville: ville || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(`Notification envoyée à ${json.envoye} utilisateur(s)`);
        setTitre("");
        setMessage("");
      } else toast.error(json?.error ?? "Envoi impossible");
    } finally {
      setBusy(false);
    }
  }

  async function banniere() {
    setBanBusy(true);
    try {
      const res = await fetch("/api/superadmin/communication", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actif: banActif, type: banType, message: banMessage }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) toast.success(banActif ? "Bannière activée sur toutes les pages" : "Bannière désactivée");
      else toast.error(json?.error ?? "Impossible");
    } finally {
      setBanBusy(false);
    }
  }

  const destinataires = data
    ? cible === "TOUS"
      ? data.comptages.tous
      : cible === "CITE"
        ? data.comptages.cite
        : cible === "SCHOOL"
          ? data.comptages.school
          : data.comptages.business
    : 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Communication globale</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Notifications à tous les utilisateurs ou à un produit / une ville, bannière d&apos;application,
          WhatsApp en masse aux syndics, directeurs et patrons.
        </p>
      </div>

      {/* Notification diffusée */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Send className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" /> Notification à diffuser
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Cible</Label>
            <Select value={cible} onValueChange={setCible}>
              <SelectTrigger aria-label="Cible"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TOUS">Tous les utilisateurs ({data?.comptages.tous ?? 0})</SelectItem>
                <SelectItem value="CITE">Smart Cité seulement ({data?.comptages.cite ?? 0})</SelectItem>
                <SelectItem value="SCHOOL">Smart School seulement ({data?.comptages.school ?? 0})</SelectItem>
                <SelectItem value="BUSINESS">Smart Business seulement ({data?.comptages.business ?? 0})</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Ville (facultatif — filtre la cible)</Label>
            <Select value={ville} onValueChange={setVille}>
              <SelectTrigger aria-label="Ville"><SelectValue placeholder="Toutes les villes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les villes</SelectItem>
                {(data?.villes ?? []).map((v) => (
                  <SelectItem key={v} value={v}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="com-titre">Titre</Label>
            <Input id="com-titre" value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Nouvelle fonctionnalité SmartOne" />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="com-message">Message</Label>
            <Textarea id="com-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Le pointage boutique arrive pour tous les commerces…" />
          </div>
          <div className="flex items-center justify-between gap-2 md:col-span-2">
            <Badge variant="outline">{destinataires} destinataire(s) — notification in-app + push navigateur</Badge>
            <Button className="gap-2" onClick={() => void envoyer()} disabled={busy || titre.length < 3 || message.length < 3}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Megaphone className="size-4" aria-hidden="true" />}
              Envoyer maintenant
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Bannière application */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="text-base">Bannière dans l&apos;application (toutes les pages)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select value={banType} onValueChange={(v) => setBanType(v as typeof banType)}>
              <SelectTrigger aria-label="Type de bannière"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="INFO">Information</SelectItem>
                <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                <SelectItem value="PROMO">Promo / nouveauté</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="ban-message">Message de bannière</Label>
            <Input id="ban-message" value={banMessage} onChange={(e) => setBanMessage(e.target.value)} placeholder="Maintenance prévue dimanche 2h–4h" />
          </div>
          <div className="flex items-center gap-3 md:col-span-3">
            <Switch checked={banActif} onCheckedChange={setBanActif} aria-label="Bannière active" />
            <span className="text-sm font-medium">{banActif ? "Bannière visible par tous" : "Bannière masquée"}</span>
            <Button variant="outline" className="ml-auto gap-2" onClick={() => void banniere()} disabled={banBusy}>
              {banBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Enregistrer
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* WhatsApp en masse */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Smartphone className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" /> WhatsApp en masse — syndics, directeurs, patrons
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4">
          <div className="space-y-1.5">
            <Label htmlFor="wa-texte">Texte commun (pré-rempli dans chaque WhatsApp)</Label>
            <Input id="wa-texte" value={waTexte} onChange={(e) => setWaTexte(e.target.value)} />
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {(data?.responsables ?? []).map((r) => (
              <div key={`${r.nom}-${r.phone}`} className="flex items-center gap-2 rounded-xl border bg-white p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{r.nom} <Badge variant="secondary" className="text-[10px]">{r.role}</Badge></p>
                  <p className="truncate text-xs text-muted-foreground">{r.espace} · {r.phone}</p>
                </div>
                <Button
                  size="icon"
                  variant="outline"
                  className="size-8 shrink-0"
                  aria-label={`WhatsApp à ${r.nom}`}
                  onClick={() => window.open(`https://wa.me/${r.phone.replace(/\D/g, "")}?text=${encodeURIComponent(waTexte)}`, "_blank")}
                >
                  <Smartphone className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 shrink-0"
                  aria-label={`Copier le numéro de ${r.nom}`}
                  onClick={() => {
                    void navigator.clipboard.writeText(r.phone);
                    toast.success("Numéro copié");
                  }}
                >
                  <Copy className="size-4" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          {(data?.responsables.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun responsable actif pour le moment.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
