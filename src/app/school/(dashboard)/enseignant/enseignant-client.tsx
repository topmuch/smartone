"use client";

// Espace enseignant : SA classe uniquement — liste des élèves et état du jour
// (présent, en retard, absent, sorti). Lecture seule, aucune donnée des
// autres classes.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BookOpen, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { fetchSchoolOrgs, loadStoredOrgId, storeOrgId, type SchoolOrg } from "../../school-client";

type EleveJour = {
  id: string;
  firstName: string;
  lastName: string;
  sexe: string;
  photoUrl: string | null;
  carteCode: string;
  statut: string;
  statutLabel: string;
  heureEntree: string | null;
  heureSortie: string | null;
};

const STATUT_BADGE: Record<string, string> = {
  PRESENT: "bg-emerald-100 text-emerald-800",
  RETARD: "bg-amber-100 text-amber-800",
  JUSTIFIEE: "bg-blue-100 text-blue-800",
  ABSENT: "bg-red-100 text-red-800",
  SORTI: "bg-stone-100 text-stone-700",
};

export function EnseignantClient({ userName }: { userName: string }) {
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [classe, setClasse] = useState<{ id: string; name: string } | null>(null);
  const [eleves, setEleves] = useState<EleveJour[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/school/ma-classe?orgId=${orgId}`);
      if (res.ok) {
        const json = (await res.json()) as { classe: { id: string; name: string } | null; eleves?: EleveJour[]; message?: string };
        setClasse(json.classe);
        setEleves(json.eleves ?? []);
        if (json.message) toast.info(json.message);
      } else {
        toast.error("Chargement impossible");
      }
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["ENSEIGNANT"]);
      if (!alive) return;
      if (list.length > 0) {
        setOrgs(list);
        const stored = loadStoredOrgId();
        const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
        if (initial) setOrgId(initial.organisation.id);
      } else {
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (orgId) {
      storeOrgId(orgId);
      void reload();
    }
  }, [orgId, reload]);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 lg:p-8">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <BookOpen className="size-5 text-emerald-700" aria-hidden="true" />
          Ma classe
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Bonjour {userName} — votre classe uniquement, aucune autre donnée de l&apos;école.
        </p>
      </header>

      {loading ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Chargement…</p>
      ) : !classe ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Aucune classe rattachée à votre compte — contactez le directeur.</CardContent></Card>
      ) : (
        <>
          <p className="text-sm font-semibold">{classe.name} — {eleves.length} élève(s) — {new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p>
          <div className="space-y-2">
            {eleves.map((e) => (
              <Card key={e.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-semibold">{e.firstName} {e.lastName}</p>
                    <p className="text-xs text-muted-foreground">
                      {e.statutLabel}
                      {e.heureEntree ? ` · entrée ${e.heureEntree}` : ""}
                      {e.heureSortie ? ` · sortie ${e.heureSortie}` : ""}
                    </p>
                  </div>
                  <Badge className={STATUT_BADGE[e.statut] ?? "bg-stone-100 text-stone-700"}>{e.statut}</Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
