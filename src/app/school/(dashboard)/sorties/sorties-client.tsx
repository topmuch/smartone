"use client";

// ─────────────────────────────────────────────────────────────
// Onglet « Sorties scolaires ».
// ENSEIGNANT : ne voit que SES classes — crée la sortie (élèves
// participants, lieu, date, heures, son numéro modifiable), confirme
// départ et retour, prolonge de 30 minutes, annule avant le départ.
// DIRECTEUR : voit toutes les sorties de l'école, peut annuler ou
// terminer — il ne crée pas.
// Pendant une sortie (départ confirmé), la fiche QR publique des
// participants bascule : enseignant en contact principal, parents
// notifiés au départ, à chaque prolongation et au retour.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bus,
  CheckCheck,
  ChevronDown,
  Clock,
  Hourglass,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { fetchSchoolOrgs, loadStoredOrgId, storeOrgId, type SchoolOrg } from "../../school-client";

type MaClasse = { id: string; name: string; eleves: { id: string; prenom: string; nom: string }[] };
type Sortie = {
  id: string;
  lieu: string;
  date: string;
  classeNom: string;
  enseignantNom: string;
  enseignantPhone: string;
  enseignantWhatsapp: string;
  depart: string;
  retourPrevu: string;
  retourEffectif: string;
  prolongationMin: number;
  statut: string;
  statutEffectif: string;
  departReel: string | null;
  retourReel: string | null;
  participants: { id: string; prenom: string; nom: string; classe: string }[];
};
type SortiesData = {
  role: "ENSEIGNANT" | "DIRECTEUR";
  enseignant: { nom: string; phone: string };
  mesClasses: MaClasse[];
  sorties: Sortie[];
};

const STATUT_BADGE: Record<string, { label: string; className: string }> = {
  A_VENIR: { label: "À venir", className: "bg-stone-100 text-stone-700" },
  A_CONFIRMER: { label: "Départ à confirmer", className: "bg-amber-100 text-amber-800" },
  EN_COURS: { label: "En cours", className: "bg-emerald-100 text-emerald-800" },
  TERMINEE: { label: "Terminée", className: "bg-stone-100 text-stone-700" },
  TERMINEE_SANS_RETOUR: { label: "Terminée — retour non confirmé", className: "bg-stone-100 text-stone-700" },
  ANNULEE: { label: "Annulée", className: "bg-red-100 text-red-700" },
  PASSEE: { label: "Non partie", className: "bg-stone-100 text-stone-700" },
};

function dateFr(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 2027, (m ?? 1) - 1, d ?? 1).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}
function heureFr(iso: string | null): string {
  if (!iso) return "—";
  // Heure de Dakar (UTC+0) — l'horaire de l'école, jamais celui du navigateur.
  return new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit" });
}

export function SortiesClient() {
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [data, setData] = useState<SortiesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  // Formulaire « Nouvelle sortie »
  const [createOpen, setCreateOpen] = useState(false);
  const [classeId, setClasseId] = useState("");
  const [eleveIds, setEleveIds] = useState<string[]>([]);
  const [lieu, setLieu] = useState("");
  const [date, setDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [depart, setDepart] = useState("09:00");
  const [retour, setRetour] = useState("12:00");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Historique dépliable
  const [ouvertes, setOuvertes] = useState<Set<string>>(new Set());

  // Rafraîchissement doux (30 s) : « Départ à confirmer » arrive à l'heure.
  const dataRef = useRef<SortiesData | null>(null);
  dataRef.current = data;

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/school/sorties?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as SortiesData;
        setData(json);
      } else {
        toast.error("Chargement impossible");
      }
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["ENSEIGNANT", "DIRECTEUR"]);
      if (!alive) return;
      if (list.length > 0) {
        setOrgs(list);
        const stored = loadStoredOrgId();
        const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
        if (initial) setOrgId(initial.organisation.id);
      } else {
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (orgId) {
      storeOrgId(orgId);
      void reload();
    }
  }, [orgId, reload]);

  useEffect(() => {
    const timer = setInterval(() => void reload(), 30_000);
    return () => clearInterval(timer);
  }, [reload]);

  const isEnseignant = data?.role === "ENSEIGNANT";
  const classeChoisie = useMemo(() => data?.mesClasses.find((c) => c.id === classeId) ?? null, [data, classeId]);

  useEffect(() => {
    // À l'ouverture : préremplit le numéro de l'enseignant depuis sa fiche
    // (modifiable pour cette sortie), tous les élèves cochés par défaut.
    if (createOpen && data) {
      setPhone((p) => p || data.enseignant.phone);
      setWhatsapp((w) => w || data.enseignant.phone);
      const premiere = data.mesClasses[0];
      if (premiere) {
        setClasseId((c) => c || premiere.id);
      }
    }
  }, [createOpen, data]);

  useEffect(() => {
    if (classeChoisie) {
      setEleveIds(classeChoisie.eleves.map((e) => e.id));
    } else {
      setEleveIds([]);
    }
  }, [classeChoisie]);

  async function creer() {
    setFormError(null);
    if (!classeId) return setFormError("Choisissez une classe.");
    if (!lieu.trim()) return setFormError("Indiquez le lieu de la sortie (ex : Parc de Hann).");
    if (!date) return setFormError("Choisissez la date.");
    if (!depart || !retour) return setFormError("Indiquez l'heure de départ et l'heure de retour prévu.");
    if (retour <= depart) return setFormError("L'heure de retour doit être après l'heure de départ.");
    if (eleveIds.length === 0) return setFormError("Cochez au moins un élève participant.");
    if (!phone.trim()) return setFormError("Votre numéro de téléphone est obligatoire (contact d'urgence).");

    setCreating(true);
    try {
      const res = await fetch("/api/school/sorties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          classeId,
          eleveIds,
          lieu: lieu.trim(),
          date,
          depart,
          retour,
          phone: phone.trim(),
          whatsapp: whatsapp.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(json.error ?? "Création impossible");
        return;
      }
      toast.success("Sortie validée — départ à confirmer à l'heure prévue");
      setCreateOpen(false);
      setLieu("");
      void reload();
    } finally {
      setCreating(false);
    }
  }

  async function action(sortie: Sortie, act: "depart" | "retour" | "prolonger" | "annuler") {
    setBusy(`${sortie.id}:${act}`);
    try {
      const res = await fetch("/api/school/sorties", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, sortieId: sortie.id, action: act }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Action impossible");
        return;
      }
      toast.success(
        act === "depart" ? "Départ confirmé — parents notifiés (espace parent + WhatsApp)"
        : act === "retour" ? "Retour confirmé — parents notifiés (espace parent + WhatsApp)"
        : act === "prolonger" ? "Sortie prolongée de 30 minutes — parents notifiés"
        : "Sortie annulée"
      );
      void reload();
    } finally {
      setBusy(null);
    }
  }

  function toggleEleve(id: string) {
    setEleveIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }
  function toggleHistorique(id: string) {
    setOuvertes((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const aConfirmer = data?.sorties.filter((s) => s.statutEffectif === "A_CONFIRMER") ?? [];
  const enCours = data?.sorties.filter((s) => s.statutEffectif === "EN_COURS") ?? [];
  const aVenir = data?.sorties.filter((s) => s.statutEffectif === "A_VENIR") ?? [];
  const passees =
    data?.sorties.filter((s) =>
      ["TERMINEE", "TERMINEE_SANS_RETOUR", "ANNULEE", "PASSEE"].includes(s.statutEffectif)
    ) ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 lg:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Bus className="size-5 text-emerald-700" aria-hidden="true" />
            Sorties scolaires
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isEnseignant
              ? "Vos sorties de classe : pendant la sortie, la carte QR de chaque participant affiche votre numéro, les parents sont notifiés au départ et au retour."
              : "Toutes les sorties de l'école — vous pouvez annuler ou terminer une sortie ; la création reste du ressort de l'enseignant."}
          </p>
        </div>
        {isEnseignant ? (
          <Button className="bg-emerald-700 hover:bg-emerald-800" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Nouvelle sortie
          </Button>
        ) : null}
      </header>

      {orgs.length > 1 ? (
        <Select value={orgId} onValueChange={setOrgId}>
          <SelectTrigger className="w-full sm:w-72" aria-label="École">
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

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Chargement…
        </p>
      ) : (
        <div className="space-y-6">
          {/* Rappel : départ non confirmé 15 min après l'heure prévue */}
          {aConfirmer.map((s) => (
            <div key={s.id} className="flex flex-col gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-amber-900">Départ à confirmer — {s.lieu}</p>
                  <p className="text-sm text-amber-800">
                    {s.classeNom} · départ prévu à {s.depart} avec {s.enseignantNom}. Confirmez quand le groupe part réellement —
                    les parents ne sont notifiés qu&apos;après votre confirmation.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button className="bg-emerald-700 hover:bg-emerald-800" disabled={busy === `${s.id}:depart`} onClick={() => void action(s, "depart")}>
                  {busy === `${s.id}:depart` ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" aria-hidden="true" />}
                  Départ effectué
                </Button>
                <Button variant="outline" className="border-amber-300 bg-white text-amber-800 hover:bg-amber-100" disabled={busy === `${s.id}:annuler`} onClick={() => void action(s, "annuler")}>
                  <X className="size-4" aria-hidden="true" />
                  Annuler
                </Button>
              </div>
            </div>
          ))}

          {/* Sorties en cours */}
          <section aria-label="Sorties en cours" className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">En cours</h2>
            {enCours.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune sortie en cours.</p>
            ) : (
              enCours.map((s) => (
                <Card key={s.id} className="border-emerald-300">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="flex items-center gap-2 font-bold">
                          <MapPin className="size-4 text-emerald-700" aria-hidden="true" />
                          {s.lieu}
                          <Badge className="bg-emerald-600 text-white">En cours</Badge>
                        </p>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          {s.classeNom} · {dateFr(s.date)} · parti à {heureFr(s.departReel)} · retour prévu à {s.retourEffectif} · {s.participants.length} élève(s)
                        </p>
                        <p className="text-xs text-muted-foreground">Enseignant : {s.enseignantNom} · {s.enseignantPhone}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button className="bg-emerald-700 hover:bg-emerald-800" disabled={busy === `${s.id}:retour`} onClick={() => void action(s, "retour")}>
                        {busy === `${s.id}:retour` ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" aria-hidden="true" />}
                        Retour effectué
                      </Button>
                      <Button variant="outline" disabled={busy === `${s.id}:prolonger`} onClick={() => void action(s, "prolonger")}>
                        {busy === `${s.id}:prolonger` ? <Loader2 className="size-4 animate-spin" /> : <Hourglass className="size-4" aria-hidden="true" />}
                        Prolonger de 30 minutes{s.prolongationMin > 0 ? ` (+${s.prolongationMin} min)` : ""}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </section>

          {/* Sorties à venir */}
          <section aria-label="Sorties à venir" className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">À venir</h2>
            {aVenir.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune sortie à venir.</p>
            ) : (
              aVenir.map((s) => (
                <Card key={s.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <p className="flex items-center gap-2 font-bold">
                        <MapPin className="size-4 text-emerald-700" aria-hidden="true" />
                        {s.lieu}
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {s.classeNom} · {dateFr(s.date)} · {s.depart} → {s.retourPrevu} · {s.participants.length} élève(s) · {s.enseignantNom}
                      </p>
                    </div>
                    <Button variant="outline" className="text-red-600 hover:bg-red-50" disabled={busy === `${s.id}:annuler`} onClick={() => void action(s, "annuler")}>
                      {busy === `${s.id}:annuler` ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" aria-hidden="true" />}
                      Annuler la sortie
                    </Button>
                  </CardContent>
                </Card>
              ))
            )}
          </section>

          {/* Historique */}
          <section aria-label="Historique des sorties" className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">Sorties passées</h2>
            {passees.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune sortie passée.</p>
            ) : (
              passees.map((s) => {
                const badge = STATUT_BADGE[s.statutEffectif] ?? { label: s.statutEffectif, className: "bg-stone-100 text-stone-700" };
                const open = ouvertes.has(s.id);
                return (
                  <Card key={s.id}>
                    <CardContent className="p-0">
                      <button
                        type="button"
                        onClick={() => toggleHistorique(s.id)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-left hover:bg-muted/40"
                        aria-expanded={open}
                      >
                        <div>
                          <p className="flex items-center gap-2 font-semibold">
                            <MapPin className="size-4 text-stone-500" aria-hidden="true" />
                            {s.lieu}
                            <Badge className={badge.className}>{badge.label}</Badge>
                          </p>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {s.classeNom} · {dateFr(s.date)} · prévu {s.depart} → {s.retourEffectif}
                          </p>
                        </div>
                        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
                      </button>
                      {open ? (
                        <div className="space-y-2 border-t px-4 py-3 text-sm">
                          <p className="flex items-center gap-2 text-muted-foreground">
                            <Clock className="size-4" aria-hidden="true" />
                            Départ réel : <span className="font-semibold text-foreground">{heureFr(s.departReel)}</span> · Retour réel :{" "}
                            <span className="font-semibold text-foreground">{heureFr(s.retourReel)}</span>
                            {s.prolongationMin > 0 ? ` · prolongée ${s.prolongationMin} min` : ""}
                          </p>
                          <p className="text-muted-foreground">
                            Enseignant : <span className="font-semibold text-foreground">{s.enseignantNom}</span> ({s.enseignantPhone})
                          </p>
                          <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              Élèves participants ({s.participants.length})
                            </p>
                            <p className="leading-relaxed">
                              {s.participants.map((p) => `${p.prenom} ${p.nom}`).join(", ")}
                            </p>
                          </div>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>
        </div>
      )}

      {/* ── Formulaire « Nouvelle sortie » (ENSEIGNANT) ── */}
      <Dialog open={createOpen} onOpenChange={(v) => { setCreateOpen(v); if (!v) setFormError(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nouvelle sortie scolaire</DialogTitle>
            <DialogDescription>
              Vous êtes l&apos;enseignant responsable : votre numéro (modifiable pour cette sortie) devient le contact
              d&apos;urgence sur la carte QR des élèves participants pendant toute la sortie.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Classe *</Label>
                <Select value={classeId} onValueChange={setClasseId} disabled={data?.mesClasses.length === 0}>
                  <SelectTrigger aria-label="Classe">
                    <SelectValue placeholder={data?.mesClasses.length === 0 ? "Aucune classe" : "Classe"} />
                  </SelectTrigger>
                  <SelectContent>
                    {(data?.mesClasses ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sortie-lieu">Lieu de la sortie *</Label>
                <Input id="sortie-lieu" value={lieu} onChange={(e) => setLieu(e.target.value)} placeholder="Parc de Hann" />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="sortie-date">Date *</Label>
                <Input id="sortie-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sortie-depart">Heure de départ *</Label>
                <Input id="sortie-depart" type="time" value={depart} onChange={(e) => setDepart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sortie-retour">Heure de retour prévu *</Label>
                <Input id="sortie-retour" type="time" value={retour} onChange={(e) => setRetour(e.target.value)} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Élèves participants *</Label>
                <span className="text-sm font-semibold text-emerald-700">
                  {eleveIds.length} élève{eleveIds.length > 1 ? "s" : ""} sur {classeChoisie?.eleves.length ?? 0}
                </span>
              </div>
              {classeChoisie ? (
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border p-3">
                  {classeChoisie.eleves.map((e) => (
                    <label key={e.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={eleveIds.includes(e.id)}
                        onChange={() => toggleEleve(e.id)}
                        className="size-4 accent-emerald-700"
                      />
                      <span className="text-sm">
                        {e.prenom} {e.nom}
                      </span>
                    </label>
                  ))}
                  {classeChoisie.eleves.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucun élève actif dans cette classe.</p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Choisissez une classe pour voir ses élèves.</p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sortie-phone">Votre téléphone (urgence) *</Label>
                <Input id="sortie-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="+221 77 123 45 67" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sortie-wa">Votre WhatsApp</Label>
                <Input id="sortie-wa" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" placeholder="+221 77 123 45 67" />
              </div>
            </div>

            {formError ? (
              <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700" role="alert">{formError}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button className="bg-emerald-700 hover:bg-emerald-800" onClick={() => void creer()} disabled={creating}>
              {creating ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" aria-hidden="true" />}
              Valider la sortie
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
