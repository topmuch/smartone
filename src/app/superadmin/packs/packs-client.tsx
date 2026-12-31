"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Building2,
  Check,
  Copy,
  Coins,
  GraduationCap,
  History,
  Loader2,
  Lock,
  Package,
  PackagePlus,
  Pencil,
  RefreshCw,
  Store,
  TrendingUp,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { PRODUCT_LABELS, productModules, type ModuleDef, type ProductType } from "@/core/modules-catalog";

type PackRow = {
  id: string;
  slug: string;
  product: ProductType;
  name: string;
  description: string;
  priceMonthly: number;
  priceInstall: number;
  modules: string[];
  version: number;
  archived: boolean;
  builtin: boolean;
};

type OrgPackInfo = {
  packId: string;
  packSlug: string | null;
  packName: string;
  packVersion: number;
  appliedAt: string | null;
  appliedByName: string;
  adjusted: boolean;
  optionsHorsPack: { key: string; label: string }[];
  priceMonthly: number;
};

type OrgRow = {
  orgKey: string;
  name: string;
  product: ProductType;
  neighborhood: string | null;
  status: string;
  pack: OrgPackInfo | null;
};

type EventRow = {
  id: string;
  action: string;
  moduleLabel: string;
  actorName: string;
  serverTime: string;
  meta: string;
};

type ReapplyOrgPreview = {
  orgKey: string;
  orgName: string;
  product: ProductType;
  appliedVersion: number;
  activates: { key: string; label: string }[];
  deactivates: { key: string; label: string }[];
  unchangedCount: number;
  changesCount: number;
};

type ModuleMini = ModuleDef;

type EditorState = {
  open: boolean;
  mode: "create" | "edit" | "duplicate";
  sourceId: string | null;
  sourceName: string | null;
  product: ProductType;
  name: string;
  description: string;
  priceMonthly: string;
  priceInstall: string;
  selected: Set<string>;
  /** Modules ajoutés automatiquement (dépendances) : clé → raison. */
  autoAdded: Map<string, string>;
  saving: boolean;
};

type CascadeState = {
  moduleKey: string;
  moduleLabel: string;
  dependents: ModuleMini[];
};

const PRODUCT_META: Record<ProductType, { label: string; icon: typeof Building2; classes: string }> = {
  CITE: { label: PRODUCT_LABELS.CITE, icon: Building2, classes: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  SCHOOL: { label: PRODUCT_LABELS.SCHOOL, icon: GraduationCap, classes: "bg-blue-100 text-blue-800 border-blue-200" },
  BUSINESS: { label: PRODUCT_LABELS.BUSINESS, icon: Store, classes: "bg-amber-100 text-amber-800 border-amber-200" },
};

/** Dépendances récursivement manquantes pour un module (avec libellés). */
function missingRequirementsRecursive(product: ProductType, key: string, selected: Set<string>): { key: string; label: string; because: string }[] {
  const out: { key: string; label: string; because: string }[] = [];
  const catalogue = productModules(product);
  const def = catalogue.find((m) => m.key === key);
  if (!def?.requires?.length) return out;
  for (const r of def.requires) {
    if (!selected.has(r)) {
      const rDef = catalogue.find((m) => m.key === r);
      out.push({ key: r, label: rDef?.label ?? r, because: def.label });
    }
    out.push(...missingRequirementsRecursive(product, r, selected));
  }
  // Dédoublonner en gardant la cause première (le module demandé).
  const seen = new Set<string>();
  return out.filter((o) => (seen.has(o.key) ? false : (seen.add(o.key), true))).map((o) => ({
    key: o.key,
    label: o.label,
    because: o.because,
  }));
}

/** Dépendants directs inclus dans la sélection (pour le décochage en cascade). */
function directDependents(product: ProductType, key: string, selected: Set<string>): ModuleMini[] {
  return productModules(product).filter((m) => m.key !== key && selected.has(m.key) && (m.requires ?? []).includes(key));
}

const ACTION_LABELS: Record<string, string> = {
  PACK_CREATE: "Création",
  PACK_UPDATE: "Modification",
  PACK_DUPLICATE: "Duplication",
  PACK_ARCHIVE: "Archivage",
};

function formatFcfa(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(n)} FCFA`;
}

function formatServerTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
}

const EMPTY_EDITOR: EditorState = {
  open: false,
  mode: "create",
  sourceId: null,
  sourceName: null,
  product: "CITE",
  name: "",
  description: "",
  priceMonthly: "",
  priceInstall: "",
  selected: new Set(),
  autoAdded: new Map(),
  saving: false,
};

export default function PacksClient({ adminName }: { adminName: string }) {
  const [packs, setPacks] = useState<PackRow[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [revenueTotal, setRevenueTotal] = useState(0);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(EMPTY_EDITOR);
  const [cascade, setCascade] = useState<CascadeState | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<PackRow | null>(null);
  const [reapplyState, setReapplyState] = useState<{
    pack: PackRow;
    preview: ReapplyOrgPreview[];
    loading: boolean;
    applying: boolean;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/packs");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Chargement impossible");
      setPacks(data.packs as PackRow[]);
      setUsage(data.usage ?? {});
      setOrgs(data.orgs as OrgRow[]);
      setRevenueTotal(data.revenueTotal ?? 0);
      setEvents(data.events as EventRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(
    () => ({
      CITE: packs.filter((p) => p.product === "CITE"),
      SCHOOL: packs.filter((p) => p.product === "SCHOOL"),
      BUSINESS: packs.filter((p) => p.product === "BUSINESS"),
    }),
    [packs]
  );

  // ── Éditeur ──
  function openCreate() {
    setEditor({ ...EMPTY_EDITOR, open: true, mode: "create" });
  }

  function openEdit(pack: PackRow) {
    setEditor({
      open: true,
      mode: "edit",
      sourceId: pack.id,
      sourceName: pack.name,
      product: pack.product,
      name: pack.name,
      description: pack.description,
      priceMonthly: String(pack.priceMonthly),
      priceInstall: String(pack.priceInstall),
      selected: new Set(pack.modules),
      autoAdded: new Map(),
      saving: false,
    });
  }

  function openDuplicate(pack: PackRow) {
    setEditor({
      open: true,
      mode: "duplicate",
      sourceId: pack.id,
      sourceName: pack.name,
      product: pack.product,
      name: `${pack.name} (copie)`,
      description: pack.description,
      priceMonthly: String(pack.priceMonthly),
      priceInstall: String(pack.priceInstall),
      selected: new Set(pack.modules),
      autoAdded: new Map(),
      saving: false,
    });
  }

  function closeEditor() {
    setEditor((e) => ({ ...e, open: false }));
  }

  function onModuleCheck(key: string) {
    setEditor((e) => {
      const selected = new Set(e.selected);
      const autoAdded = new Map(e.autoAdded);
      selected.add(key);
      autoAdded.delete(key);
      // Dépendances : ajout automatique avec mention explicite.
      const missing = missingRequirementsRecursive(e.product, key, selected);
      for (const m of missing) {
        selected.add(m.key);
        autoAdded.set(m.key, `ajouté automatiquement car requis par « ${m.because} »`);
      }
      return { ...e, selected, autoAdded };
    });
  }

  function onModuleUncheck(key: string) {
    setEditor((e) => {
      const dependents = directDependents(e.product, key, e.selected);
      if (dependents.length > 0) {
        // Modules qui dépendent de celui-ci : confirmation avant décochage en cascade.
        setCascade({ moduleKey: key, moduleLabel: productModules(e.product).find((m) => m.key === key)?.label ?? key, dependents });
        return e; // pas de changement tant que non confirmé
      }
      const selected = new Set(e.selected);
      const autoAdded = new Map(e.autoAdded);
      selected.delete(key);
      autoAdded.delete(key);
      return { ...e, selected, autoAdded };
    });
  }

  function confirmCascade() {
    if (!cascade) return;
    setEditor((e) => {
      const selected = new Set(e.selected);
      const autoAdded = new Map(e.autoAdded);
      // Cascade transitive : on décoche le module puis tout ce qui le requiert.
      let grew = true;
      const removed = new Set<string>([cascade.moduleKey]);
      const catalogue = productModules(e.product);
      while (grew) {
        grew = false;
        for (const m of catalogue) {
          if (removed.has(m.key)) continue;
          if ((m.requires ?? []).some((r) => removed.has(r))) {
            removed.add(m.key);
            grew = true;
          }
        }
      }
      for (const k of removed) {
        selected.delete(k);
        autoAdded.delete(k);
      }
      return { ...e, selected, autoAdded };
    });
    setCascade(null);
  }

  const editorIssues = useMemo(() => {
    if (!editor.open) return [];
    const catalogue = productModules(editor.product);
    const issues: string[] = [];
    for (const key of editor.selected) {
      const def = catalogue.find((m) => m.key === key);
      const missing = (def?.requires ?? []).filter((r) => !editor.selected.has(r));
      if (missing.length > 0) {
        issues.push(
          `« ${def?.label ?? key} » exige ${missing.map((r) => catalogue.find((m) => m.key === r)?.label ?? r).join(", ")}.`
        );
      }
    }
    return issues;
  }, [editor]);

  async function saveEditor() {
    if (!editor.name.trim()) {
      toast.error("Le nom du pack est obligatoire");
      return;
    }
    if (editorIssues.length > 0) return;
    setEditor((e) => ({ ...e, saving: true }));
    try {
      const payload =
        editor.mode === "create"
          ? {
              action: "create",
              pack: {
                product: editor.product,
                name: editor.name,
                description: editor.description,
                priceMonthly: Number(editor.priceMonthly) || 0,
                priceInstall: Number(editor.priceInstall) || 0,
                modules: [...editor.selected],
              },
            }
          : editor.mode === "edit"
            ? {
                action: "update",
                id: editor.sourceId,
                pack: {
                  name: editor.name,
                  description: editor.description,
                  priceMonthly: Number(editor.priceMonthly) || 0,
                  priceInstall: Number(editor.priceInstall) || 0,
                  modules: [...editor.selected],
                },
              }
            : {
                action: "duplicate",
                id: editor.sourceId,
                name: editor.name,
                pack: {
                  description: editor.description,
                  priceMonthly: Number(editor.priceMonthly) || 0,
                  priceInstall: Number(editor.priceInstall) || 0,
                  modules: [...editor.selected],
                },
              };
      const res = await fetch("/api/superadmin/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(data.message ?? "Enregistré");
      closeEditor();
      await load();
    } catch {
      toast.error("Erreur réseau — réessayez");
    } finally {
      setEditor((e) => ({ ...e, saving: false }));
    }
  }

  // ── Archivage ──
  async function toggleArchive(pack: PackRow) {
    setBusy(pack.id);
    try {
      if (pack.archived) {
        const res = await fetch("/api/superadmin/packs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "archive", id: pack.id, archived: false }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Action impossible");
        toast.success(data.message ?? "Désarchivé");
        await load();
      } else {
        setArchiveTarget(pack);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action impossible");
    } finally {
      setBusy(null);
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    setBusy(archiveTarget.id);
    try {
      const res = await fetch("/api/superadmin/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive", id: archiveTarget.id, archived: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Action impossible");
      toast.success(data.message ?? "Archivé");
      setArchiveTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action impossible");
    } finally {
      setBusy(null);
      setArchiveTarget(null);
    }
  }

  // ── Réapplication ──
  async function openReapply(pack: PackRow) {
    setReapplyState({ pack, preview: [], loading: true, applying: false });
    try {
      const res = await fetch("/api/superadmin/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reapply", packId: pack.id, confirm: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? data.message ?? "Aperçu impossible");
      setReapplyState({ pack, preview: data.preview ?? [], loading: false, applying: false });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Aperçu impossible");
      setReapplyState(null);
    }
  }

  async function confirmReapply() {
    if (!reapplyState) return;
    setReapplyState((s) => (s ? { ...s, applying: true } : s));
    try {
      const res = await fetch("/api/superadmin/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reapply", packId: reapplyState.pack.id, confirm: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? data.message ?? "Réapplication impossible");
      toast.success(data.message ?? "Réappliqué");
      setReapplyState(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Réapplication impossible");
      setReapplyState((s) => (s ? { ...s, applying: false } : s));
    }
  }

  const catalogue = editor.open ? productModules(editor.product) : [];

  return (
    <div className="flex flex-col gap-5">
      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Chargement…
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Liste des packs, regroupée par produit */}
          {(["CITE", "SCHOOL", "BUSINESS"] as ProductType[]).map((product) => {
            const list = grouped[product];
            const meta = PRODUCT_META[product];
            const Icon = meta.icon;
            const catalogueList = productModules(product);
            return (
              <Card key={product}>
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                  <div className="flex items-center gap-2">
                    <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", meta.classes)}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <CardTitle className="text-base">{meta.label}</CardTitle>
                    <Badge variant="outline" className="text-[10px]">
                      {list.length} pack{list.length > 1 ? "s" : ""}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {list.length === 0 && (
                    <p className="py-2 text-sm text-muted-foreground">Aucun pack pour ce produit.</p>
                  )}
                  {list.map((p) => {
                    const usedBy = usage[p.id] ?? 0;
                    return (
                      <div
                        key={p.id}
                        className={cn(
                          "flex flex-col gap-3 rounded-xl border p-3.5",
                          p.archived ? "border-dashed bg-muted/40" : "border-border bg-card"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                              {p.name}
                              <Badge variant="outline" className="text-[10px]">v{p.version}</Badge>
                              {p.archived ? (
                                <Badge className="gap-1 border-amber-200 bg-amber-50 text-amber-800">
                                  <Archive className="h-3 w-3" aria-hidden="true" /> archivé
                                </Badge>
                              ) : (
                                <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">actif</Badge>
                              )}
                            </p>
                            {p.description && (
                              <p className="mt-0.5 text-xs text-muted-foreground">{p.description}</p>
                            )}
                            <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">{p.modules.length} module{p.modules.length > 1 ? "s" : ""}</span>
                              <span className="flex items-center gap-1">
                                <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                                {formatFcfa(p.priceMonthly)} / mois
                              </span>
                              <span>installation : {formatFcfa(p.priceInstall)}</span>
                              <span className="flex items-center gap-1">
                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                {usedBy} organisation{usedBy > 1 ? "s" : ""}
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => openEdit(p)}>
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Modifier
                            </Button>
                            <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => openDuplicate(p)}>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Dupliquer
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy === p.id || usedBy === 0 || p.archived}
                              title={usedBy === 0 ? "Aucune organisation n'utilise ce pack" : p.archived ? "Pack archivé" : "Réappliquer aux organisations"}
                              onClick={() => void openReapply(p)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Réappliquer
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy === p.id}
                              onClick={() => void toggleArchive(p)}
                            >
                              {p.archived ? (
                                <>
                                  <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" /> Désarchiver
                                </>
                              ) : (
                                <>
                                  <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archiver
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                        <p className="flex flex-wrap gap-1">
                          {p.modules.map((k) => (
                            <Badge key={k} variant="outline" className="text-[10px] font-normal">
                              {catalogueList.find((m) => m.key === k)?.label ?? k}
                            </Badge>
                          ))}
                        </p>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}

          {/* Revenu récurrent théorique */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Revenu récurrent théorique
              </CardTitle>
              <CardDescription>
                Prix informatifs — aucune facturation automatique. Total mensuel des organisations actives :{" "}
                <span className="font-bold text-foreground">{formatFcfa(revenueTotal)}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col divide-y divide-border">
              {orgs.length === 0 && <p className="py-3 text-sm text-muted-foreground">Aucune organisation.</p>}
              {orgs.map((o) => {
                const meta = PRODUCT_META[o.product];
                const Icon = meta.icon;
                return (
                  <div key={o.orgKey} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md border", meta.classes)}>
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                          {o.name}
                          {o.status !== "ACTIVE" && (
                            <Badge variant="outline" className="text-[10px]">{o.status}</Badge>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">{meta.label}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {o.pack ? (
                        <>
                          <Badge variant="outline" className="max-w-[240px] truncate">
                            <Package className="mr-1 h-3 w-3 shrink-0" aria-hidden="true" />
                            {o.pack.packName} v{o.pack.packVersion}
                          </Badge>
                          {o.pack.adjusted && (
                            <Badge className="border-amber-200 bg-amber-50 text-amber-800">+ ajustements</Badge>
                          )}
                          {o.pack.optionsHorsPack.length > 0 && (
                            <span
                              className="max-w-[280px] truncate text-xs text-muted-foreground"
                              title={o.pack.optionsHorsPack.map((m) => m.label).join(", ")}
                            >
                              hors pack : {o.pack.optionsHorsPack.map((m) => m.label).join(", ")}
                            </span>
                          )}
                          <span className="w-28 text-right text-sm font-semibold">
                            {formatFcfa(o.pack.priceMonthly)}
                          </span>
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">Aucun pack —</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Journal du catalogue des packs */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-emerald-700" aria-hidden="true" /> Journal des packs
              </CardTitle>
              <CardDescription>
                Chaque création, modification, duplication et archivage est aussi scellé dans le journal infalsifiable
                (chaîne de hash, heure serveur).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col divide-y divide-border">
              {events.length === 0 && (
                <p className="py-3 text-sm text-muted-foreground">Aucune action pour le moment.</p>
              )}
              {events.map((ev) => {
                let detail = "";
                try {
                  detail = JSON.parse(ev.meta)?.detail ?? "";
                } catch {
                  detail = "";
                }
                return (
                  <div key={ev.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        <Badge variant="outline" className="mr-1.5 text-[10px]">
                          {ACTION_LABELS[ev.action] ?? ev.action}
                        </Badge>
                        {ev.moduleLabel}
                      </p>
                      {detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}
                      <p className="text-xs text-muted-foreground">
                        {formatServerTime(ev.serverTime)} · par {ev.actorName}
                      </p>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Bouton flottant de création */}
          <div className="fixed bottom-6 right-6 z-40">
            <Button size="lg" className="gap-2 bg-emerald-700 shadow-lg hover:bg-emerald-800" onClick={openCreate}>
              <PackagePlus className="h-5 w-5" aria-hidden="true" /> Créer un pack
            </Button>
          </div>
        </>
      )}

      {/* Éditeur de pack (création / modification / duplication) */}
      <Dialog open={editor.open} onOpenChange={(open) => !open && closeEditor()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackagePlus className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              {editor.mode === "create"
                ? "Créer un pack"
                : editor.mode === "edit"
                  ? `Modifier « ${editor.sourceName} »`
                  : `Dupliquer « ${editor.sourceName} »`}
            </DialogTitle>
            <DialogDescription>
              {editor.mode === "duplicate"
                ? "Le pack dupliqué est indépendant : ajustez son nom, ses prix et ses modules, puis enregistrez."
                : editor.mode === "edit"
                  ? "Enregistrer incrémente la version du pack. Les organisations qui l'utilisent déjà ne sont pas modifiées."
                  : "Choisissez le produit, nommez le pack, fixez vos prix informatifs, puis cochez ses modules."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label>Produit</Label>
                <Select
                  value={editor.product}
                  disabled={editor.mode !== "create"}
                  onValueChange={(v) =>
                    setEditor((e) => ({ ...e, product: v as ProductType, selected: new Set(), autoAdded: new Map() }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CITE">Smart Cité</SelectItem>
                    <SelectItem value="SCHOOL">Smart School</SelectItem>
                    <SelectItem value="BUSINESS">Smart Business</SelectItem>
                  </SelectContent>
                </Select>
                {editor.mode !== "create" && (
                  <p className="text-[11px] text-muted-foreground">
                    Le produit d&apos;un pack est définitif — un pack ne mélange jamais les produits.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pack-name">Nom du pack</Label>
                <Input
                  id="pack-name"
                  placeholder="Résidence Premium Plus…"
                  value={editor.name}
                  onChange={(ev) => setEditor((e) => ({ ...e, name: ev.target.value }))}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pack-desc">Description courte (destinée au client)</Label>
              <Textarea
                id="pack-desc"
                rows={2}
                placeholder="Ce que le pack apporte à vos clients, en une ou deux phrases…"
                value={editor.description}
                onChange={(ev) => setEditor((e) => ({ ...e, description: ev.target.value }))}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pack-price-monthly">Prix mensuel (FCFA, informatif)</Label>
                <Input
                  id="pack-price-monthly"
                  type="number"
                  min={0}
                  placeholder="45000"
                  value={editor.priceMonthly}
                  onChange={(ev) => setEditor((e) => ({ ...e, priceMonthly: ev.target.value }))}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pack-price-install">Prix d&apos;installation (FCFA, informatif)</Label>
                <Input
                  id="pack-price-install"
                  type="number"
                  min={0}
                  placeholder="100000"
                  value={editor.priceInstall}
                  onChange={(ev) => setEditor((e) => ({ ...e, priceInstall: ev.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>
                Modules du pack — {PRODUCT_META[editor.product].label} ({editor.selected.size} inclus)
              </Label>
              <div className="flex flex-col divide-y divide-border rounded-xl border">
                {catalogue.map((m) => {
                  const checked = editor.selected.has(m.key);
                  const autoReason = editor.autoAdded.get(m.key);
                  return (
                    <div key={m.key} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                          {m.label}
                          {m.critical && (
                            <Badge className="gap-1 border-red-200 bg-red-50 text-red-700">
                              <Lock className="h-3 w-3" aria-hidden="true" /> Toujours incluse
                            </Badge>
                          )}
                          {checked && !m.critical && !autoReason && (
                            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>
                        {autoReason && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
                            <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" /> {autoReason}
                          </p>
                        )}
                        {(m.requires?.length ?? 0) > 0 && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Requiert : {m.requires?.map((r) => catalogue.find((x) => x.key === r)?.label ?? r).join(", ")}
                          </p>
                        )}
                      </div>
                      <Switch
                        checked={checked}
                        disabled={Boolean(m.critical) || editor.saving}
                        onCheckedChange={(next) => (next ? onModuleCheck(m.key) : onModuleUncheck(m.key))}
                        aria-label={`Inclure ${m.label}`}
                      />
                    </div>
                  );
                })}
              </div>
              {editorIssues.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Combinaison impossible</p>
                  <ul className="mt-1 flex flex-col gap-1">
                    {editorIssues.map((issue) => (
                      <li key={issue} className="text-sm text-amber-900">{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeEditor} disabled={editor.saving}>
              <X className="h-4 w-4" aria-hidden="true" /> Annuler
            </Button>
            <Button
              className="bg-emerald-700 hover:bg-emerald-800"
              disabled={editor.saving || editorIssues.length > 0 || !editor.name.trim()}
              onClick={() => void saveEditor()}
            >
              {editor.saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              Enregistrer le pack
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Décochage avec dépendants : confirmation de cascade */}
      <Dialog open={Boolean(cascade)} onOpenChange={(open) => !open && setCascade(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Désactiver « {cascade?.moduleLabel} » ?</DialogTitle>
            <DialogDescription>
              Des modules inclus dans le pack en dépendent. Si vous continuez, ils seront décochés eux aussi.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Modules concernés</p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {cascade?.dependents.map((d) => (
                <li key={d.key} className="flex items-center gap-1.5 text-sm text-amber-900">
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {d.label} — sera décoché aussi
                </li>
              ))}
            </ul>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCascade(null)}>
              Garder « {cascade?.moduleLabel} »
            </Button>
            <Button variant="destructive" onClick={confirmCascade}>
              <ArrowRight className="h-4 w-4" aria-hidden="true" /> Décocher l&apos;ensemble
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation d'archivage */}
      <Dialog open={Boolean(archiveTarget)} onOpenChange={(open) => !open && setArchiveTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Archiver « {archiveTarget?.name} » ?</DialogTitle>
            <DialogDescription>
              Le pack disparaît des choix d&apos;application mais n&apos;est jamais supprimé : les organisations qui
              l&apos;utilisent gardent leur configuration et l&apos;historique complet est conservé.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setArchiveTarget(null)}>
              Annuler
            </Button>
            <Button variant="destructive" disabled={busy === archiveTarget?.id} onClick={() => void confirmArchive()}>
              {busy === archiveTarget?.id ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Archive className="h-4 w-4" aria-hidden="true" />
              )}
              Archiver
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Réapplication aux organisations : aperçu puis confirmation */}
      <Dialog open={Boolean(reapplyState)} onOpenChange={(open) => !open && setReapplyState(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCw className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              Réappliquer « {reapplyState?.pack.name} »
            </DialogTitle>
            <DialogDescription>
              Aperçu des organisations utilisant ce pack et des changements à appliquer. Rien ne s&apos;applique sans
              votre confirmation.
            </DialogDescription>
          </DialogHeader>
          {reapplyState?.loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Calcul de l&apos;aperçu…
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {reapplyState?.preview.length === 0 && (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Aucune organisation n&apos;utilise ce pack pour le moment.
                </p>
              )}
              {reapplyState?.preview.map((item) => (
                <div key={item.orgKey} className="rounded-xl border p-3.5">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                    {item.orgName}
                    <Badge variant="outline" className="text-[10px]">
                      appliqué : v{item.appliedVersion} → v{reapplyState.pack.version}
                    </Badge>
                    {item.changesCount === 0 ? (
                      <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">déjà conforme</Badge>
                    ) : (
                      <Badge className="border-amber-200 bg-amber-50 text-amber-800">
                        {item.changesCount} changement{item.changesCount > 1 ? "s" : ""}
                      </Badge>
                    )}
                  </p>
                  {item.activates.length > 0 && (
                    <p className="mt-2 flex flex-wrap gap-1">
                      {item.activates.map((m) => (
                        <Badge key={m.key} className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
                          <Check className="h-3 w-3" aria-hidden="true" /> {m.label}
                        </Badge>
                      ))}
                    </p>
                  )}
                  {item.deactivates.length > 0 && (
                    <p className="mt-1.5 flex flex-wrap gap-1">
                      {item.deactivates.map((m) => (
                        <Badge key={m.key} className="gap-1 border-red-200 bg-red-50 text-red-800">
                          <X className="h-3 w-3" aria-hidden="true" /> {m.label}
                        </Badge>
                      ))}
                    </p>
                  )}
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {item.unchangedCount} module{item.unchangedCount > 1 ? "s" : ""} inchangé
                    {item.unchangedCount > 1 ? "s" : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Les données de tous les modules sont conservées. L&apos;action sera journalisée au nom de {adminName}.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setReapplyState(null)} disabled={reapplyState?.applying}>
              Annuler
            </Button>
            <Button
              className="bg-emerald-700 hover:bg-emerald-800"
              disabled={reapplyState?.loading || reapplyState?.applying}
              onClick={() => void confirmReapply()}
            >
              {reapplyState?.applying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              Appliquer aux organisations
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
