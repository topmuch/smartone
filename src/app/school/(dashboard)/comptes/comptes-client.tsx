"use client";

// Onglet « Comptes » du directeur : création des enseignants et gardiens de
// SON école, identifiants générés (partagés Copier / WhatsApp / email),
// suspension, suppression (corbeille 30 j) et régénération de mot de passe.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArchiveRestore,
  GraduationCap,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { fetchSchoolOrgs, loadStoredOrgId, storeOrgId, type SchoolOrg } from "../../school-client";

type Credentials = { login: string; password: string; message: string };

type Compte = {
  userId: string;
  name: string;
  role: string;
  roleLabel: string;
  classeId: string | null;
  classeName: string | null;
  login: string | null;
  phone: string;
  statut: "ACTIF" | "SUSPENDU" | "CORBEILLE";
  lastLoginAt: string | null;
  deletedAt: string | null;
  joursRestants: number | null;
};

export function ComptesClient() {
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [comptes, setComptes] = useState<Compte[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", role: "ENSEIGNANT", phone: "", email: "", classeId: "" });
  const [creating, setCreating] = useState(false);
  const [credentials, setCredentials] = useState<{ name: string; phone: string; space: string; credentials: Credentials } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [trashCible, setTrashCible] = useState<Compte | null>(null);

  const reload = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/school/comptes?orgId=${orgId}`);
      if (res.ok) setComptes((await res.json())?.comptes ?? []);
      const classesRes = await fetch(`/api/school/classes?orgId=${orgId}`);
      if (classesRes.ok) setClasses((await classesRes.json())?.classes ?? []);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["DIRECTEUR"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé au directeur d'une école.");
        return;
      }
      setOrgs(list);
      const stored = loadStoredOrgId();
      const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
      if (initial) setOrgId(initial.organisation.id);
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

  async function createCompte() {
    if (!orgId) return;
    if (!form.name.trim() || !form.phone.trim()) {
      toast.error("Nom complet et téléphone WhatsApp requis.");
      return;
    }
    if (form.role === "ENSEIGNANT" && !form.classeId) {
      toast.error("Classe rattachée obligatoire pour un enseignant.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/school/comptes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          name: form.name.trim(),
          role: form.role,
          phone: form.phone.trim(),
          email: form.email.trim() || undefined,
          classeId: form.role === "ENSEIGNANT" ? form.classeId : undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; compte?: { name: string; login: string }; credentials?: Credentials } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      toast.success("Compte créé — identifiants générés");
      setCreateOpen(false);
      setForm({ name: "", role: "ENSEIGNANT", phone: "", email: "", classeId: "" });
      if (json?.credentials && json.compte) {
        const org = orgs.find((o) => o.organisation.id === orgId);
        setCredentials({
          name: json.compte.name,
          phone: form.phone.trim(),
          space: `Smart School — ${org?.organisation.name ?? ""}`,
          credentials: json.credentials,
        });
      }
      void reload();
    } finally {
      setCreating(false);
    }
  }

  async function action(userId: string, act: string) {
    if (!orgId) return;
    setBusy(`${userId}:${act}`);
    try {
      const res = await fetch("/api/school/comptes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, userId, action: act }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; credentials?: Credentials } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Action impossible");
        return;
      }
      const c = comptes.find((x) => x.userId === userId);
      if (act === "regen" && json?.credentials) {
        const org = orgs.find((o) => o.organisation.id === orgId);
        setCredentials({
          name: c?.name ?? "",
          phone: c?.phone ?? "",
          space: `Smart School — ${org?.organisation.name ?? ""}`,
          credentials: json.credentials,
        });
        toast.success("Nouveau mot de passe temporaire généré — l'ancien ne fonctionne plus");
      } else {
        toast.success(
          act === "suspend" ? "Compte suspendu — déconnecté immédiatement"
          : act === "reactivate" ? "Compte réactivé"
          : act === "trash" ? "Compte en corbeille (30 jours)"
          : "Compte restauré"
        );
      }
      void reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 lg:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <ShieldCheck className="size-5 text-emerald-700" aria-hidden="true" />
            Comptes de l&apos;école
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Enseignants et gardiens — identifiants générés automatiquement.</p>
        </div>
        <div className="flex items-center gap-2">
          {orgs.length > 1 && (
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger className="h-10 w-52"><SelectValue /></SelectTrigger>
              <SelectContent>
                {orgs.map((o) => <SelectItem key={o.organisation.id} value={o.organisation.id}>{o.organisation.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button size="sm" className="h-10 bg-emerald-700 hover:bg-emerald-800" onClick={() => setCreateOpen(true)}>
            <UserPlus className="size-4" aria-hidden="true" /> Créer un compte
          </Button>
        </div>
      </header>

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Chargement…</p>
      ) : (
        <div className="space-y-2">
          {comptes.length === 0 && (
            <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Aucun compte — créez vos enseignants et gardiens.</CardContent></Card>
          )}
          {comptes.map((c) => (
            <Card key={c.userId}>
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {c.name}
                      <Badge variant="outline">{c.roleLabel}</Badge>
                      {c.classeName ? <Badge variant="outline">{c.classeName}</Badge> : null}
                      {c.statut === "ACTIF" ? <Badge className="bg-emerald-100 text-emerald-800">Actif</Badge>
                        : c.statut === "SUSPENDU" ? <Badge className="bg-amber-100 text-amber-800">Suspendu</Badge>
                        : <Badge className="bg-red-100 text-red-800">Corbeille — {c.joursRestants ?? 0} j restants</Badge>}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {c.login ?? "—"} · dernière connexion : {c.lastLoginAt ? new Date(c.lastLoginAt).toLocaleString("fr-FR") : "jamais"}
                    </p>
                  </div>
                </div>
                {c.role !== "DIRECTEUR" && (
                  <div className="flex flex-wrap gap-2">
                    {c.statut === "ACTIF" ? (
                      <Button size="sm" variant="outline" className="h-8 text-amber-700 hover:bg-amber-50" disabled={busy === `${c.userId}:suspend`} onClick={() => void action(c.userId, "suspend")}>
                        <Pause className="size-3.5" aria-hidden="true" /> Suspendre
                      </Button>
                    ) : c.statut === "SUSPENDU" ? (
                      <Button size="sm" variant="outline" className="h-8 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${c.userId}:reactivate`} onClick={() => void action(c.userId, "reactivate")}>
                        <Play className="size-3.5" aria-hidden="true" /> Réactiver
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="h-8 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${c.userId}:restore`} onClick={() => void action(c.userId, "restore")}>
                        <ArchiveRestore className="size-3.5" aria-hidden="true" /> Restaurer
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="h-8 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${c.userId}:regen`} onClick={() => void action(c.userId, "regen")}>
                      {busy === `${c.userId}:regen` ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" aria-hidden="true" />}
                      Régénérer le mot de passe
                    </Button>
                    {c.statut !== "CORBEILLE" ? (
                      <Button size="sm" variant="outline" className="h-8 text-red-700 hover:bg-red-50" onClick={() => setTrashCible(c)}>
                        <Trash2 className="size-3.5" aria-hidden="true" /> Supprimer
                      </Button>
                    ) : null}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Création d'un compte */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Créer un compte enseignant ou gardien</DialogTitle>
            <DialogDescription>
              Identifiants générés immédiatement : email sur le domaine de la plateforme et mot de passe temporaire
              (à changer dès la première connexion). Partagez-les par WhatsApp ou email — ils ne seront plus affichés.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ct-name">Nom complet *</Label>
              <Input id="ct-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ct-role">Rôle *</Label>
              <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                <SelectTrigger id="ct-role" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ENSEIGNANT">Enseignant</SelectItem>
                  <SelectItem value="GARDIEN">Gardien (vigile)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.role === "ENSEIGNANT" ? (
              <div className="space-y-1.5">
                <Label htmlFor="ct-classe">Classe rattachée *</Label>
                <Select value={form.classeId} onValueChange={(v) => setForm((f) => ({ ...f, classeId: v }))}>
                  <SelectTrigger id="ct-classe" className="h-11"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                  <SelectContent>
                    {classes.map((cl) => <SelectItem key={cl.id} value={cl.id}>{cl.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="ct-phone">Téléphone WhatsApp *</Label>
              <Input id="ct-phone" type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ct-email">Email (optionnel)</Label>
              <Input id="ct-email" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="h-11" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button onClick={() => void createCompte()} disabled={creating} className="bg-emerald-700 hover:bg-emerald-800">
              {creating ? <Loader2 className="size-4 animate-spin" /> : <GraduationCap className="size-4" aria-hidden="true" />}
              Créer le compte et générer les identifiants
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Identifiants générés */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
            <DialogDescription>
              Le mot de passe temporaire ne sera <span className="font-semibold">jamais réaffiché</span> — partagez-le
              maintenant. Il sera changé à la première connexion du compte.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{ name: credentials.name, roleLabel: "Compte école", phone: credentials.phone, credentials: { login: credentials.credentials.login, password: credentials.credentials.password } }}
              space={credentials.space}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Suppression → corbeille 30 jours */}
      <AlertDialog open={trashCible !== null} onOpenChange={(v) => !v && setTrashCible(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer le compte de {trashCible?.name} ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le compte est déconnecté immédiatement et placé en corbeille pendant 30 jours. Pendant ce délai vous
              pouvez le restaurer depuis cette liste ; au-delà il est supprimé définitivement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => {
                const id = trashCible?.userId;
                setTrashCible(null);
                if (id) void action(id, "trash");
              }}
            >
              Mettre en corbeille
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
