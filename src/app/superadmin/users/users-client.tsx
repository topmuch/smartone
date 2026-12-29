"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BadgeCheck, KeyRound, Mail, Phone, Plus, Search, ShieldCheck, Trash2, UserRound } from "lucide-react";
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
  DialogTrigger,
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
  createdAt: string;
  residenceId: string | null;
  residenceName: string | null;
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
};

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
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" />
              Créer un utilisateur
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nouvel utilisateur</DialogTitle>
              <DialogDescription>
                Le système génère l'identifiant de connexion (email saisi ou
                identifiant automatique) et un mot de passe : transmettez-les par
                WhatsApp ou email.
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
                            Cette action est définitive : les sessions et notifications du compte sont
                            également supprimées.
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
    </div>
  );
}
