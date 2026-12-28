"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  DoorOpen,
  MoonStar,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { houseQrPayload } from "@/lib/qr";
import { cn } from "@/lib/utils";
import { QrDownloadButton, QrImage } from "@/components/smartone/QrImage";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type HousingMember = {
  userId: string;
  name: string;
  photo: string | null;
  type: string;
  isPrimary: boolean;
};

export type HousingCard = {
  id: string;
  name: string;
  type: string;
  qrHouseCode: string;
  absenceActive: boolean;
  members: HousingMember[];
};

async function callApi(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: json.error ?? "Une erreur est survenue" };
  return { ok: true };
}

const TYPE_LABELS: Record<string, string> = {
  VILLA: "Villa",
  APPARTEMENT: "Appartement",
};

export function HousingsClient({ housings }: { housings: HousingCard[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState("");
  const [addType, setAddType] = useState("VILLA");
  const [addBusy, setAddBusy] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  async function addHousing() {
    const name = addName.trim();
    if (!name) {
      toast.error("Veuillez saisir un nom de logement.");
      return;
    }
    setAddBusy(true);
    const res = await callApi("/api/manager/housings", "POST", { name, type: addType });
    setAddBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Logement « ${name} » créé avec son QR Maison.`);
    setAddName("");
    setAddType("VILLA");
    setAddOpen(false);
    router.refresh();
  }

  async function renameHousing() {
    if (!renameId) return;
    const name = renameValue.trim();
    if (!name) {
      toast.error("Veuillez saisir un nom de logement.");
      return;
    }
    const res = await callApi("/api/manager/housings", "PATCH", { id: renameId, name });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Logement renommé.");
    setRenameId(null);
    router.refresh();
  }

  async function regenerateQr(id: string) {
    setBusyId(id);
    const res = await callApi("/api/manager/housings", "PATCH", { id, action: "regenerate" });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.warning("QR Maison régénéré. L'ancien QR devient immédiatement invalide.");
    router.refresh();
  }

  async function deleteHousing(id: string) {
    setBusyId(id);
    const res = await callApi(`/api/manager/housings?id=${encodeURIComponent(id)}`, "DELETE");
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Logement supprimé.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Logements</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Villas et appartements de la résidence, avec leur QR Maison à coller sur la porte.
          </p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" />
              Ajouter un logement
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nouveau logement</DialogTitle>
              <DialogDescription>
                Un QR Maison unique sera automatiquement généré pour ce logement.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="housing-name">Nom du logement</Label>
                <Input
                  id="housing-name"
                  placeholder="Ex : Villa 12, Appartement B3"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={addType} onValueChange={setAddType}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choisir un type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="VILLA">Villa</SelectItem>
                    <SelectItem value="APPARTEMENT">Appartement</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddOpen(false)}>
                Annuler
              </Button>
              <Button onClick={addHousing} disabled={addBusy} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {addBusy ? "Création…" : "Créer le logement"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {housings.length === 0 ? (
        <Card className="p-10 text-center">
          <DoorOpen className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <h2 className="mt-3 font-semibold">Aucun logement</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Créez votre premier logement pour que les résidents puissent s&apos;y rattacher
            et recevoir leur QR Maison.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {housings.map((housing) => (
            <Card key={housing.id} className="flex flex-col gap-4 p-6">
              <CardHeader className="flex flex-row items-start justify-between gap-2 p-0">
                <div className="min-w-0">
                  <CardTitle className="truncate text-lg">{housing.name}</CardTitle>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="border-stone-300 bg-stone-100 text-stone-700">
                      {TYPE_LABELS[housing.type] ?? housing.type}
                    </Badge>
                    {housing.absenceActive && <StatusBadge status="AWAY" label="Mode absent" />}
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Actions pour ${housing.name}`}>
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameId(housing.id);
                        setRenameValue(housing.name);
                      }}
                    >
                      <Pencil className="mr-2 h-4 w-4" />
                      Renommer
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={housing.members.length > 0}
                          onSelect={(e) => e.preventDefault()}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Supprimer
                        </DropdownMenuItem>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Supprimer ce logement ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Le logement « {housing.name} » et son QR Maison seront définitivement
                            supprimés. Cette action est irréversible.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => deleteHousing(housing.id)}
                          >
                            Supprimer
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>

              <CardContent className="space-y-4 p-0">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Résidents du logement
                  </p>
                  {housing.members.length === 0 ? (
                    <p className="mt-1.5 text-sm text-muted-foreground">Aucun membre rattaché.</p>
                  ) : (
                    <div className="mt-2 flex items-center gap-3">
                      <div className="flex -space-x-2">
                        {housing.members.slice(0, 5).map((m) => (
                          <span
                            key={m.userId}
                            title={`${m.name}${m.isPrimary ? " (principal)" : ""}`}
                            className="rounded-full ring-2 ring-background"
                          >
                            <UserAvatar
                              name={m.name}
                              photo={m.photo}
                              color={colorForId(m.userId)}
                              className="h-8 w-8"
                            />
                          </span>
                        ))}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {housing.members.length} membre{housing.members.length > 1 ? "s" : ""}
                      </span>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border bg-muted/40 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    QR Maison — à coller sur la porte
                  </p>
                  <div className="mt-3 flex items-start gap-4">
                    <QrImage value={houseQrPayload(housing.qrHouseCode)} size={120} className="bg-white p-1" />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <code className="truncate rounded bg-background px-2 py-1 font-mono text-xs">
                        {housing.qrHouseCode}
                      </code>
                      <QrDownloadButton
                        value={houseQrPayload(housing.qrHouseCode)}
                        filename={`qr-maison-${housing.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`}
                      />
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyId === housing.id}
                            className={cn("justify-start gap-1.5 text-xs")}
                          >
                            <RefreshCw className={cn("h-3.5 w-3.5", busyId === housing.id && "animate-spin")} />
                            Régénérer
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Régénérer le QR Maison ?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Un nouveau code sera généré pour « {housing.name} » et l&apos;ancien
                              QR collé sur la porte deviendra immédiatement invalide. Pensez à
                              remplacer l&apos;autocollant sur la porte.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-amber-600 text-white hover:bg-amber-700"
                              onClick={() => regenerateQr(housing.id)}
                            >
                              Régénérer le QR
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                </div>

                {housing.members.length > 0 && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Suppression impossible tant que des membres sont rattachés.
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Renommage */}
      <Dialog open={renameId !== null} onOpenChange={(open) => !open && setRenameId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Renommer le logement</DialogTitle>
            <DialogDescription>Le QR Maison reste inchangé.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="rename-housing">Nouveau nom</Label>
            <Input
              id="rename-housing"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameId(null)}>
              Annuler
            </Button>
            <Button onClick={renameHousing} className="bg-emerald-600 text-white hover:bg-emerald-700">
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <MoonStar className="h-3.5 w-3.5" />
        Le mode absent est activé par les résidents depuis leur application : le syndic le voit ici en lecture seule.
      </p>
    </div>
  );
}
