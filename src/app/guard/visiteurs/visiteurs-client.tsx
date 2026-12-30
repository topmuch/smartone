"use client";

// ─────────────────────────────────────────────────────────────
// REGISTRE DES VISITEURS SANS SMARTPHONE (Smart Cité).
//  1. Le visiteur n'a pas de QR → le gardien enregistre son passage ici
//     (identité, logement hôte, type, motif).
//  2. Le propriétaire reçoit une notification de validation INSTANTANÉE
//     (push) et tranche depuis sa PWA : Autoriser / Refuser.
//  3. La décision s'affiche ici en temps réel — « Enregistrer l'entrée »
//     ne devient actif qu'après l'autorisation. Chaque entrée réelle est
//     écrite dans la main courante (heure, visiteur, logement, gardien).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BookUser,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Package,
  RefreshCw,
  Wrench,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatTime, timeAgo } from "@/lib/utils";

type DemandeDto = {
  id: string;
  logementId: string;
  logementName: string;
  name: string;
  phone: string | null;
  type: string;
  motif: string | null;
  status: string; // PENDING | APPROVED | REFUSED | ENTERED
  guardName: string | null;
  validatedByName: string | null;
  validatedAt: string | null;
  enteredAt: string | null;
  createdAt: string;
};

type LogementOption = { id: string; name: string };

const TYPE_LABELS: Record<string, string> = { GUEST: "Visiteur", DELIVERY: "Livreur", ARTISAN: "Artisan" };

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "En attente du propriétaire", cls: "bg-amber-100 text-amber-900 ring-amber-300" },
  APPROVED: { label: "Autorisé — à enregistrer", cls: "bg-emerald-100 text-emerald-800 ring-emerald-300" },
  REFUSED: { label: "Refusé par le propriétaire", cls: "bg-red-100 text-red-800 ring-red-300" },
  ENTERED: { label: "Entrée enregistrée", cls: "bg-emerald-600 text-white ring-emerald-600" },
};

function TypeIcon({ type }: { type: string }) {
  if (type === "DELIVERY") return <Package className="size-4" aria-hidden="true" />;
  if (type === "ARTISAN") return <Wrench className="size-4" aria-hidden="true" />;
  return <BookUser className="size-4" aria-hidden="true" />;
}

export default function VisiteursClient({ logements }: { logements: LogementOption[] }) {
  const [demandes, setDemandes] = useState<DemandeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Formulaire d'enregistrement d'un visiteur sans QR.
  const [logementId, setLogementId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState("GUEST");
  const [motif, setMotif] = useState("");

  const unmountedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/guard/visiteurs", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { demandes?: DemandeDto[] } | null;
      if (res.ok && data?.demandes && !unmountedRef.current) setDemandes(data.demandes);
    } catch {
      // Silencieux : le prochain cycle rafraîchira la liste.
    } finally {
      if (!unmountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    void refresh();
    // Statut du propriétaire en temps réel : rafraîchissement 5 s.
    const t = window.setInterval(() => void refresh(), 5000);
    return () => {
      unmountedRef.current = true;
      window.clearInterval(t);
    };
  }, [refresh]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!logementId) {
      toast.error("Choisissez le logement hôte du visiteur.");
      return;
    }
    if (name.trim().length < 2) {
      toast.error("Indiquez l'identité du visiteur.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/guard/visiteurs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logementId, name: name.trim(), phone: phone.trim(), type, motif: motif.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(data?.error ?? "Enregistrement impossible.");
        return;
      }
      toast.success("Visiteur enregistré — le propriétaire est alerté instantanément.");
      setName("");
      setPhone("");
      setMotif("");
      setType("GUEST");
      void refresh();
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion puis réessayez.");
    } finally {
      setSaving(false);
    }
  }

  async function enregistrerEntree(d: DemandeDto) {
    setBusyId(d.id);
    try {
      const res = await fetch(`/api/guard/visiteurs/${d.id}/entrer`, { method: "POST" });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(data?.error ?? "Enregistrement de l'entrée impossible.");
        return;
      }
      toast.success(`${d.name} — entrée enregistrée dans la main courante.`);
      void refresh();
    } catch {
      toast.error("Erreur réseau — réessayez.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-stone-900">Visiteurs sans smartphone</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Pas de QR ? Enregistrez le passage ici : le propriétaire valide instantanément depuis sa PWA.
        </p>
      </div>

      {/* Enregistrement d'un visiteur sans QR */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-logement">Logement hôte</Label>
              <Select value={logementId} onValueChange={setLogementId}>
                <SelectTrigger id="v-logement" className="w-full">
                  <SelectValue placeholder="Choisir le logement visité" />
                </SelectTrigger>
                <SelectContent>
                  {logements.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="v-name">Identité du visiteur</Label>
                <Input
                  id="v-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. Moussa Fall"
                  autoCapitalize="words"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="v-phone">Téléphone (facultatif)</Label>
                <Input
                  id="v-phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="77 123 45 67"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-type">Qui se présente ?</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id="v-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GUEST">Visiteur</SelectItem>
                  <SelectItem value="DELIVERY">Livreur</SelectItem>
                  <SelectItem value="ARTISAN">Artisan</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v-motif">Motif de la visite (facultatif)</Label>
              <Textarea
                id="v-motif"
                value={motif}
                onChange={(e) => setMotif(e.target.value)}
                placeholder="Ex. Livraison de colis, réparation climatisation…"
                rows={2}
              />
            </div>
            <Button type="submit" disabled={saving || logements.length === 0} className="h-12 text-base font-bold">
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ClipboardCheck className="size-4" aria-hidden="true" />
              )}
              Enregistrer et alerter le propriétaire
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Notification instantanée au propriétaire (in-app + push). Son autorisation apparaît ici en direct.
            </p>
          </form>
        </CardContent>
      </Card>

      {/* Demandes récentes + décisions du propriétaire en temps réel */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-stone-900">Demandes enregistrées</h2>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => void refresh()}
              aria-label="Rafraîchir la liste des demandes"
              className="size-9"
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
            </Button>
          </div>
          {loading && demandes.length === 0 ? (
            <div className="mt-1 space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-stone-100" />
              ))}
            </div>
          ) : demandes.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-stone-200 p-4 text-center text-sm text-muted-foreground">
              Aucun visiteur sans QR enregistré pour le moment.
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-stone-100">
              {demandes.map((d) => {
                const meta = STATUS_META[d.status] ?? { label: d.status, cls: "bg-stone-100 text-stone-700 ring-stone-200" };
                return (
                  <li key={d.id} className="flex flex-col gap-2 py-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full",
                          d.status === "REFUSED" ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700"
                        )}
                        aria-hidden="true"
                      >
                        <TypeIcon type={d.type} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-stone-900">{d.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {TYPE_LABELS[d.type] ?? d.type} · {d.logementName}
                          {d.phone ? ` · ${d.phone}` : ""} · {timeAgo(d.createdAt)}
                        </p>
                        {d.motif ? <p className="mt-0.5 truncate text-xs italic text-stone-500">« {d.motif} »</p> : null}
                        {d.validatedByName ? (
                          <p className="mt-0.5 text-xs text-stone-600">
                            Décision : {d.validatedByName}
                            {d.validatedAt ? ` · ${formatTime(d.validatedAt)}` : ""}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1",
                          meta.cls
                        )}
                      >
                        {meta.label}
                      </span>
                    </div>
                    {d.status === "APPROVED" ? (
                      <Button
                        type="button"
                        onClick={() => void enregistrerEntree(d)}
                        disabled={busyId === d.id}
                        className="h-11 w-full text-sm font-bold"
                      >
                        {busyId === d.id ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                        )}
                        Le propriétaire a autorisé — enregistrer l&apos;entrée
                      </Button>
                    ) : null}
                    {d.status === "REFUSED" ? (
                      <p className="flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                        <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                        Entrée refusée par le propriétaire — ne pas laisser passer.
                      </p>
                    ) : null}
                    {d.status === "ENTERED" && d.enteredAt ? (
                      <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                        Entrée enregistrée à {formatTime(d.enteredAt)} — visible dans la main courante.
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
