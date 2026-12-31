"use client";

// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Console « Écoles » / « Boutiques » (composant partagé).
// Flux : le superadmin crée l'organisation + les identifiants des responsables
// (directeur/vigile pour une école, patron pour un commerce) ; chaque
// responsable se connecte ensuite avec son numéro (code par SMS) et gère
// le reste depuis la PWA (élèves, employés, cantine, paie…).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, GraduationCap, Loader2, Phone, Plus, Store } from "lucide-react";
import { toast } from "sonner";
import { formatPhone } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";

type Responsable = { name: string; phone: string; role: string; roleLabel: string };
type OrgRow = {
  id: string;
  name: string;
  type: string;
  neighborhood: string | null;
  status: string;
  createdAt: string;
  responsables: Responsable[];
  nbEleves: number;
  nbUnites: number;
  nbEmployes: number;
};

const ROLE_LABELS: Record<string, string> = {
  DIRECTEUR: "Directeur",
  ENSEIGNANT: "Enseignant",
  GARDIEN: "Gardien / Vigile",
  PARENT: "Parent",
  PATRON: "Patron",
  MANAGER: "Manager",
  EMPLOYE: "Employé",
};

async function callApi(
  url: string,
  method: "GET" | "POST",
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

export function OrgAdminClient({ orgType }: { orgType: "SCHOOL" | "BUSINESS" }) {
  const isSchool = orgType === "SCHOOL";
  const [orgs, setOrgs] = useState<OrgRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ name: string; responsables: Responsable[] } | null>(null);

  // Champs du formulaire
  const [name, setName] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [classes, setClasses] = useState("");
  const [boutiques, setBoutiques] = useState("");
  const [dirName, setDirName] = useState("");
  const [dirPhone, setDirPhone] = useState("");
  const [vigileName, setVigileName] = useState("");
  const [vigilePhone, setVigilePhone] = useState("");
  const [extraName, setExtraName] = useState("");
  const [extraPhone, setExtraPhone] = useState("");
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    async function load() {
      const { ok, data, error } = await callApi(`/api/superadmin/organisations?type=${orgType}`, "GET");
      if (!alive) return;
      if (ok && data) setOrgs((data.organisations as OrgRow[]) ?? []);
      else {
        setOrgs([]);
        if (error) toast.error(error);
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [orgType, nonce]);

  function resetForm() {
    setName("");
    setNeighborhood("");
    setClasses("");
    setBoutiques("");
    setDirName("");
    setDirPhone("");
    setVigileName("");
    setVigilePhone("");
    setExtraName("");
    setExtraPhone("");
  }

  const phoneOk = (p: string) => /^\+?\d{8,15}$/.test(p.replace(/[\s.-]/g, ""));

  async function create() {
    if (!name.trim()) return toast.error("Le nom est requis");
    if (!dirName.trim() || !phoneOk(dirPhone))
      return toast.error(isSchool ? "Identifiants du directeur requis" : "Identifiants du patron requis");
    if (isSchool && (!vigileName.trim() || !phoneOk(vigilePhone)))
      return toast.error("Identifiants du vigile requis (c'est lui qui scanne les élèves)");
    if (!isSchool && boutiques.trim().length === 0)
      return toast.error("Ajoutez au moins une boutique (une par ligne)");

    const responsables: { phone: string; name: string; role: string }[] = [
      { phone: dirPhone, name: dirName, role: isSchool ? "DIRECTEUR" : "PATRON" },
    ];
    if (isSchool) responsables.push({ phone: vigilePhone, name: vigileName, role: "GARDIEN" });
    if (extraName.trim() && phoneOk(extraPhone)) {
      responsables.push({ phone: extraPhone, name: extraName, role: isSchool ? "ENSEIGNANT" : "MANAGER" });
    }

    const body: Record<string, unknown> = { name: name.trim(), type: orgType };
    if (neighborhood.trim()) body.neighborhood = neighborhood.trim();
    if (isSchool) {
      body.classes = classes.split(",").map((c) => c.trim()).filter(Boolean);
    } else {
      body.boutiques = boutiques.split("\n").map((l) => l.trim()).filter(Boolean).map((nom) => ({ name: nom }));
    }
    body.responsables = responsables;

    setCreating(true);
    const { ok, error } = await callApi("/api/core/organisations", "POST", body);
    setCreating(false);
    if (!ok) return toast.error(error ?? "Création impossible");
    toast.success(isSchool ? "École créée" : "Commerce créé");
    setCreated({ name: name.trim(), responsables: responsables.map((r) => ({ ...r, roleLabel: ROLE_LABELS[r.role] ?? r.role })) });
    setOpen(false);
    resetForm();
    reload();
  }

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {isSchool
            ? "Créez l'école et les identifiants du directeur (et du vigile). Le directeur se connecte puis gère le reste : élèves, tuteurs, cantine, bus…"
            : "Créez le commerce et les identifiants du patron. Le patron se connecte puis crée ses employés, la paie, les alertes…"}
        </p>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="shrink-0">
              <Plus className="h-4 w-4" /> {isSchool ? "Nouvelle école" : "Nouveau commerce"}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{isSchool ? "Nouvelle école" : "Nouveau commerce"}</DialogTitle>
              <DialogDescription>
                {isSchool
                  ? "Le directeur et le vigile se connecteront avec leur numéro de téléphone (code reçu par SMS)."
                  : "Le patron se connectera avec son numéro de téléphone (code reçu par SMS)."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="org-name">{isSchool ? "Nom de l'école" : "Nom du commerce"} *</Label>
                  <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={isSchool ? "École Al Azhar" : "Boutique Chez Fatou"} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="org-quartier">Quartier</Label>
                  <Input id="org-quartier" value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} placeholder="Mermoz" />
                </div>
              </div>

              {isSchool ? (
                <div className="space-y-1.5">
                  <Label htmlFor="org-classes">Classes (séparées par des virgules)</Label>
                  <Input id="org-classes" value={classes} onChange={(e) => setClasses(e.target.value)} placeholder="CI-A, CP-B, CM2-A" />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="org-boutiques">Boutiques (une par ligne)</Label>
                  <Textarea id="org-boutiques" value={boutiques} onChange={(e) => setBoutiques(e.target.value)} rows={3} placeholder={"Boutique Almadies\nBoutique Ngor"} />
                </div>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                <p className="text-sm font-medium">{isSchool ? "Identifiants du directeur *" : "Identifiants du patron *"}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-name">Nom</Label>
                    <Input id="dir-name" value={dirName} onChange={(e) => setDirName(e.target.value)} placeholder={isSchool ? "M. Diallo" : "Mme Fatou"} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dir-phone">Téléphone (connexion par SMS)</Label>
                    <Input id="dir-phone" value={dirPhone} onChange={(e) => setDirPhone(e.target.value)} placeholder="+221 77 123 45 67" inputMode="tel" />
                  </div>
                </div>
              </div>

              {isSchool && (
                <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                  <p className="text-sm font-medium">Identifiants du vigile * (scanner entrée / sortie)</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-name">Nom</Label>
                      <Input id="vig-name" value={vigileName} onChange={(e) => setVigileName(e.target.value)} placeholder="M. Ndiaye" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vig-phone">Téléphone</Label>
                      <Input id="vig-phone" value={vigilePhone} onChange={(e) => setVigilePhone(e.target.value)} placeholder="+221 76 987 65 43" inputMode="tel" />
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 space-y-3">
                <p className="text-sm font-medium">{isSchool ? "Enseignant (optionnel)" : "Gérant / manager (optionnel)"}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-name">Nom</Label>
                    <Input id="extra-name" value={extraName} onChange={(e) => setExtraName(e.target.value)} placeholder="Mme Sow" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="extra-phone">Téléphone</Label>
                    <Input id="extra-phone" value={extraPhone} onChange={(e) => setExtraPhone(e.target.value)} placeholder="+221 78 555 55 55" inputMode="tel" />
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
              <Button onClick={create} disabled={creating}>
                {creating && <Loader2 className="h-4 w-4 animate-spin" />} Créer
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Résultat : identifiants créés */}
      <Dialog open={created !== null} onOpenChange={(v) => !v && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-emerald-600" /> {created?.name}
            </DialogTitle>
            <DialogDescription>
              Identifiants créés. Chaque responsable se connecte sur smartone.qrtags.pro avec son numéro : il reçoit un code par SMS, puis il gère le reste depuis son espace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {created?.responsables.map((r) => (
              <div key={r.phone} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="font-medium">{r.name}</p>
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    <Phone className="h-3 w-3" /> {formatPhone(r.phone)}
                  </p>
                </div>
                <Badge variant="secondary">{r.roleLabel}</Badge>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Liste */}
      {orgs === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : orgs.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
          Aucune {isSchool ? "école" : "boutique"} pour le moment — cliquez sur « {isSchool ? "Nouvelle école" : "Nouveau commerce"} ».
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {orgs.map((o) => (
            <Card key={o.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {isSchool ? <GraduationCap className="h-5 w-5 shrink-0 text-blue-700" /> : <Store className="h-5 w-5 shrink-0 text-amber-600" />}
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{o.name}</p>
                      <p className="text-xs text-muted-foreground">{o.neighborhood ?? "—"} · créé le {new Date(o.createdAt).toLocaleDateString("fr-FR")}</p>
                    </div>
                  </div>
                  {o.status === "SUSPENDED" ? <Badge variant="destructive">Suspendu</Badge> : <Badge className="bg-emerald-600">Actif</Badge>}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {isSchool ? (
                    <>
                      <Badge variant="outline">{o.nbUnites} classes</Badge>
                      <Badge variant="outline">{o.nbEleves} élèves</Badge>
                    </>
                  ) : (
                    <>
                      <Badge variant="outline">{o.nbUnites} boutiques</Badge>
                      <Badge variant="outline">{o.nbEmployes} employés</Badge>
                    </>
                  )}
                </div>
                <div className="space-y-1.5">
                  {o.responsables.map((r) => (
                    <div key={`${r.phone}-${r.role}`} className="flex items-center justify-between text-sm">
                      <span className="truncate">{r.name}</span>
                      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                        {formatPhone(r.phone)} <Badge variant="secondary" className="text-xs">{r.roleLabel}</Badge>
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
