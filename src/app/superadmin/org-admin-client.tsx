"use client";

// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Console « Écoles » / « Boutiques » (composant partagé).
// Flux : le superadmin crée l'organisation + les identifiants des responsables
// (directeur/vigile pour une école, patron pour un commerce) ; chaque
// responsable se connecte ensuite avec son numéro (code par SMS) et gère
// le reste depuis la PWA (élèves, employés, cantine, paie…).
// Boutique : identifiants régénérables et partageables (WhatsApp / email /
// copie) à TOUT moment — même bien après la création du compte — et
// suppression définitive du commerce (confirmation par le nom exact).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, GraduationCap, KeyRound, Loader2, Phone, Plus, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatPhone } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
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
import { CredentialsCard, type CredentialsEntry } from "@/components/smartone/CredentialsCard";

type Responsable = { name: string; phone: string; role: string; roleLabel: string };
type OrgRow = {
  id: string;
  name: string;
  type: string;
  neighborhood: string | null;
  status: string;
  createdAt: string;
  responsables: (Responsable & { userId: string; email: string | null })[];
  nbEleves: number;
  nbUnites: number;
  nbEmployes: number;
};

const ROLE_LABELS: Record<string, string> = {
  DIRECTEUR: "Directeur",
  ENSEIGNANT: "Enseignant",
  GARDIEN: "Gardien / Vigile",
  PARENT: "Parent",
  PATRON: "Patron",
  MANAGER: "Manager",
  EMPLOYE: "Employé",
};

async function callApi(
  url: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) return { ok: false, error: (json.error as string) ?? "Une erreur est survenue" };
  return { ok: true, data: json };
}

export function OrgAdminClient({ orgType }: { orgType: "SCHOOL" | "BUSINESS" }) {
  const isSchool = orgType === "SCHOOL";
  const [orgs, setOrgs] = useState<OrgRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // Identifiants fraîchement créés (après création d'un commerce).
  const [created, setCreated] = useState<{ name: string; entries: CredentialsEntry[] } | null>(null);
  // Identifiants régénérés d'un responsable existant.
  const [credentials, setCredentials] = useState<CredentialsEntry | null>(null);
  const [busyCreds, setBusyCreds] = useState<string | null>(null);
  // Suppression définitive d'un commerce : confirmation par le nom exact.
  const [purgeOrg, setPurgeOrg] = useState<OrgRow | null>(null);
  const [purgeConfirm, setPurgeConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Champs du formulaire
  const [name, setName] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [classes, setClasses] = useState("");
  const [boutiques, setBoutiques] = useState("");
  const [dirName, setDirName] = useState("");
  const [dirPhone, setDirPhone] = useState("");
  const [vigileName, setVigileName] = useState("");
  const [vigilePhone, setVigilePhone] = useState("");
  const [extraName, setExtraName] = useState("");
  const [extraPhone, setExtraPhone] = useState("");
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    async function load() {
      const { ok, data, error } = await callApi(`/api/superadmin/organisations?type=${orgType}`, "GET");
      if (!alive) return;
      if (ok && data) setOrgs((data.organisations as OrgRow[]) ?? []);
      else {
        setOrgs([]);
        if (error) toast.error(error);
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [orgType, nonce]);

  function resetForm() {
    setName("");
    setNeighborhood("");
    setClasses("");
    setBoutiques("");
    setDirName("");
    setDirPhone("");
    setVigileName("");
    setVigilePhone("");
    setExtraName("");
    setExtraPhone("");
  }

  const phoneOk = (p: string) => /^\+?\d{8,15}$/.test(p.replace(/[\s.-]/g, ""));

  async function create() {
    if (!name.trim()) return toast.error("Le nom est requis");
    if (!dirName.trim() || !phoneOk(dirPhone))
      return toast.error(isSchool ? "Identifiants du directeur requis" : "Identifiants du patron requis");
    if (isSchool && (!vigileName.trim() || !phoneOk(vigilePhone)))
      return toast.error("Identifiants du vigile requis (c'est lui qui scanne les élèves)");
    if (!isSchool && boutiques.trim().length === 0)
      return toast.error("Ajoutez au moins une boutique (une par ligne)");

    const responsables: { phone: string; name: string; role: string }[] = [
      { phone: dirPhone, name: dirName, role: isSchool ? "DIRECTEUR" : "PATRON" },
    ];
    if (isSchool) responsables.push({ phone: vigilePhone, name: vigileName, role: "GARDIEN" });
    if (extraName.trim() && phoneOk(extraPhone)) {
      responsables.push({ phone: extraPhone, name: extraName, role: isSchool ? "ENSEIGNANT" : "MANAGER" });
    }

    const body: Record<string, unknown> = { name: name.trim(), type: orgType };
    if (neighborhood.trim()) body.neighborhood = neighborhood.trim();
    if (isSchool) {
      body.classes = classes.split(",").map((c) => c.trim()).filter(Boolean);
    } else {
      body.boutiques = boutiques.split("\n").map((l) => l.trim()).filter(Boolean).map((nom) => ({ name: nom }));
    }
    body.responsables = responsables;

    setCreating(true);
    const { ok, error, data } = await callApi("/api/core/organisations", "POST", body);
    setCreating(false);
    if (!ok) return toast.error(error ?? "Création impossible");
    toast.success(isSchool ? "École créée" : "Commerce créé");

    // Identifiants créés : affichés UNE fois, partageables immédiatement
    // par WhatsApp ou email — même bien après, le bouton « Identifiants »
    // permet d'en régénérer.
    const membres = (data?.membres as { name: string; phone: string; role: string; existing: boolean; credentials: { login: string; password: string } | null }[] | undefined) ?? [];
    if (!isSchool && membres.length > 0) {
      setCreated({
        name: name.trim(),
        entries: membres.map((m) => ({
          name: m.name,
          roleLabel: ROLE_LABELS[m.role] ?? m.role,
          phone: m.phone,
          credentials: m.credentials,
        })),
      });
    }
    setOpen(false);
    resetForm();
    reload();
  }

  /** Régénère les identifiants d'un responsable existant et affiche la carte
   *  de partage (WhatsApp / email / copie). Compte à email personnel :
   *  réinitialisation du mot de passe seul, identifiant conservé. */
  async function regenererIdentifiants(org: OrgRow, resp: NonNullable<OrgRow["responsables"][number]>) {
    const key = `${org.id}:${resp.userId}`;
    setBusyCreds(key);
    try {
      let { ok, error, data } = await callApi("/api/superadmin/organisations/responsables", "POST", {
        orgId: org.id,
        userId: resp.userId,
        action: "regenerate",
      });
      if (!ok && error && /email personnel/i.test(error)) {
        // Email personnel : l'identifiant reste, seul le mot de passe change.
        ({ ok, error, data } = await callApi("/api/superadmin/organisations/responsables", "POST", {
          orgId: org.id,
          userId: resp.userId,
          action: "reset",
        }));
      }
      if (!ok) {
        toast.error(error ?? "Génération impossible");
        return;
      }
      const creds = (data?.credentials as { login: string; password: string } | undefined) ?? null;
      if (!creds) {
        toast.error("Identifiants indisponibles");
        return;
      }
      setCredentials({
        name: resp.name,
        roleLabel: resp.roleLabel,
        phone: resp.phone,
        credentials: creds,
      });
      toast.success("Nouveaux identifiants générés — à partager maintenant");
    } finally {
      setBusyCreds(null);
    }
  }

  /** Suppression définitive du commerce : confirmée par le nom exact. */
  async function confirmPurge() {
    if (!purgeOrg) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/superadmin/organisations?id=${encodeURIComponent(purgeOrg.id)}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Suppression impossible");
        return;
      }
      toast.success(`${purgeOrg.name} supprimé définitivement`);
      setPurgeOrg(null);
      setPurgeConfirm("");
      reload();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {isSchool
            ? "Créez l'école et les identifiants du directeur (et du vigile). Le directeur se connecte puis gère le reste : élèves, tuteurs, cantine, bus…"
            : "Créez le commerce et les identifiants du patron. Régénérez et partagez les identifiants (WhatsApp / email) à tout moment, même après la création."}
        </p>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="shrink-0">
              <Plus className="h-4 w-4" /> {isSchool ? "Nouvelle école" : "Nouveau commerce"}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{isSchool ? "Nouvelle école" : "Nouveau commerce"}</DialogTitle>
              <DialogDescription>
                {isSchool
                  ? "Le directeur et le vigile se connecteront avec leur numéro de téléphone (code reçu par SMS)."
                  : "Le patron se connectera avec son identifiant et son mot de passe (partagés par WhatsApp ou email)."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="org-name">{isSchool ? "Nom de l'école" : "Nom du commerce"} *</Label>
                  <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={isSchool ? "École Al Azhar" : "Boutique Chez Fatou"} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="org-quartier">Quartier</Label>
                  <Input id="org-quartier" value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} placeholder="Mermoz" />
                </div>
              </div>

              {isSchool ? (
                <div className="space-y-1.5">
                  <Label htmlFor="org-classes">Classes (séparées par des virgules)</Label>
                  <Input id="org-classes" value={classes} onChange={(e) => setClasses(e.target.value)} placeholder="CI-A, CP-B, CM2-A" />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="org-boutiques">Boutiques (une par ligne)</Label>
                  <Textarea id="org-boutiques" value={boutiques} onChange={(e) => setBoutiques(e.target.value)} rows={3} placeholder={"Boutique Almadies\nBoutique Ngor"} />
                </div>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                <p className="text-sm font-medium">{isSchool ? "Identifiants du directeur *" : "Identifiants du patron *"}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-name">Nom</Label>
                    <Input id="dir-name" value={dirName} onChange={(e) => setDirName(e.target.value)} placeholder={isSchool ? "M. Diallo" : "Mme Fatou"} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-phone">Téléphone (WhatsApp des identifiants)</Label>
                    <Input id="dir-phone" value={dirPhone} onChange={(e) => setDirPhone(e.target.value)} placeholder="+221 77 123 45 67" inputMode="tel" />
                  </div>
                </div>
              </div>

              {isSchool && (
                <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                  <p className="text-sm font-medium">Identifiants du vigile * (scanner entrée / sortie)</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-name">Nom</Label>
                      <Input id="vig-name" value={vigileName} onChange={(e) => setVigileName(e.target.value)} placeholder="M. Ndiaye" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-phone">Téléphone</Label>
                      <Input id="vig-phone" value={vigilePhone} onChange={(e) => setVigilePhone(e.target.value)} placeholder="+221 76 987 65 43" inputMode="tel" />
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                <p className="text-sm font-medium">{isSchool ? "Enseignant (optionnel)" : "Gérant / manager (optionnel)"}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-name">Nom</Label>
                    <Input id="extra-name" value={extraName} onChange={(e) => setExtraName(e.target.value)} placeholder="Mme Sow" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-phone">Téléphone</Label>
                    <Input id="extra-phone" value={extraPhone} onChange={(e) => setExtraPhone(e.target.value)} placeholder="+221 78 555 55 55" inputMode="tel" />
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
              <Button onClick={create} disabled={creating}>
                {creating && <Loader2 className="h-4 w-4 animate-spin" />} Créer
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Identifiants créés — affichés UNE fois, partage WhatsApp / email */}
      <Dialog open={created !== null} onOpenChange={(v) => !v && setCreated(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-emerald-600" /> {created?.name}
            </DialogTitle>
            <DialogDescription>
              Identifiants créés. Le mot de passe ne sera <span className="font-semibold">jamais réaffiché</span> :
              partagez-le maintenant par WhatsApp ou email — il sera aussi possible d&apos;en régénérer plus tard
              depuis la fiche du commerce (bouton « Identifiants »).
            </DialogDescription>
          </DialogHeader>
          {created && (
            <div className="space-y-2">
              {created.entries.map((entry, i) => (
                <CredentialsCard key={`${entry.name}-${i}`} entry={entry} space={`Smart Business — ${created.name}`} url="https://smart-one.pro/login/commerce" />
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Identifiants régénérés d'un responsable existant */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-600" aria-hidden="true" /> Nouveaux identifiants
            </DialogTitle>
            <DialogDescription>
              Le mot de passe ne sera <span className="font-semibold">jamais réaffiché</span> : partagez-le
              maintenant par WhatsApp ou email.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard entry={credentials} space="Smart Business" url="https://smart-one.pro/login/commerce" />
          )}
        </DialogContent>
      </Dialog>

      {/* Suppression définitive — taper le nom exact du commerce */}
      <AlertDialog open={purgeOrg !== null} onOpenChange={(v) => { if (!v) { setPurgeOrg(null); setPurgeConfirm(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-red-600" aria-hidden="true" />
              Supprimer définitivement {purgeOrg?.name} ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est immédiate et définitive : boutiques, produits, employés, paie, invitations,
              factures, abonnements et le journal des scans (preuves comprises) sont supprimés sur-le-champ.
              Les comptes créés uniquement pour ce commerce sont également supprimés. Tapez le nom exact du
              commerce pour confirmer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={purgeConfirm} onChange={(e) => setPurgeConfirm(e.target.value)} placeholder={purgeOrg?.name} className="h-11" aria-label="Nom exact du commerce" />
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={purgeConfirm.trim() !== purgeOrg?.name || deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmPurge();
              }}
            >
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" aria-hidden="true" />}
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Liste */}
      {orgs === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : orgs.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
          Aucune {isSchool ? "école" : "boutique"} pour le moment — cliquez sur « {isSchool ? "Nouvelle école" : "Nouveau commerce"} ».
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {orgs.map((o) => (
            <Card key={o.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {isSchool ? <GraduationCap className="h-5 w-5 shrink-0 text-blue-700" /> : <Store className="h-5 w-5 shrink-0 text-amber-600" />}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{o.name}</p>
                      <p className="text-xs text-muted-foreground">{o.neighborhood ?? "—"} · créé le {new Date(o.createdAt).toLocaleDateString("fr-FR")}</p>
                    </div>
                  </div>
                  {o.status === "SUSPENDED" ? <Badge variant="destructive">Suspendu</Badge> : <Badge className="bg-emerald-600">Actif</Badge>}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {isSchool ? (
                    <>
                      <Badge variant="outline">{o.nbUnites} classes</Badge>
                      <Badge variant="outline">{o.nbEleves} élèves</Badge>
                    </>
                  ) : (
                    <>
                      <Badge variant="outline">{o.nbUnites} boutiques</Badge>
                      <Badge variant="outline">{o.nbEmployes} employés</Badge>
                    </>
                  )}
                </div>
                <div className="space-y-1.5">
                  {o.responsables.map((r) => (
                    <div key={`${r.userId}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="truncate">{r.name}</span>
                      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                        {formatPhone(r.phone)} <Badge variant="secondary" className="text-xs">{r.roleLabel}</Badge>
                        {!isSchool ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
                            disabled={busyCreds === `${o.id}:${r.userId}`}
                            onClick={() => void regenererIdentifiants(o, r)}
                          >
                            {busyCreds === `${o.id}:${r.userId}` ? <Loader2 className="size-3 animate-spin" /> : <KeyRound className="size-3" aria-hidden="true" />}
                            Identifiants
                          </Button>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
                {!isSchool ? (
                  <div className="flex justify-end border-t pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => { setPurgeOrg(o); setPurgeConfirm(""); }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Supprimer
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
