"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  BadgeCheck,
  CalendarClock,
  Camera,
  Copy,
  Loader2,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  QrCode,
  Printer,
  Store,
  Trash2,
  UserPlus,
  UserRoundX,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatDate, formatDuree, formatNomPropre, formatPhone, formatTime, joursLabel } from "@/lib/utils";
import { QrDownloadButton, QrImage } from "@/components/smartone/QrImage";
import IndisponibiliteDialog, { type IndispoExistante } from "@/components/smartone/IndisponibiliteDialog";
import { useBusinessOrg } from "../../use-orgs";

type EmployeRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  photoUrl: string | null;
  poste: string | null;
  salaryType: string;
  salaireBase: number;
  tauxHeureSup: number;
  active: boolean;
  affectations: { uniteId: string; uniteName: string; days: string; startHour: number; endHour: number }[];
  jour: {
    statut: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR" | "AUTORISE";
    entreeAt: string | null;
    sortieAt: string | null;
    retardMinutes: number;
    indispoId: string | null;
    indispoType: string | null;
    indispoLabel: string | null;
    indispoNote: string | null;
  };
};

type BoutiqueRow = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  rayonM: number;
  lat: number | null;
  lng: number | null;
  horaireParJour: Record<string, { openHour: number; closeHour: number }>;
  joursFermes?: number[];
  statutJour: { statut: string; openedAt: string | null; openedByName: string | null } | null;
  employesPresents: string[];
};

type AffectationDraft = { uniteId: string; days: number[]; startHour: number; endHour: number };

type ScanJournal = {
  id: string;
  serverTime: string;
  direction: string;
  result: string;
  reason: string | null;
  personName: string;
  uniteName: string | null;
  retardMinutes: number | null;
  horsHoraire: boolean;
  dureeMinutes: number | null;
  supMinutes: number | null;
};

/** Journée de pointage reconstruite pour la fiche employé. */
type JourPointage = {
  date: string;
  entree: string | null;
  sortie: string | null;
  duree: string | null;
  retard: string | null;
  horsHoraire: boolean;
  refus: number;
  /** Journée autorisée déclarée (permission/congé/maladie/férié) — jamais comptée absente. */
  indispo: { typeLabel: string; note: string | null } | null;
};

/** Déclaration d'indisponibilité (réponse API /api/business/indisponibilites). */
type IndispoRow = {
  id: string;
  employeId: string;
  employeName: string;
  date: string;
  type: string;
  typeLabel: string;
  note: string | null;
};

const SALARY_TYPE_LABELS: Record<string, string> = {
  MENSUEL: "Mensuel",
  JOURNALIER: "Journalier",
  HORAIRE: "Horaire",
};

const DAYS: { value: number; label: string }[] = [
  { value: 1, label: "Lun" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Mer" },
  { value: 4, label: "Jeu" },
  { value: 5, label: "Ven" },
  { value: 6, label: "Sam" },
  { value: 7, label: "Dim" },
];

const STATUT_LABELS: Record<EmployeRow["jour"]["statut"], { label: string; className: string }> = {
  PRESENT: { label: "Présent", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SORTI: { label: "Sorti", className: "bg-stone-100 text-stone-700 border-stone-200" },
  ABSENT: { label: "Absent", className: "bg-red-100 text-red-800 border-red-200" },
  A_VENIR: { label: "À venir", className: "bg-amber-100 text-amber-800 border-amber-200" },
  // Jour autorisé (permission/congé/maladie/férié) : libellé exact via indispoLabel.
  AUTORISE: { label: "Autorisé", className: "bg-violet-100 text-violet-800 border-violet-200" },
};

const SALAIRE_PLACEHOLDER: Record<string, number> = { MENSUEL: 150000, JOURNALIER: 7000, HORAIRE: 1500 };

/** Avertissement rouge quand le patron désactive le contrôle GPS. */
const AVERTISSEMENT_GPS = "Sans contrôle GPS, un employé peut pointer depuis chez lui avec une photo du QR.";

function emptyAffectation(uniteId = ""): AffectationDraft {
  return { uniteId, days: [1, 2, 3, 4, 5, 6], startHour: 8, endHour: 18 };
}

/** Reconstruit les journées de pointage d'un employé depuis le journal du mois,
 *  en fusionnant les jours autorisés (permission/congé/maladie/férié) sans pointage. */
function journéesDuMois(scans: ScanJournal[], indispos: IndispoRow[]): JourPointage[] {
  const indispoParDate = new Map(indispos.map((i) => [i.date, i]));
  const map = new Map<string, JourPointage>();
  // Les jours autorisés apparaissent même sans aucun scan (journée sans pointage attendu).
  for (const i of indispos) {
    map.set(i.date, { date: i.date, entree: null, sortie: null, duree: null, retard: null, horsHoraire: false, refus: 0, indispo: { typeLabel: i.typeLabel, note: i.note } });
  }
  for (const s of scans) {
    const date = s.serverTime.slice(0, 10);
    const jour = map.get(date) ?? { date, entree: null, sortie: null, duree: null, retard: null, horsHoraire: false, refus: 0, indispo: indispoParDate.get(date) ? { typeLabel: indispoParDate.get(date)!.typeLabel, note: indispoParDate.get(date)!.note } : null };
    if (s.result === "REFUSED") {
      jour.refus += 1;
    } else if (s.direction === "ENTRY") {
      jour.entree = formatTime(s.serverTime);
      if (s.horsHoraire) jour.horsHoraire = true;
      else if ((s.retardMinutes ?? 0) > 0) jour.retard = formatDuree(s.retardMinutes ?? 0);
    } else if (s.direction === "EXIT") {
      jour.sortie = formatTime(s.serverTime);
      if (s.dureeMinutes != null) jour.duree = formatDuree(s.dureeMinutes);
    }
    map.set(date, jour);
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Avatar employé : photo de référence si disponible, sinon initiales. */
function AvatarEmploye({ e, size = "size-10" }: { e: EmployeRow; size?: string }) {
  if (e.photoUrl) {
    return <img src={e.photoUrl} alt={`Photo de ${formatNomPropre(e.name)}`} className={cn("shrink-0 rounded-full border border-stone-200 object-cover", size)} />;
  }
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800", size)}>
      {formatNomPropre(e.name)
        .split(" ")
        .slice(0, 2)
        .map((p) => p[0] ?? "")
        .join("")}
    </span>
  );
}

export default function EmployesClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["PATRON", "MANAGER"]);
  const [employes, setEmployes] = useState<EmployeRow[]>([]);
  const [boutiques, setBoutiques] = useState<BoutiqueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const role = orgs.find((o) => o.id === orgId)?.role ?? "MANAGER";
  const estPatron = role === "PATRON";

  // Formulaire employé (création ou édition)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nom, setNom] = useState("");
  const [phone, setPhone] = useState("");
  const [poste, setPoste] = useState("");
  const [salaryType, setSalaryType] = useState("MENSUEL");
  const [salaireBase, setSalaireBase] = useState("150000");
  const [tauxHeureSup, setTauxHeureSup] = useState("2000");
  const [actif, setActif] = useState(true);
  const [affectations, setAffectations] = useState<AffectationDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    credentials: { login: string; password: string };
  } | null>(null);

  // Fiche employé (clic sur une carte) : historique du mois + actions
  const [fiche, setFiche] = useState<EmployeRow | null>(null);
  const [ficheHisto, setFicheHisto] = useState<JourPointage[]>([]);
  const [ficheLoading, setFicheLoading] = useState(false);
  const [ficheAction, setFicheAction] = useState<"modifier" | "desactiver" | null>(null);
  // Marquer Permission / Congé / Maladie / Jour férié (depuis la fiche employé)
  const [indispoDialog, setIndispoDialog] = useState<{ employe: { id: string; name: string }; existante: IndispoExistante | null } | null>(null);

  // Formulaire boutique (création OU édition par clic sur une boutique)
  const [boutiqueOpen, setBoutiqueOpen] = useState(false);
  const [boutiqueEdit, setBoutiqueEdit] = useState<BoutiqueRow | null>(null);
  const [boutiqueNom, setBoutiqueNom] = useState("");
  const [boutiqueOpenHour, setBoutiqueOpenHour] = useState("8");
  const [boutiqueCloseHour, setBoutiqueCloseHour] = useState("18");
  const [boutiqueRayon, setBoutiqueRayon] = useState("50");
  const [boutiqueLat, setBoutiqueLat] = useState("");
  const [boutiqueLng, setBoutiqueLng] = useState("");
  const [boutiqueGeoOn, setBoutiqueGeoOn] = useState(true);
  const [boutiqueDays, setBoutiqueDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [boutiqueGeoBusy, setBoutiqueGeoBusy] = useState(false);
  const [savingBoutique, setSavingBoutique] = useState(false);
  // Pointages du jour d'une boutique (clic « Voir les pointages du jour »)
  const [boutiquePointages, setBoutiquePointages] = useState<ScanJournal[] | null>(null);
  const [pointagesLoading, setPointagesLoading] = useState(false);

  // QR mural de la boutique (imprimé et placé près du comptoir)
  const [qrBoutique, setQrBoutique] = useState<{ id: string; name: string; code: string | null } | null>(null);
  const [qrUrl, setQrUrl] = useState("");

  function openQr(b: { id: string; name: string; code: string | null }) {
    const url = `${window.location.origin}/business/pointer?u=${b.id}`;
    setQrUrl(url);
    setQrBoutique(b);
  }

  /** Remplit lat/lng avec la position actuelle du patron (définie à la boutique). */
  function utiliserMaPosition() {
    if (!navigator.geolocation) {
      toast.error("La géolocalisation n'est pas disponible sur cet appareil — saisissez les coordonnées à la main.");
      return;
    }
    setBoutiqueGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setBoutiqueLat(position.coords.latitude.toFixed(6));
        setBoutiqueLng(position.coords.longitude.toFixed(6));
        setBoutiqueGeoOn(true);
        setBoutiqueGeoBusy(false);
        toast.success(`Position capturée (±${Math.round(position.coords.accuracy)} m) — placez-vous à l'endroit exact de la boutique`);
      },
      (error) => {
        setBoutiqueGeoBusy(false);
        toast.error(
          error.code === 1
            ? "Géolocalisation refusée — autorisez la position ou saisissez les coordonnées à la main."
            : "Position indisponible — réessayez ou saisissez les coordonnées à la main."
        );
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  }

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [resE, resB] = await Promise.all([
        fetch(`/api/business/employes?orgId=${orgId}`),
        fetch(`/api/business/boutiques?orgId=${orgId}`),
      ]);
      const jsonE = (await resE.json().catch(() => null)) as { employes?: EmployeRow[] } | null;
      const jsonB = (await resB.json().catch(() => null)) as { boutiques?: BoutiqueRow[] } | null;
      if (resE.ok && jsonE?.employes) setEmployes(jsonE.employes);
      if (resB.ok && jsonB?.boutiques) setBoutiques(jsonB.boutiques);
    } catch {
      toast.error("Chargement impossible — vérifiez la connexion");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditId(null);
    setNom("");
    setPhone("");
    setPoste("");
    setSalaryType("MENSUEL");
    setSalaireBase("150000");
    setTauxHeureSup("2000");
    setActif(true);
    setAffectations(boutiques[0] ? [emptyAffectation(boutiques[0].id)] : []);
    setDialogOpen(true);
  }

  /** Fiche employé : clic sur la carte → historique du mois (pointages + jours autorisés) + Modifier / Désactiver. */
  function ouvrirFiche(e: EmployeRow) {
    setFiche(e);
    setFicheHisto([]);
    setFicheLoading(true);
    const aujourdhui = new Date().toISOString().slice(0, 10);
    const duMois = `${aujourdhui.slice(0, 7)}-01`;
    Promise.all([
      fetch(`/api/business/journal?orgId=${orgId}&employeId=${e.id}&du=${duMois}&au=${aujourdhui}&limit=300`).then((res) => res.json().catch(() => null)),
      fetch(`/api/business/indisponibilites?orgId=${orgId}&employeId=${e.id}&du=${duMois}&au=${aujourdhui}`).then((res) => res.json().catch(() => null)),
    ])
      .then(([json, jsonI]) => {
        const indispos = ((jsonI as { indisponibilites?: IndispoRow[] } | null)?.indisponibilites ?? []) as IndispoRow[];
        setFicheHisto(journéesDuMois(((json as { scans?: ScanJournal[] } | null)?.scans ?? []) as ScanJournal[], indispos));
      })
      .catch(() => toast.error("Historique indisponible"))
      .finally(() => setFicheLoading(false));
  }

  function openEdit(e: EmployeRow) {
    setEditId(e.id);
    setNom(e.name);
    setPhone(e.phone);
    setPoste(e.poste ?? "");
    setSalaryType(e.salaryType);
    setSalaireBase(String(e.salaireBase));
    setTauxHeureSup(String(e.tauxHeureSup));
    setActif(e.active);
    setAffectations(
      e.affectations.length
        ? e.affectations.map((a) => ({
            uniteId: a.uniteId,
            days: a.days.split(",").map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 7),
            startHour: a.startHour,
            endHour: a.endHour,
          }))
        : []
    );
    setDialogOpen(true);
  }

  async function saveEmploye() {
    if (!orgId) return;
    if (!nom.trim()) {
      toast.error("Le nom de l'employé est requis");
      return;
    }
    if (!editId && !phone.trim()) {
      toast.error("Le téléphone est requis (partage des identifiants par WhatsApp)");
      return;
    }
    setSaving(true);
    try {
      const body = {
        ...(editId ? { id: editId } : { name: nom.trim(), phone: phone.trim() }),
        poste: poste.trim() || null,
        salaryType,
        salaireBase: Number(salaireBase) || 0,
        tauxHeureSup: Number(tauxHeureSup) || 0,
        active: actif,
        affectations: affectations
          .filter((a) => a.uniteId && a.days.length > 0)
          .map((a) => ({ uniteId: a.uniteId, days: a.days, startHour: Number(a.startHour), endHour: Number(a.endHour) })),
      };
      const res = await fetch(`/api/business/employes?orgId=${orgId}`, {
        method: editId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        credentials?: { login: string; password: string } | null;
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(editId ? "Employé mis à jour" : "Employé créé");
      setDialogOpen(false);
      if (!editId && json?.credentials) {
        setCredentials({ name: nom.trim(), phone: phone.trim(), credentials: json.credentials });
      }
      void load();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
    }
  }

  /** Désactiver / réactiver un employé depuis sa fiche. */
  async function basculerActif(e: EmployeRow) {
    if (!orgId) return;
    setFicheAction("desactiver");
    try {
      const res = await fetch(`/api/business/employes?orgId=${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: e.id, active: !e.active }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Action impossible");
        return;
      }
      toast.success(e.active ? `${formatNomPropre(e.name)} est désactivé — il ne peut plus pointer` : `${formatNomPropre(e.name)} est réactivé`);
      setFiche(null);
      void load();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setFicheAction(null);
    }
  }

  /** Ouvre le formulaire boutique : création (GPS ACTIVÉ PAR DÉFAUT, rayon 50 m)
   *  ou édition d'une boutique existante (clic sur la carte). */
  function openBoutiqueDialog(b?: BoutiqueRow) {
    setBoutiqueEdit(b ?? null);
    setBoutiqueNom(b?.name ?? "");
    const horaireAujourdhui = b?.horaireParJour && Object.keys(b.horaireParJour).length
      ? Object.values(b.horaireParJour)[0]
      : null;
    setBoutiqueOpenHour(String(horaireAujourdhui?.openHour ?? 8));
    setBoutiqueCloseHour(String(horaireAujourdhui?.closeHour ?? 18));
    setBoutiqueRayon(String(b?.rayonM ?? 50));
    setBoutiqueLat(b?.lat != null ? String(b.lat) : "");
    setBoutiqueLng(b?.lng != null ? String(b.lng) : "");
    setBoutiqueGeoOn(b ? b.lat != null && b.lng != null : true);
    const jours = b?.horaireParJour && Object.keys(b.horaireParJour).length
      ? Object.keys(b.horaireParJour).map(Number).filter((n) => !(b.joursFermes ?? []).includes(n))
      : [1, 2, 3, 4, 5, 6];
    setBoutiqueDays(jours.filter((n) => n >= 1 && n <= 7).sort((x, y) => x - y));
    setBoutiquePointages(null);
    setBoutiqueOpen(true);
  }

  /** Charge les pointages du jour d'une boutique (depuis sa fiche). */
  function voirPointagesDuJour(b: BoutiqueRow) {
    setPointagesLoading(true);
    const jour = new Date().toISOString().slice(0, 10);
    fetch(`/api/business/journal?orgId=${orgId}&uniteId=${b.id}&du=${jour}&au=${jour}&limit=300`)
      .then((res) => res.json().catch(() => null))
      .then((json: { scans?: ScanJournal[] } | null) => setBoutiquePointages(json?.scans ?? []))
      .catch(() => toast.error("Chargement des pointages impossible"))
      .finally(() => setPointagesLoading(false));
  }

  async function saveBoutique() {
    if (!orgId) return;
    if (!boutiqueNom.trim()) {
      toast.error("Le nom de la boutique est requis");
      return;
    }
    if (boutiqueGeoOn && !boutiqueLat.trim() && !boutiqueLng.trim()) {
      toast.error("Contrôle GPS activé : utilisez « Détecter ma position » ou saisissez la latitude/longitude (ou désactivez le GPS)");
      return;
    }
    setSavingBoutique(true);
    try {
      const horaireParJour: Record<string, { openHour: number; closeHour: number }> = {};
      for (const d of boutiqueDays) {
        horaireParJour[String(d)] = { openHour: Number(boutiqueOpenHour) || 8, closeHour: Number(boutiqueCloseHour) || 18 };
      }
      // Jours non cochés = jours de fermeture hebdomadaire : le scan est refusé
      // toute la journée ces jours-là (« Boutique fermée »).
      const joursFermes = [1, 2, 3, 4, 5, 6, 7].filter((j) => !boutiqueDays.includes(j));
      const body = {
        name: boutiqueNom.trim(),
        lat: boutiqueGeoOn && boutiqueLat.trim() ? Number(boutiqueLat) : boutiqueGeoOn ? undefined : null,
        lng: boutiqueGeoOn && boutiqueLng.trim() ? Number(boutiqueLng) : boutiqueGeoOn ? undefined : null,
        rayonM: Number(boutiqueRayon) || 50,
        horaireParJour,
        joursFermes,
        ...(boutiqueEdit ? { id: boutiqueEdit.id } : {}),
      };
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`, {
        method: boutiqueEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; boutique?: { id: string; name: string; code: string | null } } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(
        boutiqueEdit
          ? `Boutique mise à jour — pointage ${boutiqueGeoOn && (boutiqueLat.trim() || boutiqueLng.trim()) ? `contrôlé par GPS (rayon ${Number(boutiqueRayon) || 50} m)` : "SANS contrôle GPS"}`
          : "Boutique créée — imprimez son QR et placez-le près du comptoir"
      );
      setBoutiqueOpen(false);
      void load();
      // Le QR mural s'affiche immédiatement après création : prêt à imprimer.
      if (!boutiqueEdit && json?.boutique?.id) {
        openQr({ id: json.boutique.id, name: boutiqueNom.trim(), code: json.boutique.code ?? null });
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSavingBoutique(false);
    }
  }

  /** Message WhatsApp prêt à envoyer à l'employé avec ses accès. */
  function whatsappAcces(e: EmployeRow): string {
    const identifiant = e.email ?? e.phone;
    const ligneMdp = e.email
      ? "Mot de passe : celui communiqué à la création du compte (demandez sa réinitialisation au patron si vous l'avez perdu)."
      : "";
    return `Bonjour ${formatNomPropre(e.name)}, voici vos accès SmartOne — Smart Business :\nIdentifiant : ${identifiant}\nConnexion : ${window.location.origin}/login\n${ligneMdp}\nOuvrez le QR mural de la boutique pour pointer (selfie + GPS obligatoires).`;
  }

  function ouvrirWhatsApp(phone: string, texte: string) {
    const digits = phone.replace(/\D/g, "");
    if (!digits) {
      toast.error("Aucun numéro de téléphone enregistré pour cet employé");
      return;
    }
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(texte)}`, "_blank");
  }

  if (orgsLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
        <Card className="max-w-md py-6">
          <CardContent className="text-center text-sm text-muted-foreground">
            Accès réservé aux Patrons et Managers Smart Business.
          </CardContent>
        </Card>
      </div>
    );
  }

  const formatFcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-6">
      {/* En-tête — même gabarit que le tableau de bord syndic */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Employés &amp; boutiques</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {orgs.find((o) => o.id === orgId)?.name} — équipes, pointeuses et identifiants.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {orgs.length > 1 ? (
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger aria-label="Changer d'organisation" className="h-11 w-full sm:w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button onClick={openCreate} className="h-11 gap-1.5">
            <UserPlus className="size-4" aria-hidden="true" />
            Ajouter
          </Button>
        </div>
      </div>
        {/* Boutiques */}
        <section aria-label="Boutiques" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-bold">
              <Store className="size-4 text-emerald-700" aria-hidden="true" />
              Boutiques ({boutiques.length})
            </h2>
            <Button variant="outline" size="sm" onClick={() => openBoutiqueDialog()} className="h-8 gap-1">
              <Plus className="size-3.5" aria-hidden="true" />
              Boutique
            </Button>
          </div>
          {boutiques.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-sm text-muted-foreground">
              Aucune boutique — créez la première pour affecter vos employés.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {boutiques.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => openBoutiqueDialog(b)}
                  className="block w-full text-left"
                  aria-label={`Modifier la boutique ${b.name}`}
                >
                  <Card className="py-3 transition-colors hover:border-emerald-300">
                    <CardContent className="space-y-1.5 px-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold">{b.name}</p>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {b.code ?? "—"}
                          </Badge>
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={`Réimprimer le QR de ${b.name}`}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              openQr({ id: b.id, name: b.name, code: b.code });
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === "Enter") {
                                ev.stopPropagation();
                                openQr({ id: b.id, name: b.name, code: b.code });
                              }
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-300 bg-white px-2 text-[11px] font-semibold text-stone-700 transition-colors hover:border-emerald-400 hover:text-emerald-800"
                          >
                            <QrCode className="size-3.5" aria-hidden="true" />
                            QR
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {b.employesPresents.length > 0 ? `${b.employesPresents.length} présent(s)` : "Fermée / personne"}
                        {b.lat != null && b.lng != null ? ` · GPS configuré (rayon ${b.rayonM} m)` : " · Sans contrôle GPS"}
                      </p>
                    </CardContent>
                  </Card>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Employés */}
        <section aria-label="Liste des employés" className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold">
            <Users className="size-4 text-emerald-700" aria-hidden="true" />
            Employés ({employes.length})
          </h2>
          {loading && employes.length === 0 ? (
            <div className="space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : employes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
              Aucun employé — cliquez sur « Ajouter » pour créer le premier profil de pointage.
            </p>
          ) : (
            <div className="space-y-2">
              {employes.map((e) => {
                const badge = STATUT_LABELS[e.jour.statut];
                const autorise = e.jour.statut === "AUTORISE";
                return (
                  <button
                    type="button"
                    key={e.id}
                    onClick={() => ouvrirFiche(e)}
                    className="block w-full text-left"
                    aria-label={`Ouvrir la fiche de ${formatNomPropre(e.name)}`}
                  >
                    <Card className={cn("py-3 transition-colors hover:border-emerald-300", autorise && "border-violet-200 bg-violet-50/40")}>
                      <CardContent className="space-y-1.5 px-4">
                        <div className="flex items-center gap-3">
                          <AvatarEmploye e={e} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold">
                              {formatNomPropre(e.name)}
                              {!e.active ? <span className="ml-1.5 font-normal text-muted-foreground">(désactivé)</span> : null}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {e.poste ?? "Sans poste"} · {SALARY_TYPE_LABELS[e.salaryType] ?? e.salaryType} · {formatFcfa(e.salaireBase)}
                              {e.tauxHeureSup > 0 ? ` · Sup ${formatFcfa(e.tauxHeureSup)}/h` : ""}
                            </p>
                          </div>
                          <Badge variant="outline" className={cn("shrink-0", badge.className)}>
                            {autorise ? (e.jour.indispoLabel ?? "Autorisé") : badge.label}
                          </Badge>
                        </div>
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Phone className="size-3 shrink-0" aria-hidden="true" />
                          {e.phone ? formatPhone(e.phone) : "Téléphone manquant"}
                          <span className="text-stone-300">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <MessageCircle className="size-3" aria-hidden="true" />
                            WhatsApp
                          </span>
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {e.affectations.length === 0 ? (
                            <span className="text-xs text-amber-700">Aucune affectation</span>
                          ) : (
                            e.affectations.map((a) => (
                              <span key={a.uniteId} className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-700">
                                {a.uniteName} · {a.startHour}h-{a.endHour}h · {joursLabel(a.days)}
                              </span>
                            ))
                          )}
                        </div>
                        {e.jour.statut === "PRESENT" && e.jour.entreeAt ? (
                          <p className="text-xs text-emerald-700">
                            Entrée à {formatTime(e.jour.entreeAt)}
                            {e.jour.retardMinutes > 0 ? ` (retard ${formatDuree(e.jour.retardMinutes)})` : ""}
                          </p>
                        ) : null}
                      </CardContent>
                    </Card>
                  </button>
                );
              })}
            </div>
          )}
        </section>

      {/* Fiche employé : historique du mois + Modifier / Désactiver / WhatsApp */}
      <Dialog open={fiche !== null} onOpenChange={(v) => !v && setFiche(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Fiche de {fiche ? formatNomPropre(fiche.name) : ""}</DialogTitle>
            <DialogDescription>
              Historique des pointages du mois, accès WhatsApp et gestion du profil.
            </DialogDescription>
          </DialogHeader>
          {fiche ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                {fiche.photoUrl ? (
                  <img src={fiche.photoUrl} alt={`Photo de ${formatNomPropre(fiche.name)}`} className="size-14 shrink-0 rounded-full border border-stone-200 object-cover" />
                ) : (
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                    {formatNomPropre(fiche.name).split(" ").slice(0, 2).map((p) => p[0] ?? "").join("")}
                  </span>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-bold">{formatNomPropre(fiche.name)}</p>
                  <p className="text-xs text-muted-foreground">{fiche.poste ?? "Sans poste"}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Phone className="size-3" aria-hidden="true" />
                    {fiche.phone ? formatPhone(fiche.phone) : "Téléphone manquant"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {SALARY_TYPE_LABELS[fiche.salaryType] ?? fiche.salaryType} · {formatFcfa(fiche.salaireBase)}
                    {fiche.tauxHeureSup > 0 ? ` · Sup ${formatFcfa(fiche.tauxHeureSup)}/h` : ""}
                  </p>
                </div>
                <Badge variant="outline" className={cn("shrink-0", STATUT_LABELS[fiche.jour.statut].className)}>
                  {fiche.jour.statut === "AUTORISE" ? (fiche.jour.indispoLabel ?? "Autorisé") : STATUT_LABELS[fiche.jour.statut].label}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="h-9 gap-1.5"
                  onClick={() => ouvrirWhatsApp(fiche.phone, whatsappAcces(fiche))}
                >
                  <MessageCircle className="size-4 text-emerald-700" aria-hidden="true" />
                  Envoyer accès WhatsApp
                </Button>
                <Button
                  variant="outline"
                  className={cn("h-9 gap-1.5", fiche.jour.statut === "AUTORISE" && "border-violet-300 text-violet-800")}
                  onClick={() =>
                    setIndispoDialog({
                      employe: { id: fiche.id, name: fiche.name },
                      existante: fiche.jour.indispoId
                        ? { id: fiche.jour.indispoId, type: fiche.jour.indispoType ?? "PERMISSION", note: fiche.jour.indispoNote, date: new Date().toISOString().slice(0, 10) }
                        : null,
                    })
                  }
                >
                  <CalendarClock className="size-4" aria-hidden="true" />
                  {fiche.jour.statut === "AUTORISE" ? "Modifier" : "Marquer permission / congé"}
                </Button>
                <Button
                  variant="outline"
                  className="h-9 gap-1.5"
                  onClick={() => {
                    setFiche(null);
                    openEdit(fiche);
                  }}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  Modifier
                </Button>
                <Button
                  variant={fiche.active ? "outline" : "default"}
                  className={cn("h-9 gap-1.5", fiche.active && "border-red-200 text-red-700 hover:bg-red-50")}
                  disabled={ficheAction === "desactiver" || (!estPatron && fiche.active)}
                  onClick={() => void basculerActif(fiche)}
                >
                  {ficheAction === "desactiver" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserRoundX className="size-4" aria-hidden="true" />}
                  {fiche.active ? "Désactiver" : "Réactiver"}
                </Button>
              </div>
              {!estPatron ? (
                <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-muted-foreground">
                  La désactivation est réservée au patron.
                </p>
              ) : null}

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-stone-700">Pointages du mois</p>
                {ficheLoading ? (
                  <div className="flex h-20 items-center justify-center rounded-xl bg-stone-50">
                    <Loader2 className="size-5 animate-spin text-stone-400" aria-hidden="true" />
                  </div>
                ) : ficheHisto.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-xs text-muted-foreground">
                    Aucun pointage ce mois — les entrées, sorties et refus apparaîtront ici.
                  </p>
                ) : (
                  <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200">
                    {ficheHisto.map((j) => (
                      <li key={j.date} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs">
                        <span className="w-28 shrink-0 font-semibold">{formatDate(`${j.date}T12:00:00.000Z`)}</span>
                        <span>
                          {j.entree ? <LogInLabel value={j.entree} /> : j.indispo ? "Pas de pointage attendu" : "Pas d'entrée"}
                          {j.sortie ? <> → {j.sortie}</> : null}
                        </span>
                        {j.duree ? <span className="font-semibold text-stone-700">Durée : {j.duree}</span> : null}
                        {j.horsHoraire ? (
                          <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">Arrivée hors horaire</Badge>
                        ) : j.retard ? (
                          <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">Retard de {j.retard}</Badge>
                        ) : null}
                        {j.refus > 0 ? (
                          <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">{j.refus} refus anti-triche</Badge>
                        ) : null}
                        {j.indispo ? (
                          <>
                            <Badge variant="outline" className="border-violet-200 bg-violet-50 text-violet-800">
                              {j.indispo.typeLabel} — jour autorisé
                            </Badge>
                            <span className="text-muted-foreground">pas de retenue sur la paie</span>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Dialog employé */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editId ? "Modifier l'employé" : "Nouvel employé"}</DialogTitle>
            <DialogDescription>
              {editId
                ? "Planning et conditions réécrits à l'enregistrement."
                : "Un compte est créé avec ce numéro : le système génère ses identifiants (email + mot de passe) à transmettre par WhatsApp."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!editId ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-nom">Nom complet</Label>
                  <Input id="emp-nom" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Fatou Diop" />
                  <p className="text-[11px] text-muted-foreground">Le nom est automatiquement mis au format propre (FATOU DIOP) à l&apos;enregistrement.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-phone">Téléphone (WhatsApp)</Label>
                  <Input id="emp-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="77 123 45 67" />
                </div>
              </>
            ) : (
              <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm">
                <span className="font-bold">{formatNomPropre(nom)}</span> · {phone ? formatPhone(phone) : ""}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="emp-poste">Poste</Label>
              <Input id="emp-poste" value={poste} onChange={(e) => setPoste(e.target.value)} placeholder="Vendeur, caissière…" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Type de salaire</Label>
                <Select value={salaryType} onValueChange={setSalaryType}>
                  <SelectTrigger aria-label="Type de salaire">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(SALARY_TYPE_LABELS).map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-salaire">Salaire de base (FCFA)</Label>
                <Input
                  id="emp-salaire"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={salaireBase}
                  onChange={(e) => setSalaireBase(e.target.value)}
                  placeholder={String(SALAIRE_PLACEHOLDER[salaryType] ?? 0)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-sup">Taux heure sup (FCFA/h)</Label>
                <Input id="emp-sup" type="number" inputMode="numeric" min={0} value={tauxHeureSup} onChange={(e) => setTauxHeureSup(e.target.value)} />
              </div>
              <div className="flex items-end gap-2 pb-0.5">
                <Switch id="emp-active" checked={actif} onCheckedChange={setActif} />
                <Label htmlFor="emp-active">Profil actif</Label>
              </div>
            </div>

            {/* Affectations */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Affectations par boutique</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1"
                  disabled={boutiques.length === 0}
                  onClick={() => setAffectations((prev) => [...prev, emptyAffectation(boutiques[0]?.id ?? "")])}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Affectation
                </Button>
              </div>
              {boutiques.length === 0 ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Créez d&apos;abord une boutique pour affecter cet employé.
                </p>
              ) : affectations.length === 0 ? (
                <p className="text-xs text-muted-foreground">Aucune affectation — l&apos;employé ne pourra pas pointer.</p>
              ) : (
                <div className="space-y-3">
                  {affectations.map((aff, index) => (
                    <div key={index} className="space-y-2 rounded-lg border border-stone-200 p-3">
                      <div className="flex items-center gap-2">
                        <Select
                          value={aff.uniteId}
                          onValueChange={(v) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, uniteId: v } : a)))
                          }
                        >
                          <SelectTrigger aria-label="Boutique de l'affectation" className="h-9 flex-1">
                            <SelectValue placeholder="Boutique" />
                          </SelectTrigger>
                          <SelectContent>
                            {boutiques.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Supprimer cette affectation"
                          className="size-9 shrink-0 text-red-600"
                          onClick={() => setAffectations((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Jours travaillés">
                        {DAYS.map((d) => {
                          const active = aff.days.includes(d.value);
                          return (
                            <button
                              key={d.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setAffectations((prev) =>
                                  prev.map((a, i) =>
                                    i === index
                                      ? { ...a, days: active ? a.days.filter((x) => x !== d.value) : [...a.days, d.value].sort((x, y) => x - y) }
                                      : a
                                  )
                                )
                              }
                              className={cn(
                                "h-8 min-w-10 rounded-md border px-2 text-xs font-semibold transition-colors",
                                active ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                              )}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={0}
                          max={23}
                          aria-label="Heure de début"
                          value={aff.startHour}
                          onChange={(e) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, startHour: Number(e.target.value) } : a)))
                          }
                          className="h-9"
                        />
                        <span className="text-xs text-muted-foreground">h →</span>
                        <Input
                          type="number"
                          min={1}
                          max={24}
                          aria-label="Heure de fin"
                          value={aff.endHour}
                          onChange={(e) =>
                            setAffectations((prev) => prev.map((a, i) => (i === index ? { ...a, endHour: Number(e.target.value) } : a)))
                          }
                          className="h-9"
                        />
                        <span className="text-xs text-muted-foreground">h</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Annuler
            </Button>
            <Button onClick={() => void saveEmploye()} disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog boutique — création OU édition (clic sur une boutique) */}
      <Dialog open={boutiqueOpen} onOpenChange={setBoutiqueOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{boutiqueEdit ? `Modifier ${boutiqueEdit.name}` : "Nouvelle boutique"}</DialogTitle>
            <DialogDescription>
              {boutiqueEdit
                ? "Adresse, position GPS, rayon et horaires — réécrits à l'enregistrement."
                : "Un QR mural (BQE-XXXX) est généré : l'employé le scanne depuis son téléphone pour pointer."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="bq-nom">Nom de la boutique</Label>
              <Input id="bq-nom" value={boutiqueNom} onChange={(e) => setBoutiqueNom(e.target.value)} placeholder="Supérette Almadies" disabled={!estPatron} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="bq-open">Ouverture (h)</Label>
                <Input id="bq-open" type="number" min={0} max={23} value={boutiqueOpenHour} onChange={(e) => setBoutiqueOpenHour(e.target.value)} disabled={!estPatron} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bq-close">Fermeture (h)</Label>
                <Input id="bq-close" type="number" min={1} max={24} value={boutiqueCloseHour} onChange={(e) => setBoutiqueCloseHour(e.target.value)} disabled={!estPatron} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bq-rayon">Rayon (m)</Label>
                <Input id="bq-rayon" type="number" min={20} value={boutiqueRayon} onChange={(e) => setBoutiqueRayon(e.target.value)} disabled={!estPatron || !boutiqueGeoOn} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Jours d&apos;ouverture</Label>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Jours d'ouverture de la boutique">
                {DAYS.map((d) => {
                  const active = boutiqueDays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      aria-pressed={active}
                      disabled={!estPatron}
                      onClick={() => setBoutiqueDays((prev) => (active ? prev.filter((x) => x !== d.value) : [...prev, d.value].sort((x, y) => x - y)))}
                      className={cn(
                        "h-9 min-w-11 rounded-md border px-2 text-xs font-semibold transition-colors disabled:opacity-50",
                        active ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                      )}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Jour non coché = boutique fermée ce jour-là — le scan est refusé toute la journée. Les horaires détaillés jour par
                jour se règlent dans Paramètres.
              </p>
            </div>

            {/* Contrôle GPS — ACTIVÉ PAR DÉFAUT (rayon 50 m) */}
            <div className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5">
              <Switch id="bq-geo" checked={boutiqueGeoOn} onCheckedChange={setBoutiqueGeoOn} disabled={!estPatron} />
              <Label htmlFor="bq-geo" className="text-sm font-semibold">
                Contrôle GPS du pointage {boutiqueGeoOn ? `(rayon ${boutiqueRayon} m)` : "désactivé"}
              </Label>
            </div>
            {boutiqueGeoOn ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="bq-lat">Latitude (GPS)</Label>
                    <Input id="bq-lat" inputMode="decimal" value={boutiqueLat} onChange={(e) => setBoutiqueLat(e.target.value)} placeholder="14.7419" disabled={!estPatron} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bq-lng">Longitude (GPS)</Label>
                    <Input id="bq-lng" inputMode="decimal" value={boutiqueLng} onChange={(e) => setBoutiqueLng(e.target.value)} placeholder="-17.4667" disabled={!estPatron} />
                  </div>
                </div>
                <Button type="button" variant="outline" className="h-10 w-full gap-1.5" disabled={boutiqueGeoBusy || !estPatron} onClick={utiliserMaPosition}>
                  {boutiqueGeoBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
                  Détecter ma position actuelle (placez-vous dans la boutique)
                </Button>
                <p className="flex items-start gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  Avec un GPS configuré, le pointage est REFUSÉ hors du rayon de la boutique (défaut : 50 m).
                </p>
              </>
            ) : (
              <p className="flex items-start gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-800">
                <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                ⚠️ {AVERTISSEMENT_GPS}
              </p>
            )}
          </div>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            {boutiqueEdit ? (
              <>
                <Button variant="outline" className="gap-1.5" onClick={() => { setBoutiqueOpen(false); openQr({ id: boutiqueEdit.id, name: boutiqueEdit.name, code: boutiqueEdit.code }); }}>
                  <Printer className="size-4" aria-hidden="true" />
                  Réimprimer le QR
                </Button>
                <Button variant="outline" className="gap-1.5" onClick={() => voirPointagesDuJour(boutiqueEdit)}>
                  <Users className="size-4" aria-hidden="true" />
                  Voir les pointages du jour
                </Button>
              </>
            ) : null}
            <div className="flex w-full gap-2 sm:w-auto">
              <Button variant="outline" onClick={() => setBoutiqueOpen(false)} disabled={savingBoutique}>
                Fermer
              </Button>
              <Button onClick={() => void saveBoutique()} disabled={savingBoutique || !estPatron} className="gap-1.5">
                {savingBoutique ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Store className="size-4" aria-hidden="true" />}
                {boutiqueEdit ? "Enregistrer" : "Créer la boutique"}
              </Button>
            </div>
          </DialogFooter>
          {/* Pointages du jour de la boutique */}
          {boutiqueEdit && (pointagesLoading || boutiquePointages !== null) ? (
            <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="text-xs font-bold text-stone-700">Pointages du jour — {boutiqueEdit.name}</p>
              {pointagesLoading ? (
                <div className="flex h-14 items-center justify-center">
                  <Loader2 className="size-5 animate-spin text-stone-400" aria-hidden="true" />
                </div>
              ) : boutiquePointages && boutiquePointages.length > 0 ? (
                <ul className="divide-y divide-stone-100">
                  {boutiquePointages.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <span className="truncate font-semibold">{formatNomPropre(s.personName)}</span>
                      <span className={cn("font-semibold", s.result === "REFUSED" ? "text-red-700" : s.direction === "ENTRY" ? "text-emerald-700" : "text-stone-600")}>
                        {s.result === "REFUSED" ? `Refusé (${s.reason ?? ""})` : s.direction === "ENTRY" ? "Entrée" : "Sortie"} · {formatTime(s.serverTime)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Aucun pointage aujourd&apos;hui dans cette boutique.</p>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Dialog QR mural boutique */}
      <Dialog open={qrBoutique !== null} onOpenChange={(v) => !v && setQrBoutique(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>QR de {qrBoutique?.name}</DialogTitle>
            <DialogDescription>
              L&apos;employé scanne ce QR avec son téléphone : la page de pointage s&apos;ouvre sur SA boutique — selfie et GPS vérifiés.
            </DialogDescription>
          </DialogHeader>
          {qrBoutique ? (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-2xl border-2 border-emerald-600 bg-white p-3 shadow-sm">
                <QrImage value={qrUrl} size={210} />
              </div>
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-bold text-emerald-900">
                À imprimer et coller dans la boutique. L&apos;employé scanne ce QR pour pointer.
              </p>
              <p className="max-w-full truncate font-mono text-[11px] text-muted-foreground" aria-label="Lien du QR">
                {qrUrl}
              </p>
              <div className="flex w-full flex-col gap-2">
                <a
                  href={`/api/business/boutiques/qr-pdf?orgId=${orgId}&id=${qrBoutique.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
                >
                  <Printer className="size-4" aria-hidden="true" />
                  Imprimer l&apos;affiche (PDF)
                </a>
                <div className="flex items-center justify-center gap-2">
                  <QrDownloadButton value={qrUrl} filename={`qr-boutique-${qrBoutique.code ?? qrBoutique.id}.png`} />
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(qrUrl);
                        toast.success("Lien du QR copié");
                      } catch {
                        toast.error("Copie impossible sur cet appareil");
                      }
                    }}
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                    Copier le lien
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Identifiants générés pour un nouvel employé — à transmettre par WhatsApp */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
            <DialogDescription>
              Transmettez ces identifiants à l&apos;employé par WhatsApp : il se connecte sur
              smartone.qrtags.pro avec cet email et ce mot de passe pour pointer en boutique.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: "Employé",
                phone: credentials.phone,
                credentials: credentials.credentials,
              }}
              space={`Smart Business — ${orgs.find((o) => o.id === orgId)?.name ?? ""}`}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Permission / Congé / Maladie / Jour férié (fiche employé) */}
      <IndisponibiliteDialog
        orgId={orgId}
        employe={indispoDialog?.employe ?? null}
        open={indispoDialog !== null}
        onOpenChange={(v) => !v && setIndispoDialog(null)}
        existante={indispoDialog?.existante ?? null}
        onSaved={() => {
          void load();
          // La fiche se referme : la liste rafraîchie affiche le badge du jour autorisé.
          setFiche(null);
        }}
      />
    </div>
  );
}

function LogInLabel({ value }: { value: string }) {
  return (
    <>
      <Camera className="mr-0.5 inline size-3 text-stone-400" aria-hidden="true" />
      <span className="font-semibold text-stone-800">{value}</span>
    </>
  );
}
