"use client";

// ─────────────────────────────────────────────────────────────
// ÉCRAN HORAIRES & ALERTES (règle 14) — DIRECTEUR uniquement.
// 4 réglages obligatoires par école, valeurs par défaut pré-remplies :
//   • Heure de début des cours          (défaut 08:00)
//   • Tolérance retard en minutes       (défaut 15)   → statut « En retard » (règle 15)
//   • Heure limite d'alerte non-arrivée (défaut 08:30) → sweep + WhatsApp (règle 16)
//   • Heure de fin des cours            (défaut 17:00)
// Réglages avancés (jours par jour, horaires par classe, téléphone public) :
// gérés depuis Tableau de bord → Horaires avancés (section existante).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { Clock, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchSchoolOrgs } from "../../school-client";

type Reglages = {
  debutClasse: string;
  toleranceRetardMin: number;
  heureLimiteAlerte: string;
  finClasse: string;
};

const DEFAUTS: Reglages = {
  debutClasse: "08:00",
  toleranceRetardMin: 15,
  heureLimiteAlerte: "08:30",
  finClasse: "17:00",
};

export default function HorairesClient() {
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string>("");
  const [orgLoading, setOrgLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [horaires, setHoraires] = useState<Reglages>(DEFAUTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const orgs = await fetchSchoolOrgs(["DIRECTEUR"]);
        if (!alive) return;
        if (orgs.length === 0) {
          setDenied(true);
          setOrgLoading(false);
          return;
        }
        const first = orgs[0];
        if (!first) throw new Error("Aucune école");
        setOrgId(first.organisation.id);
        setOrgName(first.organisation.name);
      } catch {
        if (alive) setDenied(true);
      } finally {
        if (alive) setOrgLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/school/horaires?orgId=${orgId}`);
      const data = (await res.json().catch(() => null)) as { reglages?: Reglages; error?: string } | null;
      if (res.ok && data?.reglages) setHoraires(data.reglages);
      else toast.error(data?.error ?? "Chargement des horaires impossible");
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (!orgLoading && orgId) void load();
  }, [orgId, orgLoading, load]);

  async function save() {
    if (!orgId) return;
    setSaving(true);
    try {
      const res = await fetch("/api/school/horaires", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, ...horaires }),
      });
      const data = (await res.json().catch(() => null)) as { reglages?: Reglages; error?: string } | null;
      if (res.ok && data?.reglages) {
        setHoraires(data.reglages);
        toast.success("Horaires enregistrés — retards et alertes suivent ces réglages dès maintenant");
      } else {
        toast.error(data?.error ?? "Enregistrement impossible");
      }
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
    }
  }

  if (denied) {
    return <p className="p-6 text-sm text-muted-foreground">Accès réservé au directeur de l&apos;école.</p>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Clock className="size-6 text-emerald-700" aria-hidden="true" />
          Horaires &amp; alertes
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {orgName ? `${orgName} — ` : ""}ces réglages déterminent le statut « En retard » de chaque élève,
          l&apos;alerte « non arrivé » envoyée aux parents (push + WhatsApp) et les horaires affichés sur la carte QR.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Réglages de l&apos;école</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading || orgLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="debut">Heure de début des cours</Label>
                  <Input
                    id="debut"
                    type="time"
                    value={horaires.debutClasse}
                    onChange={(e) => setHoraires({ ...horaires, debutClasse: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Avant cette heure : arrivée normale.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tolerance">Tolérance retard (minutes)</Label>
                  <Input
                    id="tolerance"
                    type="number"
                    min={0}
                    max={120}
                    value={horaires.toleranceRetardMin}
                    onChange={(e) => setHoraires({ ...horaires, toleranceRetardMin: Number(e.target.value) })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Après début + tolérance : l&apos;élève est marqué « En retard » avec le nombre de minutes calculé.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="alerte">Heure limite d&apos;alerte non-arrivée</Label>
                  <Input
                    id="alerte"
                    type="time"
                    value={horaires.heureLimiteAlerte}
                    onChange={(e) => setHoraires({ ...horaires, heureLimiteAlerte: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    À cette heure : alerte automatique « ⚠️ n&apos;est pas encore arrivé(e) » aux parents (push +
                    WhatsApp) et au directeur, pour chaque élève sans entrée et sans absence justifiée.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fin">Heure de fin des cours</Label>
                  <Input
                    id="fin"
                    type="time"
                    value={horaires.finClasse}
                    onChange={(e) => setHoraires({ ...horaires, finClasse: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Utilisée par la carte QR et les horaires du jour.</p>
                </div>
              </div>
              <Button onClick={save} disabled={saving} className="w-full sm:w-auto">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Enregistrer
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
