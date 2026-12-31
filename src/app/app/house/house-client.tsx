"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, LogIn, LogOut, MoonStar, ScanLine, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { QrDownloadButton, QrImage } from "@/components/smartone/QrImage";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { MEMBER_TYPES, MEMBER_TYPE_LABELS, STAFF_TYPES, STAFF_TYPE_LABELS } from "@/lib/constants";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";

export type MemberPresence = {
  memberId: string;
  userId: string;
  name: string;
  type: string;
  isPrimary: boolean;
  photo: string | null;
  status: string;
  lastScanAt: string | null;
  lastDirection: string | null;
  // Sécurité des enfants — règle de sortie accompagnée :
  dateNaissance: string | null;
  sortieSeuleAutorisee: boolean;
};

export type ScanRow = {
  id: string;
  personName: string;
  personType: string;
  direction: string;
  result: string;
  scannedByName: string | null;
  createdAt: string;
};

type Props = {
  isPrimary: boolean;
  logementName: string;
  residenceName: string;
  qrHouseCode: string;
  houseQrValue: string;
  absence: { active: boolean; start: string | null; end: string | null };
  members: MemberPresence[];
  scans: ScanRow[];
};

const PERSON_TYPE_LABELS: Record<string, string> = {
  MEMBER: "Membre",
  GUEST: "Invité",
  DELIVERY: "Livreur",
  ARTISAN: "Artisan",
};

const MEMBER_TYPE_OPTIONS = [MEMBER_TYPES.RESIDENT, MEMBER_TYPES.CONJOINT, MEMBER_TYPES.ENFANT, MEMBER_TYPES.PERSONNEL] as const;
const STAFF_TYPE_OPTIONS = Object.values(STAFF_TYPES) as string[];

/** Âge en années révolues depuis une date ISO (sécurité enfants). */
function ageFrom(iso: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

/** Convertit une date ISO en valeur pour input datetime-local (heure locale). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

export default function HouseClient(props: Props) {
  const { isPrimary, logementName, residenceName, qrHouseCode, houseQrValue, members, scans } = props;
  return (
    <div className="flex flex-col gap-4">
      <QrHouseCard value={houseQrValue} code={qrHouseCode} logementName={logementName} residenceName={residenceName} />
      <MembersCard isPrimary={isPrimary} members={members} />
      {isPrimary && <AbsenceCard absence={props.absence} logementName={logementName} />}
      <ScanHistoryCard scans={scans} />
    </div>
  );
}

/* ── QR Maison ─────────────────────────────────────────────── */

function QrHouseCard({ value, code, logementName, residenceName }: { value: string; code: string; logementName: string; residenceName: string }) {
  return (
    <Card>
      <CardHeader className="items-center pb-2 text-center">
        <CardTitle className="text-base">QR Maison</CardTitle>
        <CardDescription>
          {logementName} · {residenceName}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-3">
        <div className="rounded-2xl border border-border bg-white p-3 shadow-sm">
          <QrImage value={value} size={200} />
        </div>
        <p className="font-mono text-sm font-bold tracking-wider text-emerald-800">{code}</p>
        <QrDownloadButton value={value} filename={`qr-maison-${logementName.replace(/\s+/g, "-").toLowerCase()}.png`} />
        <p className="text-center text-xs text-muted-foreground">
          Collez ce QR à la porte : les membres le scannent depuis l&apos;application pour voir qui est présent à la
          maison.
        </p>
      </CardContent>
    </Card>
  );
}

/* ── Membres & présence ────────────────────────────────────── */

function MembersCard({ isPrimary, members }: { isPrimary: boolean; members: MemberPresence[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const homeCount = members.filter((m) => m.status === "HOME").length;
  const awayCount = members.filter((m) => m.status === "AWAY").length;

  /** Toggle « sortie seule autorisée » d'un enfant (sécurité, PATCH). */
  async function toggleSortieSeule(member: MemberPresence, next: boolean) {
    setBusyId(member.memberId);
    try {
      const res = await fetch("/api/app/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: member.memberId, sortieSeuleAutorisee: next }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Modification impossible.");
      toast.success(
        next
          ? `${member.name} peut sortir seul — la guérite est informée.`
          : `Sortie accompagnée obligatoire pour ${member.name} — la guérite est informée.`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Modification impossible.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">Membres & présence</CardTitle>
          <CardDescription>
            {homeCount} à la maison · {awayCount} absent{awayCount > 1 ? "s" : ""}
          </CardDescription>
        </div>
        {isPrimary && <AddMemberDialog />}
      </CardHeader>
      <CardContent className="flex flex-col divide-y divide-border">
        {members.length === 0 && (
          <p className="py-3 text-sm text-muted-foreground">
            Aucun membre rattaché. Le résident principal peut ajouter sa famille et son personnel de maison.
          </p>
        )}
        {members.map((member) => {
          const age = ageFrom(member.dateNaissance);
          return (
            <div key={member.memberId} className="flex flex-col gap-1.5 py-2.5">
              <div className="flex items-center gap-3">
                <UserAvatar name={member.name} photo={member.photo} color={colorForId(member.userId)} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                    {member.name}
                    {member.isPrimary && (
                      <Badge className="shrink-0 border-emerald-200 bg-emerald-100 text-[10px] text-emerald-800">Principal</Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {MEMBER_TYPE_LABELS[member.type] ?? "Membre"}
                    {member.type === MEMBER_TYPES.ENFANT && age !== null ? ` · ${age} ans` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge status={member.status} />
                    {member.lastScanAt && <span className="text-[11px] text-muted-foreground">{timeAgo(member.lastScanAt)}</span>}
                  </div>
                  {isPrimary && !member.isPrimary && <DeleteMemberButton member={member} />}
                </div>
              </div>
              {/* Sécurité des enfants — sortie accompagnée obligatoire */}
              {member.type === MEMBER_TYPES.ENFANT ? (
                <div className="ml-[52px] flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2">
                  <p className="min-w-0 text-[11px] leading-snug text-stone-600">
                    <span className="font-bold text-stone-800">Sortie seule :</span>{" "}
                    {member.sortieSeuleAutorisee ? (
                      <span className="font-semibold text-emerald-700">autorisée par les parents</span>
                    ) : (
                      <span className="font-semibold text-red-700">bloquée — sortie accompagnée obligatoire</span>
                    )}
                    {member.dateNaissance ? "" : " · ajoutez sa date de naissance"}
                  </p>
                  {isPrimary ? (
                    <Switch
                      checked={member.sortieSeuleAutorisee}
                      disabled={busyId === member.memberId}
                      onCheckedChange={(checked) => void toggleSortieSeule(member, checked)}
                      aria-label={`Sortie seule pour ${member.name}`}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function AddMemberDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [civility, setCivility] = useState<string>("MME");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState<string>(MEMBER_TYPES.CONJOINT);
  // Principe « une seule source de vérité » : un membre de type PERSONNEL obtient
  // automatiquement sa carte permanente dans « Mon personnel » (rôle obligatoire).
  const [staffRole, setStaffRole] = useState<string>("NOUNOU");
  // Sécurité des enfants — date de naissance (sortie accompagnée).
  const [dateNaissance, setDateNaissance] = useState("");
  const [loading, setLoading] = useState(false);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    credentials: { login: string; password: string };
  } | null>(null);

  async function submit() {
    if (name.trim().length < 2) {
      toast.error("Indiquez le nom du membre (2 caractères minimum).");
      return;
    }
    if (phone.replace(/\D/g, "").length < 9) {
      toast.error("Numéro de téléphone invalide (ex. 77 123 45 67).");
      return;
    }
    setLoading(true);
    try {
      const data = await callApi("/api/app/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          type,
          civility,
          ...(type === MEMBER_TYPES.PERSONNEL ? { staffRole } : {}),
          ...(type === MEMBER_TYPES.ENFANT && dateNaissance ? { dateNaissance } : {}),
        }),
      });
      toast.success(
        data.staffCardNote
          ? `${name.trim()} ajouté(e) — ${data.staffCardNote}`
          : `${name.trim()} a été ajouté au logement.`,
        { duration: 7000 },
      );
      setOpen(false);
      const creds = (data.credentials ?? null) as { login: string; password: string } | null;
      if (creds) {
        setCredentials({ name: name.trim(), phone: phone.trim(), credentials: creds });
      }
      setName("");
      setPhone("");
      setType(MEMBER_TYPES.CONJOINT);
      setDateNaissance("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ajout impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <UserPlus className="h-4 w-4" aria-hidden="true" /> Ajouter
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter un membre</DialogTitle>
          <DialogDescription>
            Famille ou personnel de maison. Ils recevront un QR personnel pour la guérite.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="member-civility">Civilité (pour l&apos;accueil vocal à la guérite)</Label>
            <Select value={civility} onValueChange={setCivility}>
              <SelectTrigger id="member-civility" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MME">Madame</SelectItem>
                <SelectItem value="MR">Monsieur</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="member-name">Nom complet</Label>
            <Input id="member-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Omar Ndiaye" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="member-phone">Téléphone</Label>
            <Input
              id="member-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Ex. 77 123 45 67"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="member-type">Rôle dans le logement</Label>
            <Select value={type} onValueChange={(v) => setType(v)}>
              <SelectTrigger id="member-type" className="w-full">
                <SelectValue placeholder="Choisir un rôle" />
              </SelectTrigger>
              <SelectContent>
                {MEMBER_TYPE_OPTIONS.map((t) => (
                  <SelectItem key={t} value={t}>
                    {MEMBER_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {type === MEMBER_TYPES.PERSONNEL ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-staff-role">Rôle du personnel (carte permanente)</Label>
              <Select value={staffRole} onValueChange={setStaffRole}>
                <SelectTrigger id="member-staff-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAFF_TYPE_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {STAFF_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Sa carte QR permanente est créée dans « Mon personnel » avec un planning Lun-Sam 7h30-18h30 —
                ajustable. Elle n&apos;apparaîtra qu&apos;une fois dans Ma maison et jamais dans les invitations.
              </p>
            </div>
          ) : null}
          {type === MEMBER_TYPES.ENFANT ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-birth">Date de naissance (sécurité sortie accompagnée)</Label>
              <Input
                id="member-birth"
                type="date"
                value={dateNaissance}
                onChange={(e) => setDateNaissance(e.target.value)}
                max={new Date().toISOString().slice(0, 10)}
              />
              <p className="text-[11px] text-muted-foreground">
                Tant que l&apos;enfant n&apos;a pas l&apos;âge, sa sortie seule est bloquée à la guérite : elle sera
                autorisée uniquement avec un adulte du logement ou votre personnel de maison.
              </p>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={loading}>
              Annuler
            </Button>
          </DialogClose>
          <Button onClick={submit} disabled={loading} className="gap-1.5">
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Ajouter le membre
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Identifiants générés pour un nouveau compte — à transmettre par WhatsApp */}
    <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
          <DialogDescription>
            Un compte a été créé pour ce membre. Transmettez-lui ces identifiants par WhatsApp : il
            s&apos;en servira pour se connecter et récupérer son QR personnel.
          </DialogDescription>
        </DialogHeader>
        {credentials && (
          <CredentialsCard
            entry={{
              name: credentials.name,
              roleLabel: "Membre du logement",
              phone: credentials.phone,
              credentials: credentials.credentials,
            }}
            space="Smart Cité — votre maison"
          />
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}

function DeleteMemberButton({ member }: { member: MemberPresence }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function remove() {
    setLoading(true);
    try {
      await callApi(`/api/app/members?memberId=${encodeURIComponent(member.memberId)}`, { method: "DELETE" });
      toast.success(`${member.name} a été retiré du logement.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-stone-400 hover:bg-red-50 hover:text-red-600"
          aria-label={`Retirer ${member.name}`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Retirer {member.name} ?</AlertDialogTitle>
          <AlertDialogDescription>
            Ce membre n&apos;aura plus accès au QR de la guérite pour ce logement. Son compte SmartOne reste actif.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Annuler</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              remove();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={loading}
          >
            {loading && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
            Retirer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ── Mode Absent / Vacances ────────────────────────────────── */

function AbsenceCard({ absence, logementName }: { absence: { active: boolean; start: string | null; end: string | null }; logementName: string }) {
  const router = useRouter();
  const [active, setActive] = useState(absence.active);
  const [start, setStart] = useState(toLocalInput(absence.start));
  const [end, setEnd] = useState(toLocalInput(absence.end));
  const [loading, setLoading] = useState(false);

  async function setAbsence(nextActive: boolean, nextStart?: string, nextEnd?: string) {
    if (nextStart && nextEnd && new Date(nextStart) >= new Date(nextEnd)) {
      toast.error("La date de retour doit être après la date de départ.");
      return;
    }
    setLoading(true);
    try {
      const body: Record<string, unknown> = { active: nextActive };
      if (nextStart) body.start = new Date(nextStart).toISOString();
      if (nextEnd) body.end = new Date(nextEnd).toISOString();
      await callApi("/api/app/absence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setActive(nextActive);
      toast.success(nextActive ? "Mode Absent activé : la guérite et le syndic sont informés." : "Mode Absent désactivé.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Impossible de changer le Mode Absent.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className={cn(active && "border-amber-300")}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <MoonStar className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <CardTitle className="text-base">Mode Absent / Vacances</CardTitle>
              <CardDescription>
                {active ? "Actif : toute entrée déclenche une alerte sécurité" : "Désactivé"}
              </CardDescription>
            </div>
          </div>
          <Switch
            checked={active}
            disabled={loading}
            onCheckedChange={(checked) => setAbsence(checked, start || undefined, end || undefined)}
            aria-label="Activer le Mode Absent"
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Signalez vos absences à la guérite de {logementName} : le syndic est prévenu et surveille les entrées.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="absence-start" className="flex items-center gap-1.5 text-xs">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Départ (optionnel)
            </Label>
            <Input id="absence-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="absence-end" className="flex items-center gap-1.5 text-xs">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Retour (optionnel)
            </Label>
            <Input id="absence-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <Button size="sm" variant="outline" className="self-start gap-1.5" disabled={loading || !active} onClick={() => setAbsence(true, start || undefined, end || undefined)}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Enregistrer les dates
        </Button>
      </CardContent>
    </Card>
  );
}

/* ── Historique des passages ───────────────────────────────── */

function ScanHistoryCard({ scans }: { scans: ScanRow[] }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center gap-2 space-y-0 pb-3">
        <ScanLine className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        <div>
          <CardTitle className="text-base">Historique des passages</CardTitle>
          <CardDescription>15 derniers mouvements enregistrés par la guérite</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <div className="scroll-slim flex max-h-96 flex-col divide-y divide-border overflow-y-auto">
          {scans.length === 0 && (
            <p className="py-3 text-sm text-muted-foreground">Aucun passage enregistré pour le moment.</p>
          )}
          {scans.map((scan) => {
            const entry = scan.direction === "ENTRY";
            return (
              <div key={scan.id} className="flex items-center gap-3 py-2.5">
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                    entry ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"
                  )}
                  aria-hidden="true"
                >
                  {entry ? <LogIn className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {scan.personName}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      {PERSON_TYPE_LABELS[scan.personType] ?? "Visiteur"}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(scan.createdAt)}
                    {scan.scannedByName ? ` · par ${scan.scannedByName}` : ""}
                  </p>
                </div>
                <StatusBadge status={scan.result} className="shrink-0" />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
