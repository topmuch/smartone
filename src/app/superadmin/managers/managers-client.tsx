"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BadgeCheck, Building2, KeyRound, Phone, Plus, UserCog, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime, formatPhone } from "@/lib/utils";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type ManagerRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  isVerified: boolean;
  createdAt: string;
  residenceId: string | null;
  residenceName: string | null;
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

export function ManagersClient({
  managers,
  residences,
}: {
  managers: ManagerRow[];
  residences: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [assignOpen, setAssignOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [residenceId, setResidenceId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    roleLabel: string;
    email: string | null;
    credentials: { login: string; password: string } | null;
    residenceName: string;
  } | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; managers: ManagerRow[] }>();
    for (const m of managers) {
      const key = m.residenceId ?? "none";
      const entry = map.get(key) ?? { label: m.residenceName ?? "Non rattaché", managers: [] };
      entry.managers.push(m);
      map.set(key, entry);
    }
    return [...map.values()];
  }, [managers]);

  async function assignManager() {
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || trimmedPhone.replace(/\D/g, "").length < 9 || !residenceId) {
      toast.error("Veuillez saisir un nom, un téléphone valide et choisir une résidence.");
      return;
    }
    setAssigning(true);
    const res = await callApi("/api/superadmin/managers", "POST", {
      name: trimmedName,
      phone: trimmedPhone,
      email: email.trim() || undefined,
      residenceId,
    });
    setAssigning(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const residenceLabel = residences.find((r) => r.id === residenceId)?.name ?? "";
    toast.success(
      res.data?.created
        ? `Syndic créé et rattaché à ${residenceLabel}.`
        : `Compte existant promu syndic de ${residenceLabel}. Il a été notifié.`
    );
    const creds = (res.data?.credentials ?? null) as { login: string; password: string } | null;
    const managerInfo = (res.data?.manager ?? null) as { name: string; phone: string; email: string | null } | null;
    if (managerInfo) {
      setCredentials({
        name: managerInfo.name,
        phone: managerInfo.phone,
        email: managerInfo.email,
        roleLabel: "Syndic",
        credentials: creds,
        residenceName: residenceLabel,
      });
    }
    setName("");
    setPhone("");
    setEmail("");
    setResidenceId("");
    setAssignOpen(false);
    router.refresh();
  }

  async function unassign(userId: string) {
    setBusyId(userId);
    const res = await callApi("/api/superadmin/managers", "PATCH", { userId, action: "unassign" });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Le compte est redevenu un compte résident.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Gestionnaires</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Nommez les syndics de chaque résidence. Ils accèdent à leur back-office /manager.
          </p>
        </div>
        <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
          <DialogTrigger asChild>
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={residences.length === 0}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Nommer un syndic
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nommer un syndic</DialogTitle>
              <DialogDescription>
                Si le numéro correspond à un compte existant (résident, directeur
                d'école…), il est promu syndic de la résidence choisie et conserve
                ses autres espaces. Les identifiants de connexion sont générés si
                le compte n'en a pas encore.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="manager-name">Nom complet</Label>
                <Input
                  id="manager-name"
                  placeholder="Ex : Awa Ndiaye"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manager-phone">Téléphone (WhatsApp)</Label>
                <Input
                  id="manager-phone"
                  inputMode="tel"
                  placeholder="Ex : 78 456 12 34"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manager-email">Email de connexion (optionnel — généré si vide)</Label>
                <Input
                  id="manager-email"
                  type="email"
                  placeholder="Ex : awa@exemple.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Résidence</Label>
                <Select value={residenceId} onValueChange={setResidenceId}>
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
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignOpen(false)}>
                Annuler
              </Button>
              <Button onClick={assignManager} disabled={assigning} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {assigning ? "Attribution…" : "Nommer syndic"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {residences.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Créez d&apos;abord une résidence dans l&apos;onglet Résidences pour pouvoir nommer un
          syndic.
        </p>
      )}

      {managers.length === 0 ? (
        <Card className="p-10 text-center">
          <UserCog className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <h2 className="mt-3 font-semibold">Aucun syndic nommé</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Nommez un syndic par résidence : il gérera logements, résidents, gardiens et annonces.
          </p>
        </Card>
      ) : (
        grouped.map((group) => (
          <Card key={group.label}>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="h-4.5 w-4.5 text-emerald-700" />
                {group.label}
              </CardTitle>
              <span className="text-sm text-muted-foreground">
                {group.managers.length} syndic{group.managers.length > 1 ? "s" : ""}
              </span>
            </CardHeader>
            <CardContent className="space-y-3">
              {group.managers.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar name={m.name} color={colorForId(m.id)} className="h-10 w-10 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{m.name}</p>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Phone className="h-3 w-3" />
                        {formatPhone(m.phone)}
                        {m.email ? <span className="truncate">· {m.email}</span> : null}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Nommé le {formatDateTime(m.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {m.isVerified && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        <BadgeCheck className="h-3 w-3" />
                        Actif
                      </span>
                    )}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === m.id}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <UserMinus className="mr-1.5 h-4 w-4" />
                          Retirer le rôle
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Retirer le rôle de syndic ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            {m.name} perdra l&apos;accès au back-office syndic et redeviendra un
                            compte résident. Il sera notifié du changement.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => unassign(m.id)}
                          >
                            Retirer le rôle
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}

      {/* Identifiants générés — affichés une fois, partageables */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-700" /> Syndic nommé
            </DialogTitle>
            <DialogDescription>
              {credentials?.credentials
                ? `Transmettez ces identifiants à ${credentials.name} (syndic de ${credentials.residenceName}) par WhatsApp ou email.`
                : `${credentials?.name} a déjà un mot de passe : son compte existant a simplement été promu syndic de ${credentials?.residenceName}.`}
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
              space={`Smart Cité — résidence ${credentials.residenceName}`}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
