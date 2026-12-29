"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  BadgeCheck,
  Loader2,
  MapPin,
  Plus,
  Store,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { cn, formatTime } from "@/lib/utils";
import { useBusinessOrg } from "../use-orgs";

type EmployeRow = {
  id: string;
  name: string;
  phone: string;
  poste: string | null;
  salaryType: string;
  salaireBase: number;
  tauxHeureSup: number;
  active: boolean;
  affectations: { uniteId: string; uniteName: string; days: string; startHour: number; endHour: number }[];
  jour: { statut: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR"; entreeAt: string | null; sortieAt: string | null; retardMinutes: number };
};

type BoutiqueRow = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  rayonM: number;
  lat: number | null;
  lng: number | null;
  horaireParJour: Record<string, { openHour: number; closeHour: number }>;
  statutJour: { statut: string; openedAt: string | null; openedByName: string | null } | null;
  employesPresents: string[];
};

type AffectationDraft = { uniteId: string; days: number[]; startHour: number; endHour: number };

const SALARY_TYPE_LABELS: Record<string, string> = {
  MENSUEL: "Mensuel",
  JOURNALIER: "Journalier",
  HORAIRE: "Horaire",
};

const DAYS: { value: number; label: string }[] = [
  { value: 1, label: "Lun" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Mer" },
  { value: 4, label: "Jeu" },
  { value: 5, label: "Ven" },
  { value: 6, label: "Sam" },
  { value: 7, label: "Dim" },
];

const STATUT_LABELS: Record<EmployeRow["jour"]["statut"], { label: string; className: string }> = {
  PRESENT: { label: "Présent", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SORTI: { label: "Sorti", className: "bg-stone-100 text-stone-700 border-stone-200" },
  ABSENT: { label: "Absent", className: "bg-red-100 text-red-800 border-red-200" },
  A_VENIR: { label: "À venir", className: "bg-amber-100 text-amber-800 border-amber-200" },
};

const SALAIRE_PLACEHOLDER: Record<string, number> = { MENSUEL: 150000, JOURNALIER: 7000, HORAIRE: 1500 };

function emptyAffectation(uniteId = ""): AffectationDraft {
  return { uniteId, days: [1, 2, 3, 4, 5, 6], startHour: 8, endHour: 18 };
}

export default function EmployesClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["PATRON", "MANAGER"]);
  const [employes, setEmployes] = useState<EmployeRow[]>([]);
  const [boutiques, setBoutiques] = useState<BoutiqueRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Formulaire employé (création ou édition)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nom, setNom] = useState("");
  const [phone, setPhone] = useState("");
  const [poste, setPoste] = useState("");
  const [salaryType, setSalaryType] = useState("MENSUEL");
  const [salaireBase, setSalaireBase] = useState("150000");
  const [tauxHeureSup, setTauxHeureSup] = useState("2000");
  const [actif, setActif] = useState(true);
  const [affectations, setAffectations] = useState<AffectationDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    credentials: { login: string; password: string };
  } | null>(null);

  // Formulaire boutique rapide
  const [boutiqueOpen, setBoutiqueOpen] = useState(false);
  const [boutiqueNom, setBoutiqueNom] = useState("");
  const [boutiqueOpenHour, setBoutiqueOpenHour] = useState("8");
  const [boutiqueCloseHour, setBoutiqueCloseHour] = useState("18");
  const [boutiqueRayon, setBoutiqueRayon] = useState("150");
  const [boutiqueLat, setBoutiqueLat] = useState("");
  const [boutiqueLng, setBoutiqueLng] = useState("");
  const [boutiqueDays, setBoutiqueDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [savingBoutique, setSavingBoutique] = useState(false);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [resE, resB] = await Promise.all([
        fetch(`/api/business/employes?orgId=${orgId}`),
        fetch(`/api/business/boutiques?orgId=${orgId}`),
      ]);
      const jsonE = (await resE.json().catch(() => null)) as { employes?: EmployeRow[] } | null;
      const jsonB = (await resB.json().catch(() => null)) as { boutiques?: BoutiqueRow[] } | null;
      if (resE.ok && jsonE?.employes) setEmployes(jsonE.employes);
      if (resB.ok && jsonB?.boutiques) setBoutiques(jsonB.boutiques);
    } catch {
      toast.error("Chargement impossible — vérifiez la connexion");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditId(null);
    setNom("");
    setPhone("");
    setPoste("");
    setSalaryType("MENSUEL");
    setSalaireBase("150000");
    setTauxHeureSup("2000");
    setActif(true);
    setAffectations(boutiques[0] ? [emptyAffectation(boutiques[0].id)] : []);
    setDialogOpen(true);
  }

  function openEdit(e: EmployeRow) {
    setEditId(e.id);
    setNom(e.name);
    setPhone(e.phone);
    setPoste(e.poste ?? "");
    setSalaryType(e.salaryType);
    setSalaireBase(String(e.salaireBase));
    setTauxHeureSup(String(e.tauxHeureSup));
    setActif(e.active);
    setAffectations(
      e.affectations.length
        ? e.affectations.map((a) => ({
            uniteId: a.uniteId,
            days: a.days.split(",").map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 7),
            startHour: a.startHour,
            endHour: a.endHour,
          }))
        : []
    );
    setDialogOpen(true);
  }

  async function saveEmploye() {
    if (!orgId) return;
    if (!nom.trim()) {
      toast.error("Le nom de l'employé est requis");
      return;
    }
    if (!editId && !phone.trim()) {
      toast.error("Le téléphone est requis (partage des identifiants par WhatsApp)");
      return;
    }
    setSaving(true);
    try {
      const body = {
        ...(editId ? { id: editId } : { name: nom.trim(), phone: phone.trim() }),
        poste: poste.trim() || null,
        salaryType,
        salaireBase: Number(salaireBase) || 0,
        tauxHeureSup: Number(tauxHeureSup) || 0,
        active: actif,
        affectations: affectations
          .filter((a) => a.uniteId && a.days.length > 0)
          .map((a) => ({ uniteId: a.uniteId, days: a.days, startHour: Number(a.startHour), endHour: Number(a.endHour) })),
      };
      const res = await fetch(`/api/business/employes?orgId=${orgId}`, {
        method: editId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        credentials?: { login: string; password: string } | null;
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(editId ? "Employé mis à jour" : "Employé créé");
      setDialogOpen(false);
      if (!editId && json?.credentials) {
        setCredentials({ name: nom.trim(), phone: phone.trim(), credentials: json.credentials });
      }
      void load();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
    }
  }

  async function saveBoutique() {
    if (!orgId) return;
    if (!boutiqueNom.trim()) {
      toast.error("Le nom de la boutique est requis");
      return;
    }
    setSavingBoutique(true);
    try {
      const horaireParJour: Record<string, { openHour: number; closeHour: number }> = {};
      for (const d of boutiqueDays) {
        horaireParJour[String(d)] = { openHour: Number(boutiqueOpenHour) || 8, closeHour: Number(boutiqueCloseHour) || 18 };
      }
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: boutiqueNom.trim(),
          lat: boutiqueLat.trim() ? Number(boutiqueLat) : undefined,
          lng: boutiqueLng.trim() ? Number(boutiqueLng) : undefined,
          rayonM: Number(boutiqueRayon) || 150,
          horaireParJour,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; boutique?: { code: string | null } } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      toast.success(`Boutique créée (QR mur : ${json?.boutique?.code ?? "?"})`);
      setBoutiqueOpen(false);
      setBoutiqueNom("");
      setBoutiqueLat("");
      setBoutiqueLng("");
      void load();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSavingBoutique(false);
    }
  }

  if (orgsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Card className="max-w-md py-6">
          <CardContent className="text-center text-sm text-muted-foreground">
            Accès réservé aux Patrons et Managers Smart Business.
          </CardContent>
        </Card>
      </div>
    );
  }

  const formatFcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

  return (
    <div className="min-h-screen bg-white pb-10">
      <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 py-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour au dashboard" className="size-9 shrink-0">
            <Link href="/business">
              <ArrowLeft className="size-5" aria-hidden="true" />
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold leading-tight">Employés</h1>
            <p className="truncate text-xs text-muted-foreground">{orgs.find((o) => o.id === orgId)?.name}</p>
          </div>
          {orgs.length > 1 ? (
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger aria-label="Changer d'organisation" className="h-9 w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button onClick={openCreate} size="sm" className="h-9 gap-1.5">
            <UserPlus className="size-4" aria-hidden="true" />
            Ajouter
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 pt-4">
        {/* Boutiques */}
        <section aria-label="Boutiques" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <Store className="size-4 text-emerald-700" aria-hidden="true" />
              Boutiques ({boutiques.length})
            </h2>
            <Button variant="outline" size="sm" onClick={() => setBoutiqueOpen(true)} className="h-8 gap-1">
              <Plus className="size-3.5" aria-hidden="true" />
              Boutique
            </Button>
          </div>
          {boutiques.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-sm text-muted-foreground">
              Aucune boutique — créez la première pour affecter vos employés.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {boutiques.map((b) => (
                <Card key={b.id} className="py-3">
                  <CardContent className="space-y-1 px-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold">{b.name}</p>
                      <Badge variant="outline" className="shrink-0 font-mono text-[11px]">
                        {b.code ?? "—"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {b.employesPresents.length > 0 ? `${b.employesPresents.length} présent(s)` : "Fermée / personne"}
                      {b.lat != null && b.lng != null ? " · GPS configuré" : " · Sans GPS"}
                      {` · rayon ${b.rayonM} m`}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Employés */}
        <section aria-label="Liste des employés" className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
            <Users className="size-4 text-emerald-700" aria-hidden="true" />
            Employés ({employes.length})
          </h2>
          {loading && employes.length === 0 ? (
            <div className="space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : employes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
              Aucun employé — cliquez sur « Ajouter » pour créer le premier profil de pointage.
            </p>
          ) : (
            <div className="space-y-2">
              {employes.map((e) => {
                const badge = STATUT_LABELS[e.jour.statut];
                return (
                  <button
                    type="button"
                    key={e.id}
                    onClick={() => openEdit(e)}
                    className="block w-full text-left"
                    aria-label={`Modifier ${e.name}`}
                  >
                    <Card className="py-3 transition-colors hover:border-emerald-300">
                      <CardContent className="space-y-1.5 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-bold text-stone-900">
                            {e.name}
                            {!e.active ? <span className="ml-1.5 font-normal text-muted-foreground">(désactivé)</span> : null}
                          </p>
                          <Badge variant="outline" className={cn("shrink-0", badge.className)}>
                            {badge.label}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {e.poste ?? "Sans poste"} · {SALARY_TYPE_LABELS[e.salaryType] ?? e.salaryType} · {formatFcfa(e.salaireBase)}
                          {e.tauxHeureSup > 0 ? ` · Sup ${formatFcfa(e.tauxHeureSup)}/h` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {e.affectations.length === 0 ? (
                            <span className="text-xs text-amber-700">Aucune affectation</span>
                          ) : (
                            e.affectations.map((a) => (
                              <span key={a.uniteId} className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-700">
                                {a.uniteName} · {a.startHour}h-{a.endHour}h · {a.days}
                              </span>
                            ))
                          )}
                        </div>
                        {e.jour.statut === "PRESENT" && e.jour.entreeAt ? (
                          <p className="text-xs text-emerald-700">
                            Entrée à {formatTime(e.jour.entreeAt)}
                            {e.jour.retardMinutes > 0 ? ` (retard ${e.jour.retardMinutes} min)` : ""}
                          </p>
                        ) : null}
                      </CardContent>
                    </Card>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Dialog employé */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editId ? "Modifier l'employé" : "Nouvel employé"}</DialogTitle>
            <DialogDescription>
              {editId
                ? "Planning et conditions réécrits à l'enregistrement."
                : "Un compte est créé avec ce numéro : le système génère ses identifiants (email + mot de passe) à transmettre par WhatsApp."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!editId ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-nom">Nom complet</Label>
                  <Input id="emp-nom" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Fatou Diop" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-phone">Téléphone (WhatsApp)</Label>
                  <Input id="emp-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="77 123 45 67" />
                </div>
              </>
            ) : (
              <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm">
                <span className="font-bold">{nom}</span> · {phone}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="emp-poste">Poste</Label>
              <Input id="emp-poste" value={poste} onChange={(e) => setPoste(e.target.value)} placeholder="Vendeur, caissière…" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Type de salaire</Label>
                <Select value={salaryType} onValueChange={setSalaryType}>
                  <SelectTrigger aria-label="Type de salaire">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(SALARY_TYPE_LABELS).map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-salaire">Salaire de base (FCFA)</Label>
                <Input
                  id="emp-salaire"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={salaireBase}
                  onChange={(e) => setSalaireBase(e.target.value)}
                  placeholder={String(SALAIRE_PLACEHOLDER[salaryType] ?? 0)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-sup">Taux heure sup (FCFA/h)</Label>
                <Input id="emp-sup" type="number" inputMode="numeric" min={0} value={tauxHeureSup} onChange={(e) => setTauxHeureSup(e.target.value)} />
              </div>
              <div className="flex items-end gap-2 pb-0.5">
                <Switch id="emp-active" checked={actif} onCheckedChange={setActif} />
                <Label htmlFor="emp-active">Profil actif</Label>
              </div>
            </div>

            {/* Affectations */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Affectations par boutique</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1"
                  disabled={boutiques.length === 0}
                  onClick={() => setAffectations((prev) => [...prev, emptyAffectation(boutiques[0]?.id ?? "")])}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Affectation
                </Button>
              </div>
              {boutiques.length === 0 ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Créez d&apos;abord une boutique pour affecter cet employé.
                </p>
              ) : affectations.length === 0 ? (
                <p className="text-xs text-muted-foreground">Aucune affectation — l&apos;employé ne pourra pas pointer.</p>
              ) : (
                <div className="space-y-3">
                  {affectations.map((aff, index) => (
                    <div key={index} className="space-y-2 rounded-lg border border-stone-200 p-3">
                      <div className="flex items-center gap-2">
                        <Select
                          value={aff.uniteId}
                          onValueChange={(v) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, uniteId: v } : a)))
                          }
                        >
                          <SelectTrigger aria-label="Boutique de l'affectation" className="h-9 flex-1">
                            <SelectValue placeholder="Boutique" />
                          </SelectTrigger>
                          <SelectContent>
                            {boutiques.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Supprimer cette affectation"
                          className="size-9 shrink-0 text-red-600"
                          onClick={() => setAffectations((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Jours travaillés">
                        {DAYS.map((d) => {
                          const active = aff.days.includes(d.value);
                          return (
                            <button
                              key={d.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setAffectations((prev) =>
                                  prev.map((a, i) =>
                                    i === index
                                      ? { ...a, days: active ? a.days.filter((x) => x !== d.value) : [...a.days, d.value].sort((x, y) => x - y) }
                                      : a
                                  )
                                )
                              }
                              className={cn(
                                "h-8 min-w-10 rounded-md border px-2 text-xs font-semibold transition-colors",
                                active ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                              )}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={0}
                          max={23}
                          aria-label="Heure de début"
                          value={aff.startHour}
                          onChange={(e) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, startHour: Number(e.target.value) } : a)))
                          }
                          className="h-9"
                        />
                        <span className="text-xs text-muted-foreground">h →</span>
                        <Input
                          type="number"
                          min={1}
                          max={24}
                          aria-label="Heure de fin"
                          value={aff.endHour}
                          onChange={(e) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, endHour: Number(e.target.value) } : a)))
                          }
                          className="h-9"
                        />
                        <span className="text-xs text-muted-foreground">h</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Annuler
            </Button>
            <Button onClick={() => void saveEmploye()} disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog boutique */}
      <Dialog open={boutiqueOpen} onOpenChange={setBoutiqueOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nouvelle boutique</DialogTitle>
            <DialogDescription>Un QR mural (BQE-XXXX) est généré : l&apos;employé le scanne depuis son téléphone pour pointer.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="bq-nom">Nom de la boutique</Label>
              <Input id="bq-nom" value={boutiqueNom} onChange={(e) => setBoutiqueNom(e.target.value)} placeholder="Supérette Almadies" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="bq-open">Ouverture (h)</Label>
                <Input id="bq-open" type="number" min={0} max={23} value={boutiqueOpenHour} onChange={(e) => setBoutiqueOpenHour(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bq-close">Fermeture (h)</Label>
                <Input id="bq-close" type="number" min={1} max={24} value={boutiqueCloseHour} onChange={(e) => setBoutiqueCloseHour(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bq-rayon">Rayon (m)</Label>
                <Input id="bq-rayon" type="number" min={20} value={boutiqueRayon} onChange={(e) => setBoutiqueRayon(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Jours d&apos;ouverture</Label>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Jours d'ouverture de la boutique">
                {DAYS.map((d) => {
                  const active = boutiqueDays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setBoutiqueDays((prev) => (active ? prev.filter((x) => x !== d.value) : [...prev, d.value].sort((x, y) => x - y)))}
                      className={cn(
                        "h-9 min-w-11 rounded-md border px-2 text-xs font-semibold transition-colors",
                        active ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                      )}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="bq-lat">Latitude (GPS)</Label>
                <Input id="bq-lat" inputMode="decimal" value={boutiqueLat} onChange={(e) => setBoutiqueLat(e.target.value)} placeholder="14.7419" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bq-lng">Longitude (GPS)</Label>
                <Input id="bq-lng" inputMode="decimal" value={boutiqueLng} onChange={(e) => setBoutiqueLng(e.target.value)} placeholder="-17.4667" />
              </div>
            </div>
            <p className="flex items-start gap-1.5 rounded-lg bg-stone-50 px-3 py-2 text-xs text-muted-foreground">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Avec un GPS configuré, le pointage est refusé hors du rayon de la boutique. Laissez vide pour une boutique sans contrôle GPS.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBoutiqueOpen(false)} disabled={savingBoutique}>
              Annuler
            </Button>
            <Button onClick={() => void saveBoutique()} disabled={savingBoutique} className="gap-1.5">
              {savingBoutique ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Store className="size-4" aria-hidden="true" />}
              Créer la boutique
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Identifiants générés pour un nouvel employé — à transmettre par WhatsApp */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
            <DialogDescription>
              Transmettez ces identifiants à l&apos;employé par WhatsApp : il se connecte sur
              smartone.qrtags.pro avec cet email et ce mot de passe pour pointer en boutique.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: "Employé",
                phone: credentials.phone,
                credentials: credentials.credentials,
              }}
              space={`Smart Business — ${orgs.find((o) => o.id === orgId)?.name ?? ""}`}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
