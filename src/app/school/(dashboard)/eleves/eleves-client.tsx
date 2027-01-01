"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Camera,
  ChevronDown,
  DoorOpen,
  GraduationCap,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CredentialsCard } from "@/components/smartone/CredentialsCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import {
  compressImage,
  fetchSchoolOrgs,
  formatHeureDakar,
  loadStoredOrgId,
  storeOrgId,
  type SchoolOrg,
} from "../../school-client";

type TuteurDto = {
  id: string;
  name: string;
  phone: string;
  relation: string;
  photoUrl: string;
  isPrimary: boolean;
  peutRecuperer: boolean;
  hasAccount: boolean;
  /** Identifiant de connexion (email) du compte PWA du parent — null si pas de compte. */
  login: string | null;
  qrCode: string;
};

type EleveDto = {
  id: string;
  firstName: string;
  lastName: string;
  sexe: "M" | "F";
  matricule: string | null;
  birthDate: string | null;
  allergies: string | null;
  photoUrl: string | null;
  carteCode: string;
  statut: string;
  carteActive: boolean;
  /** Sortie seul autorisée — activée UNIQUEMENT par les parents depuis leur PWA. */
  sortieAutonome: boolean;
  classeId: string;
  classeName: string;
  anneeLabel: string | null;
  tuteurs: TuteurDto[];
  jour: { entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; statut: string };
};

type ClasseDto = { id: string; name: string; niveau: string | null; sortieMode: string; effectif: number };

/** Libellé de classe affichable — jamais « C1 » / « C2 » (CI1, CI2, CP A…). */
function libelleClasse(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  const m = n.match(/^C([1-9])$/i);
  return m?.[1] ? `CI${m[1]}` : n;
}

const RELATIONS = [
  { value: "PERE", label: "Père" },
  { value: "MERE", label: "Mère" },
  { value: "TUTEUR", label: "Tuteur" },
  { value: "AUTRE", label: "Autre" },
];

type TuteurForm = { name: string; phone: string; email: string; relation: string; photoUrl: string | null; isPrimary: boolean };

const emptyTuteur = (isPrimary = false): TuteurForm => ({ name: "", phone: "", email: "", relation: "PERE", photoUrl: null, isPrimary });

function PhotoOrInitials({ photoUrl, name, className }: { photoUrl: string | null; name: string; className?: string }) {
  if (photoUrl) {
    return <img src={photoUrl} alt={`Photo de ${name}`} className={cn("rounded-full object-cover ring-1 ring-stone-200", className)} />;
  }
  return (
    <span className={cn("flex items-center justify-center rounded-full bg-stone-200 text-xs font-bold text-stone-600", className)}>
      {initials(name)}
    </span>
  );
}

function PhotoInput({
  value,
  onChange,
  label,
  required,
}: {
  value: string | null;
  onChange: (dataUrl: string) => void;
  label: string;
  required?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-3">
        {value ? (
          <img src={value} alt="Aperçu photo" className="size-14 rounded-lg object-cover ring-1 ring-stone-200" />
        ) : (
          <span className="flex size-14 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
            <Camera className="size-5" aria-hidden="true" />
          </span>
        )}
        <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} className="h-11">
          <Camera className="size-4" aria-hidden="true" />
          {value ? "Changer" : "Ajouter"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label={label}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              onChange(await compressImage(file));
            } catch {
              toast.error("Impossible de lire cette image.");
            }
          }}
        />
      </div>
      {required ? <p className="text-xs text-red-600">Photo obligatoire (affichée au vigile)</p> : null}
    </div>
  );
}

export default function ElevesClient() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");

  const [classes, setClasses] = useState<ClasseDto[]>([]);
  const [eleves, setEleves] = useState<EleveDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [classeFilter, setClasseFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  // « Absents uniquement » : n'affiche que les élèves sans entrée aujourd'hui
  const [absentsSeuls, setAbsentsSeuls] = useState(false);

  // Dialog « nouvel élève »
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ classeId: "", sexe: "F", firstName: "", lastName: "", matricule: "", birthDate: "", allergies: "", photoUrl: null as string | null });
  const [tuteursForm, setTuteursForm] = useState<TuteurForm[]>([emptyTuteur(true)]);
  const [creating, setCreating] = useState(false);

  // Dialog « modifier élève »
  const [editEleve, setEditEleve] = useState<EleveDto | null>(null);
  const [editForm, setEditForm] = useState({ firstName: "", lastName: "", sexe: "F", matricule: "", classeId: "", statut: "ACTIF", allergies: "", photoUrl: null as string | null });
  const [saving, setSaving] = useState(false);

  // Dialog « gestion des classes »
  const [classesOpen, setClassesOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { name: string; sortieMode: string }>>({});
  const [newClassName, setNewClassName] = useState("");
  const [newClassNiveau, setNewClassNiveau] = useState("");
  const [classSaving, setClassSaving] = useState(false);

  // Sortie d'un élève
  const [sortirEleve, setSortirEleve] = useState<EleveDto | null>(null);

  // Suppression définitive d'un élève (+ ses parents)
  const [purgeEleve, setPurgeEleve] = useState<EleveDto | null>(null);
  const [purgeSaving, setPurgeSaving] = useState(false);

  // Numéro déjà titulaire d'un compte → confirmation explicite avant rattachement
  const [phoneConflict, setPhoneConflict] = useState<{
    name: string;
    login: string;
    retry: () => Promise<void>;
  } | null>(null);

  // Ajout de tuteur
  const [tuteurEleve, setTuteurEleve] = useState<EleveDto | null>(null);
  const [tuteurForm, setTuteurForm] = useState<TuteurForm>(emptyTuteur());
  const [tuteurSaving, setTuteurSaving] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [credentials, setCredentials] = useState<{
    name: string;
    phone: string;
    credentials: { login: string; password: string };
  } | null>(null);

  // Réinitialisation des identifiants d'un parent existant
  const [resetTuteur, setResetTuteur] = useState<TuteurDto | null>(null);
  const [resetSaving, setResetSaving] = useState(false);

  // Classes repliées / dépliées (compteurs par classe) + filtre « absents uniquement »
  const [classesOuvertes, setClassesOuvertes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["DIRECTEUR"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé au directeur d'une école.");
        router.replace("/");
        return;
      }
      setOrgs(list);
      const stored = loadStoredOrgId();
      const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
      if (initial) setOrgId(initial.organisation.id);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const reload = useCallback(async (): Promise<ClasseDto[] | null> => {
    if (!orgId) return null;
    setLoading(true);
    try {
      const [classesRes, elevesRes] = await Promise.all([
        fetch(`/api/school/classes?orgId=${orgId}`),
        fetch(`/api/school/eleves?orgId=${orgId}`),
      ]);
      let classesList: ClasseDto[] | null = null;
      if (classesRes.ok) {
        const json = (await classesRes.json()) as { classes: ClasseDto[] };
        setClasses(json.classes);
        classesList = json.classes;
      }
      if (elevesRes.ok) {
        const json = (await elevesRes.json()) as { eleves: EleveDto[] };
        setEleves(json.eleves);
      }
      return classesList;
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function createEleve(confirmReuse = false) {
    if (!orgId) return;
    if (!form.classeId || !form.firstName.trim() || !form.lastName.trim()) {
      toast.error("Classe, prénom et nom sont requis.");
      return;
    }
    const tuteurs = tuteursForm.filter((t) => t.name.trim() && t.phone.trim());
    if (tuteurs.length === 0) {
      toast.error("Ajoutez au moins un tuteur avec nom et téléphone.");
      return;
    }
    if (tuteurs.some((t) => !t.photoUrl)) {
      toast.error("La photo de chaque tuteur est obligatoire.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/school/eleves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          classeId: form.classeId,
          sexe: form.sexe,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          matricule: form.matricule.trim() || undefined,
          birthDate: form.birthDate || undefined,
          allergies: form.allergies.trim() || undefined,
          photoUrl: form.photoUrl,
          confirmReuse: confirmReuse || undefined,
          tuteurs: tuteurs.map((t) => ({
            name: t.name.trim(),
            phone: t.phone.trim(),
            relation: t.relation,
            photoUrl: t.photoUrl,
            isPrimary: t.isPrimary,
          })),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        eleve?: { carteCode: string };
        needsConfirmation?: { conflits?: { name: string; login: string }[] };
      } | null;
      if (!res.ok) {
        const conflit = json?.needsConfirmation?.conflits?.[0];
        if (res.status === 409 && conflit) {
          setPhoneConflict({
            name: conflit.name,
            login: conflit.login,
            retry: () => createEleve(true),
          });
          return;
        }
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      toast.success(`Élève créé — carte QR ${json?.eleve?.carteCode ?? ""}`);
      setCreateOpen(false);
      setForm({ classeId: "", sexe: "F", firstName: "", lastName: "", matricule: "", birthDate: "", allergies: "", photoUrl: null });
      setTuteursForm([emptyTuteur(true)]);
      void reload();
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!orgId || !editEleve) return;
    setSaving(true);
    try {
      const res = await fetch("/api/school/eleves", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          id: editEleve.id,
          firstName: editForm.firstName.trim(),
          lastName: editForm.lastName.trim(),
          allergies: editForm.allergies.trim(),
          sexe: editForm.sexe,
          matricule: editForm.matricule.trim(),
          classeId: editForm.classeId,
          statut: editForm.statut,
          ...(editForm.photoUrl ? { photoUrl: editForm.photoUrl } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Mise à jour impossible");
        return;
      }
      toast.success("Élève mis à jour");
      setEditEleve(null);
      void reload();
    } finally {
      setSaving(false);
    }
  }

  async function toggleCarte(eleve: EleveDto) {
    if (!orgId) return;
    const bloquer = eleve.carteActive;
    const res = await fetch("/api/school/eleves", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, id: eleve.id, carteActive: !bloquer }),
    });
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      toast.error(json?.error ?? "Opération impossible");
      return;
    }
    toast.success(bloquer ? `Carte ${eleve.carteCode} bloquée — scans refusés` : `Carte ${eleve.carteCode} réactivée`);
    void reload();
  }

  async function confirmerSortie() {
    if (!orgId || !sortirEleve) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/school/eleves?orgId=${orgId}&id=${sortirEleve.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(json?.error ?? "Opération impossible");
        return;
      }
      toast.success(`${sortirEleve.firstName} ${sortirEleve.lastName} est marqué sorti`);
      setSortirEleve(null);
      void reload();
    } finally {
      setSaving(false);
    }
  }

  /** Suppression définitive : élève + fiches tuteur + données associées. */
  async function confirmerPurge() {
    if (!orgId || !purgeEleve) return;
    setPurgeSaving(true);
    try {
      const res = await fetch(`/api/school/eleves?orgId=${orgId}&id=${purgeEleve.id}&purge=true`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        tuteursSupprimes?: number;
        comptesDesactives?: { name: string }[];
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Suppression impossible");
        return;
      }
      const desactives = json?.comptesDesactives?.length ?? 0;
      toast.success(
        `${purgeEleve.firstName} ${purgeEleve.lastName} supprimé — ${json?.tuteursSupprimes ?? 0} parent(s) retiré(s)` +
          (desactives > 0 ? `, ${desactives} compte(s) parent désactivé(s)` : "")
      );
      setPurgeEleve(null);
      void reload();
    } finally {
      setPurgeSaving(false);
    }
  }

  async function addTuteur(confirmReuse = false) {
    if (!orgId || !tuteurEleve) return;
    if (!tuteurForm.name.trim() || !tuteurForm.phone.trim()) {
      toast.error("Nom et téléphone requis.");
      return;
    }
    if (!tuteurForm.photoUrl) {
      toast.error("La photo du tuteur est obligatoire.");
      return;
    }
    if (tuteurForm.email.trim() && !tuteurForm.email.trim().includes("@")) {
      toast.error("Adresse email invalide (ou laissez le champ vide).");
      return;
    }
    setTuteurSaving(true);
    try {
      const res = await fetch("/api/school/tuteurs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          eleveId: tuteurEleve.id,
          name: tuteurForm.name.trim(),
          phone: tuteurForm.phone.trim(),
          email: tuteurForm.email.trim() || undefined,
          relation: tuteurForm.relation,
          photoUrl: tuteurForm.photoUrl,
          isPrimary: tuteurForm.isPrimary,
          confirmReuse: confirmReuse || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        credentials?: { login: string; password: string } | null;
        needsConfirmation?: { name: string; login: string };
      } | null;
      if (!res.ok) {
        if (res.status === 409 && json?.needsConfirmation) {
          setPhoneConflict({
            name: json.needsConfirmation.name,
            login: json.needsConfirmation.login,
            retry: () => addTuteur(true),
          });
          return;
        }
        toast.error(json?.error ?? "Ajout impossible");
        return;
      }
      toast.success("Tuteur ajouté");
      setTuteurEleve(null);
      setTuteurForm(emptyTuteur());
      if (json?.credentials) {
        setCredentials({
          name: tuteurForm.name.trim(),
          phone: tuteurForm.phone.trim(),
          credentials: json.credentials,
        });
      }
      void reload();
    } finally {
      setTuteurSaving(false);
    }
  }

  async function deleteTuteur(tuteur: TuteurDto) {
    if (!orgId) return;
    const res = await fetch(`/api/school/tuteurs?orgId=${orgId}&id=${tuteur.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Suppression impossible");
      return;
    }
    toast.success("Tuteur retiré");
    void reload();
  }

  /** Réinitialise ou crée les identifiants du parent : mot de passe lisible, sessions invalidées.
   *  AUCUNE adresse email demandée : l'identifiant est généré automatiquement. */
  async function resetCredentialsTuteur(confirmReuse = false) {
    if (!orgId || !resetTuteur || resetSaving) return;
    setResetSaving(true);
    const action = resetTuteur.hasAccount ? "reset" : "create";
    try {
      const res = await fetch("/api/school/tuteurs/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          tuteurId: resetTuteur.id,
          action,
          confirmReuse: confirmReuse || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        credentials?: { login: string; password: string } | null;
        compteExistant?: boolean;
        space?: string;
        needsConfirmation?: { name: string; login: string };
      } | null;
      if (!res.ok) {
        if (res.status === 409 && json?.needsConfirmation) {
          setPhoneConflict({
            name: json.needsConfirmation.name,
            login: json.needsConfirmation.login,
            retry: () => resetCredentialsTuteur(true),
          });
          return;
        }
        toast.error(json?.error ?? "Opération impossible");
        return;
      }
      if (json?.credentials) {
        setCredentials({
          name: resetTuteur.name,
          phone: resetTuteur.phone,
          credentials: json.credentials,
        });
        toast.success(
          action === "create"
            ? "Compte PWA créé — partagez les identifiants au parent"
            : "Nouveaux identifiants générés — partagez-les au parent"
        );
      } else if (json?.compteExistant) {
        // Le numéro correspondait à un compte existant (mot de passe conservé).
        toast.info(
          "Compte existant rattaché — le mot de passe actuel est conservé. Utilisez Réinitialiser pour en générer un nouveau à partager."
        );
      }
      setResetTuteur(null);
      void reload();
    } finally {
      setResetSaving(false);
    }
  }

  function openClasses() {
    setDrafts(Object.fromEntries(classes.map((c) => [c.id, { name: c.name, sortieMode: c.sortieMode }])));
    setNewClassName("");
    setNewClassNiveau("");
    setClassesOpen(true);
  }

  async function createClasse() {
    if (!orgId) return;
    if (!newClassName.trim()) {
      toast.error("Nom de la classe requis.");
      return;
    }
    setClassSaving(true);
    try {
      const res = await fetch("/api/school/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, name: newClassName.trim(), niveau: newClassNiveau.trim() || undefined }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      toast.success("Classe créée");
      setNewClassName("");
      setNewClassNiveau("");
      const list = await reload();
      if (list) setDrafts(Object.fromEntries(list.map((c) => [c.id, { name: c.name, sortieMode: c.sortieMode }])));
    } finally {
      setClassSaving(false);
    }
  }

  async function saveClasse(classeId: string) {
    if (!orgId) return;
    const draft = drafts[classeId];
    if (!draft || !draft.name.trim()) {
      toast.error("Nom de la classe requis.");
      return;
    }
    setClassSaving(true);
    try {
      const res = await fetch("/api/school/classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, id: classeId, name: draft.name.trim(), details: { sortieMode: draft.sortieMode } }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Mise à jour impossible");
        return;
      }
      toast.success("Classe mise à jour");
      void reload();
    } finally {
      setClassSaving(false);
    }
  }

  if (!ready) {
    return <div className="mx-auto max-w-6xl p-6 text-sm text-muted-foreground">Chargement…</div>;
  }

  const filtered = eleves.filter((e) => {
    if (classeFilter !== "ALL" && e.classeId !== classeFilter) return false;
    if (absentsSeuls) {
      // Absents = sans entrée scannée aujourd'hui (déclaré ou non — l'excusé reste absent).
      if (e.jour.statut === "PRESENT" || e.jour.statut === "SORTI") return false;
    }
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${e.firstName} ${e.lastName} ${e.matricule ?? ""}`.toLowerCase().includes(q);
  });

  const grouped = new Map<string, EleveDto[]>();
  for (const e of filtered) {
    const list = grouped.get(e.classeName) ?? [];
    list.push(e);
    grouped.set(e.classeName, list);
  }

  // Compteurs par classe (présents / absents) — ex : « CI A : 28 présents, 2 absents ».
  const compteursClasse = new Map<string, { presents: number; absents: number }>();
  for (const e of eleves) {
    const c = compteursClasse.get(e.classeName) ?? { presents: 0, absents: 0 };
    if (e.jour.statut === "PRESENT" || e.jour.statut === "SORTI") c.presents += 1;
    else c.absents += 1;
    compteursClasse.set(e.classeName, c);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            Élèves et tuteurs
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Inscriptions, cartes QR et personnes autorisées à récupérer.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={orgId} onValueChange={(v) => { setOrgId(v); storeOrgId(v); }}>
            <SelectTrigger className="h-11 w-[210px]" aria-label="Choisir l'école">
              <SelectValue placeholder="École" />
            </SelectTrigger>
            <SelectContent>
              {orgs.map((o) => (
                <SelectItem key={o.organisation.id} value={o.organisation.id}>
                  {o.organisation.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" className="h-11" onClick={openClasses}>
            <BookOpen className="size-4" aria-hidden="true" />
            Classes
          </Button>
          <Button
            className="h-11 bg-emerald-600 text-white hover:bg-emerald-700"
            onClick={() => {
              setForm((f) => ({ ...f, classeId: classeFilter !== "ALL" ? classeFilter : "" }));
              setCreateOpen(true);
            }}
          >
            <UserPlus className="size-4" aria-hidden="true" />
            Nouvel élève
          </Button>
        </div>
      </div>

      {/* Filtres : recherche + classe + « absents uniquement » */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un élève (nom, matricule)…"
              className="h-11 pl-9"
              aria-label="Rechercher un élève"
            />
          </div>
          <Select value={classeFilter} onValueChange={setClasseFilter}>
            <SelectTrigger className="h-11 w-full sm:w-[220px]" aria-label="Filtrer par classe">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Toutes les classes</SelectItem>
              {classes.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {libelleClasse(c.name)} ({c.effectif})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant={absentsSeuls ? "default" : "outline"}
            className={cn("h-11", absentsSeuls ? "bg-red-600 text-white hover:bg-red-700" : "text-red-700 hover:bg-red-50")}
            onClick={() => setAbsentsSeuls((v) => !v)}
            aria-pressed={absentsSeuls}
          >
            <UserX className="size-4" aria-hidden="true" />
            Absents uniquement
          </Button>
        </CardContent>
      </Card>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-stone-100" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Aucun élève. Cliquez sur « Nouvel élève » pour inscrire le premier.
          </CardContent>
        </Card>
      ) : (
        [...grouped.entries()].map(([classeName, list]) => {
          const ouvert = classesOuvertes[classeName] ?? true;
          const c = compteursClasse.get(classeName);
          return (
          <Card key={classeName}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                  onClick={() => setClassesOuvertes((prev) => ({ ...prev, [classeName]: !ouvert }))}
                  aria-expanded={ouvert}
                >
                  <span className="flex items-center gap-2">
                    <ChevronDown className={cn("size-4 shrink-0 text-stone-400 transition-transform", !ouvert && "-rotate-90")} aria-hidden="true" />
                    {libelleClasse(classeName)}
                    <span className="text-xs font-medium text-muted-foreground">({list.length} élèves)</span>
                  </span>
                  {c ? (
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">{c.presents} présent{c.presents === 1 ? "" : "s"}</Badge>
                      <Badge className={cn(c.absents > 0 ? "border-red-200 bg-red-100 text-red-800" : "border-stone-200 bg-stone-100 text-stone-600")}>
                        {c.absents} absent{c.absents === 1 ? "" : "s"}
                      </Badge>
                    </span>
                  ) : null}
                </button>
              </CardTitle>
            </CardHeader>
            {ouvert ? (
            <CardContent className="space-y-3">
              {list.map((e) => (
                <div key={e.id} className="rounded-xl border p-3">
                  <div className="flex items-start gap-3">
                    <PhotoOrInitials photoUrl={e.photoUrl} name={`${e.firstName} ${e.lastName}`} className="size-12" />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {e.firstName} {e.lastName}
                        {e.statut === "SORTI" ? (
                          <Badge className="border-stone-200 bg-stone-100 text-stone-600">Sorti</Badge>
                        ) : null}
                        {e.statut === "ACTIF" && !e.carteActive ? (
                          <Badge className="border-red-200 bg-red-100 text-red-700">Carte bloquée</Badge>
                        ) : null}
                        {e.jour.statut === "PRESENT" ? (
                          <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">Présent</Badge>
                        ) : null}
                        {e.sortieAutonome ? (
                          <Badge
                            className="border-emerald-300 bg-emerald-50 text-emerald-800"
                            title="Sortie seul autorisée — activée uniquement par les parents depuis leur PWA. Le gardien verra la coche verte."
                          >
                            Sortie autonome (parent)
                          </Badge>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Carte {e.carteCode} · matricule {e.matricule ?? "—"} · {e.anneeLabel ?? "année non définie"}
                        {e.jour.entreeAt ? ` · entrée ${formatHeureDakar(e.jour.entreeAt)}` : ""}
                        {e.jour.sortieAt ? ` · sortie ${formatHeureDakar(e.jour.sortieAt)}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Button asChild size="sm" variant="outline" className="h-9">
                        <Link href={`/school/carte/${e.id}`}>
                          <QrCode className="size-4" aria-hidden="true" />
                          Carte QR
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9"
                        onClick={() => {
                          setEditEleve(e);
                          setEditForm({
                            firstName: e.firstName,
                            lastName: e.lastName,
                            allergies: e.allergies ?? "",
                            sexe: e.sexe,
                            matricule: e.matricule ?? "",
                            classeId: e.classeId,
                            statut: e.statut,
                            photoUrl: e.photoUrl,
                          });
                        }}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Modifier
                      </Button>
                      {e.statut === "ACTIF" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className={cn("h-9", e.carteActive ? "text-amber-700 hover:bg-amber-50" : "text-emerald-700 hover:bg-emerald-50")}
                          onClick={() => void toggleCarte(e)}
                        >
                          {e.carteActive ? (
                            <>
                              <Ban className="size-4" aria-hidden="true" />
                              Bloquer la carte
                            </>
                          ) : (
                            <>
                              <RotateCcw className="size-4" aria-hidden="true" />
                              Réactiver la carte
                            </>
                          )}
                        </Button>
                      ) : null}
                      {e.statut === "ACTIF" ? (
                        <Button size="sm" variant="outline" className="h-9 text-amber-700 hover:bg-amber-50" onClick={() => setSortirEleve(e)}>
                          <DoorOpen className="size-4" aria-hidden="true" />
                          Sortir
                        </Button>
                      ) : null}
                      <Button size="sm" variant="outline" className="h-9 text-red-700 hover:bg-red-50" onClick={() => setPurgeEleve(e)}>
                        <Trash2 className="size-4" aria-hidden="true" />
                        Supprimer
                      </Button>
                    </div>
                  </div>

                  {/* Tuteurs */}
                  <div className="mt-3 border-t pt-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                        Tuteurs ({e.tuteurs.length})
                      </p>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1 text-emerald-700"
                        onClick={() => {
                          setTuteurEleve(e);
                          setTuteurForm(emptyTuteur());
                        }}
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Ajouter un tuteur
                      </Button>
                    </div>
                    {e.tuteurs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Aucun tuteur — ajoutez au moins une personne autorisée.</p>
                    ) : (
                      <ul className="mt-1 grid gap-2 sm:grid-cols-2">
                        {e.tuteurs.map((t) => (
                          <li key={t.id} className="flex items-center gap-2.5 rounded-lg bg-stone-50 p-2">
                            <PhotoOrInitials photoUrl={t.photoUrl} name={t.name} className="size-10" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">
                                {t.name}
                                {t.isPrimary ? <Badge className="ml-1.5 border-emerald-200 bg-emerald-100 text-emerald-800">Principal</Badge> : null}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {t.phone} · {RELATIONS.find((r) => r.value === t.relation)?.label ?? t.relation}
                                {t.hasAccount ? " · compte PWA" : ""}
                              </p>
                              {t.login ? (
                                <p className="truncate font-mono text-[11px] text-emerald-800" title="Identifiant de connexion du parent">
                                  {t.login}
                                </p>
                              ) : null}
                            </div>
                            {t.hasAccount ? (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-8 text-emerald-700"
                                aria-label={`Gérer les identifiants de ${t.name}`}
                                title="Réinitialiser les identifiants du parent (à repartager par WhatsApp ou email)"
                                onClick={() => setResetTuteur(t)}
                              >
                                <KeyRound className="size-4" aria-hidden="true" />
                              </Button>
                            ) : (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-8 text-amber-700"
                                aria-label={`Créer le compte PWA de ${t.name}`}
                                title="Créer le compte PWA du parent et générer ses identifiants (à partager par WhatsApp ou email)"
                                onClick={() => setResetTuteur(t)}
                              >
                                <UserPlus className="size-4" aria-hidden="true" />
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-8 text-red-600"
                              aria-label={`Retirer le tuteur ${t.name}`}
                              onClick={() => void deleteTuteur(t)}
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
            ) : (
              <CardContent className="py-3 text-center text-xs text-muted-foreground">
                Classe repliée — cliquez sur le titre pour afficher les {list.length} élèves.
              </CardContent>
            )}
          </Card>
          );
        })
      )}

      {/* Dialog : nouvel élève */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Inscrire un élève</DialogTitle>
            <DialogDescription>
              La carte QR est générée automatiquement. Chaque tuteur requiert une photo (affichée au vigile à la sortie).
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-classe">Classe</Label>
              <Select value={form.classeId} onValueChange={(v) => setForm((f) => ({ ...f, classeId: v }))}>
                <SelectTrigger id="new-classe" className="h-11">
                  <SelectValue placeholder="Choisir une classe" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-matricule">Matricule (optionnel)</Label>
              <Input id="new-matricule" value={form.matricule} onChange={(e) => setForm((f) => ({ ...f, matricule: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-first">Prénom</Label>
              <Input id="new-first" value={form.firstName} onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-allergies">Allergies graves (visibles sur la carte scannée)</Label>
              <Input id="new-allergies" value={form.allergies} onChange={(e) => setForm((f) => ({ ...f, allergies: e.target.value }))} placeholder="Ex : arachide (grave) — ou vide" className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-last">Nom</Label>
              <Input id="new-last" value={form.lastName} onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sexe">Sexe (obligatoire)</Label>
              <Select value={form.sexe} onValueChange={(v) => setForm((f) => ({ ...f, sexe: v }))}>
                <SelectTrigger id="new-sexe" className="h-11">
                  <SelectValue placeholder="Choisir le sexe" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="F">Fille</SelectItem>
                  <SelectItem value="M">Garçon</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-birth">Date de naissance (optionnel)</Label>
              <Input id="new-birth" type="date" value={form.birthDate} onChange={(e) => setForm((f) => ({ ...f, birthDate: e.target.value }))} className="h-11" />
            </div>
            <PhotoInput label="Photo de l'élève" value={form.photoUrl} onChange={(dataUrl) => setForm((f) => ({ ...f, photoUrl: dataUrl }))} />
          </div>

          <div className="space-y-3 rounded-xl border p-3">
            <p className="text-sm font-semibold">Tuteurs autorisés</p>
            {tuteursForm.map((t, index) => (
              <div key={index} className="grid gap-2 rounded-lg bg-stone-50 p-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`t-name-${index}`}>Nom du tuteur</Label>
                  <Input
                    id={`t-name-${index}`}
                    value={t.name}
                    onChange={(e) =>
                      setTuteursForm((list) => list.map((x, i) => (i === index ? { ...x, name: e.target.value } : x)))
                    }
                    className="h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`t-phone-${index}`}>Téléphone (WhatsApp)</Label>
                  <Input
                    id={`t-phone-${index}`}
                    type="tel"
                    inputMode="tel"
                    value={t.phone}
                    onChange={(e) =>
                      setTuteursForm((list) => list.map((x, i) => (i === index ? { ...x, phone: e.target.value } : x)))
                    }
                    className="h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`t-rel-${index}`}>Relation</Label>
                  <Select
                    value={t.relation}
                    onValueChange={(v) => setTuteursForm((list) => list.map((x, i) => (i === index ? { ...x, relation: v } : x)))}
                  >
                    <SelectTrigger id={`t-rel-${index}`} className="h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RELATIONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <PhotoInput
                    label="Photo du tuteur"
                    value={t.photoUrl}
                    onChange={(dataUrl) => setTuteursForm((list) => list.map((x, i) => (i === index ? { ...x, photoUrl: dataUrl } : x)))}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="radio"
                    name="isPrimary"
                    checked={t.isPrimary}
                    onChange={() => setTuteursForm((list) => list.map((x, i) => ({ ...x, isPrimary: i === index })))}
                    aria-label={`Tuteur principal : ${t.name || "nouveau tuteur"}`}
                  />
                  Tuteur principal (contact prioritaire)
                </label>
                {tuteursForm.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-600 sm:col-span-2"
                    onClick={() => setTuteursForm((list) => list.filter((_, i) => i !== index))}
                  >
                    Retirer ce tuteur
                  </Button>
                ) : null}
              </div>
            ))}
            <Button type="button" variant="outline" className="gap-1" onClick={() => setTuteursForm((list) => [...list, emptyTuteur()])}>
              <Plus className="size-4" aria-hidden="true" />
              Ajouter un autre tuteur
            </Button>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => void createEleve()} disabled={creating} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {creating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <GraduationCap className="size-4" aria-hidden="true" />}
              Inscrire l&apos;élève
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog : modifier élève */}
      <Dialog open={Boolean(editEleve)} onOpenChange={(open) => !open && setEditEleve(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Modifier {editEleve?.firstName} {editEleve?.lastName}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-first">Prénom</Label>
              <Input id="edit-first" value={editForm.firstName} onChange={(e) => setEditForm((f) => ({ ...f, firstName: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-last">Nom</Label>
              <Input id="edit-last" value={editForm.lastName} onChange={(e) => setEditForm((f) => ({ ...f, lastName: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-mat">Matricule</Label>
              <Input id="edit-mat" value={editForm.matricule} onChange={(e) => setEditForm((f) => ({ ...f, matricule: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-sexe">Sexe</Label>
              <Select value={editForm.sexe} onValueChange={(v) => setEditForm((f) => ({ ...f, sexe: v }))}>
                <SelectTrigger id="edit-sexe" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="F">Fille</SelectItem>
                  <SelectItem value="M">Garçon</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-classe">Classe</Label>
              <Select value={editForm.classeId} onValueChange={(v) => setEditForm((f) => ({ ...f, classeId: v }))}>
                <SelectTrigger id="edit-classe" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-statut">Statut</Label>
              <Select value={editForm.statut} onValueChange={(v) => setEditForm((f) => ({ ...f, statut: v }))}>
                <SelectTrigger id="edit-statut" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIF">Actif</SelectItem>
                  <SelectItem value="SORTI">Sorti de l&apos;école</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <PhotoInput label="Photo de l'élève" value={editForm.photoUrl} onChange={(dataUrl) => setEditForm((f) => ({ ...f, photoUrl: dataUrl }))} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditEleve(null)}>
              Annuler
            </Button>
            <Button onClick={() => void saveEdit()} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog : ajouter un tuteur */}
      <Dialog open={Boolean(tuteurEleve)} onOpenChange={(open) => !open && setTuteurEleve(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ajouter un tuteur</DialogTitle>
            <DialogDescription>
              Pour {tuteurEleve?.firstName} {tuteurEleve?.lastName}. Le QR tuteur « TUT-… » sera imprimable depuis la carte élève.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="tuteur-name">Nom complet</Label>
              <Input id="tuteur-name" value={tuteurForm.name} onChange={(e) => setTuteurForm((f) => ({ ...f, name: e.target.value }))} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tuteur-phone">Téléphone (WhatsApp)</Label>
              <Input id="tuteur-phone" type="tel" inputMode="tel" value={tuteurForm.phone} onChange={(e) => setTuteurForm((f) => ({ ...f, phone: e.target.value }))} className="h-11" />
              <p className="text-xs text-muted-foreground">
                Aucune adresse email requise : les identifiants sont générés automatiquement, le parent se connecte avec
                son numéro et le mot de passe partagé.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tuteur-relation">Relation</Label>
              <Select value={tuteurForm.relation} onValueChange={(v) => setTuteurForm((f) => ({ ...f, relation: v }))}>
                <SelectTrigger id="tuteur-relation" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RELATIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <PhotoInput
              label="Photo du tuteur"
              required
              value={tuteurForm.photoUrl}
              onChange={(dataUrl) => setTuteurForm((f) => ({ ...f, photoUrl: dataUrl }))}
            />
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={tuteurForm.isPrimary} onCheckedChange={(v) => setTuteurForm((f) => ({ ...f, isPrimary: v }))} />
              Tuteur principal
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTuteurEleve(null)}>
              Annuler
            </Button>
            <Button onClick={() => void addTuteur()} disabled={tuteurSaving}>
              {tuteurSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Ajouter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog : gestion des classes */}
      <Dialog open={classesOpen} onOpenChange={setClassesOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Classes de l&apos;école</DialogTitle>
            <DialogDescription>
              Le mode de sortie règle le vigile : « Tuteur requis » impose le scan du QR tuteur à la sortie, « Autonome » laisse sortir l&apos;élève directement.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_1fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="classe-new-name">Nouvelle classe</Label>
              <Input id="classe-new-name" value={newClassName} onChange={(e) => setNewClassName(e.target.value)} placeholder="Ex : CM2-A" className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="classe-new-niveau">Niveau (optionnel)</Label>
              <Input id="classe-new-niveau" value={newClassNiveau} onChange={(e) => setNewClassNiveau(e.target.value)} placeholder="Ex : CM2" className="h-11" />
            </div>
            <div className="flex items-end">
              <Button type="button" onClick={() => void createClasse()} disabled={classSaving} className="h-11 w-full gap-1 sm:w-auto">
                <Plus className="size-4" aria-hidden="true" />
                Créer
              </Button>
            </div>
          </div>

          <ul className="space-y-2">
            {classes.length === 0 ? (
              <li className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                Aucune classe — créez la première ci-dessus.
              </li>
            ) : (
              classes.map((c) => {
                const draft = drafts[c.id];
                return (
                  <li key={c.id} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_1fr_auto_auto]">
                    <Input
                      value={draft?.name ?? c.name}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [c.id]: { name: e.target.value, sortieMode: draft?.sortieMode ?? c.sortieMode } }))
                      }
                      aria-label={`Nom de la classe ${c.name}`}
                      className="h-11"
                    />
                    <Select
                      value={draft?.sortieMode ?? c.sortieMode}
                      onValueChange={(v) =>
                        setDrafts((prev) => ({ ...prev, [c.id]: { name: draft?.name ?? c.name, sortieMode: v } }))
                      }
                    >
                      <SelectTrigger className="h-11" aria-label={`Mode de sortie ${c.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="TUTEUR_REQUIS">Sortie : tuteur requis</SelectItem>
                        <SelectItem value="AUTONOME">Sortie : autonome</SelectItem>
                      </SelectContent>
                    </Select>
                    <span className="flex items-center text-xs text-muted-foreground">{c.effectif} élèves</span>
                    <Button type="button" variant="outline" className="h-11" onClick={() => void saveClasse(c.id)} disabled={classSaving}>
                      Enregistrer
                    </Button>
                  </li>
                );
              })
            )}
          </ul>
        </DialogContent>
      </Dialog>

      {/* Confirmation sortie */}
      <AlertDialog open={Boolean(sortirEleve)} onOpenChange={(open) => !open && setSortirEleve(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Marquer cet élève comme sorti ?</AlertDialogTitle>
            <AlertDialogDescription>
              {sortirEleve?.firstName} {sortirEleve?.lastName} ne pourra plus scanner. L&apos;historique du journal est conservé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => void confirmerSortie()}>
              Confirmer la sortie
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Identifiants générés pour un parent — à transmettre par WhatsApp */}
      <Dialog open={credentials !== null} onOpenChange={(v) => !v && setCredentials(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Identifiants de {credentials?.name}</DialogTitle>
            <DialogDescription>
              Transmettez ces identifiants au parent par WhatsApp ou email : il s&apos;en sert pour se
              connecter et suivre la présence de son enfant depuis son espace Smart School.
            </DialogDescription>
          </DialogHeader>
          {credentials && (
            <CredentialsCard
              entry={{
                name: credentials.name,
                roleLabel: "Parent",
                phone: credentials.phone,
                credentials: credentials.credentials,
              }}
              space={`Smart School — ${orgs.find((o) => o.organisation.id === orgId)?.organisation.name ?? ""}`}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Création / réinitialisation des identifiants d'un parent */}
      <Dialog open={resetTuteur !== null} onOpenChange={(v) => !v && setResetTuteur(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {resetTuteur?.hasAccount
                ? `Réinitialiser les identifiants de ${resetTuteur?.name}`
                : `Créer le compte PWA de ${resetTuteur?.name}`}
            </DialogTitle>
            <DialogDescription>
              {resetTuteur?.hasAccount
                ? "Un nouveau mot de passe lisible sera généré (l'identifiant de connexion est conservé) et les sessions en cours seront déconnectées. Les nouveaux identifiants s'afficheront prêts à être partagés par WhatsApp ou email."
                : "Ce tuteur n'a pas encore de compte PWA : les identifiants (numéro + mot de passe lisible) seront générés automatiquement — aucune adresse email n'est requise. Le parent pourra alors suivre la présence de son enfant depuis son téléphone."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetTuteur(null)}>
              Annuler
            </Button>
            <Button
              onClick={() => void resetCredentialsTuteur()}
              disabled={resetSaving}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {resetSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <KeyRound className="size-4" aria-hidden="true" />}
              {resetTuteur?.hasAccount ? "Générer de nouveaux identifiants" : "Générer les identifiants"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suppression définitive d'un élève + ses parents */}
      <AlertDialog open={purgeEleve !== null} onOpenChange={(v) => !v && setPurgeEleve(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-red-600" aria-hidden="true" />
              Supprimer définitivement {purgeEleve?.firstName} {purgeEleve?.lastName} ?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                <p>
                  Cette action est <span className="font-semibold text-red-700">irréversible</span> et supprime :
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>
                    la fiche de l&apos;élève, sa carte QR ({purgeEleve?.carteCode ?? "—"}) et son historique d&apos;affichage ;
                  </li>
                  <li>
                    les{" "}
                    <span className="font-semibold">{purgeEleve?.tuteurs.length ?? 0} parent(s)</span> et leurs accès :{" "}
                    {purgeEleve?.tuteurs.map((t) => t.name).join(", ") || "aucun"} ;
                  </li>
                  <li>abonnements cantine/bus, alertes et déclarations de l&apos;élève.</li>
                </ul>
                <p className="text-xs text-muted-foreground">
                  Les comptes parents qui ne sont tuteur d&apos;aucun autre élève (et rattachés à rien d&apos;autre) sont
                  désactivés. Les scans horodatés restent en base pour l&apos;audit. Pour conserver l&apos;historique sans
                  supprimer, utilisez plutôt « Sortir ».
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => void confirmerPurge()}
            >
              {purgeSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
              Supprimer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Numéro déjà titulaire d'un compte — rattachement à confirmer */}
      <Dialog open={phoneConflict !== null} onOpenChange={(v) => !v && setPhoneConflict(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-amber-600" aria-hidden="true" />
              Ce numéro a déjà un compte
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-left">
                <p>
                  Le numéro saisi appartient déjà au compte de{" "}
                  <span className="font-semibold text-foreground">{phoneConflict?.name}</span> (
                  <span className="font-medium">{phoneConflict?.login}</span>).
                </p>
                <p>
                  S&apos;agit-il de la <span className="font-semibold">même personne</span> — par exemple un parent de
                  plusieurs enfants de l&apos;école ? En confirmant, une fiche tuteur supplémentaire est rattachée à ce
                  compte.
                </p>
                <p className="text-xs text-muted-foreground">
                  Si c&apos;est une <span className="font-semibold">autre personne</span>, annulez et saisissez un numéro
                  différent : deux parents distincts ne peuvent pas partager le même numéro.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPhoneConflict(null)}>
              Annuler — corriger le numéro
            </Button>
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={() => {
                const task = phoneConflict?.retry;
                setPhoneConflict(null);
                if (task) void task();
              }}
            >
              <Link2 className="size-4" aria-hidden="true" />
              Oui, rattacher au compte existant
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
