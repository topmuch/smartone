"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BadgeCheck,
  BellRing,
  Loader2,
  RefreshCw,
  Smartphone,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type Facture = {
  id: string;
  organisationId: string;
  mois: string;
  montant: number;
  uniteCount: number;
  remise: number;
  status: string;
  enRetard: boolean;
  suspendu: boolean;
  dueAt: string;
  payeAt: string | null;
  moyen: string | null;
  reference: string | null;
};

type OrgRow = {
  id: string;
  name: string;
  type: string;
  status: string;
  uniteLabel: string;
  uniteCount: number;
  abonnement: { id: string; plan: string; uniteLabel: string; prixUnitaire: number; status: string; startsAt: string; endsAt: string | null } | null;
  factures: Facture[];
  impayes: number;
};

const fmtF = (n: number) => `${n.toLocaleString("fr-FR")} F`;

export default function FacturationClient() {
  const [orgs, setOrgs] = useState<OrgRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [formuleFor, setFormuleFor] = useState<OrgRow | null>(null);
  const [plan, setPlan] = useState("STANDARD");
  const [prix, setPrix] = useState("3000");
  const [remise, setRemise] = useState("0");
  const [moyenFor, setMoyenFor] = useState<Facture | null>(null);
  const [moyen, setMoyen] = useState("WAVE");
  const [reference, setReference] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/superadmin/facturation");
    const json = await res.json().catch(() => null);
    if (res.ok && json) setOrgs(json.orgs);
    else toast.error(json?.error ?? "Chargement impossible");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function call(patch: Record<string, unknown>, okMsg: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/superadmin/facturation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(okMsg);
        return json;
      }
      toast.error(json?.error ?? "Action impossible");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function assignerFormule(org: OrgRow) {
    setBusy(true);
    try {
      const res = await fetch("/api/superadmin/facturation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organisationId: org.id, plan, prixUnitaire: Number(prix) || 0, remise: Number(remise) || 0 }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(`Formule ${plan} assignée à ${org.name} — facture du mois générée (${fmtF(json.facture?.montant ?? 0)})`);
        setFormuleFor(null);
        void load();
      } else toast.error(json?.error ?? "Assignation impossible");
    } finally {
      setBusy(false);
    }
  }

  async function relance(f: Facture) {
    const json = await call({ action: "relance", factureId: f.id }, "Relance envoyée (notification + push)");
    if (json?.phones?.length) {
      toast.info(
        `${json.phones.length} contact(s) — ouvrez WhatsApp depuis la liste des responsables ou copiez le message.`,
        { duration: 6000 }
      );
      void navigator.clipboard.writeText(json.waMessage ?? "");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Facturation des organisations</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Formules par client (Smart School 1 500 F/élève, Smart Business 3 000 F/employé…), facturation
            mensuelle, relances J+3 / J+7 et suspension automatique à J+15.
          </p>
        </div>
        <Button variant="outline" className="gap-2" onClick={() => void load()}>
          <RefreshCw className={cn("size-4", busy && "animate-spin")} aria-hidden="true" /> Rafraîchir
        </Button>
      </div>

      {!orgs ? (
        <Card className="py-6"><CardContent className="text-center text-sm text-muted-foreground">Chargement…</CardContent></Card>
      ) : orgs.length === 0 ? (
        <Card className="py-6"><CardContent className="text-center text-sm text-muted-foreground">Aucune organisation School/Business.</CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {orgs.map((o) => {
            const impayesRetard = o.factures.filter((f) => f.enRetard);
            return (
              <Card key={o.id} className={cn("py-4", o.abonnement?.status === "SUSPENDED" && "border-amber-300")}>
                <CardHeader className="px-4 pb-1">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {o.name}
                    <Badge variant="outline" className="text-[10px]">{o.type === "SCHOOL" ? "école" : "boutique"}</Badge>
                    {o.abonnement ? (
                      <Badge className="bg-emerald-600 text-[10px]">
                        {o.abonnement.plan} · {fmtF(o.abonnement.prixUnitaire)}/{o.abonnement.uniteLabel}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">Sans formule</Badge>
                    )}
                    {impayesRetard.length > 0 ? (
                      <Badge variant="destructive" className="text-[10px]">
                        <AlertTriangle className="mr-1 size-3" aria-hidden="true" />
                        {impayesRetard.length} en retard
                      </Badge>
                    ) : null}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 px-4">
                  <p className="text-xs text-muted-foreground">
                    Base : {o.uniteCount} {o.uniteLabel}(s) — si la formule est vide, le prix par défaut est
                    définissable dans Paramètres.
                  </p>

                  {/* Factures */}
                  {o.factures.length > 0 ? (
                    <div className="space-y-1.5">
                      {o.factures.map((f) => (
                        <div
                          key={f.id}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-sm",
                            f.status === "PAYE" ? "border-emerald-200 bg-emerald-50/60" : f.enRetard ? "border-red-200 bg-red-50/60" : "border-stone-200 bg-white"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold">{f.mois} — {fmtF(f.montant)}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {o.uniteCount} × formule{f.remise ? ` · remise ${f.remise}%` : ""} · échéance{" "}
                              {new Date(f.dueAt).toLocaleDateString("fr-FR")}
                              {f.status === "PAYE" && f.moyen ? ` · payée ${f.moyen} (${f.reference})` : ""}
                              {f.suspendu ? " · ACCÈS SUSPENDU (J+15)" : ""}
                            </p>
                          </div>
                          {f.status === "PAYE" ? (
                            <BadgeCheck className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <div className="flex shrink-0 gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 text-xs"
                                disabled={busy}
                                onClick={() => void relance(f)}
                                title="Relancer (notification + message WhatsApp)"
                              >
                                <BellRing className="size-3" aria-hidden="true" /> Relancer
                              </Button>
                              <Button
                                size="sm"
                                className="h-7 gap-1 text-xs"
                                disabled={busy}
                                onClick={() => {
                                  setMoyenFor(f);
                                  setReference("");
                                }}
                              >
                                <Wallet className="size-3" aria-hidden="true" /> Payée
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">Aucune facture pour le moment.</p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={() => {
                        setFormuleFor(o);
                        setPrix(o.abonnement?.prixUnitaire ? String(o.abonnement.prixUnitaire) : "3000");
                        setPlan(o.abonnement?.plan ?? "STANDARD");
                      }}
                    >
                      {o.abonnement ? "Modifier la formule" : "Assigner une formule"}
                    </Button>
                    {o.abonnement ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 text-xs"
                          disabled={busy}
                          onClick={() => void call({ action: "factureMois", organisationId: o.id, mois: new Date().toISOString().slice(0, 7) }, "Facture du mois vérifiée / générée")}
                        >
                          Facturer ce mois
                        </Button>
                        {o.abonnement.status === "ACTIVE" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 text-xs text-red-700"
                            disabled={busy}
                            onClick={() => void call({ action: "suspend", organisationId: o.id }, "Abonnement suspendu")}
                          >
                            Suspendre l&apos;abonnement
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 text-xs text-emerald-700"
                            disabled={busy}
                            onClick={() => void call({ action: "reactivate", organisationId: o.id }, "Abonnement réactivé")}
                          >
                            Réactiver
                          </Button>
                        )}
                      </>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Dialog formule */}
      <Card className="hidden" />
      {formuleFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-md py-4">
            <CardHeader className="px-4 pb-1">
              <CardTitle className="text-base">Formule — {formuleFor.name}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label>Plan</Label>
                  <Select value={plan} onValueChange={setPlan}>
                    <SelectTrigger aria-label="Plan"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TRIAL">TRIAL (essai gratuit)</SelectItem>
                      <SelectItem value="STANDARD">STANDARD</SelectItem>
                      <SelectItem value="PREMIUM">PREMIUM</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fx-prix">Prix unitaire (F/mois)</Label>
                  <Input id="fx-prix" type="number" min={0} value={prix} onChange={(e) => setPrix(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fx-remise">Remise (%)</Label>
                  <Input id="fx-remise" type="number" min={0} max={100} value={remise} onChange={(e) => setRemise(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Base</Label>
                  <p className="rounded-lg border bg-stone-50 px-3 py-2 text-sm font-semibold">
                    {formuleFor.uniteCount} {formuleFor.uniteLabel}(s)
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Montant du mois : {fmtF(Math.round((Number(prix) || 0) * formuleFor.uniteCount * (1 - (Number(remise) || 0) / 100)))}
                {Number(remise) === 100 ? " — 1er mois gratuit (école pilote)" : ""}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setFormuleFor(null)}>Annuler</Button>
                <Button className="gap-2" disabled={busy} onClick={() => void assignerFormule(formuleFor)}>
                  {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Enregistrer
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Dialog paiement */}
      {moyenFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-md py-4">
            <CardHeader className="px-4 pb-1">
              <CardTitle className="text-base">Paiement facture {moyenFor.mois}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label>Moyen</Label>
                  <Select value={moyen} onValueChange={setMoyen}>
                    <SelectTrigger aria-label="Moyen de paiement"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="WAVE">Wave</SelectItem>
                      <SelectItem value="OM">Orange Money</SelectItem>
                      <SelectItem value="VIREMENT">Virement bancaire</SelectItem>
                      <SelectItem value="CASH">Espèces</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-ref">Référence</Label>
                  <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="TR-123456" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setMoyenFor(null)}>Annuler</Button>
                <Button
                  className="gap-2"
                  disabled={busy}
                  onClick={async () => {
                    const json = await call({ action: "markPaid", factureId: moyenFor.id, moyen, reference }, "Paiement enregistré — historique mis à jour");
                    if (json) setMoyenFor(null);
                  }}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Confirmer le paiement
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
