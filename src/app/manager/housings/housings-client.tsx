"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  Check,
  Copy,
  Crown,
  DoorOpen,
  Home,
  KeyRound,
  Mail,
  MapPin,
  MessageCircle,
  MoonStar,
  MoreVertical,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldBan,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { houseQrPayload } from "@/lib/qr";
import { cn } from "@/lib/utils";
import { INVITATION_TYPE_LABELS, MEMBER_TYPE_LABELS } from "@/lib/constants";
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

export type FamilyAccess = {
  memberId: string;
  userId: string;
  name: string;
  photo: string | null;
  phone: string;
  email: string | null;
  civility: string | null;
  type: string;
  isPrimary: boolean;
};

export type PendingInvitation = {
  id: string;
  guestName: string;
  type: string;
  startAt: string;
  endAt: string;
  usedCount: number;
  maxUses: number;
};

export type HousingCard = {
  id: string;
  name: string;
  type: string;
  qrHouseCode: string;
  qrSuspended: boolean;
  ownerName: string | null;
  ownerPhone: string | null;
  ownerEmail: string | null;
  address: string | null;
  absenceActive: boolean;
  members: FamilyAccess[];
  invitations: PendingInvitation[];
};

export type PendingResident = {
  userId: string;
  name: string;
  phone: string;
  photo: string | null;
  civility: string | null;
  logementName: string;
  type: string;
};

type Credentials = {
  login: string;
  password: string | null;
  ownerName?: string | null;
  ownerPhone?: string | null;
  ownerEmail?: string | null;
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

const TYPE_LABELS: Record<string, string> = {
  VILLA: "Villa",
  APPARTEMENT: "Appartement",
};

const CIVILITY_LABELS: Record<string, string> = { MME: "Madame", MR: "Monsieur" };

/** Numéro au format wa.me (sans « + »). */
function waDigits(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 9 ? digits : null;
}

function credentialsMessage(params: {
  housingName: string;
  residenceName: string;
  ownerName: string | null;
  civility: string | null;
  credentials: Credentials;
}): string {
  const { housingName, residenceName, ownerName, civility, credentials } = params;
  const greeting = civility === "MME" ? "Madame" : civility === "MR" ? "Monsieur" : "";
  const who = [greeting, ownerName ?? ""].filter(Boolean).join(" ");
  const lines = [
    who ? `Bonjour ${who} !` : "Bonjour !",
    ``,
    `Voici vos identifiants SmartOne pour ${housingName} (${residenceName}) :`,
    `Identifiant de connexion : ${credentials.login}`,
    credentials.password ? `Mot de passe : ${credentials.password}` : `Mot de passe : déjà défini (utilisez « Mot de passe oublié » ou contactez le syndic)`,
    ``,
    `Connectez-vous sur https://smart-one.pro puis présenterez votre QR personnel à la guérite à chaque entrée et sortie.`,
    ``,
    `— Le syndic de ${residenceName}`,
  ];
  return lines.join("\n");
}

// ═══════════════ Dialog d'identifiants partageables ═══════════════

function CredentialsDialog({
  credentials,
  onClose,
  housingName,
  residenceName,
  civility,
  whatsappSent,
}: {
  credentials: Credentials | null;
  onClose: () => void;
  housingName: string;
  residenceName: string;
  civility: string | null;
  whatsappSent?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  if (!credentials) return null;
  const message = credentialsMessage({ housingName, residenceName, ownerName: credentials.ownerName ?? null, civility, credentials });
  const wa = waDigits(credentials.ownerPhone ?? null);
  const mail = credentials.ownerEmail ?? null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-emerald-600" />
            Identifiants du propriétaire
          </DialogTitle>
          <DialogDescription>
            Partagez ces accès à {credentials.ownerName ?? "la personne"} pour qu&apos;elle se connecte et
            présente son QR personnel à la guérite.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-xl border bg-muted/40 p-4 space-y-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Identifiant</p>
              <p className="font-mono text-sm font-semibold">{credentials.login}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Mot de passe</p>
              <p className="font-mono text-sm font-semibold">{credentials.password ?? "déjà défini"}</p>
            </div>
          </div>
          {whatsappSent && (
            <p className="flex items-center gap-1.5 text-xs text-emerald-700">
              <BadgeCheck className="h-3.5 w-3.5" />
              Envoyé automatiquement sur WhatsApp du propriétaire (si le numéro WhatsApp est actif).
            </p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button
              asChild={Boolean(wa)}
              disabled={!wa}
              className="h-11 bg-[#25D366] font-semibold text-white hover:bg-[#1fb857]"
              onClick={
                wa
                  ? undefined
                  : () => toast.error("Numéro de téléphone manquant pour WhatsApp.")
              }
            >
              {wa ? (
                <a href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="flex w-full items-center justify-center gap-1.5">
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </a>
              ) : (
                <>
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </>
              )}
            </Button>
            <Button
              variant="outline"
              className="h-11 font-semibold"
              disabled={!mail}
              onClick={() => {
                if (!mail) {
                  toast.error("Ajoutez un email au propriétaire pour le partage par email.");
                  return;
                }
                window.location.href = `mailto:${mail}?subject=${encodeURIComponent(
                  "Vos identifiants SmartOne"
                )}&body=${encodeURIComponent(message)}`;
              }}
            >
              <Mail className="mr-1.5 h-4 w-4" />
              Email
            </Button>
            <Button
              variant="outline"
              className="h-11 font-semibold"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message);
                  setCopied(true);
                  toast.success("Identifiants copiés dans le presse-papiers.");
                  window.setTimeout(() => setCopied(false), 2000);
                } catch {
                  toast.error("Copie impossible — sélectionnez le texte manuellement.");
                }
              }}
            >
              {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
              Copier
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            WhatsApp ouvre une conversation pré-remplie avec le numéro {credentials.ownerPhone ?? "—"} : vous
            gardez la main avant l&apos;envoi.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={onClose} className="w-full bg-emerald-600 text-white hover:bg-emerald-700">
            Terminé
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════ Composant principal ═══════════════

export function HousingsClient({
  housings,
  pendingResidents,
  residenceName,
}: {
  housings: HousingCard[];
  pendingResidents: PendingResident[];
  residenceName: string;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  // Création
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addName, setAddName] = useState("");
  const [addType, setAddType] = useState("VILLA");
  const [addAddress, setAddAddress] = useState("");
  const [addCivility, setAddCivility] = useState("MME");
  const [addOwnerName, setAddOwnerName] = useState("");
  const [addOwnerPhone, setAddOwnerPhone] = useState("");
  const [addOwnerEmail, setAddOwnerEmail] = useState("");
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [credentialsMeta, setCredentialsMeta] = useState<{
    housingName: string;
    civility: string | null;
    whatsappSent: boolean;
  }>({ housingName: "", civility: null, whatsappSent: false });

  // Modification des informations
  const [editId, setEditId] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState("VILLA");
  const [editAddress, setEditAddress] = useState("");
  const [editCivility, setEditCivility] = useState<string>("MME");
  const [editOwnerName, setEditOwnerName] = useState("");
  const [editOwnerPhone, setEditOwnerPhone] = useState("");
  const [editOwnerEmail, setEditOwnerEmail] = useState("");

  const editing = housings.find((h) => h.id === editId) ?? null;

  async function addHousing() {
    const name = addName.trim();
    if (!name) {
      toast.error("Veuillez saisir un nom de logement.");
      return;
    }
    if (!addOwnerName.trim()) {
      toast.error("Veuillez saisir le nom du propriétaire (ou locataire).");
      return;
    }
    if (!addOwnerPhone.trim()) {
      toast.error("Veuillez saisir le numéro de téléphone du propriétaire.");
      return;
    }
    setAddBusy(true);
    const res = await callApi("/api/manager/housings", "POST", {
      name,
      type: addType,
      address: addAddress.trim() || undefined,
      civility: addCivility,
      ownerName: addOwnerName.trim(),
      ownerPhone: addOwnerPhone.trim(),
      ownerEmail: addOwnerEmail.trim() || undefined,
    });
    setAddBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const creds = (res.data?.credentials ?? null) as Credentials | null;
    toast.success(`Logement « ${name} » créé avec le compte de ${addOwnerName.trim()}.`);
    setAddOpen(false);
    setAddName("");
    setAddType("VILLA");
    setAddAddress("");
    setAddCivility("MME");
    setAddOwnerName("");
    setAddOwnerPhone("");
    setAddOwnerEmail("");
    setCredentialsMeta({ housingName: name, civility: addCivility, whatsappSent: true });
    setCredentials(creds);
    router.refresh();
  }

  function openEdit(housing: HousingCard) {
    setEditId(housing.id);
    setEditName(housing.name);
    setEditType(housing.type);
    setEditAddress(housing.address ?? "");
    setEditCivility(housing.members.find((m) => m.isPrimary)?.civility ?? "MME");
    setEditOwnerName(housing.ownerName ?? "");
    setEditOwnerPhone(housing.ownerPhone ?? "");
    setEditOwnerEmail(housing.ownerEmail ?? "");
  }

  async function saveEdit() {
    if (!editId) return;
    setEditBusy(true);
    const res = await callApi("/api/manager/housings", "PATCH", {
      id: editId,
      action: "update",
      name: editName,
      type: editType,
      address: editAddress,
      civility: editCivility,
      ownerName: editOwnerName,
      ownerPhone: editOwnerPhone,
      ownerEmail: editOwnerEmail,
    });
    setEditBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Informations du logement mises à jour.");
    setEditId(null);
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

  async function toggleSuspend(housing: HousingCard, suspended: boolean) {
    setBusyId(housing.id);
    const res = await callApi("/api/manager/housings", "PATCH", {
      id: housing.id,
      action: "suspend",
      suspended,
    });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      suspended
        ? `Accès suspendu : les QR des membres, invités et personnel de « ${housing.name} » sont refusés à la guérite.`
        : `Accès rétabli pour « ${housing.name} ».`
    );
    router.refresh();
  }

  async function shareCredentials(housing: HousingCard) {
    setBusyId(housing.id);
    const res = await callApi("/api/manager/housings", "PATCH", { id: housing.id, action: "password" });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const creds = (res.data?.credentials ?? null) as Credentials | null;
    const primary = housing.members.find((m) => m.isPrimary);
    setCredentialsMeta({
      housingName: housing.name,
      civility: primary?.civility ?? null,
      whatsappSent: true,
    });
    setCredentials(creds);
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

  async function validateResident(userId: string, action: "approve" | "deny") {
    const res = await callApi("/api/manager/residents", "PATCH", { userId, action });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(action === "approve" ? "Résident validé — son QR est actif." : "Inscription refusée.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Résidents en attente de validation */}
      {pendingResidents.length > 0 && (
        <Card className="border-amber-300 bg-amber-50">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-amber-900">
              <UserCheck className="h-5 w-5" />
              {pendingResidents.length} inscription{pendingResidents.length > 1 ? "s" : ""} à valider
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {pendingResidents.map((r) => (
              <div key={r.userId} className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <UserAvatar name={r.name} photo={r.photo} color={colorForId(r.userId)} className="h-9 w-9" />
                  <div>
                    <p className="text-sm font-semibold text-stone-900">
                      {r.civility === "MME" ? "Mme " : r.civility === "MR" ? "M. " : ""}
                      {r.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {r.phone} · {r.logementName} · {MEMBER_TYPE_LABELS[r.type] ?? r.type}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    className="bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() => validateResident(r.userId, "approve")}
                  >
                    <UserCheck className="mr-1 h-3.5 w-3.5" />
                    Valider
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-red-200 text-red-600 hover:bg-red-50"
                    onClick={() => validateResident(r.userId, "deny")}
                  >
                    <UserX className="mr-1 h-3.5 w-3.5" />
                    Refuser
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Logements</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chaque card représente un logement : propriétaire, contacts, QR guérite, identifiants et accès famille.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="bg-emerald-600 text-white hover:bg-emerald-700">
          <Plus className="mr-1.5 h-4 w-4" />
          Ajouter un logement
        </Button>
      </div>

      {housings.length === 0 ? (
        <Card className="p-10 text-center">
          <DoorOpen className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <h2 className="mt-3 font-semibold">Aucun logement</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Créez votre premier logement : le compte du propriétaire, ses identifiants et son QR guérite
            seront générés automatiquement.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {housings.map((housing) => {
            const primary = housing.members.find((m) => m.isPrimary);
            const family = housing.members.filter((m) => !m.isPrimary);
            return (
              <Card key={housing.id} className="flex flex-col gap-4 p-6">
                <CardHeader className="flex flex-row items-start justify-between gap-2 p-0">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-lg">{housing.name}</CardTitle>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="border-stone-300 bg-stone-100 text-stone-700">
                        {TYPE_LABELS[housing.type] ?? housing.type}
                      </Badge>
                      {housing.absenceActive && <StatusBadge status="AWAY" label="Mode absent" />}
                      {housing.qrSuspended && (
                        <Badge className="border-red-200 bg-red-100 text-red-800">
                          <ShieldBan className="mr-1 h-3 w-3" />
                          Accès suspendu
                        </Badge>
                      )}
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Actions pour ${housing.name}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(housing)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Modifier les informations
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void shareCredentials(housing)} disabled={busyId === housing.id}>
                        <KeyRound className="mr-2 h-4 w-4" />
                        Nouveaux identifiants (partage)
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={(e) => e.preventDefault()}
                        disabled={busyId === housing.id}
                      >
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <span className="flex w-full items-center">
                              <Trash2 className="mr-2 h-4 w-4" />
                              Supprimer le logement
                            </span>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Supprimer « {housing.name} » ?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Le logement, son QR Maison et toutes les données rattachées seront définitivement
                                supprimés : accès famille, scans guérite, factures, commandes, réservations,
                                personnel. Les comptes SmartOne des membres sont conservés mais détachés.
                                Cette action est irréversible.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Annuler</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-red-600 text-white hover:bg-red-700"
                                onClick={() => deleteHousing(housing.id)}
                              >
                                Supprimer définitivement
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </CardHeader>

                <CardContent className="space-y-4 p-0">
                  {/* Propriétaire / locataire */}
                  <div className="rounded-xl border bg-muted/40 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Propriétaire / locataire
                    </p>
                    {primary ? (
                      <div className="mt-2 space-y-1.5">
                        <p className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                          <span>
                            {primary.civility === "MME" ? "Mme " : primary.civility === "MR" ? "M. " : ""}
                            {housing.ownerName ?? primary.name}
                          </span>
                          {primary.civility && (
                            <Badge variant="outline" className="border-stone-300 bg-white text-stone-600">
                              {CIVILITY_LABELS[primary.civility] ?? primary.civility}
                            </Badge>
                          )}
                        </p>
                        {primary.phone && (
                          <a
                            href={`https://wa.me/${waDigits(primary.phone) ?? ""}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-sm text-stone-700 hover:text-emerald-700"
                          >
                            <Phone className="h-3.5 w-3.5 text-stone-400" />
                            {primary.phone}
                          </a>
                        )}
                        {primary.email && (
                          <p className="flex items-center gap-1.5 truncate text-sm text-stone-700">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                            <span className="truncate">{primary.email}</span>
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Aucun compte propriétaire rattaché — complétez via « Modifier les informations ».
                      </p>
                    )}
                    {housing.address && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-stone-600">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
                        {housing.address}
                      </p>
                    )}
                  </div>

                  {/* QR guérite */}
                  <div className="rounded-xl border bg-muted/40 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      QR guérite — QR Maison
                    </p>
                    <div className="mt-3 flex items-start gap-4">
                      <QrImage value={houseQrPayload(housing.qrHouseCode)} size={110} className="bg-white p-1" />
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
                            <Button variant="outline" size="sm" disabled={busyId === housing.id} className="justify-start gap-1.5 text-xs">
                              <RefreshCw className={cn("h-3.5 w-3.5", busyId === housing.id && "animate-spin")} />
                              Régénérer
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Régénérer le QR Maison ?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Un nouveau code sera généré pour « {housing.name} » et l&apos;ancien QR collé
                                sur la porte deviendra immédiatement invalide. Pensez à remplacer
                                l&apos;autocollant sur la porte.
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
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === housing.id}
                          onClick={() => toggleSuspend(housing, !housing.qrSuspended)}
                          className={cn(
                            "justify-start gap-1.5 text-xs",
                            housing.qrSuspended && "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          )}
                        >
                          {housing.qrSuspended ? (
                            <>
                              <PlayCircle className="h-3.5 w-3.5" />
                              Réactiver l&apos;accès
                            </>
                          ) : (
                            <>
                              <PauseCircle className="h-3.5 w-3.5" />
                              Suspendre le QR
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                    {housing.qrSuspended && (
                      <p className="mt-2 text-xs font-medium text-red-700">
                        Accès suspendu : tout passage (membres, invités, personnel) est refusé à la guérite.
                      </p>
                    )}
                  </div>

                  {/* Accès famille créés par le propriétaire */}
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <Users className="h-3.5 w-3.5" />
                      Accès créés par le propriétaire ({housing.members.length})
                    </p>
                    {housing.members.length === 0 ? (
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        Le propriétaire créera ici les accès de sa famille depuis son espace.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {housing.members.map((m) => (
                          <li key={m.memberId} className="flex items-center gap-3 rounded-lg border bg-white p-2">
                            <UserAvatar name={m.name} photo={m.photo} color={colorForId(m.userId)} className="h-8 w-8 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-stone-900">
                                {m.name}
                                {m.isPrimary && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Propriétaire principal" />}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {MEMBER_TYPE_LABELS[m.type] ?? m.type} · {m.phone}
                              </p>
                            </div>
                            {m.isPrimary && (
                              <Badge variant="outline" className="shrink-0 border-amber-200 bg-amber-50 text-amber-800">
                                Principal
                              </Badge>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {family.length === 0 && housing.members.length > 0 && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Aucun accès famille pour le moment.
                      </p>
                    )}
                  </div>

                  {/* Invitations actives */}
                  {housing.invitations.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Invitations actives ({housing.invitations.length})
                      </p>
                      <ul className="mt-2 space-y-1">
                        {housing.invitations.slice(0, 4).map((i) => (
                          <li key={i.id} className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-1.5 text-xs">
                            <span className="truncate font-medium text-stone-800">{i.guestName}</span>
                            <span className="shrink-0 text-muted-foreground">
                              {INVITATION_TYPE_LABELS[i.type] ?? i.type} · {i.usedCount}/{i.maxUses}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Partage des identifiants */}
                  {primary && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full justify-center gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      disabled={busyId === housing.id}
                      onClick={() => void shareCredentials(housing)}
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Partager les identifiants (WhatsApp / Email)
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Dialog de création */}
      <Dialog open={addOpen} onOpenChange={(open) => !open && setAddOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Nouveau logement</DialogTitle>
            <DialogDescription>
              Le compte du propriétaire est créé automatiquement avec ses identifiants (à partager par
              WhatsApp ou email) et son QR guérite.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="housing-name">Nom du logement *</Label>
                <Input id="housing-name" placeholder="Ex : Villa 12, Appartement B3" value={addName} onChange={(e) => setAddName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Type *</Label>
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
            <div className="space-y-2">
              <Label htmlFor="housing-address">Adresse</Label>
              <Input id="housing-address" placeholder="Ex : Villa 12, allée des baobabs, Almadies" value={addAddress} onChange={(e) => setAddAddress(e.target.value)} />
            </div>
            <div className="rounded-xl border bg-muted/40 p-4 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Propriétaire ou locataire
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[130px_1fr]">
                <div className="space-y-2">
                  <Label>Civilité *</Label>
                  <Select value={addCivility} onValueChange={setAddCivility}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MME">Madame</SelectItem>
                      <SelectItem value="MR">Monsieur</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="owner-name">Nom et prénom *</Label>
                  <Input id="owner-name" placeholder="Ex : Aminata Diop" value={addOwnerName} onChange={(e) => setAddOwnerName(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="owner-phone">Numéro de téléphone (WhatsApp) *</Label>
                <Input id="owner-phone" type="tel" inputMode="tel" placeholder="Ex : 77 123 45 67" value={addOwnerPhone} onChange={(e) => setAddOwnerPhone(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="owner-email">Email de connexion (optionnel)</Label>
                <Input id="owner-email" type="email" placeholder="Ex : aminata.diop@gmail.com" value={addOwnerEmail} onChange={(e) => setAddOwnerEmail(e.target.value)} />
                <p className="text-xs text-muted-foreground">
                  Optionnel : sans email, un identifiant de connexion est généré automatiquement (nom@smart-one.pro).
                </p>
              </div>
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

      {/* Dialog de modification */}
      <Dialog open={editId !== null} onOpenChange={(open) => !open && setEditId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Modifier « {editing?.name ?? ""} »</DialogTitle>
            <DialogDescription>
              Les modifications sont synchronisées avec le compte du propriétaire principal.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Nom du logement</Label>
                <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={editType} onValueChange={setEditType}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="VILLA">Villa</SelectItem>
                    <SelectItem value="APPARTEMENT">Appartement</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-address">Adresse</Label>
              <Input id="edit-address" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
            </div>
            <div className="rounded-xl border bg-muted/40 p-4 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Propriétaire ou locataire
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[130px_1fr]">
                <div className="space-y-2">
                  <Label>Civilité</Label>
                  <Select value={editCivility} onValueChange={setEditCivility}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MME">Madame</SelectItem>
                      <SelectItem value="MR">Monsieur</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-owner-name">Nom et prénom</Label>
                  <Input id="edit-owner-name" value={editOwnerName} onChange={(e) => setEditOwnerName(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-owner-phone">Numéro de téléphone</Label>
                <Input id="edit-owner-phone" type="tel" inputMode="tel" value={editOwnerPhone} onChange={(e) => setEditOwnerPhone(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-owner-email">Email de connexion</Label>
                <Input id="edit-owner-email" type="email" value={editOwnerEmail} onChange={(e) => setEditOwnerEmail(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditId(null)}>
              Annuler
            </Button>
            <Button onClick={saveEdit} disabled={editBusy} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {editBusy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog d'identifiants */}
      <CredentialsDialog
        credentials={credentials}
        onClose={() => setCredentials(null)}
        housingName={credentialsMeta.housingName}
        residenceName={residenceName}
        civility={credentialsMeta.civility}
        whatsappSent={credentialsMeta.whatsappSent}
      />

      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <MoonStar className="h-3.5 w-3.5" />
        Le mode absent est activé par les résidents depuis leur application : le syndic le voit ici en lecture seule.
      </p>
      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Home className="h-3.5 w-3.5" />
        Les accès famille sont créés par le propriétaire depuis son espace « Mon logement » et apparaissent
        automatiquement sur sa card.
      </p>
    </div>
  );
}
