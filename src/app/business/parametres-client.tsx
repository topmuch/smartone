"use client";

// ─────────────────────────────────────────────────────────────
// Smart Business — PARAMÈTRES du dashboard patron
// Onglet « Localisation de la boutique » : le patron définit la
// position GPS de chaque boutique (saisie latitude/longitude OU
// détection de sa position actuelle) et le rayon autorisé.
// Le pointage employé est contrôlé côté serveur (core/geofence) :
// hors du rayon → refus HORS_ZONE, journalisé en preuve anti-triche.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Loader2,
  MapPin,
  MapPinOff,
  Save,
  ShieldCheck,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type BoutiqueGeo = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  lat: number | null;
  lng: number | null;
  rayonM: number;
};

type Draft = { lat: string; lng: string; rayon: string; busy: boolean };

const RAYON_PRESETS = [50, 100, 150, 300, 500];

/** Avertissement rouge quand le patron désactive le contrôle GPS. */
const AVERTISSEMENT_GPS = "Sans contrôle GPS, un employé peut pointer depuis chez lui avec une photo du QR.";

function draftsFromBoutiques(rows: BoutiqueGeo[]): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const b of rows) {
    out[b.id] = {
      lat: b.lat != null ? String(b.lat) : "",
      lng: b.lng != null ? String(b.lng) : "",
      rayon: String(b.rayonM ?? 150),
      busy: false,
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
  const estPatron = role === "PATRON";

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
            if (prevDraft && cur) next[id] = { ...cur, lat: prevDraft.lat, lng: prevDraft.lng, rayon: prevDraft.rayon };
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
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { lat: "", lng: "", rayon: "150", busy: false }), ...patch } }));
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
      {/* Explication du fonctionnement */}
      <Card className="border-emerald-200 bg-emerald-50/60 py-3 dark:bg-emerald-950/30">
        <CardContent className="flex items-start gap-2.5 px-4">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="min-w-0 text-sm">
            <p className="font-bold text-emerald-900">Localisation de la boutique — contrôle du pointage</p>
            <p className="mt-1 text-muted-foreground">
              Définissez la position de chaque boutique (latitude/longitude saisies à la main ou détectées automatiquement) et le rayon
              autorisé. Un employé qui pointe doit être dans ce rayon : <span className="font-semibold text-foreground">hors zone, le
              pointage est automatiquement refusé</span> et journalisé avec sa distance (preuve anti-triche). Laissez vide pour un
              pointage sans contrôle GPS.
            </p>
            {!estPatron ? (
              <p className="mt-1.5 text-xs font-medium text-amber-800">
                Lecture seule — seul le patron peut modifier la localisation des boutiques.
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
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
