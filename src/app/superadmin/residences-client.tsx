"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Building2,
  Copy,
  DoorOpen,
  KeyRound,
  MapPin,
  Pencil,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ScanLine,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { formatDate } from "@/lib/utils";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

export type ResidenceRow = {
  id: string;
  name: string;
  neighborhood: string;
  address: string;
  joinCode: string;
  status: string;
  createdAt: string;
  subscription: { plan: string; status: string; endsAt: string | null } | null;
  logementsCount: number;
  residentsCount: number;
  scans7d: number;
  managers: string[];
};

type GlobalStats = { residences: number; logements: number; users: number; scansToday: number };

async function callApi(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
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

/** KPI multicolore : fond plein de la couleur du compteur, texte et icône
 *  blancs — même langage visuel que les autres dashboards SmartOne. */
function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  /** Fond plein de la carte. */
  color: string;
}) {
  return (
    <Card className="border-none p-5" style={{ backgroundColor: color }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/80">{label}</p>
          <p className="mt-1.5 text-[28px] font-extrabold tracking-tight text-white">{value}</p>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </Card>
  );
}

export function ResidencesClient({
  globalStats,
  residences,
}: {
  globalStats: GlobalStats;
  residences: ResidenceRow[];
}) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", neighborhood: "", address: "" });
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", neighborhood: "", address: "" });

  // Génération des identifiants résidence : nommer un syndic (compte créé au
  // besoin) génère immédiatement ses identifiants de connexion email + mot de
  // passe — directement depuis l'onglet Résidences, dès la création.
  const [syndicFor, setSyndicFor] = useState<{ id: string; name: string } | null>(null);
  const [syndicName, setSyndicName] = useState("");
  const [syndicPhone, setSyndicPhone] = useState("");
  const [syndicBusy, setSyndicBusy] = useState(false);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    email: string | null;
    credentials: { login: string; password: string } | null;
    residenceName: string;
  } | null>(null);

  function resetForm() {
    setForm({ name: "", neighborhood: "", address: "" });
  }

  async function createResidence() {
    const name = form.name.trim();
    const neighborhood = form.neighborhood.trim();
    const address = form.address.trim();
    if (!name || !neighborhood || !address) {
      toast.error("Veuillez remplir le nom, le quartier et l'adresse.");
      return;
    }
    setCreating(true);
    const res = await callApi("/api/superadmin/residences", "POST", {
      name,
      neighborhood,
      address,
    });
    setCreating(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const joinCode = (res.data?.joinCode as string) ?? "";
    const newId = (res.data?.id as string) ?? "";
    toast.success(`Résidence créée. Communiquez ce code aux résidents : ${joinCode}`, {
      duration: 10000,
    });
    resetForm();
    setCreateOpen(false);
    router.refresh();
    // Dès la création : ouvrir directement la génération des identifiants
    // (nommer le syndic) pour cette nouvelle résidence.
    if (newId) {
      setSyndicName("");
      setSyndicPhone("");
      setSyndicFor({ id: newId, name });
    }
  }

  /** Nomme un syndic pour la résidence choisie et génère ses identifiants
   *  (email plateforme + mot de passe lisible) — aucun champ email. */
  async function generateSyndicCredentials() {
    if (!syndicFor) return;
    const nom = syndicName.trim();
    const tel = syndicPhone.trim();
    if (!nom || tel.replace(/\D/g, "").length < 9) {
      toast.error("Veuillez saisir un nom et un téléphone valide.");
      return;
    }
    setSyndicBusy(true);
    const res = await callApi("/api/superadmin/managers", "POST", {
      name: nom,
      phone: tel,
      residenceId: syndicFor.id,
    });
    setSyndicBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const created = res.data?.created === true;
    const manager = (res.data?.manager ?? null) as { name: string; phone: string; email: string | null } | null;
    const creds = (res.data?.credentials ?? null) as { login: string; password: string } | null;
    const residenceName = syndicFor.name;
    setSyndicFor(null);
    setSyndicName("");
    setSyndicPhone("");
    if (manager) {
      setCredentials({
        name: manager.name,
        phone: manager.phone,
        email: manager.email,
        credentials: creds,
        residenceName,
      });
    }
    toast.success(
      created
        ? `Compte syndic créé — identifiants générés pour la résidence ${residenceName}.`
        : `Compte existant promu syndic de ${residenceName} — son mot de passe actuel est conservé.`
    );
    router.refresh();
  }

  async function copyJoinCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(`Code de rattachement copié : ${code}`);
    } catch {
      toast.error("Impossible de copier automatiquement. Code : " + code);
    }
  }

  async function regenerateJoinCode(id: string, name: string) {
    setBusyId(id);
    const res = await callApi("/api/superadmin/residences", "PATCH", { id, action: "regenerate" });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const joinCode = (res.data?.joinCode as string) ?? "";
    toast.success(`Nouveau code de rattachement pour ${name} : ${joinCode}`, { duration: 10000 });
    router.refresh();
  }

  async function saveEdit() {
    if (!editId) return;
    const name = editForm.name.trim();
    const neighborhood = editForm.neighborhood.trim();
    const address = editForm.address.trim();
    if (!name || !neighborhood || !address) {
      toast.error("Veuillez remplir tous les champs.");
      return;
    }
    const res = await callApi("/api/superadmin/residences", "PATCH", {
      id: editId,
      name,
      neighborhood,
      address,
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Résidence mise à jour.");
    setEditId(null);
    router.refresh();
  }

  async function deleteResidence(id: string) {
    setBusyId(id);
    const res = await callApi(`/api/superadmin/residences?id=${encodeURIComponent(id)}`, "DELETE");
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Résidence supprimée.");
    router.refresh();
  }

  async function toggleSuspend(id: string, suspended: boolean) {
    setBusyId(id);
    const res = await callApi("/api/superadmin/residences", "PATCH", {
      id,
      action: suspended ? "activate" : "suspend",
    });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(suspended ? "Résidence réactivée — accès rétabli." : "Résidence suspendue — accès bloqué.");
    router.refresh();
  }

  const cards = [
    { label: "Résidences", value: globalStats.residences, icon: Building2, color: "#14532D" },
    { label: "Logements", value: globalStats.logements, icon: DoorOpen, color: "#1D4ED8" },
    { label: "Utilisateurs", value: globalStats.users, icon: Users, color: "#D97706" },
    { label: "Scans aujourd'hui", value: globalStats.scansToday, icon: ScanLine, color: "#16A34A" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Résidences</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Toutes les résidences SmartOne, leurs codes de rattachement et leurs équipes.
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" />
              Créer une résidence
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nouvelle résidence</DialogTitle>
              <DialogDescription>
                Un code de rattachement unique sera généré automatiquement.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="res-name">Nom</Label>
                <Input
                  id="res-name"
                  placeholder="Ex : Résidence Les Palmiers"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="res-neighborhood">Quartier</Label>
                <Input
                  id="res-neighborhood"
                  placeholder="Ex : Almadies"
                  value={form.neighborhood}
                  onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="res-address">Adresse</Label>
                <Input
                  id="res-address"
                  placeholder="Ex : Route des Almadies, face pharmacie Ndam"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Annuler
              </Button>
              <Button onClick={createResidence} disabled={creating} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {creating ? "Création…" : "Créer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <section aria-label="Statistiques globales" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <StatCard key={c.label} label={c.label} value={c.value} icon={c.icon} color={c.color} />
        ))}
      </section>

      <section aria-label="Liste des résidences" className="space-y-4">
        {residences.length === 0 ? (
          <Card className="p-10 text-center">
            <Building2 className="mx-auto h-10 w-10 text-muted-foreground/50" />
            <h2 className="mt-3 font-semibold">Aucune résidence</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Créez la première résidence, puis nommez un syndic depuis l&apos;onglet
              Gestionnaires.
            </p>
          </Card>
        ) : (
          residences.map((r) => (
            <Card key={r.id} className={r.status === "SUSPENDED" ? "border-red-300 bg-red-50/40" : undefined}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-4">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                    {r.name}
                    {r.status === "SUSPENDED" && (
                      <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
                        Suspendue
                      </span>
                    )}
                    {r.subscription && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          r.subscription.status === "ACTIVE"
                            ? "bg-emerald-100 text-emerald-800"
                            : r.subscription.status === "SUSPENDED"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-stone-200 text-stone-700"
                        }`}
                      >
                        {r.subscription.plan === "PREMIUM"
                          ? "Premium"
                          : r.subscription.plan === "STANDARD"
                            ? "Standard"
                            : "Essai"} — {r.subscription.status === "ACTIVE" ? "actif" : r.subscription.status === "SUSPENDED" ? "suspendu" : "inactif"}
                      </span>
                    )}
                  </CardTitle>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    {r.neighborhood} — {r.address}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSyndicName("");
                      setSyndicPhone("");
                      setSyndicFor({ id: r.id, name: r.name });
                    }}
                    className="text-emerald-700 hover:bg-emerald-50"
                  >
                    <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                    Générer les identifiants
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId === r.id}
                    onClick={() => toggleSuspend(r.id, r.status === "SUSPENDED")}
                    className={
                      r.status === "SUSPENDED"
                        ? "text-blue-700 hover:bg-blue-50"
                        : "text-amber-700 hover:bg-amber-50"
                    }
                  >
                    {r.status === "SUSPENDED" ? (
                      <>
                        <PlayCircle className="mr-1.5 h-3.5 w-3.5" />
                        Réactiver
                      </>
                    ) : (
                      <>
                        <PauseCircle className="mr-1.5 h-3.5 w-3.5" />
                        Suspendre
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copyJoinCode(r.joinCode)}
                    className="text-emerald-700 hover:bg-emerald-50"
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    {r.joinCode}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId === r.id}
                    onClick={() => regenerateJoinCode(r.id, r.name)}
                    className="text-amber-700 hover:bg-amber-50"
                  >
                    <RefreshCw className={busyId === r.id ? "mr-1.5 h-3.5 w-3.5 animate-spin" : "mr-1.5 h-3.5 w-3.5"} />
                    Nouveau code
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditId(r.id);
                      setEditForm({ name: r.name, neighborhood: r.neighborhood, address: r.address });
                    }}
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    Modifier
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === r.id}
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        Supprimer
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer la résidence {r.name} ?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Suppression définitive et immédiate : logements, résidents, invitations,
                          réservations, factures, commandes, conciergerie, journal des scans
                          (preuves comprises), événements, boutiques… tout est supprimé sur-le-champ,
                          sans étape préalable. Cette action est irréversible.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-red-600 text-white hover:bg-red-700"
                          onClick={() => deleteResidence(r.id)}
                        >
                          Supprimer
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 pt-0 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Logements</p>
                  <p className="text-lg font-bold">{r.logementsCount}</p>
                </div>
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Résidents rattachés</p>
                  <p className="text-lg font-bold">{r.residentsCount}</p>
                </div>
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Scans (7 jours)</p>
                  <p className="text-lg font-bold">{r.scans7d}</p>
                </div>
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <UserCog className="h-3 w-3" />
                    Syndic{r.managers.length > 1 ? "s" : ""}
                  </p>
                  {r.managers.length === 0 ? (
                    <p className="text-sm font-medium text-amber-700">À nommer</p>
                  ) : (
                    <p className="truncate text-sm font-semibold">{r.managers.join(", ")}</p>
                  )}
                </div>
                <p className="col-span-full text-xs text-muted-foreground">
                  <KeyRound className="mr-1 inline h-3 w-3" />
                  Créée le {formatDate(r.createdAt)} — code actuel :{" "}
                  <code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono font-semibold text-stone-700">
                    {r.joinCode}
                  </code>
                </p>
              </CardContent>
            </Card>
          ))
        )}
      </section>

      {/* Édition */}
      <Dialog open={editId !== null} onOpenChange={(open) => !open && setEditId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Modifier la résidence</DialogTitle>
            <DialogDescription>Le code de rattachement reste inchangé.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Nom</Label>
              <Input
                id="edit-name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-neighborhood">Quartier</Label>
              <Input
                id="edit-neighborhood"
                value={editForm.neighborhood}
                onChange={(e) => setEditForm({ ...editForm, neighborhood: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-address">Adresse</Label>
              <Input
                id="edit-address"
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditId(null)}>
              Annuler
            </Button>
            <Button onClick={saveEdit} className="bg-emerald-600 text-white hover:bg-emerald-700">
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Génération des identifiants résidence : nommer le syndic + identifiants générés */}
      <Dialog open={syndicFor !== null} onOpenChange={(open) => !open && setSyndicFor(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants résidence — {syndicFor?.name}</DialogTitle>
            <DialogDescription>
              Nommez le syndic de la résidence : son compte est créé et ses identifiants de connexion
              (email + mot de passe) sont générés immédiatement, prêts à être partagés par WhatsApp ou email.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="syndic-name">Nom complet du syndic</Label>
              <Input
                id="syndic-name"
                placeholder="Ex : Awa Ndiaye"
                value={syndicName}
                onChange={(e) => setSyndicName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="syndic-phone">Téléphone (WhatsApp)</Label>
              <Input
                id="syndic-phone"
                inputMode="tel"
                placeholder="Ex : 78 456 12 34"
                value={syndicPhone}
                onChange={(e) => setSyndicPhone(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Aucun champ email : l&apos;identifiant de connexion (email plateforme) est généré automatiquement.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSyndicFor(null)}>
              Annuler
            </Button>
            <Button
              onClick={generateSyndicCredentials}
              disabled={syndicBusy}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {syndicBusy ? "Génération…" : "Créer le compte et générer les identifiants"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Identifiants générés — affichés une fois, partageables */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-700" /> Identifiants du syndic
            </DialogTitle>
            <DialogDescription>
              {credentials?.credentials
                ? `Transmettez ces identifiants à ${credentials.name} (syndic de ${credentials.residenceName}) par WhatsApp ou email — ils ne seront plus affichés.`
                : `${credentials?.name} a déjà un mot de passe : son compte existant a simplement été promu syndic de ${credentials?.residenceName}.`}
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: "Syndic",
                phone: credentials.phone,
                email: credentials.email,
                credentials: credentials.credentials,
              }}
              space={`Smart Cité — résidence ${credentials.residenceName}`}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
