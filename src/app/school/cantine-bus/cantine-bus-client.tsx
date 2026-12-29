"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BusFront, ForkKnife, Loader2, Plus, Trash2, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  fetchSchoolOrgs,
  formatHeureDakar,
  loadStoredOrgId,
  storeOrgId,
  type SchoolOrg,
} from "../school-client";

type Abonnement = {
  id: string;
  type: string;
  mois: string | null;
  statut: string;
  createdAt: string;
};

type CantineEleve = {
  id: string;
  name: string;
  classeName: string;
  abonnement: Abonnement | null;
  repasAt: string | null;
};

type CantineData = {
  date: string;
  eleves: CantineEleve[];
  compteurs: { total: number; abonnes: number; servis: number };
};

type BusAffectation = {
  id: string;
  eleveId: string;
  eleveName: string;
  classeName: string;
  arret: string | null;
};

type BusDto = {
  id: string;
  name: string;
  chauffeur: string | null;
  phone: string | null;
  affectations: BusAffectation[];
};

type BusData = {
  buses: BusDto[];
  elevesNonAffectes: { id: string; name: string; classeName: string }[];
  compteurs: { totalEleves: number; affectes: number; buses: number };
};

export default function CantineBusClient() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");

  const [cantine, setCantine] = useState<CantineData | null>(null);
  const [busData, setBusData] = useState<BusData | null>(null);
  const [loading, setLoading] = useState(true);

  // Formulaire abonnement
  const [eleveAbonnement, setEleveAbonnement] = useState("");
  const [typeAbonnement, setTypeAbonnement] = useState<"MENSUEL" | "JOURNALIER">("MENSUEL");
  const [mois, setMois] = useState(() => new Date().toISOString().slice(0, 7));
  const [creatingAbonnement, setCreatingAbonnement] = useState(false);

  // Formulaire bus
  const [busName, setBusName] = useState("");
  const [busChauffeur, setBusChauffeur] = useState("");
  const [busPhone, setBusPhone] = useState("");
  const [creatingBus, setCreatingBus] = useState(false);

  // Formulaire affectation
  const [assignBusId, setAssignBusId] = useState("");
  const [assignEleveId, setAssignEleveId] = useState("");
  const [assignArret, setAssignArret] = useState("");

  // Sécurité écran : DIRECTEUR d'une école.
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

  const loadAll = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const [cantineRes, busRes] = await Promise.all([
        fetch(`/api/school/cantine?orgId=${id}`),
        fetch(`/api/school/bus?orgId=${id}`),
      ]);
      if (cantineRes.ok) setCantine((await cantineRes.json()) as CantineData);
      if (busRes.ok) setBusData((await busRes.json()) as BusData);
    } catch {
      // Silencieux : rechargement au prochain poll / interaction.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!orgId) return;
    void loadAll(orgId);
  }, [orgId, loadAll]);

  const createAbonnement = async () => {
    if (!orgId || !eleveAbonnement) {
      toast.error("Choisissez un élève.");
      return;
    }
    if (typeAbonnement === "MENSUEL" && !/^\d{4}-\d{2}$/.test(mois)) {
      toast.error("Sélectionnez le mois de l'abonnement.");
      return;
    }
    setCreatingAbonnement(true);
    try {
      const res = await fetch("/api/school/cantine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, eleveId: eleveAbonnement, type: typeAbonnement, ...(typeAbonnement === "MENSUEL" ? { mois } : {}) }),
      });
      const data = (await res.json().catch(() => null)) as { eleve?: { name: string } } | null;
      if (!res.ok) {
        toast.error("Impossible de créer l'abonnement.");
        return;
      }
      toast.success(`Abonnement ${typeAbonnement.toLowerCase()} créé pour ${data?.eleve?.name ?? "l'élève"}.`);
      setEleveAbonnement("");
      await loadAll(orgId);
    } finally {
      setCreatingAbonnement(false);
    }
  };

  const toggleAbonnement = async (a: Abonnement) => {
    if (!orgId) return;
    const next = a.statut === "ACTIVE" ? "SUSPENDU" : "ACTIVE";
    const res = await fetch("/api/school/cantine", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, id: a.id, statut: next }),
    });
    if (!res.ok) {
      toast.error("Modification impossible.");
      return;
    }
    toast.success(next === "ACTIVE" ? "Abonnement réactivé." : "Abonnement suspendu.");
    await loadAll(orgId);
  };

  const deleteAbonnement = async (a: Abonnement) => {
    if (!orgId) return;
    const res = await fetch(`/api/school/cantine?orgId=${orgId}&id=${a.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Suppression impossible.");
      return;
    }
    toast.success("Abonnement supprimé.");
    await loadAll(orgId);
  };

  const createBus = async () => {
    if (!orgId) return;
    if (!busName.trim()) {
      toast.error("Nom du bus requis.");
      return;
    }
    setCreatingBus(true);
    try {
      const res = await fetch("/api/school/bus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, action: "create-bus", name: busName, chauffeur: busChauffeur, phone: busPhone }),
      });
      if (!res.ok) {
        toast.error("Création impossible.");
        return;
      }
      toast.success(`Bus « ${busName} » créé.`);
      setBusName("");
      setBusChauffeur("");
      setBusPhone("");
      await loadAll(orgId);
    } finally {
      setCreatingBus(false);
    }
  };

  const assignEleve = async () => {
    if (!orgId) return;
    if (!assignBusId || !assignEleveId) {
      toast.error("Choisissez le bus et l'élève.");
      return;
    }
    const res = await fetch("/api/school/bus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, action: "assign", busId: assignBusId, eleveId: assignEleveId, arret: assignArret }),
    });
    if (!res.ok) {
      toast.error("Affectation impossible.");
      return;
    }
    toast.success("Élève affecté au bus.");
    setAssignEleveId("");
    setAssignArret("");
    await loadAll(orgId);
  };

  const unassignEleve = async (affectationId: string) => {
    if (!orgId) return;
    const res = await fetch("/api/school/bus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, action: "unassign", affectationId }),
    });
    if (!res.ok) {
      toast.error("Retrait impossible.");
      return;
    }
    toast.success("Élève retiré du bus.");
    await loadAll(orgId);
  };

  const deleteBus = async (bus: BusDto) => {
    if (!orgId) return;
    const res = await fetch(`/api/school/bus?orgId=${orgId}&id=${bus.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Suppression impossible.");
      return;
    }
    toast.success(`Bus « ${bus.name} » supprimé.`);
    await loadAll(orgId);
  };

  if (!ready) {
    return <div className="mx-auto max-w-2xl p-6 text-sm text-muted-foreground">Chargement…</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cantine & Bus</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Abonnements cantine et bus scolaire — {orgs.find((o) => o.organisation.id === orgId)?.organisation.name ?? "—"}
          </p>
        </div>
        {orgs.length > 1 ? (
          <Select value={orgId} onValueChange={(v) => { setOrgId(v); storeOrgId(v); }}>
            <SelectTrigger className="h-11 w-[200px]" aria-label="Choisir l'école">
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
        ) : null}
      </div>

      <Tabs defaultValue="cantine">
        <TabsList className="grid h-11 w-full grid-cols-2">
          <TabsTrigger value="cantine" className="gap-1.5">
            <Utensils className="size-4" aria-hidden="true" />
            Cantine
          </TabsTrigger>
          <TabsTrigger value="bus" className="gap-1.5">
            <BusFront className="size-4" aria-hidden="true" />
            Bus
          </TabsTrigger>
        </TabsList>

        {/* ── CANTINE ─────────────────────────────────────────── */}
        <TabsContent value="cantine" className="mt-4 space-y-4">
          <section className="grid grid-cols-3 gap-3" aria-label="Compteurs cantine">
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Élèves</p>
              <p className="text-2xl font-bold">{cantine?.compteurs.total ?? "—"}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Abonnés</p>
              <p className="text-2xl font-bold text-emerald-700">{cantine?.compteurs.abonnes ?? "—"}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Servis aujourd&apos;hui</p>
              <p className="text-2xl font-bold text-amber-700">{cantine?.compteurs.servis ?? "—"}</p>
            </Card>
          </section>

          <Card className="py-4">
            <CardContent className="space-y-3 px-4">
              <h2 className="text-sm font-bold">Nouvel abonnement</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ab-eleve">Élève</Label>
                  <Select value={eleveAbonnement} onValueChange={setEleveAbonnement}>
                    <SelectTrigger id="ab-eleve" className="h-11">
                      <SelectValue placeholder="Choisir un élève" />
                    </SelectTrigger>
                    <SelectContent>
                      {(cantine?.eleves ?? []).map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name} — {e.classeName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ab-type">Type</Label>
                  <Select value={typeAbonnement} onValueChange={(v) => setTypeAbonnement(v as "MENSUEL" | "JOURNALIER")}>
                    <SelectTrigger id="ab-type" className="h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MENSUEL">Mensuel (par mois)</SelectItem>
                      <SelectItem value="JOURNALIER">Journalier (pass du jour)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {typeAbonnement === "MENSUEL" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="ab-mois">Mois</Label>
                    <Input id="ab-mois" type="month" value={mois} onChange={(e) => setMois(e.target.value)} className="h-11" />
                  </div>
                ) : null}
              </div>
              <Button onClick={() => void createAbonnement()} disabled={creatingAbonnement || !eleveAbonnement} className="h-11 w-full font-semibold">
                {creatingAbonnement ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                Créer l&apos;abonnement
              </Button>
              <p className="text-xs text-muted-foreground">
                Pass journalier : valable le jour de sa création. Mensuel : valable tout le mois choisi. Un seul abonnement actif par élève.
              </p>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="px-4">
              <h2 className="text-sm font-bold">Élèves & abonnements</h2>
              {loading ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Chargement…
                </p>
              ) : (cantine?.eleves ?? []).length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Aucun élève actif.</p>
              ) : (
                <ul className="mt-2 divide-y divide-stone-100">
                  {(cantine?.eleves ?? []).map((e) => (
                    <li key={e.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{e.name}</p>
                        <p className="text-xs text-muted-foreground">{e.classeName}</p>
                      </div>
                      {e.repasAt ? (
                        <Badge className="border-amber-200 bg-amber-100 text-amber-800">Servi {formatHeureDakar(e.repasAt)}</Badge>
                      ) : null}
                      {e.abonnement ? (
                        <button
                          type="button"
                          onClick={() => void toggleAbonnement(e.abonnement as Abonnement)}
                          title="Activer / suspendre"
                        >
                          <Badge
                            className={cn(
                              "cursor-pointer",
                              e.abonnement.statut === "ACTIVE"
                                ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                                : "border-stone-200 bg-stone-100 text-stone-500"
                            )}
                          >
                            {e.abonnement.type === "MENSUEL" ? e.abonnement.mois : "Jour"} · {e.abonnement.statut === "ACTIVE" ? "Actif" : "Suspendu"}
                          </Badge>
                        </button>
                      ) : (
                        <Badge className="border-red-200 bg-red-50 text-red-700">Pas d&apos;abonnement</Badge>
                      )}
                      {e.abonnement ? (
                        <Button size="icon" variant="ghost" aria-label={`Supprimer l'abonnement de ${e.name}`} onClick={() => void deleteAbonnement(e.abonnement as Abonnement)}>
                          <Trash2 className="size-4 text-red-600" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── BUS ─────────────────────────────────────────────── */}
        <TabsContent value="bus" className="mt-4 space-y-4">
          <section className="grid grid-cols-3 gap-3" aria-label="Compteurs bus">
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Élèves</p>
              <p className="text-2xl font-bold">{busData?.compteurs.totalEleves ?? "—"}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Affectés</p>
              <p className="text-2xl font-bold text-emerald-700">{busData?.compteurs.affectes ?? "—"}</p>
            </Card>
            <Card className="p-3 text-center">
              <p className="text-xs text-muted-foreground">Buses</p>
              <p className="text-2xl font-bold">{busData?.compteurs.buses ?? "—"}</p>
            </Card>
          </section>

          <Card className="py-4">
            <CardContent className="space-y-3 px-4">
              <h2 className="text-sm font-bold">Ajouter un bus</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="bus-name">Nom</Label>
                  <Input id="bus-name" value={busName} onChange={(e) => setBusName(e.target.value)} placeholder="Bus 1" className="h-11" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bus-chauffeur">Chauffeur</Label>
                  <Input id="bus-chauffeur" value={busChauffeur} onChange={(e) => setBusChauffeur(e.target.value)} placeholder="Nom du chauffeur" className="h-11" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bus-phone">Téléphone</Label>
                  <Input id="bus-phone" value={busPhone} onChange={(e) => setBusPhone(e.target.value)} placeholder="77 000 00 00" className="h-11" inputMode="tel" />
                </div>
              </div>
              <Button onClick={() => void createBus()} disabled={creatingBus || !busName.trim()} className="h-11 w-full font-semibold">
                {creatingBus ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                Créer le bus
              </Button>
            </CardContent>
          </Card>

          <Card className="py-4">
            <CardContent className="space-y-3 px-4">
              <h2 className="text-sm font-bold">Affecter un élève</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="assign-bus">Bus</Label>
                  <Select value={assignBusId} onValueChange={setAssignBusId}>
                    <SelectTrigger id="assign-bus" className="h-11">
                      <SelectValue placeholder="Bus" />
                    </SelectTrigger>
                    <SelectContent>
                      {(busData?.buses ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="assign-eleve">Élève</Label>
                  <Select value={assignEleveId} onValueChange={setAssignEleveId}>
                    <SelectTrigger id="assign-eleve" className="h-11">
                      <SelectValue placeholder="Non affecté" />
                    </SelectTrigger>
                    <SelectContent>
                      {(busData?.elevesNonAffectes ?? []).map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name} — {e.classeName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="assign-arret">Arrêt</Label>
                  <Input id="assign-arret" value={assignArret} onChange={(e) => setAssignArret(e.target.value)} placeholder="Almadies rond-point" className="h-11" />
                </div>
              </div>
              <Button onClick={() => void assignEleve()} disabled={!assignBusId || !assignEleveId} className="h-11 w-full font-semibold">
                <Plus className="size-4" aria-hidden="true" />
                Affecter au bus
              </Button>
              {(busData?.buses ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">Créez d&apos;abord un bus.</p>
              ) : null}
            </CardContent>
          </Card>

          {(busData?.buses ?? []).map((b) => (
            <Card key={b.id} className="py-4">
              <CardContent className="px-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{b.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {b.chauffeur ? `Chauffeur : ${b.chauffeur}` : "Chauffeur non renseigné"}
                      {b.phone ? ` · ${b.phone}` : ""}
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label={`Supprimer le bus ${b.name}`} onClick={() => void deleteBus(b)}>
                    <Trash2 className="size-4 text-red-600" aria-hidden="true" />
                  </Button>
                </div>
                {b.affectations.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">Aucun élève affecté.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-stone-100">
                    {b.affectations.map((a) => (
                      <li key={a.id} className="flex items-center gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{a.eleveName}</p>
                          <p className="text-xs text-muted-foreground">
                            {a.classeName}
                            {a.arret ? ` · arrêt ${a.arret}` : ""}
                          </p>
                        </div>
                        <Button size="icon" variant="ghost" aria-label={`Retirer ${a.eleveName} du bus`} onClick={() => void unassignEleve(a.id)}>
                          <Trash2 className="size-4 text-red-600" aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      <div className="flex items-center justify-between pb-4">
        <Button asChild variant="outline">
          <Link href="/school">Retour au tableau</Link>
        </Button>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <ForkKnife className="size-3.5" aria-hidden="true" />
          Le vigile scanne en mode « Cantine » ou « Bus » depuis son poste.
        </div>
      </div>
    </div>
  );
}
