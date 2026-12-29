"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BadgeCheck, KeyRound, Phone, Plus, PowerOff, Power, Shield, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { formatPhone } from "@/lib/utils";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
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

export type GuardRow = {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  isVerified: boolean;
  createdAt: string;
};

async function callApi(
  url: string,
  method: "POST" | "PATCH",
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

export function GuardsClient({ guards }: { guards: GuardRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    credentials: { login: string; password: string } | null;
  } | null>(null);

  async function addGuard() {
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || trimmedPhone.replace(/\D/g, "").length < 9) {
      toast.error("Veuillez saisir un nom et un numéro de téléphone valide.");
      return;
    }
    setBusy(true);
    const res = await callApi("/api/manager/guards", "POST", { name: trimmedName, phone: trimmedPhone });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const creds = (res.data?.credentials ?? null) as { login: string; password: string } | null;
    if (creds) {
      setCredentials({ name: trimmedName, phone: trimmedPhone, credentials: creds });
    } else {
      toast.success(`Gardien « ${trimmedName} » ajouté. Son compte existant a été converti (mot de passe conservé).`);
    }
    setName("");
    setPhone("");
    setOpen(false);
    router.refresh();
  }

  async function toggleGuard(userId: string, action: "activate" | "deactivate") {
    setBusyId(userId);
    const res = await callApi("/api/manager/guards", "PATCH", { userId, action });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(action === "activate" ? "Gardien réactivé." : "Gardien désactivé.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Gardiens</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Les gardiens de votre résidence utilisent le scanner d&apos;accès sur leur téléphone.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" />
              Ajouter un gardien
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nouveau gardien</DialogTitle>
              <DialogDescription>
                Le système génère les identifiants de connexion du gardien
                (email + mot de passe) : transmettez-les par WhatsApp. Il accède
                ensuite au scanner d&apos;accès de la résidence.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guard-name">Nom complet</Label>
                <Input
                  id="guard-name"
                  placeholder="Ex : Mamadou Diallo"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="guard-phone">Téléphone (WhatsApp)</Label>
                <Input
                  id="guard-phone"
                  inputMode="tel"
                  placeholder="Ex : 77 123 45 67"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button onClick={addGuard} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {busy ? "Ajout…" : "Ajouter le gardien"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4.5 w-4.5 text-emerald-700" />
            Équipe de garde
          </CardTitle>
          <span className="text-sm text-muted-foreground">
            {guards.length} gardien{guards.length > 1 ? "s" : ""}
          </span>
        </CardHeader>
        <CardContent className="space-y-3">
          {guards.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              Aucun gardien enregistré. Ajoutez vos vigiles pour qu&apos;ils puissent scanner les
              QR codes à l&apos;entrée de la résidence.
            </p>
          ) : (
            guards.map((g) => (
              <div
                key={g.id}
                className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar name={g.name} color={colorForId(g.id)} className="h-10 w-10 shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{g.name}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3" />
                      {formatPhone(g.phone)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {g.isVerified ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      <BadgeCheck className="h-3 w-3" />
                      Actif
                    </span>
                  ) : (
                    <StatusBadge status="EXPIRED" label="Désactivé" />
                  )}
                  {g.isVerified ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === g.id}
                          className="text-amber-700 hover:bg-amber-50 hover:text-amber-800"
                        >
                          <PowerOff className="mr-1.5 h-4 w-4" />
                          Désactiver
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Désactiver {g.name} ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Le gardien ne pourra plus se connecter au scanner tant que son compte
                            est désactivé. Vous pourrez le réactiver à tout moment.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-amber-600 text-white hover:bg-amber-700"
                            onClick={() => toggleGuard(g.id, "deactivate")}
                          >
                            Désactiver
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === g.id}
                      onClick={() => toggleGuard(g.id, "activate")}
                      className="text-emerald-700 hover:bg-emerald-50"
                    >
                      <Power className="mr-1.5 h-4 w-4" />
                      Réactiver
                    </Button>
                  )}
                  {!g.isVerified && <ShieldOff className="hidden h-4 w-4 text-stone-300 sm:block" />}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Identifiants générés — affichés une fois, partageables */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-700" /> Gardien ajouté
            </DialogTitle>
            <DialogDescription>
              Transmettez ces identifiants à {credentials?.name} par WhatsApp : il se connecte sur
              smartone.qrtags.pro avec cet email et ce mot de passe.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: "Gardien",
                phone: credentials.phone,
                credentials: credentials.credentials,
              }}
              space="Smart Cité — guérite"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
