"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Blocks,
  Building2,
  Check,
  GraduationCap,
  History,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  Store,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type ProductType = "CITE" | "SCHOOL" | "BUSINESS";

type OrgRow = { orgKey: string; name: string; product: ProductType; neighborhood: string | null; status: string };

type ModuleRow = {
  key: string;
  label: string;
  description: string;
  product: ProductType;
  href?: string;
  requires?: string[];
  critical?: boolean;
  enabled: boolean;
  impactedCount: number;
};

type PackRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  product: ProductType;
  modules: string[];
  priceMonthly: number;
  priceInstall: number;
  version: number;
};

type CurrentPackStatus = {
  packId: string;
  packSlug: string;
  packName: string;
  packVersion: number;
  appliedAt: string;
  appliedByName: string;
  adjusted: boolean;
  optionsHorsPack: { key: string; label: string }[];
};

type PackDiff = {
  pack: PackRow;
  activates: ModuleRow[];
  deactivates: ModuleRow[];
  unchanged: ModuleRow[];
};

type HistoryRow = {
  id: string;
  moduleLabel: string;
  action: string;
  prevState: boolean | null;
  newState: boolean;
  actorName: string;
  serverTime: string;
  meta: string;
};

type PendingAction = {
  kind: "toggle" | "pack";
  moduleKey?: string;
  moduleLabel?: string;
  packId?: string;
  packLabel?: string;
  impacted?: { key: string; label: string }[];
  disables?: { key: string; label: string; from: boolean; to: boolean }[];
  enables?: { key: string; label: string; from: boolean; to: boolean }[];
  message: string;
};

const PRODUCT_META: Record<ProductType, { label: string; icon: typeof Building2; classes: string }> = {
  CITE: { label: "Smart Cité", icon: Building2, classes: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SCHOOL: { label: "Smart School", icon: GraduationCap, classes: "bg-blue-100 text-blue-800 border-blue-200" },
  BUSINESS: { label: "Smart Business", icon: Store, classes: "bg-amber-100 text-amber-800 border-amber-200" },
};

function formatServerTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "medium" });
  } catch {
    return iso;
  }
}

export default function ModulesClient({ adminName }: { adminName: string }) {
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [allPacks, setAllPacks] = useState<PackRow[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [modules, setModules] = useState<ModuleRow[]>([]);
  const [packs, setPacks] = useState<PackRow[]>([]);
  const [currentPack, setCurrentPack] = useState<CurrentPackStatus | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [applying, setApplying] = useState(false);
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<PackDiff | null>(null);

  const loadOrgs = useCallback(async () => {
    const res = await fetch("/api/superadmin/modules?orgs=1");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Chargement impossible");
    setOrgs(data.orgs as OrgRow[]);
    setAllPacks(data.packs as PackRow[]);
    return data.orgs as OrgRow[];
  }, []);

  const loadOrg = useCallback(async (orgKey: string) => {
    if (!orgKey) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/superadmin/modules?org=${encodeURIComponent(orgKey)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Chargement impossible");
      setModules(data.modules as ModuleRow[]);
      setPacks(data.packs as PackRow[]);
      setCurrentPack((data.currentPack as CurrentPackStatus) ?? null);
      setHistory(data.history as HistoryRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const orgs = await loadOrgs();
        const first = orgs.find((o) => o.product === "CITE") ?? orgs[0];
        if (first) {
          setSelected(first.orgKey);
          await loadOrg(first.orgKey);
        } else {
          setLoading(false);
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Erreur de chargement");
        setLoading(false);
      }
    })();
  }, [loadOrgs, loadOrg]);

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter((o) => o.name.toLowerCase().includes(q) || (o.neighborhood ?? "").toLowerCase().includes(q));
  }, [orgs, search]);

  const grouped = useMemo(() => {
    return {
      CITE: filteredOrgs.filter((o) => o.product === "CITE"),
      SCHOOL: filteredOrgs.filter((o) => o.product === "SCHOOL"),
      BUSINESS: filteredOrgs.filter((o) => o.product === "BUSINESS"),
    };
  }, [filteredOrgs]);

  async function post(body: Record<string, unknown>) {
    setApplying(true);
    try {
      const res = await fetch("/api/superadmin/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgKey: selected, ...body }),
      });
      const data = await res.json();
      if (res.status === 409 && data.code === "CONFIRMATION_REQUISE") {
        // Le serveur demande une confirmation : on affiche le dialog.
        setPending({
          kind: body.action as "toggle" | "pack",
          moduleKey: body.moduleKey as string | undefined,
          moduleLabel: modules.find((m) => m.key === body.moduleKey)?.label,
          packId: (body.packId as string | undefined) ?? undefined,
          packLabel: packs.find((p) => p.id === body.packId)?.name,
          impacted: data.impacted,
          message: data.message,
        });
        return;
      }
      if (!res.ok) {
        toast.error(data.message ?? data.error ?? "Action impossible");
        return;
      }
      toast.success(data.message ?? "Enregistré");
      setPending(null);
      await loadOrg(selected);
    } catch {
      toast.error("Erreur réseau — réessayez");
    } finally {
      setApplying(false);
    }
  }

  function onToggle(m: ModuleRow, next: boolean) {
    if (m.critical && !next) return;
    if (!next && m.impactedCount > 0) {
      // Pré-demande : le serveur renverra la liste exacte des modules impactés.
      void post({ action: "toggle", moduleKey: m.key, enabled: false });
      return;
    }
    void post({ action: "toggle", moduleKey: m.key, enabled: next });
  }

  function applyPack(pack: PackRow) {
    // Aperçu de différence AVANT application : vert = s'active, rouge = se
    // désactive, gris = inchangé. La confirmation est obligatoire.
    const activates: ModuleRow[] = [];
    const deactivates: ModuleRow[] = [];
    const unchanged: ModuleRow[] = [];
    for (const m of modules) {
      const target = m.critical || pack.modules.includes(m.key);
      if (m.enabled === target) unchanged.push(m);
      else if (target) activates.push(m);
      else deactivates.push(m);
    }
    setPreview({ pack, activates, deactivates, unchanged });
  }

  async function confirmApplyPreview() {
    if (!preview) return;
    setPreview(null);
    await post({ action: "pack", packId: preview.pack.id, confirm: true });
  }

  const selectedOrg = orgs.find((o) => o.orgKey === selected);
  const ProductIcon = selectedOrg ? PRODUCT_META[selectedOrg.product].icon : Blocks;

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      {/* Sélecteur d'organisation */}
      <Card className="h-fit">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Organisation</CardTitle>
          <CardDescription>Chaque résidence, école et boutique a sa propre configuration.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="modules-search" className="text-xs text-muted-foreground">
              Rechercher
            </Label>
            <Input
              id="modules-search"
              placeholder="Les Almadies, école, boutique…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1">
            {(["CITE", "SCHOOL", "BUSINESS"] as ProductType[]).map((product) => {
              const list = grouped[product];
              if (list.length === 0) return null;
              const meta = PRODUCT_META[product];
              const Icon = meta.icon;
              return (
                <div key={product} className="flex flex-col gap-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {meta.label}
                  </p>
                  {list.map((o) => (
                    <button
                      key={o.orgKey}
                      type="button"
                      onClick={() => {
                        setSelected(o.orgKey);
                        void loadOrg(o.orgKey);
                      }}
                      className={cn(
                        "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                        selected === o.orgKey
                          ? "border-emerald-300 bg-emerald-50"
                          : "border-border hover:bg-muted"
                      )}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold">{o.name}</span>
                        {o.status !== "ACTIVE" && (
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            {o.status}
                          </Badge>
                        )}
                      </span>
                      {o.neighborhood && <span className="text-xs text-muted-foreground">{o.neighborhood}</span>}
                    </button>
                  ))}
                </div>
              );
            })}
            {filteredOrgs.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">Aucune organisation trouvée.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Détail : modules + packs + journal */}
      <div className="flex min-w-0 flex-col gap-5">
        {loading ? (
          <Card>
            <CardContent className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Chargement…
            </CardContent>
          </Card>
        ) : !selectedOrg ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Sélectionnez une organisation pour gérer ses modules.
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                      PRODUCT_META[selectedOrg.product].classes
                    )}
                  >
                    <ProductIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{selectedOrg.name}</CardTitle>
                    <CardDescription>
                      {PRODUCT_META[selectedOrg.product].label}
                      {selectedOrg.neighborhood ? ` · ${selectedOrg.neighborhood}` : ""}
                    </CardDescription>
                  </div>
                </div>
                {currentPack && (
                  <Badge
                    className={cn(
                      "shrink-0 gap-1",
                      currentPack.adjusted
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    )}
                  >
                    <Package className="h-3 w-3" aria-hidden="true" />
                    Pack {currentPack.packName} v{currentPack.packVersion}
                    {currentPack.adjusted ? " + ajustements" : ""}
                  </Badge>
                )}
                <Button variant="ghost" size="sm" onClick={() => void loadOrg(selected)} className="shrink-0">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> Actualiser
                </Button>
              </CardHeader>
              <CardContent className="grid gap-2.5 sm:grid-cols-2">
                {modules.map((m) => {
                  const missing = (m.requires ?? []).filter((r) => !modules.find((x) => x.key === r)?.enabled);
                  return (
                    <div
                      key={m.key}
                      className={cn(
                        "flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors",
                        m.enabled ? "border-border bg-card" : "border-dashed border-border bg-muted/40"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                          {m.label}
                          {m.critical && (
                            <Badge className="gap-1 border-red-200 bg-red-50 text-red-700">
                              <Lock className="h-3 w-3" aria-hidden="true" /> Toujours active
                            </Badge>
                          )}
                          {!m.enabled && (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground">
                              désactivé
                            </Badge>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>
                        {(m.requires?.length ?? 0) > 0 && (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Requiert :{" "}
                            {(m.requires ?? []).map((r) => (
                              <span key={r} className={cn("font-medium", missing.includes(r) && "text-amber-700")}>
                                {modules.find((x) => x.key === r)?.label ?? r}
                                {missing.includes(r) ? " (inactif)" : ""}
                              </span>
                            )).reduce<React.ReactNode[]>((acc, el, i) => (i === 0 ? [el] : [...acc, ", ", el]), [])}
                          </p>
                        )}
                        {m.impactedCount > 0 && m.enabled && (
                          <p className="mt-1 text-[11px] text-amber-700">
                            Requis par {m.impactedCount} module{m.impactedCount > 1 ? "s" : ""} actif
                            {m.impactedCount > 1 ? "s" : ""} — confirmation demandée à la désactivation.
                          </p>
                        )}
                      </div>
                      <Switch
                        checked={m.enabled}
                        disabled={Boolean(m.critical) || busyKey === m.key || applying}
                        onCheckedChange={(next) => onToggle(m, next)}
                        aria-label={`Activer ou désactiver ${m.label}`}
                      />
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {packs.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Package className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Packs
                  </CardTitle>
                  <CardDescription>
                    Aperçu de la différence avant application, puis modifiable module par module (le pack devient alors
                    « + ajustements »). Les alertes critiques restent toujours actives.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  {packs.map((p) => {
                    const isCurrent = currentPack?.packId === p.id;
                    return (
                      <div
                        key={p.id}
                        className={cn(
                          "flex flex-col justify-between gap-3 rounded-xl border p-3.5",
                          isCurrent ? "border-emerald-300 bg-emerald-50/50" : "border-border"
                        )}
                      >
                        <div>
                          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                            {p.name}
                            <Badge variant="outline" className="text-[10px]">v{p.version}</Badge>
                            {isCurrent && (
                              <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">pack actuel</Badge>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{p.description}</p>
                          <p className="mt-1.5 text-xs font-medium">
                            {new Intl.NumberFormat("fr-FR").format(p.priceMonthly)} FCFA / mois
                            <span className="text-muted-foreground">
                              {" · installation "}{new Intl.NumberFormat("fr-FR").format(p.priceInstall)} FCFA
                            </span>
                          </p>
                          <p className="mt-1.5 flex flex-wrap gap-1">
                            {p.modules.map((k) => (
                              <Badge key={k} variant="outline" className="text-[10px] font-normal">
                                {modules.find((m) => m.key === k)?.label ?? k}
                              </Badge>
                            ))}
                          </p>
                        </div>
                        <Button size="sm" className="self-start" disabled={applying} onClick={() => applyPack(p)}>
                          Appliquer le pack
                        </Button>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <History className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Journal des changements
                </CardTitle>
                <CardDescription>
                  Chaque changement est aussi scellé dans le journal infalsifiable (chaîne de hash, heure serveur).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col divide-y divide-border">
                {history.length === 0 && (
                  <p className="py-3 text-sm text-muted-foreground">Aucun changement pour le moment.</p>
                )}
                {history.map((h) => (
                  <div key={h.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {h.moduleLabel} — {h.prevState === null ? "par défaut" : h.prevState ? "activé" : "désactivé"} →{" "}
                        {h.newState ? "activé" : "désactivé"}
                        {h.action === "PACK" && (
                          <Badge variant="outline" className="ml-1.5 text-[10px]">
                            pack
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatServerTime(h.serverTime)} · par {h.actorName}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "shrink-0",
                        h.newState ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "bg-muted text-muted-foreground"
                      )}
                    >
                      {h.newState ? "activé" : "désactivé"}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Confirmation de désactivation (modules impactés) ou d'application de pack */}
      <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && setPending(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pending?.kind === "pack" ? "Appliquer ce pack ?" : "Confirmer la désactivation"}
            </DialogTitle>
            <DialogDescription>{pending?.message}</DialogDescription>
          </DialogHeader>
          {pending?.impacted && pending.impacted.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Modules impactés</p>
              <ul className="mt-1.5 flex flex-col gap-1">
                {pending.impacted.map((i) => (
                  <li key={i.key} className="flex items-center gap-1.5 text-sm text-amber-900">
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {i.label} — sera désactivé aussi
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Les données de tous ces modules sont conservées : tout réapparaîtra à la réactivation. L&apos;action sera
            journalisée au nom de {adminName}.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPending(null)}>
              Annuler
            </Button>
            <Button
              className="bg-emerald-700 hover:bg-emerald-800"
              disabled={applying}
              onClick={() =>
                void post({
                  ...(pending?.kind === "pack"
                    ? { action: "pack", packId: pending.packId }
                    : { action: "toggle", moduleKey: pending?.moduleKey, enabled: false }),
                  confirm: true,
                })
              }
            >
              {applying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              )}
              Confirmer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Aperçu de différence avant application d'un pack : vert = s'active,
          rouge = se désactive, gris = inchangé. Confirmation obligatoire. */}
      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Appliquer « {preview?.pack.name} » ?</DialogTitle>
            <DialogDescription>
              Voici la différence entre l&apos;état actuel de {selectedOrg?.name ?? "l&apos;organisation"} et le pack.
              Rien ne s&apos;applique sans confirmation.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2.5">
            {preview && preview.activates.length > 0 && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  Modules activés ({preview.activates.length})
                </p>
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {preview.activates.map((m) => (
                    <Badge key={m.key} className="gap-1 border-emerald-200 bg-white text-emerald-800">
                      <Check className="h-3 w-3" aria-hidden="true" /> {m.label}
                    </Badge>
                  ))}
                </ul>
              </div>
            )}
            {preview && preview.deactivates.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-red-800">
                  Modules désactivés ({preview.deactivates.length})
                </p>
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {preview.deactivates.map((m) => (
                    <Badge key={m.key} className="gap-1 border-red-200 bg-white text-red-800">
                      <X className="h-3 w-3" aria-hidden="true" /> {m.label}
                    </Badge>
                  ))}
                </ul>
              </div>
            )}
            {preview && preview.unchanged.length > 0 && (
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Inchangés ({preview.unchanged.length})
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {preview.unchanged.map((m) => m.label).join(" · ")}
                </p>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Les données de tous ces modules sont conservées : tout réapparaîtra à la réactivation. L&apos;action sera
            journalisée au nom de {adminName}.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPreview(null)}>
              Annuler
            </Button>
            <Button
              className="bg-emerald-700 hover:bg-emerald-800"
              disabled={applying}
              onClick={() => void confirmApplyPreview()}
            >
              {applying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              )}
              Confirmer l&apos;application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
