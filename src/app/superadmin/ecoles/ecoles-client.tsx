"use client";

// Onglet « Écoles » du superadmin : création d'école (identifiants du
// directeur générés immédiatement), suspension, régénération, corbeille 30 j.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArchiveRestore,
  GraduationCap,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCcw,
  School,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";

type Credentials = { login: string; password: string; message: string };

type Ecole = {
  id: string;
  name: string;
  neighborhood: string | null;
  status: string;
  createdAt: string;
  directeur: { name: string; email: string | null; blocked: boolean; lastLoginAt: string | null } | null;
  eleves: number;
  classes: number;
  comptes: number;
  suspendus: number;
};

type CorbeilleEcole = { id: string; name: string; neighborhood: string | null; deletedAt: string | null; joursRestants: number; membres: number };

const emptyForm = { name: "", ville: "", contactPhone: "", contactEmail: "", directeurName: "", directeurPhone: "" };

export function EcolesClient({ userName }: { userName: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<"list" | "trash">("list");
  const [ecoles, setEcoles] = useState<Ecole[]>([]);
  const [trash, setTrash] = useState<CorbeilleEcole[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [creating, setCreating] = useState(false);
  const [credentials, setCredentials] = useState<{ name: string; phone: string; space: string; credentials: Credentials } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [purgeEcole, setPurgeEcole] = useState<CorbeilleEcole | null>(null);
  const [purgeConfirm, setPurgeConfirm] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, trashRes] = await Promise.all([
        fetch("/api/superadmin/ecoles?view=list"),
        fetch("/api/superadmin/ecoles?view=trash"),
      ]);
      if (listRes.ok) setEcoles((await listRes.json())?.ecoles ?? []);
      if (trashRes.ok) setTrash((await trashRes.json())?.ecoles ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function createEcole() {
    if (!form.name.trim() || !form.directeurName.trim() || !form.directeurPhone.trim()) {
      toast.error("Nom de l'école, nom du directeur et téléphone du directeur sont requis.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/superadmin/ecoles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; directeur?: { name: string }; credentials?: Credentials } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      toast.success(`École « ${form.name} » créée`);
      setCreateOpen(false);
      setForm(emptyForm);
      if (json?.credentials && json.directeur) {
        setCredentials({
          name: json.directeur.name,
          phone: form.directeurPhone,
          space: `Smart School — ${form.name}`,
          credentials: json.credentials,
        });
      }
      void reload();
    } finally {
      setCreating(false);
    }
  }

  async function action(orgId: string, action: string, extra?: Record<string, unknown>) {
    setBusy(`${orgId}:${action}`);
    try {
      const res = await fetch("/api/superadmin/ecoles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, action, ...extra }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; credentials?: Credentials; directeur?: { name: string } } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Action impossible");
        return;
      }
      if (action === "regen" && json?.credentials && json.directeur) {
        setCredentials({
          name: json.directeur.name,
          phone: "",
          space: `Smart School — ${ecoles.find((e) => e.id === orgId)?.name ?? ""}`,
          credentials: json.credentials,
        });
      }
      toast.success(
        action === "suspend" ? "École suspendue — comptes bloqués immédiatement"
        : action === "reactivate" ? "École réactivée"
        : action === "regen" ? "Nouveaux identifiants générés — à partager maintenant"
        : action === "trash" ? "École en corbeille (30 jours) — restaurable"
        : action === "restore" ? "École restaurée avec ses comptes"
        : "École supprimée définitivement"
      );
      void reload();
    } finally {
      setBusy(null);
    }
  }

  async function confirmPurge() {
    if (!purgeEcole) return;
    await action(purgeEcole.id, "purge", { confirmName: purgeConfirm });
    setPurgeEcole(null);
    setPurgeConfirm("");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 lg:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Back-office SmartOne</p>
          <h1 className="text-2xl font-bold tracking-tight">Écoles</h1>
          <p className="mt-1 text-sm text-muted-foreground">Bonjour {userName} — {ecoles.length} école(s) active(s)</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={tab === "list" ? "default" : "outline"} size="sm" onClick={() => setTab("list")}>
            <School className="size-4" aria-hidden="true" /> Écoles créées
          </Button>
          <Button variant={tab === "trash" ? "default" : "outline"} size="sm" onClick={() => setTab("trash")}>
            <Trash2 className="size-4" aria-hidden="true" /> Corbeille {trash.length > 0 ? `(${trash.length})` : ""}
          </Button>
          <Button size="sm" className="bg-emerald-700 hover:bg-emerald-800" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden="true" /> Créer une école
          </Button>
          <LogoutIconButton />
        </div>
      </header>

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Chargement…</p>
      ) : tab === "list" ? (
        <div className="space-y-3">
          {ecoles.length === 0 && (
            <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Aucune école créée pour le moment.</CardContent></Card>
          )}
          {ecoles.map((e) => (
            <Card key={e.id}>
              <CardContent className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-lg font-bold">
                      <GraduationCap className="size-5 text-emerald-700" aria-hidden="true" />
                      {e.name}
                      {e.status === "SUSPENDED" ? <Badge className="bg-amber-100 text-amber-800">Suspendue</Badge> : <Badge className="bg-emerald-100 text-emerald-800">Active</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {e.neighborhood ?? "—"} · {e.eleves} élève(s) · {e.classes} classe(s) · {e.comptes} compte(s){e.suspendus > 0 ? ` · ${e.suspendus} suspendu(s)` : ""}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Directeur : <span className="font-medium text-foreground">{e.directeur?.name ?? "—"}</span>
                      {e.directeur?.email ? ` · ${e.directeur.email}` : ""}
                      {e.directeur?.lastLoginAt ? ` · dernière connexion ${new Date(e.directeur.lastLoginAt).toLocaleString("fr-FR")}` : " · jamais connecté"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.status === "ACTIVE" ? (
                    <Button size="sm" variant="outline" className="h-9 text-amber-700 hover:bg-amber-50" disabled={busy === `${e.id}:suspend`} onClick={() => void action(e.id, "suspend")}>
                      <Pause className="size-4" aria-hidden="true" /> Suspendre l&apos;école
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="h-9 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${e.id}:reactivate`} onClick={() => void action(e.id, "reactivate")}>
                      <Play className="size-4" aria-hidden="true" /> Réactiver
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="h-9 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${e.id}:regen`} onClick={() => void action(e.id, "regen")}>
                    {busy === `${e.id}:regen` ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" aria-hidden="true" />}
                    Régénérer les identifiants du directeur
                  </Button>
                  <Button size="sm" variant="outline" className="h-9 text-red-700 hover:bg-red-50" disabled={busy === `${e.id}:trash`} onClick={() => void action(e.id, "trash")}>
                    <Trash2 className="size-4" aria-hidden="true" /> Supprimer (corbeille 30 j)
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {trash.length === 0 && (
            <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">La corbeille est vide.</CardContent></Card>
          )}
          {trash.map((e) => (
            <Card key={e.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <p className="font-bold">{e.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Supprimée le {e.deletedAt ? new Date(e.deletedAt).toLocaleDateString("fr-FR") : "—"} · {e.membres} compte(s) · {e.joursRestants} jour(s) restant(s) avant suppression définitive
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" className="h-9 text-emerald-700 hover:bg-emerald-50" disabled={busy === `${e.id}:restore`} onClick={() => void action(e.id, "restore")}>
                    <ArchiveRestore className="size-4" aria-hidden="true" /> Restaurer
                  </Button>
                  <Button size="sm" variant="outline" className="h-9 text-red-700 hover:bg-red-50" onClick={() => setPurgeEcole(e)}>
                    Supprimer définitivement
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Création d'une école */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Créer une école</DialogTitle>
            <DialogDescription>
              À la validation, les identifiants du directeur sont générés automatiquement (email sur le domaine de la
              plateforme + mot de passe temporaire à changer dès la première connexion). Les enseignants et gardiens
              seront créés par le directeur depuis son onglet « Comptes ».
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ec-name">Nom de l&apos;école *</Label>
              <Input id="ec-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Ex : École Mermoz" className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ec-ville">Ville</Label>
              <Input id="ec-ville" value={form.ville} onChange={(e) => setForm((f) => ({ ...f, ville: e.target.value }))} placeholder="Ex : Dakar" className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ec-tel">Téléphone de contact</Label>
              <Input id="ec-tel" value={form.contactPhone} onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ec-email">Email de contact</Label>
              <Input id="ec-email" type="email" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ec-dirname">Nom complet du directeur *</Label>
              <Input id="ec-dirname" value={form.directeurName} onChange={(e) => setForm((f) => ({ ...f, directeurName: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ec-dirtel">Téléphone WhatsApp du directeur *</Label>
              <Input id="ec-dirtel" type="tel" value={form.directeurPhone} onChange={(e) => setForm((f) => ({ ...f, directeurPhone: e.target.value }))} placeholder="Ex : 77 123 45 67" className="h-11" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button onClick={() => void createEcole()} disabled={creating} className="bg-emerald-700 hover:bg-emerald-800">
              {creating ? <Loader2 className="size-4 animate-spin" /> : <GraduationCap className="size-4" aria-hidden="true" />}
              Créer l&apos;école et générer les identifiants
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Identifiants générés — affichés UNE seule fois */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
            <DialogDescription>
              Le mot de passe temporaire ne sera <span className="font-semibold">jamais réaffiché</span> : partagez-le
              maintenant par WhatsApp ou email, le directeur le changera à sa première connexion.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{ name: credentials.name, roleLabel: "Directeur", phone: credentials.phone, credentials: { login: credentials.credentials.login, password: credentials.credentials.password } }}
              space={credentials.space}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Suppression définitive — taper le nom de l'école */}
      <AlertDialog open={purgeEcole !== null} onOpenChange={(v) => !v && setPurgeEcole(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-red-600" aria-hidden="true" />
              Supprimer définitivement {purgeEcole?.name} ?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                <p>
                  Cette action est <span className="font-semibold text-red-700">immédiate et définitive</span>, sans
                  possibilité de récupération : élèves, classes, tuteurs, comptes, documents audio, factures
                  <span className="font-semibold text-red-700"> et le journal des scans (preuves comprises)</span> sont
                  supprimés sur-le-champ. Les comptes créés uniquement pour cette école sont également supprimés.
                </p>
                <p>Tapez le nom exact de l&apos;école pour confirmer :</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={purgeConfirm} onChange={(e) => setPurgeConfirm(e.target.value)} placeholder={purgeEcole?.name} className="h-11" />
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={purgeConfirm.trim() !== purgeEcole?.name}
              onClick={() => void confirmPurge()}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCcw className="size-4" aria-hidden="true" />}
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="pb-2 text-center text-xs text-muted-foreground">
        <Link href="/superadmin" className="underline-offset-2 hover:underline">← Retour au back-office</Link>
      </p>
    </div>
  );
}
