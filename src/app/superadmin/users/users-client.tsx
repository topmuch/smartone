"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BadgeCheck, Ban, CircleCheck, History, KeyRound, Mail, Phone, Plus, Search, ShieldCheck, Trash2, UserRound } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

export type UserRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: string;
  isVerified: boolean;
  blocked: boolean;
  createdAt: string;
  residenceId: string | null;
  residenceName: string | null;
  organisations: { role: string; nom: string; type: string }[];
  activeSessions: number;
};

const ROLE_OPTIONS = [
  { value: "RESIDENT", label: "Résident" },
  { value: "GUARD", label: "Gardien / Sécurité" },
  { value: "MANAGER", label: "Syndic (gestionnaire)" },
  { value: "SUPERADMIN", label: "Super-administrateur" },
];

const ROLE_BADGES: Record<string, { label: string; className: string }> = {
  SUPERADMIN: { label: "Super-admin", className: "bg-emerald-600 text-white" },
  MANAGER: { label: "Syndic", className: "bg-amber-100 text-amber-800" },
  GUARD: { label: "Gardien", className: "bg-blue-100 text-blue-800" },
  RESIDENT: { label: "Résident", className: "bg-stone-100 text-stone-700" },
  MEMBRE: { label: "Membre (hors cité)", className: "bg-slate-100 text-slate-700" },
};

type HistoryRow = {
  id: string;
  personName: string;
  org: string | null;
  direction: string;
  result: string;
  reason: string | null;
  serverTime: string;
};

async function callApi(
  url: string,
  method: "POST" | "PATCH" | "DELETE" | "GET",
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

export function UsersClient({
  users,
  residences,
}: {
  users: UserRow[];
  residences: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", email: "", role: "RESIDENT", residenceId: "" });
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", email: "", role: "", residenceId: "" });
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    email: string | null;
    roleLabel: string;
    credentials: { login: string; password: string };
  } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.phone.includes(q) ||
        (u.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const needsResidence = form.role === "GUARD" || form.role === "MANAGER";
  const creatingAdmin = form.role === "SUPERADMIN";

  /** Ouvre le dialogue de création avec un rôle pré-sélectionné (ex : admin). */
  function openCreate(role: string) {
    setForm({ name: "", phone: "", email: "", role, residenceId: "" });
    setCreateOpen(true);
  }

  async function createUser() {
    const name = form.name.trim();
    const phone = form.phone.trim();
    if (!name || !phone) {
      toast.error("Le nom et le numéro de téléphone sont requis.");
      return;
    }
    if (needsResidence && !form.residenceId) {
      toast.error("Choisissez une résidence pour ce rôle.");
      return;
    }
    setCreating(true);
    const res = await callApi("/api/superadmin/users", "POST", {
      name,
      phone,
      email: form.email.trim() || undefined,
      role: form.role,
      residenceId: needsResidence ? form.residenceId : undefined,
    });
    setCreating(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const creds = (res.data?.credentials ?? null) as { login: string; password: string } | null;
    if (creds) {
      setCredentials({
        name,
        phone,
        email: form.email.trim() || creds.login,
        roleLabel: ROLE_BADGES[form.role]?.label ?? form.role,
        credentials: creds,
      });
    }
    toast.success(`Compte ${ROLE_BADGES[form.role]?.label ?? form.role} créé : ${name}`);
    setForm({ name: "", phone: "", email: "", role: "RESIDENT", residenceId: "" });
    setCreateOpen(false);
    router.refresh();
  }

  async function resetCredentials(u: UserRow) {
    setBusyId(u.id);
    const res = await callApi("/api/superadmin/users", "PATCH", {
      userId: u.id,
      action: "reset_credentials",
    });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const creds = (res.data?.credentials ?? null) as { login: string; password: string } | null;
    if (creds) {
      setCredentials({
        name: u.name,
        phone: u.phone,
        email: creds.login,
        roleLabel: ROLE_BADGES[u.role]?.label ?? u.role,
        credentials: creds,
      });
    }
  }

  async function saveEdit() {
    if (!editId) return;
    const res = await callApi("/api/superadmin/users", "PATCH", {
      userId: editId,
      name: editForm.name.trim(),
      email: editForm.email.trim() || null,
      role: editForm.role,
      residenceId: editForm.role === "GUARD" || editForm.role === "MANAGER" ? editForm.residenceId || null : undefined,
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Utilisateur mis à jour.");
    setEditId(null);
    router.refresh();
  }

  // ── Historique de scans (litiges) : scans où l'utilisateur est le sujet ──
  const [history, setHistory] = useState<{ u: UserRow; rows: HistoryRow[] } | null>(null);
  async function loadHistory(u: UserRow) {
    setBusyId(u.id);
    try {
      const res = await callApi(`/api/superadmin/users/history?userId=${encodeURIComponent(u.id)}`, "GET");
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setHistory({ u, rows: (res.data?.scans ?? []) as HistoryRow[] });
    } finally {
      setBusyId(null);
    }
  }

  async function toggleBlock(u: UserRow) {
    setBusyId(u.id);
    const res = await callApi("/api/superadmin/users", "PATCH", { userId: u.id, action: u.blocked ? "unblock" : "block" });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(u.blocked ? "Compte débloqué — l'utilisateur peut se reconnecter." : "Compte bloqué — sessions détruites, connexion refusée.");
    router.refresh();
  }

  async function toggleVerify(u: UserRow) {
    setBusyId(u.id);
    const res = await callApi("/api/superadmin/users", "PATCH", { userId: u.id, isVerified: !u.isVerified });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(u.isVerified ? "Compte désactivé (non vérifié)." : "Compte activé (vérifié).");
    router.refresh();
  }

  async function deleteUser(id: string) {
    setBusyId(id);
    const res = await callApi(`/api/superadmin/users?id=${encodeURIComponent(id)}`, "DELETE");
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Utilisateur supprimé.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Utilisateurs</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Créez et gérez tous les comptes : résidents, gardiens, syndics et super-administrateurs.
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Button
            onClick={() => openCreate("SUPERADMIN")}
            className="border-emerald-700 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            variant="outline"
          >
            <ShieldCheck className="mr-1.5 h-4 w-4" />
            Créer un admin
          </Button>
          <Button onClick={() => openCreate("RESIDENT")} className="bg-emerald-600 text-white hover:bg-emerald-700">
            <Plus className="mr-1.5 h-4 w-4" />
            Créer un utilisateur
          </Button>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {creatingAdmin ? (
                  <>
                    <ShieldCheck className="h-5 w-5 text-emerald-700" />
                    Nouvel administrateur
                  </>
                ) : (
                  "Nouvel utilisateur"
                )}
              </DialogTitle>
              <DialogDescription>
                {creatingAdmin
                  ? "Ce compte aura un accès complet à la plateforme : organisations, abonnements, utilisateurs et sécurité. Les identifiants sont générés automatiquement."
                  : "Le système génère l'identifiant de connexion (email saisi ou identifiant automatique) et un mot de passe : transmettez-les par WhatsApp ou email."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="u-name">Nom complet</Label>
                <Input
                  id="u-name"
                  placeholder="Ex : Awa Ndiaye"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="u-phone">Téléphone (international)</Label>
                <Input
                  id="u-phone"
                  placeholder="+221 77 000 00 00"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="u-email">Email de connexion (optionnel — généré si vide)</Label>
                <Input
                  id="u-email"
                  type="email"
                  placeholder="awa@exemple.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Rôle</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_OPTIONS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {creatingAdmin && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Un administrateur peut créer des comptes, activer ou suspendre des organisations et
                    consulter tous les journaux de scans. Créez-en uniquement pour les personnes de confiance.
                  </p>
                )}
              </div>
              {needsResidence && (
                <div className="space-y-2">
                  <Label>Résidence</Label>
                  <Select
                    value={form.residenceId || undefined}
                    onValueChange={(v) => setForm({ ...form, residenceId: v })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choisir une résidence" />
                    </SelectTrigger>
                    <SelectContent>
                      {residences.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Annuler
              </Button>
              <Button onClick={createUser} disabled={creating} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {creating ? "Création…" : "Créer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Rechercher par nom, téléphone ou email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Tous les rôles</SelectItem>
            {ROLE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <section aria-label="Liste des utilisateurs" className="space-y-3">
        {filtered.length === 0 ? (
          <Card className="p-10 text-center">
            <UserRound className="mx-auto h-10 w-10 text-muted-foreground/50" />
            <h2 className="mt-3 font-semibold">Aucun utilisateur trouvé</h2>
            <p className="mt-1 text-sm text-muted-foreground">Modifiez la recherche ou créez un compte.</p>
          </Card>
        ) : (
          filtered.map((u) => {
            const badge = ROLE_BADGES[u.role] ?? { label: u.role, className: "bg-stone-100 text-stone-700" };
            return (
              <Card key={u.id}>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
                  <div className="min-w-0">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                      {u.name}
                      <Badge className={badge.className}>{badge.label}</Badge>
                      {u.isVerified ? (
                        <BadgeCheck className="h-4 w-4 text-emerald-600" aria-label="vérifié" />
                      ) : (
                        <span className="text-xs font-medium text-amber-700">non vérifié</span>
                      )}
                      {u.blocked ? (
                        <Badge variant="destructive" className="text-[10px]">Bloqué</Badge>
                      ) : null}
                    </CardTitle>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5" />
                        {u.phone}
                      </span>
                      {u.email && (
                        <span className="flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5" />
                          {u.email}
                        </span>
                      )}
                      {u.residenceName && <span className="text-xs">{u.residenceName}</span>}
                    </div>
                    {u.organisations.length > 0 ? (
                      <p className="mt-1 flex flex-wrap gap-1 text-xs">
                        {u.organisations.map((o) => (
                          <Badge key={`${o.nom}-${o.role}`} variant="outline" className="text-[10px]">
                            {o.role} · {o.nom}
                          </Badge>
                        ))}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-muted-foreground">
                      Créé le {formatDate(u.createdAt)} — {u.activeSessions} session
                      {u.activeSessions > 1 ? "s" : ""} active{u.activeSessions > 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === u.id}
                      onClick={() => resetCredentials(u)}
                      title="Générer de nouveaux identifiants de connexion"
                    >
                      <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                      Identifiants
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === u.id}
                      onClick={() => void loadHistory(u)}
                      title="Historique des scans de cet utilisateur (litiges)"
                    >
                      <History className="mr-1.5 h-3.5 w-3.5" />
                      Scans
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === u.id}
                      onClick={() => toggleBlock(u)}
                      className={u.blocked ? "text-emerald-700 hover:bg-emerald-50" : "text-red-700 hover:bg-red-50"}
                    >
                      {u.blocked ? <CircleCheck className="mr-1.5 h-3.5 w-3.5" /> : <Ban className="mr-1.5 h-3.5 w-3.5" />}
                      {u.blocked ? "Débloquer" : "Bloquer"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === u.id}
                      onClick={() => toggleVerify(u)}
                      className="text-emerald-700 hover:bg-emerald-50"
                    >
                      <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                      {u.isVerified ? "Désactiver" : "Activer"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditId(u.id);
                        setEditForm({
                          name: u.name,
                          email: u.email ?? "",
                          role: u.role,
                          residenceId: u.residenceId ?? "",
                        });
                      }}
                    >
                      Modifier
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === u.id}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Supprimer
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Supprimer {u.name} ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Cette action est définitive : le compte et toutes ses données
                            (rattachements, commandes, inscriptions, notifications…) sont
                            supprimés. Seul le journal des scans est conservé pour l&apos;audit.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => deleteUser(u.id)}
                          >
                            Supprimer
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </CardHeader>
              </Card>
            );
          })
        )}
      </section>

      {/* Édition utilisateur */}
      <Dialog open={editId !== null} onOpenChange={(open) => !open && setEditId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Modifier l&apos;utilisateur</DialogTitle>
            <DialogDescription>L&apos;email est l&apos;identifiant de connexion.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="e-name">Nom complet</Label>
              <Input
                id="e-name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="e-email">Email</Label>
              <Input
                id="e-email"
                type="email"
                placeholder="vide = aucun"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Rôle</Label>
              <Select value={editForm.role} onValueChange={(v) => setEditForm({ ...editForm, role: v })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(editForm.role === "GUARD" || editForm.role === "MANAGER") && (
              <div className="space-y-2">
                <Label>Résidence</Label>
                <Select
                  value={editForm.residenceId || undefined}
                  onValueChange={(v) => setEditForm({ ...editForm, residenceId: v })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choisir une résidence" />
                  </SelectTrigger>
                  <SelectContent>
                    {residences.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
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

      {/* Identifiants générés / réinitialisés — affichés une fois */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-700" /> Identifiants de connexion
            </DialogTitle>
            <DialogDescription>
              Transmettez ces identifiants à {credentials?.name} par WhatsApp ou email. Le mot de
              passe ne sera plus affiché ensuite.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: credentials.roleLabel,
                phone: credentials.phone,
                email: credentials.email,
                credentials: credentials.credentials,
              }}
              space="SmartOne"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Historique de scans (litiges) */}
      <Dialog open={history !== null} onOpenChange={(v) => !v && setHistory(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Historique de scans — {history?.u.name}</DialogTitle>
            <DialogDescription>
              Scans où cette personne est le sujet (journal unifié des 3 produits). Utile en cas de litige.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {history && history.rows.length > 0 ? (
              history.rows.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {h.org ?? "—"} <span className="text-xs text-muted-foreground">· {h.direction}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(h.serverTime).toLocaleString("fr-FR", { timeZone: "Africa/Dakar" })}
                    </p>
                  </div>
                  <Badge className={h.result === "ACCEPTED" ? "bg-emerald-600 text-[10px]" : "bg-red-700 text-[10px]"}>
                    {h.result === "ACCEPTED" ? "Accepté" : `Refusé${h.reason ? ` (${h.reason})` : ""}`}
                  </Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Aucun scan trouvé pour cet utilisateur.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
