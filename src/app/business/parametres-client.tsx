"use client";

// ─────────────────────────────────────────────────────────────
// Smart Business — PARAMÈTRES du dashboard patron
// Deux réglages par boutique :
// 1. Localisation : position GPS (saisie ou détection) + rayon autorisé.
//    Le pointage employé est contrôlé côté serveur (core/geofence) :
//    hors du rayon → refus HORS_ZONE, journalisé en preuve anti-triche.
// 2. Horaires d'ouverture : jour par jour (ouvert/fermé + heures).
//    En dehors de ces horaires, LE SCAN EST REFUSÉ (« Boutique fermée »)
//    — contrôle serveur dans core/business (processPointage), journalisé.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Clock,
  Copy,
  Loader2,
  MapPin,
  MapPinOff,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OrgLogoCard } from "@/components/smartone/OrgLogoCard";
import { cn } from "@/lib/utils";

type HoraireBoutique = { openHour: number; closeHour: number };

type BoutiqueGeo = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  lat: number | null;
  lng: number | null;
  rayonM: number;
  horaireParJour: Record<string, HoraireBoutique>;
  joursFermes: number[];
};

/** Brouillon d'horaire d'un jour : ouvert (avec heures) ou fermé toute la journée. */
type DraftHoraire = { ouvert: boolean; openHour: number; closeHour: number };

type Draft = {
  lat: string;
  lng: string;
  rayon: string;
  busy: boolean;
  horaires: Record<string, DraftHoraire>;
};

const RAYON_PRESETS = [50, 100, 150, 300, 500];

const JOURS = [1, 2, 3, 4, 5, 6, 7];
const JOUR_LABELS: Record<number, string> = {
  1: "Lundi",
  2: "Mardi",
  3: "Mercredi",
  4: "Jeudi",
  5: "Vendredi",
  6: "Samedi",
  7: "Dimanche",
};

/** Avertissement rouge quand le patron désactive le contrôle GPS. */
const AVERTISSEMENT_GPS = "Sans contrôle GPS, un employé peut pointer depuis chez lui avec une photo du QR.";

/** Options d'heures : ouverture 00h–23h, fermeture 01h–24h (heures entières). */
const HEURES_OUVERTURE = Array.from({ length: 24 }, (_, h) => h);
const HEURES_FERMETURE = Array.from({ length: 24 }, (_, i) => i + 1);

function labelHeure(h: number): string {
  return `${String(h).padStart(2, "0")}h`;
}

/** Proposition par défaut d'un jour (non active tant que le patron n'a pas enregistré) :
 *  lundi → samedi 08h–21h, dimanche fermé. */
function horaireDefautJour(js: number): DraftHoraire {
  return { ouvert: js !== 7, openHour: 8, closeHour: 21 };
}

function horairesDefaut(): Record<string, DraftHoraire> {
  const out: Record<string, DraftHoraire> = {};
  for (const js of JOURS) {
    out[String(js)] = horaireDefautJour(js);
  }
  return out;
}

/** Reconstruit les 7 jours depuis la config enregistrée de la boutique. */
function horairesFromBoutique(b: BoutiqueGeo): Record<string, DraftHoraire> {
  const configures = Object.keys(b.horaireParJour ?? {}).length > 0 || (b.joursFermes ?? []).length > 0;
  const out: Record<string, DraftHoraire> = {};
  for (const js of JOURS) {
    const key = String(js);
    const fermee = (b.joursFermes ?? []).includes(js);
    const h = b.horaireParJour?.[key];
    if (configures && (fermee || !h)) {
      out[key] = { ouvert: false, openHour: 8, closeHour: 21 };
    } else if (h) {
      out[key] = { ouvert: true, openHour: h.openHour, closeHour: h.closeHour };
    } else {
      out[key] = horaireDefautJour(js);
    }
  }
  return out;
}

/** La boutique a-t-elle des horaires enregistrés (≠ proposition par défaut) ? */
function horairesActifs(b: BoutiqueGeo): boolean {
  return Object.keys(b.horaireParJour ?? {}).length > 0 || (b.joursFermes ?? []).length > 0;
}

function draftsFromBoutiques(rows: BoutiqueGeo[]): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const b of rows) {
    out[b.id] = {
      lat: b.lat != null ? String(b.lat) : "",
      lng: b.lng != null ? String(b.lng) : "",
      rayon: String(b.rayonM ?? 150),
      busy: false,
      horaires: horairesFromBoutique(b),
    };
  }
  return out;
}

export default function ParametresClient({ orgId, role }: { orgId: string; role: string }) {
  const [boutiques, setBoutiques] = useState<BoutiqueGeo[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [geoBusyId, setGeoBusyId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingHorairesId, setSavingHorairesId] = useState<string | null>(null);
  const [orgLogo, setOrgLogo] = useState<string | null>(null);
  const estPatron = role === "PATRON";

  // Logo du commerce (même logique que Smart School / Smart Cité) — affiché sur
  // le scanner, les dashboards et les cartes QR.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/core/organisations");
        const json = (await res.json().catch(() => null)) as { organisations?: { organisation: { id: string; logo: string | null } }[] } | null;
        const org = (json?.organisations ?? []).find((o) => o.organisation.id === orgId);
        if (alive) setOrgLogo(org?.organisation.logo ?? null);
      } catch {
        // best-effort
      }
    })();
    return () => {
      alive = false;
    };
  }, [orgId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`);
      const json = (await res.json().catch(() => null)) as { boutiques?: BoutiqueGeo[] } | null;
      if (res.ok && json?.boutiques) {
        setBoutiques(json.boutiques);
        setDrafts((prev) => {
          const next = draftsFromBoutiques(json.boutiques ?? []);
          // Conserve les saisies en cours d'une boutique déjà éditée.
          for (const id of Object.keys(prev)) {
            const prevDraft = prev[id];
            const cur = next[id];
            if (prevDraft && cur)
              next[id] = {
                ...cur,
                lat: prevDraft.lat,
                lng: prevDraft.lng,
                rayon: prevDraft.rayon,
                horaires: prevDraft.horaires ?? cur.horaires,
              };
          }
          return next;
        });
      } else {
        toast.error("Chargement des boutiques impossible");
      }
    } catch {
      toast.error("Chargement des boutiques impossible — vérifiez la connexion");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  function setDraft(id: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? { lat: "", lng: "", rayon: "150", busy: false, horaires: horairesDefaut() }), ...patch },
    }));
  }

  function setHoraire(id: string, js: number, patch: Partial<DraftHoraire>) {
    const d = drafts[id];
    const h = d?.horaires[String(js)];
    if (!d || !h) return;
    const horaires: Record<string, DraftHoraire> = { ...d.horaires, [String(js)]: { ...h, ...patch } };
    setDraft(id, { horaires });
  }

  /** Copie les heures du premier jour ouvert sur tous les jours ouverts. */
  function copierSurJoursOuverts(id: string) {
    const d = drafts[id];
    if (!d) return;
    const premierOuvert = JOURS.map((js) => d.horaires[String(js)]).find((h) => h?.ouvert);
    if (!premierOuvert) {
      toast.error("Aucun jour ouvert — cochez d'abord un jour comme « Ouvert »");
      return;
    }
    const horaires: Record<string, DraftHoraire> = {};
    for (const js of JOURS) {
      const h = d.horaires[String(js)];
      horaires[String(js)] = h && h.ouvert ? { ...premierOuvert } : (h ?? { ...premierOuvert });
    }
    setDraft(id, { horaires });
    toast.success(`Horaires ${labelHeure(premierOuvert.openHour)}–${labelHeure(premierOuvert.closeHour)} appliqués à tous les jours ouverts`);
  }

  /** Détecte la position actuelle du patron (placez-vous dans la boutique). */
  function detecterPosition(id: string) {
    if (!navigator.geolocation) {
      toast.error("La géolocalisation n'est pas disponible sur cet appareil — saisissez les coordonnées à la main.");
      return;
    }
    setGeoBusyId(id);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setDraft(id, {
          lat: position.coords.latitude.toFixed(6),
          lng: position.coords.longitude.toFixed(6),
        });
        setGeoBusyId(null);
        toast.success(`Position capturée (±${Math.round(position.coords.accuracy)} m) — placez-vous à l'endroit exact de la boutique`);
      },
      (error) => {
        setGeoBusyId(null);
        toast.error(
          error.code === 1
            ? "Géolocalisation refusée — autorisez la position dans le navigateur ou saisissez les coordonnées à la main."
            : "Position indisponible — réessayez ou saisissez les coordonnées à la main."
        );
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  }

  async function enregistrer(b: BoutiqueGeo) {
    const d = drafts[b.id];
    if (!d) return;
    const lat = d.lat.trim();
    const lng = d.lng.trim();
    const rayon = Math.round(Number(d.rayon));

    // Les deux vides → désactive le contrôle GPS ; sinon les deux requis.
    let latNum: number | null = null;
    let lngNum: number | null = null;
    if (lat !== "" || lng !== "") {
      latNum = Number(lat);
      lngNum = Number(lng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
        toast.error("Latitude invalide (entre -90 et 90) — saisissez-la ou utilisez « Détecter ma position »");
        return;
      }
      if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        toast.error("Longitude invalide (entre -180 et 180) — saisissez-la ou utilisez « Détecter ma position »");
        return;
      }
    }
    if (!Number.isFinite(rayon) || rayon < 10 || rayon > 2000) {
      toast.error("Rayon invalide — choisissez une valeur entre 10 et 2000 m");
      return;
    }

    setSavingId(b.id);
    try {
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, lat: latNum, lng: lngNum, rayonM: rayon }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || json?.error) {
        toast.error(json?.error ?? "Enregistrement impossible — réessayez");
        return;
      }
      setBoutiques((prev) => prev.map((x) => (x.id === b.id ? { ...x, lat: latNum, lng: lngNum, rayonM: rayon } : x)));
      toast.success(
        latNum != null
          ? `Localisation enregistrée — pointage refusé au-delà de ${rayon} m de ${b.name}`
          : "Contrôle GPS désactivé pour cette boutique — pointage libre"
      );
    } catch {
      toast.error("Enregistrement impossible — vérifiez la connexion");
    } finally {
      setSavingId(null);
    }
  }

  /** Enregistre les horaires hebdomadaires : jour ouvert = heures, jour non
   *  ouvert = journée de fermeture (scan refusé toute la journée). */
  async function enregistrerHoraires(b: BoutiqueGeo) {
    const d = drafts[b.id];
    if (!d) return;
    const horaireParJour: Record<string, HoraireBoutique> = {};
    const joursFermes: number[] = [];
    let joursOuverts = 0;
    for (const js of JOURS) {
      const h = d.horaires[String(js)];
      if (!h || !h.ouvert) {
        joursFermes.push(js);
        continue;
      }
      joursOuverts += 1;
      if (h.closeHour <= h.openHour) {
        toast.error(
          `Horaire invalide le ${JOUR_LABELS[js]} : la fermeture (${labelHeure(h.closeHour)}) doit être après l'ouverture (${labelHeure(h.openHour)})`
        );
        return;
      }
      horaireParJour[String(js)] = { openHour: h.openHour, closeHour: h.closeHour };
    }
    if (joursOuverts === 0) {
      toast.error("La boutique serait fermée tous les jours — ouvrez au moins un jour ou réinitialisez (scan 24h/24)");
      return;
    }

    setSavingHorairesId(b.id);
    try {
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, horaireParJour, joursFermes }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || json?.error) {
        toast.error(json?.error ?? "Enregistrement impossible — réessayez");
        return;
      }
      setBoutiques((prev) => prev.map((x) => (x.id === b.id ? { ...x, horaireParJour, joursFermes } : x)));
      toast.success(
        `Horaires enregistrés pour ${b.name} — le scan est refusé en dehors des heures d'ouverture (« Boutique fermée »)`
      );
    } catch {
      toast.error("Enregistrement impossible — vérifiez la connexion");
    } finally {
      setSavingHorairesId(null);
    }
  }

  /** Réinitialise les horaires : retour au scan 24h/24 (aucune restriction). */
  async function reinitialiserHoraires(b: BoutiqueGeo) {
    setSavingHorairesId(b.id);
    try {
      const res = await fetch(`/api/business/boutiques?orgId=${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, horaireParJour: {}, joursFermes: [] }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || json?.error) {
        toast.error(json?.error ?? "Réinitialisation impossible — réessayez");
        return;
      }
      const vide: Record<string, HoraireBoutique> = {};
      setBoutiques((prev) => prev.map((x) => (x.id === b.id ? { ...x, horaireParJour: vide, joursFermes: [] } : x)));
      setDraft(b.id, { horaires: horairesDefaut() });
      toast.success(`Horaires supprimés — le scan de ${b.name} fonctionne à nouveau 24h/24`);
    } catch {
      toast.error("Réinitialisation impossible — vérifiez la connexion");
    } finally {
      setSavingHorairesId(null);
    }
  }

  if (loading && boutiques.length === 0) {
    return (
      <div className="space-y-2">
        {[0, 1].map((i) => (
          <div key={i} className="h-40 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <OrgLogoCard
        orgId={orgId}
        initialLogo={orgLogo}
        label="Logo du commerce"
        hint="Affiché sur le scanner gardien, le dashboard commerce et les cartes QR."
      />
      {/* Explication du fonctionnement */}
      <Card className="border-emerald-200 bg-emerald-50/60 py-3 dark:bg-emerald-950/30">
        <CardContent className="flex items-start gap-2.5 px-4">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="min-w-0 text-sm">
            <p className="font-bold text-emerald-900">Paramètres de la boutique — localisation & horaires</p>
            <p className="mt-1 text-muted-foreground">
              <span className="font-semibold text-foreground">Localisation :</span> définissez la position de chaque boutique
              (saisie à la main ou détectée automatiquement) et le rayon autorisé. Hors zone, le pointage est automatiquement
              refusé et journalisé (preuve anti-triche). Laissez vide pour un pointage sans contrôle GPS.
            </p>
            <p className="mt-1 text-muted-foreground">
              <span className="font-semibold text-foreground">Horaires d&apos;ouverture :</span> en dehors des heures que vous
              définissez, <span className="font-semibold text-foreground">le scan ne fonctionne pas — la boutique est fermée</span>.
              Le refus s&apos;affiche « Boutique fermée » et est journalisé.
            </p>
            {!estPatron ? (
              <p className="mt-1.5 text-xs font-medium text-amber-800">
                Lecture seule — seul le patron peut modifier la localisation et les horaires des boutiques.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {boutiques.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Aucune boutique pour le moment. Ajoutez vos boutiques depuis l&apos;écran Employés.
        </p>
      ) : (
        boutiques.map((b) => {
          const d = drafts[b.id];
          if (!d) return null;
          const geoActif = b.lat != null && b.lng != null;
          const draftGeo = d.lat.trim() !== "" && d.lng.trim() !== "";
          const actifs = horairesActifs(b);
          return (
            <Card key={b.id} className="py-4" id={`param-boutique-${b.id}`}>
              <CardContent className="space-y-3 px-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-base font-bold">
                    <Store className="size-4 text-emerald-700" aria-hidden="true" />
                    {b.name}
                    {b.code ? <span className="text-xs font-normal text-muted-foreground">{b.code}</span> : null}
                  </h3>
                  <Badge
                    className={cn(
                      "shrink-0 gap-1",
                      geoActif ? "border-emerald-300 bg-emerald-600 text-white" : "border-stone-300 bg-stone-200 text-stone-700"
                    )}
                  >
                    {geoActif ? <MapPin className="size-3.5" aria-hidden="true" /> : <MapPinOff className="size-3.5" aria-hidden="true" />}
                    {geoActif ? `Contrôle GPS actif (rayon ${b.rayonM} m)` : "Sans contrôle GPS"}
                  </Badge>
                </div>

                {/* ── 1. Localisation GPS ───────────────────────── */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`lat-${b.id}`}>Latitude</Label>
                    <Input
                      id={`lat-${b.id}`}
                      inputMode="decimal"
                      value={d.lat}
                      disabled={!estPatron}
                      onChange={(e) => setDraft(b.id, { lat: e.target.value })}
                      placeholder="14.7419"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`lng-${b.id}`}>Longitude</Label>
                    <Input
                      id={`lng-${b.id}`}
                      inputMode="decimal"
                      value={d.lng}
                      disabled={!estPatron}
                      onChange={(e) => setDraft(b.id, { lng: e.target.value })}
                      placeholder="-17.4667"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full gap-1.5"
                  disabled={!estPatron || geoBusyId === b.id}
                  onClick={() => detecterPosition(b.id)}
                >
                  {geoBusyId === b.id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
                  Détecter ma position (placez-vous dans la boutique)
                </Button>

                <div className="space-y-1.5">
                  <Label htmlFor={`rayon-${b.id}`}>Rayon autorisé (m)</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id={`rayon-${b.id}`}
                      type="number"
                      min={10}
                      max={2000}
                      value={d.rayon}
                      disabled={!estPatron}
                      onChange={(e) => setDraft(b.id, { rayon: e.target.value })}
                      className="w-28"
                    />
                    {RAYON_PRESETS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        disabled={!estPatron}
                        onClick={() => setDraft(b.id, { rayon: String(r) })}
                        className={cn(
                          "h-8 rounded-md border px-2.5 text-xs font-semibold transition-colors",
                          Number(d.rayon) === r ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-200 bg-white text-stone-600"
                        )}
                      >
                        {r} m
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button className="h-10 flex-1 gap-1.5" disabled={!estPatron || savingId === b.id} onClick={() => void enregistrer(b)}>
                    {savingId === b.id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
                    Enregistrer la localisation
                  </Button>
                  {geoActif && estPatron ? (
                    <Button
                      variant="outline"
                      className="h-10 gap-1.5 border-red-300 text-red-700 hover:bg-red-50"
                      disabled={savingId === b.id}
                      onClick={() => setDraft(b.id, { lat: "", lng: "" })}
                    >
                      <MapPinOff className="size-4" aria-hidden="true" />
                      Désactiver le GPS
                    </Button>
                  ) : null}
                </div>

                {draftGeo ? (
                  <p className="flex items-start gap-1.5 rounded-lg bg-stone-50 px-3 py-2 text-xs text-muted-foreground">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    L&apos;employé doit être à moins de {Number(d.rayon) || 150} m de ces coordonnées pour pointer — sinon le pointage est refusé (« Hors zone GPS »).
                  </p>
                ) : (
                  <p className="flex items-start gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-800">
                    <MapPinOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    ⚠️ {AVERTISSEMENT_GPS}
                  </p>
                )}

                {/* ── 2. Horaires d'ouverture ──────────────────── */}
                <div className="space-y-2 border-t pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-1.5 text-sm font-bold">
                      <Clock className="size-4 text-emerald-700" aria-hidden="true" />
                      Horaires d&apos;ouverture
                    </h4>
                    <Badge
                      className={cn(
                        "shrink-0 gap-1",
                        actifs ? "border-emerald-300 bg-emerald-600 text-white" : "border-amber-300 bg-amber-100 text-amber-800"
                      )}
                    >
                      {actifs ? "Scan bloqué hors horaires" : "Scan 24h/24 — aucun horaire défini"}
                    </Badge>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {actifs
                      ? "En dehors des heures d'ouverture, le scan est refusé (« Boutique fermée »). Après la fermeture, la sortie reste possible 30 min pour l'équipe sur place."
                      : "Aucun horaire défini : le scan fonctionne 24h/24. Réglez chaque jour (Ouvert + heures, ou Fermé) puis enregistrez pour bloquer le scan quand la boutique est fermée."}
                  </p>

                  <div className="space-y-1.5">
                    {JOURS.map((js) => {
                      const h = d.horaires[String(js)];
                      if (!h) return null;
                      return (
                        <div
                          key={js}
                          className={cn(
                            "flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5",
                            h.ouvert ? "border-border bg-card" : "border-stone-200 bg-stone-100/70"
                          )}
                        >
                          <span className="w-16 shrink-0 text-sm font-semibold">{JOUR_LABELS[js]}</span>
                          <button
                            type="button"
                            disabled={!estPatron}
                            onClick={() => setHoraire(b.id, js, { ouvert: !h.ouvert })}
                            className={cn(
                              "h-8 shrink-0 rounded-md border px-2.5 text-xs font-bold transition-colors",
                              h.ouvert
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-stone-400 bg-stone-200 text-stone-700"
                            )}
                          >
                            {h.ouvert ? "Ouvert" : "Fermé"}
                          </button>
                          {h.ouvert ? (
                            <div className="ml-auto flex items-center gap-1.5">
                              <select
                                aria-label={`Heure d'ouverture le ${JOUR_LABELS[js]}`}
                                className="h-8 rounded-md border border-input bg-background px-1.5 text-xs font-semibold"
                                value={h.openHour}
                                disabled={!estPatron}
                                onChange={(e) => setHoraire(b.id, js, { openHour: Number(e.target.value) })}
                              >
                                {HEURES_OUVERTURE.map((hOpt) => (
                                  <option key={hOpt} value={hOpt}>
                                    {labelHeure(hOpt)}
                                  </option>
                                ))}
                              </select>
                              <span className="text-xs text-muted-foreground">→</span>
                              <select
                                aria-label={`Heure de fermeture le ${JOUR_LABELS[js]}`}
                                className="h-8 rounded-md border border-input bg-background px-1.5 text-xs font-semibold"
                                value={h.closeHour}
                                disabled={!estPatron}
                                onChange={(e) => setHoraire(b.id, js, { closeHour: Number(e.target.value) })}
                              >
                                {HEURES_FERMETURE.map((hOpt) => (
                                  <option key={hOpt} value={hOpt}>
                                    {labelHeure(hOpt)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span className="ml-auto text-xs font-medium text-stone-500">Boutique fermée — scan refusé</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="h-10 flex-1 gap-1.5"
                      disabled={!estPatron || savingHorairesId === b.id}
                      onClick={() => void enregistrerHoraires(b)}
                    >
                      {savingHorairesId === b.id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
                      Enregistrer les horaires
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 gap-1.5"
                      disabled={!estPatron || savingHorairesId === b.id}
                      onClick={() => copierSurJoursOuverts(b.id)}
                    >
                      <Copy className="size-4" aria-hidden="true" />
                      Copier sur tous les jours ouverts
                    </Button>
                    {actifs && estPatron ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10 gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50"
                        disabled={savingHorairesId === b.id}
                        onClick={() => void reinitialiserHoraires(b)}
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                        Réinitialiser (scan 24h/24)
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
