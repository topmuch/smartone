"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarClock,
  CalendarDays,
  Crown,
  GraduationCap,
  Home as HomeIcon,
  KeyRound,
  Loader2,
  MapPin,
  Phone,
  Pill,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Tags,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { googleMapsUrl } from "@/lib/utils";

export type ServiceRow = {
  id: string;
  category: string;
  name: string;
  phone: string;
  zone: string;
  specialty: string | null;
  houseCall: boolean;
  rating: number;
  ratingCount: number;
  address: string | null;
  distanceKm: number;
  dutyPeriod: string | null;
  isOnDuty: boolean;
  priceRange: string | null;
  available: boolean;
  verified: boolean;
};

type Props = { today: string; period: "DAY" | "NIGHT"; services: ServiceRow[]; dutyPharmacyId: string | null; moduleStates?: Record<string, boolean> };

// Modules de la résidence vivant dans l'onglet Services — chacun filtré par
// son état actif (piloté par le SuperAdmin). Les écrans restent protégés
// serveur : URL directe → « Module non activé pour votre organisation ».
const MODULES_DEPLACES = [
  { href: "/app/maison", label: "Maison intelligente", desc: "Porte, alarme, clim, eau — QR Maison", icon: HomeIcon, moduleKey: "maison" },
  { href: "/app/security", label: "Sécurité avancée", desc: "Plaques, SOS V3, alertes", icon: ShieldCheck, moduleKey: "securite" },
  { href: "/app/marketplace", label: "Marketplace", desc: "Boutiques, livraison villa, Wave/OM", icon: Store, moduleKey: "marketplace" },
  { href: "/app/rentals", label: "Locations", desc: "Airbnb, accès temporaires", icon: KeyRound, moduleKey: "locations" },
  { href: "/app/amenities", label: "Espaces communs", desc: "Piscine, tennis, salle de fête", icon: Building2, moduleKey: "espaces" },
  { href: "/app/classifieds", label: "Petites annonces", desc: "Entre voisins vérifiés", icon: Tags, moduleKey: "classifieds" },
  { href: "/app/community", label: "Communauté", desc: "Événements, groupes, sondages", icon: CalendarDays, moduleKey: "communaute" },
  { href: "/app/concierge", label: "Conciergerie", desc: "Service premium 24/7", icon: Crown, moduleKey: "conciergerie" },
  { href: "/app/lessons", label: "Cours à domicile", desc: "Profs validés par le syndic", icon: GraduationCap, moduleKey: "cours" },
  { href: "/app/assistant", label: "Assistant IA", desc: "Chat + vocal FR/Wolof", icon: Sparkles, moduleKey: "assistant" },
] as const;

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

export default function ServicesClient({ today, period, services, dutyPharmacyId, moduleStates }: Props) {
  const artisans = services.filter((s) => s.category === "ARTISAN");
  const addresses = services.filter((s) => s.category === "ADDRESS");
  const doctors = services.filter((s) => s.category === "DOCTOR");
  const pharmacies = services.filter((s) => s.category === "PHARMACY");

  const duty = pharmacies.find((p) => p.id === dutyPharmacyId) ?? null;
  const visibleModules = moduleStates
    ? MODULES_DEPLACES.filter((m) => moduleStates[m.moduleKey] !== false)
    : MODULES_DEPLACES;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Services & bonnes adresses</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Artisans vérifiés, médecins, commerces et pharmacies de garde autour de vous.
        </p>
      </div>

      {/* Modules déplacés de l'accueil — uniquement les modules actifs */}
      <section aria-label="Services de la résidence">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted-foreground">Services de la résidence</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {visibleModules.map((m) => {
            const Icon = m.icon;
            return (
              <Link
                key={m.href}
                href={m.href}
                className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3.5 transition-colors hover:bg-muted"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold leading-tight">{m.label}</span>
                <span className="text-[11px] leading-tight text-muted-foreground">{m.desc}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <Tabs defaultValue="artisans">
        <TabsList className="grid h-auto w-full grid-cols-4">
          <TabsTrigger value="artisans" className="gap-1 py-2 sm:gap-1.5">
            <Briefcase className="h-4 w-4" aria-hidden="true" /> Artisans
            <span className="rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">{artisans.length}</span>
          </TabsTrigger>
          <TabsTrigger value="adresses" className="gap-1 py-2 sm:gap-1.5">
            <MapPin className="h-4 w-4" aria-hidden="true" /> Adresses
            <span className="rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">{addresses.length}</span>
          </TabsTrigger>
          <TabsTrigger value="sante" className="gap-1 py-2 sm:gap-1.5">
            <CalendarClock className="h-4 w-4" aria-hidden="true" /> Santé
            <span className="rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">{doctors.length}</span>
          </TabsTrigger>
          <TabsTrigger value="pharmacies" className="gap-1 py-2 sm:gap-1.5">
            <Pill className="h-4 w-4" aria-hidden="true" /> Pharmacies
            <span className="rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">{pharmacies.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="artisans" className="mt-4">
          <ServiceGrid
            services={artisans}
            emptyText="Aucun artisan vérifié pour le moment."
            renderExtra={(s) => (
              <ArtisanExtra service={s} today={today} />
            )}
          />
        </TabsContent>

        <TabsContent value="adresses" className="mt-4">
          <ServiceGrid
            services={addresses}
            emptyText="Aucune bonne adresse référencée pour le moment."
            renderExtra={(s) =>
              s.address ? (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {s.address}
                </p>
              ) : null
            }
          />
        </TabsContent>

        <TabsContent value="sante" className="mt-4">
          <ServiceGrid
            services={doctors}
            emptyText="Aucun médecin référencé pour le moment."
            renderExtra={(s) => (
              <Badge
                variant="secondary"
                className={s.houseCall ? "border-emerald-200 bg-emerald-100 text-emerald-800" : "border-border bg-stone-100 text-stone-600"}
              >
                <HomeIcon className="mr-1 h-3 w-3" aria-hidden="true" />
                Visite à domicile {s.houseCall ? "oui" : "non"}
              </Badge>
            )}
          />
        </TabsContent>

        <TabsContent value="pharmacies" className="mt-4">
          <DutyPharmacyCard duty={duty} period={period} />
          <div className="mt-3 flex flex-col gap-3">
            {pharmacies.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                <Pill className="mx-auto h-8 w-8 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold">Aucune pharmacie référencée</p>
                <p className="mt-1 text-xs text-muted-foreground">Les pharmacies autour de votre résidence apparaîtront ici.</p>
              </div>
            )}
            {pharmacies.map((p) => (
              <Card key={p.id} className={p.id === dutyPharmacyId ? "border-emerald-300" : undefined}>
                <CardContent className="flex flex-col gap-3 p-4">
                  <ServiceHeader service={p} />
                  <div className="flex flex-wrap gap-1.5">
                    <Badge className="border-border bg-stone-100 text-stone-700">
                      Garde {p.dutyPeriod === "NIGHT" ? "nuit" : "jour"}
                    </Badge>
                    {p.isOnDuty && (
                      <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">De garde maintenant</Badge>
                    )}
                  </div>
                  <ActionButtons service={p} />
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ── Éléments partagés ─────────────────────────────────────── */

function ServiceGrid({
  services,
  emptyText,
  renderExtra,
}: {
  services: ServiceRow[];
  emptyText: string;
  renderExtra: (service: ServiceRow) => React.ReactNode;
}) {
  if (services.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <Briefcase className="mx-auto h-8 w-8 text-stone-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold">{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {services.map((s) => (
        <Card key={s.id}>
          <CardContent className="flex flex-col gap-2.5 p-4">
            <ServiceHeader service={s} />
            {renderExtra(s)}
            {s.priceRange && <p className="text-xs font-medium text-stone-600">Tarifs : {s.priceRange}</p>}
            <ActionButtons service={s} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ServiceHeader({ service }: { service: ServiceRow }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <span className="truncate">{service.name}</span>
          {service.verified && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-emerald-700">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Vérifié
            </span>
          )}
        </p>
        {service.specialty && <p className="mt-0.5 text-xs font-medium text-stone-600">{service.specialty}</p>}
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="h-3 w-3" aria-hidden="true" />
          {service.zone} · {service.distanceKm.toFixed(1)} km
        </p>
      </div>
      {service.rating > 0 && (
        <div className="flex shrink-0 items-center gap-1 rounded-full bg-accent px-2 py-1 text-xs font-bold text-accent-foreground">
          <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
          {service.rating.toFixed(1)}
          {service.ratingCount > 0 && <span className="font-medium opacity-80">({service.ratingCount})</span>}
        </div>
      )}
    </div>
  );
}

function ActionButtons({ service }: { service: ServiceRow }) {
  const mapsQuery = service.address ? `${service.name} ${service.address}` : `${service.name} ${service.zone}`;
  return (
    <div className="mt-0.5 flex gap-2">
      <Button asChild size="sm" className="flex-1 gap-1.5">
        <a href={`tel:${service.phone}`}>
          <Phone className="h-4 w-4" aria-hidden="true" /> Appeler
        </a>
      </Button>
      <Button asChild size="sm" variant="outline" className="flex-1 gap-1.5">
        <a href={googleMapsUrl(mapsQuery)} target="_blank" rel="noopener noreferrer">
          <MapPin className="h-4 w-4" aria-hidden="true" /> Itinéraire
        </a>
      </Button>
    </div>
  );
}

/* ── Artisans : disponibilité + réservation ────────────────── */

function ArtisanExtra({ service, today }: { service: ServiceRow; today: string }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {service.available ? (
          <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">Disponible</Badge>
        ) : (
          <Badge className="border-border bg-stone-200 text-stone-600">Indisponible</Badge>
        )}
      </div>
      <BookingDialog service={service} today={today} />
    </>
  );
}

function BookingDialog({ service, today }: { service: ServiceRow; today: string }) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [timeStart, setTimeStart] = useState("09:00");
  const [timeEnd, setTimeEnd] = useState("12:00");
  const [loading, setLoading] = useState(false);

  async function book() {
    setLoading(true);
    try {
      await callApi(`/api/app/services/${service.id}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, timeStart, timeEnd: timeEnd || undefined }),
      });
      toast.success("QR d'accès généré pour l'artisan : retrouvez-le dans « Mes invitations ».");
      router.refresh();
      // La fermeture est gérée par DialogClose (bouton Annuler / Terminé).
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Réservation impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5" disabled={!service.available}>
          <CalendarClock className="h-4 w-4" aria-hidden="true" /> Réserver
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Réserver {service.name}</DialogTitle>
          <DialogDescription>
            {service.specialty ?? "Artisan"} · {service.zone}. Un QR d&apos;accès sera généré automatiquement pour
            l&apos;artisan.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="booking-date">Date d&apos;intervention</Label>
            <Input id="booking-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="booking-start">Heure d&apos;arrivée</Label>
              <Input id="booking-start" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="booking-end">Heure de fin (optionnel)</Label>
              <Input id="booking-end" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={loading}>
              Annuler
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button onClick={book} disabled={loading} className="gap-1.5">
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Confirmer la réservation
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Pharmacie de garde (carte du haut) ────────────────────── */

function DutyPharmacyCard({ duty, period }: { duty: ServiceRow | null; period: "DAY" | "NIGHT" }) {
  if (!duty) {
    return (
      <div className="rounded-2xl border border-dashed border-amber-300 bg-accent p-6 text-center text-accent-foreground">
        <Pill className="mx-auto h-8 w-8" aria-hidden="true" />
        <p className="mt-2 text-sm font-bold">Aucune pharmacie de garde pour le moment</p>
        <p className="mt-1 text-xs opacity-90">
          Aucune pharmacie de garde dans votre zone pour le moment. Consultez la liste ci-dessous.
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          Pharmacie de garde — {period === "DAY" ? "jour" : "nuit"}
        </p>
        <Badge className="border-emerald-300 bg-emerald-600 text-emerald-50">Ouverte maintenant</Badge>
      </div>
      <p className="mt-2 text-lg font-bold text-emerald-900">{duty.name}</p>
      <p className="mt-0.5 flex items-center gap-1 text-sm text-emerald-800">
        <MapPin className="h-4 w-4" aria-hidden="true" />
        {duty.zone} · {duty.distanceKm.toFixed(1)} km
        {duty.address ? ` · ${duty.address}` : ""}
      </p>
      <div className="mt-3 flex gap-2">
        <Button asChild size="sm" className="flex-1 gap-1.5">
          <a href={`tel:${duty.phone}`}>
            <Phone className="h-4 w-4" aria-hidden="true" /> Appeler
          </a>
        </Button>
        <Button asChild size="sm" variant="outline" className="flex-1 gap-1.5 border-emerald-300 hover:bg-emerald-100">
          <a href={googleMapsUrl(`${duty.name} ${duty.zone}`)} target="_blank" rel="noopener noreferrer">
            <MapPin className="h-4 w-4" aria-hidden="true" /> Itinéraire
          </a>
        </Button>
      </div>
    </div>
  );
}
