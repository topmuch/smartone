"use client";

// Onglet « Logs » — journal horodaté des connexions (réussies / échouées) et
// des actions sensibles, avec filtres et export CSV. Partagé par le directeur
// (son école uniquement) et le superadmin (toutes les écoles, filtre par école).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

type Connexion = { id: string; at: string; userName: string; role: string | null; orgName?: string | null; email: string; success: boolean; reason: string | null; userAgent: string | null };
type Action = { id: string; at: string; actorName: string; action: string; targetUser: string | null; orgName?: string | null; detail: string };

const REASON_LABELS: Record<string, string> = {
  OK: "Connecté",
  BAD_PASSWORD: "Mot de passe faux",
  EMAIL_REQUIRED: "Numéro refusé (email requis)",
  BLOCKED: "Compte bloqué",
  DELETED: "Compte supprimé",
  SCHOOL_SUSPENDED: "École suspendue",
  RATE_LIMITED: "Blocage 15 min (5 échecs)",
  PORTAL_MISMATCH: "Mauvaise entrée (espace sans accès)",
  UNKNOWN: "Compte inconnu",
};

const ACTION_LABELS: Record<string, string> = {
  CREATE_SCHOOL: "Création de l'école",
  CREATE_ACCOUNT: "Création d'un compte",
  SUSPEND_ACCOUNT: "Suspension d'un compte",
  REACTIVATE_ACCOUNT: "Réactivation d'un compte",
  TRASH_ACCOUNT: "Suppression d'un compte (corbeille)",
  RESTORE_ACCOUNT: "Restauration d'un compte",
  REGEN_CREDENTIALS: "Régénération d'identifiants",
  SUSPEND_SCHOOL: "Suspension de l'école",
  REACTIVATE_SCHOOL: "Réactivation de l'école",
  TRASH_SCHOOL: "Suppression de l'école (corbeille)",
  RESTORE_SCHOOL: "Restauration de l'école",
  PURGE_SCHOOL: "Suppression définitive de l'école",
  SORTIE_CREATION: "Sortie scolaire créée",
  SORTIE_DEPART: "Sortie scolaire — départ confirmé",
  SORTIE_PROLONGATION: "Sortie scolaire prolongée",
  SORTIE_RETOUR: "Sortie scolaire — retour confirmé",
  SORTIE_ANNULATION: "Sortie scolaire annulée",
};

export function LogsClient({ endpoint, isAdmin = false }: { endpoint: string; isAdmin?: boolean }) {
  const [connexions, setConnexions] = useState<Connexion[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [ecoles, setEcoles] = useState<{ id: string; name: string }[]>([]);
  const [orgId, setOrgId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [person, setPerson] = useState("");
  const [result, setResult] = useState("tous");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"connexions" | "actions">("connexions");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (orgId) params.set("orgId", orgId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (person.trim()) params.set("person", person.trim());
      if (result !== "tous") params.set("result", result);
      const res = await fetch(`${endpoint}?${params.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as { connexions?: Connexion[]; actions?: Action[]; ecoles?: { id: string; name: string }[] };
        setConnexions(json.connexions ?? []);
        setActions(json.actions ?? []);
        if (json.ecoles) setEcoles(json.ecoles);
      } else {
        toast.error("Chargement des logs impossible");
      }
    } finally {
      setLoading(false);
    }
  }, [endpoint, orgId, from, to, person, result]);

  useEffect(() => {
    void load();
  }, [load]);

  function exportCsv() {
    const rows =
      tab === "connexions"
        ? [["Date", "Compte", "Rôle", "École", "Identifiant", "Résultat", "Motif"], ...connexions.map((c) => [new Date(c.at).toLocaleString("fr-FR"), c.userName, c.role ?? "", c.orgName ?? "", c.email, c.success ? "Réussie" : "Échouée", REASON_LABELS[c.reason ?? ""] ?? c.reason ?? ""])]
        : [["Date", "Auteur", "Action", "Cible", "École", "Détail"], ...actions.map((a) => [new Date(a.at).toLocaleString("fr-FR"), a.actorName, ACTION_LABELS[a.action] ?? a.action, a.targetUser ?? "", a.orgName ?? "", a.detail])];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `logs-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filtrer = useMemo(() => ({ orgId, from, to, person, result }), [orgId, from, to, person, result]);
  void filtrer;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          {isAdmin ? (
            <div className="space-y-1.5">
              <Label>École</Label>
              <Select value={orgId || "toutes"} onValueChange={(v) => setOrgId(v === "toutes" ? "" : v)}>
                <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="toutes">Toutes les écoles</SelectItem>
                  {ecoles.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}{o.name.endsWith("(corbeille)") ? "" : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="lg-from">Du</Label>
            <Input id="lg-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lg-to">Au</Label>
            <Input id="lg-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lg-person">Personne</Label>
            <Input id="lg-person" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Nom du compte" className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lg-result">Résultat</Label>
            <Select value={result} onValueChange={setResult}>
              <SelectTrigger id="lg-result" className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tous">Tous</SelectItem>
                <SelectItem value="ok">Réussies</SelectItem>
                <SelectItem value="echec">Échouées</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button size="sm" variant={tab === "connexions" ? "default" : "outline"} onClick={() => setTab("connexions")}>
            Connexions ({connexions.length})
          </Button>
          <Button size="sm" variant={tab === "actions" ? "default" : "outline"} onClick={() => setTab("actions")}>
            Actions sensibles ({actions.length})
          </Button>
        </div>
        <Button size="sm" variant="outline" onClick={exportCsv}>
          <Download className="size-4" aria-hidden="true" /> Exporter CSV
        </Button>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Chargement…</p>
      ) : tab === "connexions" ? (
        <Card>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="p-3">Date et heure</th>
                  <th className="p-3">Compte</th>
                  {isAdmin ? <th className="p-3">École</th> : null}
                  <th className="p-3">Identifiant</th>
                  <th className="p-3">Résultat</th>
                  <th className="hidden p-3 md:table-cell">Appareil</th>
                </tr>
              </thead>
              <tbody>
                {connexions.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Aucune connexion sur la période.</td></tr>
                )}
                {connexions.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="p-3 whitespace-nowrap">{new Date(l.at).toLocaleString("fr-FR")}</td>
                    <td className="p-3">
                      <span className="font-medium">{l.userName || "—"}</span>
                      {l.role ? <span className="block text-xs text-muted-foreground">{l.role}</span> : null}
                    </td>
                    {isAdmin ? <td className="p-3">{l.orgName ?? "—"}</td> : null}
                    <td className="p-3 text-xs">{l.email}</td>
                    <td className="p-3">
                      {l.success ? (
                        <Badge className="bg-emerald-100 text-emerald-800">Réussie</Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800">{REASON_LABELS[l.reason ?? ""] ?? "Échouée"}</Badge>
                      )}
                    </td>
                    <td className="hidden max-w-48 truncate p-3 text-xs text-muted-foreground md:table-cell" title={l.userAgent ?? ""}>
                      {l.userAgent ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="p-3">Date et heure</th>
                  <th className="p-3">Auteur</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Cible</th>
                </tr>
              </thead>
              <tbody>
                {actions.length === 0 && (
                  <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">Aucune action sur la période.</td></tr>
                )}
                {actions.map((a) => (
                  <tr key={a.id} className="border-b last:border-0">
                    <td className="p-3 whitespace-nowrap">{new Date(a.at).toLocaleString("fr-FR")}</td>
                    <td className="p-3 font-medium">{a.actorName}</td>
                    <td className="p-3">{ACTION_LABELS[a.action] ?? a.action}</td>
                    <td className="p-3">{a.targetUser ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
