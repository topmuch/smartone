"use client";

// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Console « Écoles » / « Boutiques » (composant partagé).
// Flux : le superadmin crée l'organisation ; le système génère les
// identifiants de connexion (email + mot de passe) de chaque responsable
// (directeur/vigile pour une école, patron pour un commerce), partageables
// par WhatsApp (wa.me) / email / copie.
// Liste des organisations créées, avec pour chacune :
//   - Suspendre / Réactiver l'organisation à tout moment (accès bloqué
//     instantanément côté école : sélecteur de contextes et toutes les API) ;
//   - par responsable : régénérer les identifiants, réinitialiser le mot de
//     passe, supprimer l'accès — le nouveau mot de passe est partagé par
//     WhatsApp / email / copie et n'est jamais réaffiché ensuite.
// Chaque responsable gère ensuite le reste depuis la PWA (élèves, employés,
// cantine, paie…).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  MoreVertical,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  UserCog,
  UserPlus,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { formatPhone } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { CredentialsCard, type CredentialsEntry } from "@/components/smartone/CredentialsCard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Responsable = {
  userId: string;
  name: string;
  phone: string;
  email: string | null;
  isGeneratedEmail: boolean;
  role: string;
  roleLabel: string;
};
type CreatedMembre = {
  name: string;
  phone: string;
  email: string;
  roleLabel: string;
  credentials: { login: string; password: string } | null;
};
type OrgRow = {
  id: string;
  name: string;
  type: string;
  neighborhood: string | null;
  status: string;
  createdAt: string;
  responsables: Responsable[];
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
  method: "GET" | "POST" | "PATCH" | "DELETE",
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
  const [created, setCreated] = useState<{ name: string; membres: CreatedMembre[] } | null>(null);

  // Partage d'identifiants (création, régénération, réinitialisation)
  const [partage, setPartage] = useState<{ titre: string; entries: CredentialsEntry[]; space: string } | null>(null);

  // Confirmations
  const [suspendre, setSuspendre] = useState<OrgRow | null>(null);
  const [refuser, setRefuser] = useState<OrgRow | null>(null);
  const [retirer, setRetirer] = useState<{ org: OrgRow; resp: Responsable } | null>(null);
  const [busy, setBusy] = useState(false);

  // Ajout d'un responsable à une organisation existante
  const [ajout, setAjout] = useState<OrgRow | null>(null);
  const [ajName, setAjName] = useState("");
  const [ajPhone, setAjPhone] = useState("");
  const [ajEmail, setAjEmail] = useState("");
  const [ajRole, setAjRole] = useState("");

  // Champs du formulaire
  const [name, setName] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [classes, setClasses] = useState("");
  const [boutiques, setBoutiques] = useState("");
  const [dirName, setDirName] = useState("");
  const [dirPhone, setDirPhone] = useState("");
  const [dirEmail, setDirEmail] = useState("");
  const [vigileName, setVigileName] = useState("");
  const [vigilePhone, setVigilePhone] = useState("");
  const [vigileEmail, setVigileEmail] = useState("");
  const [extraName, setExtraName] = useState("");
  const [extraPhone, setExtraPhone] = useState("");
  const [extraEmail, setExtraEmail] = useState("");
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
    setDirEmail("");
    setVigileName("");
    setVigilePhone("");
    setVigileEmail("");
    setExtraName("");
    setExtraPhone("");
    setExtraEmail("");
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

    const responsables: { phone: string; name: string; role: string; email?: string }[] = [
      { phone: dirPhone, name: dirName, role: isSchool ? "DIRECTEUR" : "PATRON", email: dirEmail.trim() || undefined },
    ];
    if (isSchool) responsables.push({ phone: vigilePhone, name: vigileName, role: "GARDIEN", email: vigileEmail.trim() || undefined });
    if (extraName.trim() && phoneOk(extraPhone)) {
      responsables.push({ phone: extraPhone, name: extraName, role: isSchool ? "ENSEIGNANT" : "MANAGER", email: extraEmail.trim() || undefined });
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
    const createdMembres: CreatedMembre[] = ((data?.membres ?? []) as Record<string, unknown>[]).map((m) => ({
      name: String(m.name ?? ""),
      phone: String(m.phone ?? ""),
      email: String(m.email ?? ""),
      roleLabel: ROLE_LABELS[String(m.role ?? "")] ?? String(m.role ?? ""),
      credentials: (m.credentials as { login: string; password: string } | null) ?? null,
    }));
    setCreated({ name: name.trim(), membres: createdMembres });
    setOpen(false);
    resetForm();
    reload();
  }

  // ── Suspendre / réactiver l'organisation ──
  async function toggleStatut(org: OrgRow) {
    const nouveau = org.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setBusy(true);
    const { ok, error } = await callApi("/api/core/organisations", "PATCH", { id: org.id, status: nouveau });
    setBusy(false);
    setSuspendre(null);
    if (!ok) return toast.error(error ?? "Impossible de changer le statut");
    toast.success(
      nouveau === "SUSPENDED"
        ? `${org.name} suspendue — l'accès est bloqué immédiatement pour tous ses membres`
        : `${org.name} réactivée — accès restauré`
    );
    reload();
  }

  // ── Valider une auto-inscription (PENDING → ACTIVE) ──
  async function validerOrg(org: OrgRow) {
    setBusy(true);
    const { ok, error } = await callApi("/api/core/organisations", "PATCH", { id: org.id, status: "ACTIVE" });
    setBusy(false);
    if (!ok) return toast.error(error ?? "Impossible de valider");
    toast.success(`${org.name} validée — le responsable est notifié, l'espace est actif`);
    reload();
  }

  // ── Refuser une auto-inscription (suppression complète de l'organisation) ──
  async function refuserOrg(org: OrgRow) {
    setBusy(true);
    const { ok, error } = await callApi("/api/core/organisations", "DELETE", { id: org.id });
    setBusy(false);
    setRefuser(null);
    if (!ok) return toast.error(error ?? "Impossible de refuser");
    toast.success(`Inscription « ${org.name} » refusée et supprimée — le responsable est notifié`);
    reload();
  }

  // ── Impersonation : entrer dans l'espace du responsable ──
  async function entrerCommeResponsable(org: OrgRow) {
    setBusy(true);
    const { ok, error, data } = await callApi("/api/superadmin/impersonate", "POST", { organisationId: org.id });
    setBusy(false);
    if (!ok) return toast.error(error ?? "Impersonation impossible");
    toast.success(`Connecté en tant que ${(data as { target?: { name?: string } })?.target?.name ?? "responsable"} — ${org.name}`);
    window.location.href = (data as { redirect?: string })?.redirect ?? "/manager";
  }

  // ── Actions identifiants d'un responsable ──
  async function actionIdentifiants(org: OrgRow, resp: Responsable, action: "regenerate" | "reset") {
    setBusy(true);
    const { ok, error, data } = await callApi("/api/superadmin/organisations/responsables", "POST", {
      orgId: org.id,
      userId: resp.userId,
      action,
    });
    setBusy(false);
    if (!ok) return toast.error(error ?? "Action impossible");
    const credentials = (data?.credentials ?? null) as { login: string; password: string } | null;
    toast.success(
      action === "regenerate"
        ? "Identifiants régénérés — partagez-les maintenant par WhatsApp ou email"
        : "Mot de passe réinitialisé — partagez-le maintenant par WhatsApp ou email"
    );
    if (credentials) {
      setPartage({
        titre: `${resp.name} — ${org.name}`,
        space: `${isSchool ? "Smart School" : "Smart Business"} — ${org.name}`,
        entries: [
          {
            name: resp.name,
            roleLabel: resp.roleLabel,
            phone: resp.phone,
            email: credentials.login,
            credentials,
          },
        ],
      });
    }
    reload();
  }

  async function retirerAcces(org: OrgRow, resp: Responsable) {
    setBusy(true);
    const { ok, error, data } = await callApi("/api/superadmin/organisations/responsables", "POST", {
      orgId: org.id,
      userId: resp.userId,
      action: "remove",
    });
    setBusy(false);
    setRetirer(null);
    if (!ok) return toast.error(error ?? "Suppression impossible");
    const accountDeleted = Boolean(data?.accountDeleted);
    if (accountDeleted) {
      toast.success(`Accès supprimé — le compte de ${resp.name} (identifiants inclus) a été supprimé`);
    } else {
      toast.success(`Accès de ${resp.name} supprimé pour ${org.name}`, {
        description: "Le compte est utilisé ailleurs : il est conservé, seul l'accès à cette organisation a été retiré.",
      });
    }
    reload();
  }

  // ── Ajouter un responsable (restaure ou crée l'accès) ──
  const ROLES_AJOUT: { value: string; label: string }[] = isSchool
    ? [
        { value: "DIRECTEUR", label: "Directeur" },
        { value: "ENSEIGNANT", label: "Enseignant" },
        { value: "GARDIEN", label: "Gardien / Vigile" },
      ]
    : [
        { value: "PATRON", label: "Patron" },
        { value: "MANAGER", label: "Manager" },
      ];

  async function ajouterResponsable() {
    if (!ajout) return;
    if (!ajName.trim()) return toast.error("Le nom est requis");
    if (!phoneOk(ajPhone)) return toast.error("Numéro de téléphone invalide");
    if (!ajRole) return toast.error("Choisissez un rôle");
    setBusy(true);
    const { ok, error, data } = await callApi("/api/superadmin/organisations/responsables", "POST", {
      orgId: ajout.id,
      action: "add",
      name: ajName.trim(),
      phone: ajPhone,
      email: ajEmail.trim() || undefined,
      role: ajRole,
    });
    setBusy(false);
    if (!ok) return toast.error(error ?? "Ajout impossible");
    const credentials = (data?.credentials ?? null) as { login: string; password: string } | null;
    const existing = Boolean(data?.existing);
    const orgNom = ajout.name;
    setAjout(null);
    if (credentials) {
      toast.success("Responsable ajouté — partagez ses identifiants par WhatsApp ou email");
      setPartage({
        titre: `${ajName.trim()} — ${orgNom}`,
        space: `${isSchool ? "Smart School" : "Smart Business"} — ${orgNom}`,
        entries: [
          {
            name: ajName.trim(),
            roleLabel: ROLE_LABELS[ajRole] ?? ajRole,
            phone: ajPhone,
            email: credentials.login,
            credentials,
          },
        ],
      });
    } else {
      toast.success(`${ajName.trim()} a accès à ${orgNom}`, {
        description: "Compte existant : son mot de passe actuel est conservé (il peut le réinitialiser depuis son profil).",
      });
    }
    setAjName(""); setAjPhone(""); setAjEmail(""); setAjRole("");
    reload();
  }

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {isSchool
            ? "Créez l'école et les identifiants du directeur (et du vigile). Le directeur se connecte puis gère le reste : élèves, tuteurs, cantine, bus…"
            : "Créez le commerce et les identifiants du patron. Le patron se connecte puis crée ses employés, la paie, les alertes…"}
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
                  ? "Le système génère les identifiants du directeur et du vigile (email + mot de passe) : partagez-les par WhatsApp ou email."
                  : "Le système génère les identifiants du patron (email + mot de passe) : partagez-les par WhatsApp ou email."}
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
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-name">Nom</Label>
                    <Input id="dir-name" value={dirName} onChange={(e) => setDirName(e.target.value)} placeholder={isSchool ? "M. Diallo" : "Mme Fatou"} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-phone">Téléphone (WhatsApp)</Label>
                    <Input id="dir-phone" value={dirPhone} onChange={(e) => setDirPhone(e.target.value)} placeholder="+221 77 123 45 67" inputMode="tel" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-email">Email (optionnel)</Label>
                    <Input id="dir-email" type="email" value={dirEmail} onChange={(e) => setDirEmail(e.target.value)} placeholder="généré si vide" />
                  </div>
                </div>
              </div>

              {isSchool && (
                <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                  <p className="text-sm font-medium">Identifiants du vigile * (scanner entrée / sortie)</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-name">Nom</Label>
                      <Input id="vig-name" value={vigileName} onChange={(e) => setVigileName(e.target.value)} placeholder="M. Ndiaye" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-phone">Téléphone (WhatsApp)</Label>
                      <Input id="vig-phone" value={vigilePhone} onChange={(e) => setVigilePhone(e.target.value)} placeholder="+221 76 987 65 43" inputMode="tel" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-email">Email (optionnel)</Label>
                      <Input id="vig-email" type="email" value={vigileEmail} onChange={(e) => setVigileEmail(e.target.value)} placeholder="généré si vide" />
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                <p className="text-sm font-medium">{isSchool ? "Enseignant (optionnel)" : "Gérant / manager (optionnel)"}</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-name">Nom</Label>
                    <Input id="extra-name" value={extraName} onChange={(e) => setExtraName(e.target.value)} placeholder="Mme Sow" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-phone">Téléphone (WhatsApp)</Label>
                    <Input id="extra-phone" value={extraPhone} onChange={(e) => setExtraPhone(e.target.value)} placeholder="+221 78 555 55 55" inputMode="tel" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-email">Email (optionnel)</Label>
                    <Input id="extra-email" type="email" value={extraEmail} onChange={(e) => setExtraEmail(e.target.value)} placeholder="généré si vide" />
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

      {/* Résultat : identifiants créés */}
      <Dialog open={created !== null} onOpenChange={(v) => !v && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-emerald-600" /> {created?.name}
            </DialogTitle>
            <DialogDescription>
              {isSchool ? "École créée." : "Commerce créé."} Transmettez les identifiants à chaque responsable par WhatsApp ou email — ils se connectent sur smartone.qrtags.pro avec cet email et ce mot de passe.
            </DialogDescription>
          </DialogHeader>
          <CredentialsListInline
            entries={(created?.membres ?? []).map((m) => ({
              name: m.name,
              roleLabel: m.roleLabel,
              phone: m.phone,
              email: m.email,
              credentials: m.credentials,
            }))}
            space={isSchool ? `Smart School — ${created?.name ?? ""}` : `Smart Business — ${created?.name ?? ""}`}
          />
        </DialogContent>
      </Dialog>

      {/* Partage après régénération / réinitialisation */}
      <Dialog open={partage !== null} onOpenChange={(v) => !v && setPartage(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-emerald-600" /> {partage?.titre}
            </DialogTitle>
            <DialogDescription>
              Nouveaux identifiants actifs — l'ancien mot de passe ne fonctionne plus. Partagez-les maintenant par WhatsApp, email ou copie ; ils ne seront plus affichés ensuite.
            </DialogDescription>
          </DialogHeader>
          {partage && <CredentialsListInline entries={partage.entries} space={partage.space} />}
        </DialogContent>
      </Dialog>

      {/* Confirmation suspension */}
      <AlertDialog open={suspendre !== null} onOpenChange={(v) => !v && setSuspendre(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {suspendre?.status === "ACTIVE" ? "Suspendre" : "Réactiver"} « {suspendre?.name} » ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {suspendre?.status === "ACTIVE"
                ? "Tous les membres (directeur, vigile, enseignants, parents) perdront immédiatement l'accès : l'école disparaît de leur sélecteur et toutes ses API refusent les demandes. Vous pouvez réactiver à tout moment."
                : "L'organisation et tous ses membres retrouveront l'accès immédiatement."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => suspendre && toggleStatut(suspendre)} disabled={busy}>
              {suspendre?.status === "ACTIVE" ? "Suspendre" : "Réactiver"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation refus d'une auto-inscription */}
      <AlertDialog open={refuser !== null} onOpenChange={(v) => !v && setRefuser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refuser l&apos;inscription « {refuser?.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              L&apos;organisation et sa première boutique seront définitivement supprimées. Le compte du
              responsable est conservé (il pourra être réutilisé) et il reçoit une notification de refus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => refuser && refuserOrg(refuser)} disabled={busy} className="bg-red-700 text-white hover:bg-red-800">
              Refuser et supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation suppression d'accès */}
      <AlertDialog open={retirer !== null} onOpenChange={(v) => !v && setRetirer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer les identifiants de {retirer?.resp.name} ?</AlertDialogTitle>
            <AlertDialogDescription>
              L'accès à « {retirer?.org.name} » sera retiré immédiatement. Si le compte n'a été créé que pour cette organisation (identifiant généré), il sera entièrement supprimé : les identifiants n'existeront plus. Sinon le compte est conservé (utilisé ailleurs) et seul cet accès est retiré.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => retirer && retirerAcces(retirer.org, retirer.resp)}
              disabled={busy}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Ajout d'un responsable à une organisation existante */}
      <Dialog open={ajout !== null} onOpenChange={(v) => { if (!v) { setAjout(null); setAjName(""); setAjPhone(""); setAjEmail(""); setAjRole(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter un responsable — {ajout?.name}</DialogTitle>
            <DialogDescription>
              Le système génère un compte avec identifiants (email + mot de passe) : partagez-les par WhatsApp ou email. Si la personne a déjà un compte SmartOne, son mot de passe actuel est conservé.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="aj-name">Nom *</Label>
                <Input id="aj-name" value={ajName} onChange={(e) => setAjName(e.target.value)} placeholder={isSchool ? "M. Diallo" : "Mme Fatou"} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aj-role">Rôle *</Label>
                <Select value={ajRole} onValueChange={setAjRole}>
                  <SelectTrigger id="aj-role"><SelectValue placeholder="Choisir un rôle" /></SelectTrigger>
                  <SelectContent>
                    {ROLES_AJOUT.map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="aj-phone">Téléphone (WhatsApp) *</Label>
                <Input id="aj-phone" value={ajPhone} onChange={(e) => setAjPhone(e.target.value)} placeholder="+221 77 123 45 67" inputMode="tel" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aj-email">Email (optionnel)</Label>
                <Input id="aj-email" type="email" value={ajEmail} onChange={(e) => setAjEmail(e.target.value)} placeholder="généré si vide" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAjout(null)}>Annuler</Button>
            <Button onClick={ajouterResponsable} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Ajouter et générer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
            <Card key={o.id} className={o.status === "SUSPENDED" ? "border-destructive/40" : undefined}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {isSchool ? <GraduationCap className="h-5 w-5 shrink-0 text-blue-700" /> : <Store className="h-5 w-5 shrink-0 text-amber-600" />}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{o.name}</p>
                      <p className="text-xs text-muted-foreground">{o.neighborhood ?? "—"} · créé le {new Date(o.createdAt).toLocaleDateString("fr-FR")}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {o.status === "SUSPENDED" ? <Badge variant="destructive">Suspendu</Badge> : o.status === "PENDING" ? <Badge className="bg-amber-500">À valider</Badge> : <Badge className="bg-emerald-600">Actif</Badge>}
                    {o.status === "PENDING" ? (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1.5 border-emerald-400 text-emerald-700"
                          disabled={busy}
                          onClick={() => void validerOrg(o)}
                          title="Valider l'inscription — l'espace devient actif"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Valider
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 text-red-700"
                          disabled={busy}
                          onClick={() => setRefuser(o)}
                          title="Refuser l'inscription — l'organisation est supprimée"
                        >
                          <XCircle className="h-4 w-4" /> Refuser
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5"
                        onClick={() => setSuspendre(o)}
                        title={o.status === "ACTIVE" ? "Suspendre l'organisation" : "Réactiver l'organisation"}
                      >
                        {o.status === "ACTIVE" ? (
                          <><PauseCircle className="h-4 w-4" /> Suspendre</>
                        ) : (
                          <><PlayCircle className="h-4 w-4" /> Réactiver</>
                        )}
                      </Button>
                    )}
                  </div>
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
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Responsables & identifiants</p>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        disabled={busy}
                        onClick={() => void entrerCommeResponsable(o)}
                        title="Entrer dans l'espace comme si vous étiez le responsable (dépannage)"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Entrer comme
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1.5 text-xs"
                        onClick={() => setAjout(o)}
                        title="Ajouter un responsable et générer ses identifiants"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Ajouter
                      </Button>
                    </div>
                  </div>
                  {o.responsables.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Aucun responsable actif — cliquez sur « Ajouter » pour régénérer l'accès à cette {isSchool ? "école" : "boutique"}.
                    </p>
                  )}
                  {o.responsables.map((r) => (
                    <div key={r.userId || `${r.phone}-${r.role}`} className="rounded-md border bg-muted/30 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                            {r.name}
                            <Badge variant="secondary" className="text-xs">{r.roleLabel}</Badge>
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {formatPhone(r.phone)}
                            {r.email ? <> · identifiant : <span className="font-mono">{r.email}</span></> : null}
                          </p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label={`Gérer les identifiants de ${r.name}`}>
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-64">
                            <DropdownMenuItem onClick={() => actionIdentifiants(o, r, "regenerate")} disabled={busy}>
                              <UserCog className="h-4 w-4" /> Régénérer les identifiants
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => actionIdentifiants(o, r, "reset")} disabled={busy}>
                              <KeyRound className="h-4 w-4" /> Réinitialiser le mot de passe
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setRetirer({ org: o, resp: r })}
                              disabled={busy}
                            >
                              <Trash2 className="h-4 w-4" /> Supprimer les identifiants
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {!r.isGeneratedEmail && r.email && (
                        <p className="mt-1.5 text-xs text-amber-600">Email personnel : seul le mot de passe peut être réinitialisé (l'identifiant de connexion ne change pas).</p>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/** Liste d'identifiants inline (résultat de création). */
function CredentialsListInline({ entries, space }: { entries: CredentialsEntry[]; space: string }) {
  return (
    <div className="space-y-2">
      {entries.map((e, i) => (
        <CredentialsCard key={`${e.name}-${i}`} entry={e} space={space} />
      ))}
    </div>
  );
}
