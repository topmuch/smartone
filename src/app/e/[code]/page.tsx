// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte scolaire /e/<carteCode> (SANS authentification).
// Identité de l'élève, bandeau d'urgence PERMANENT et appel de l'école :
// seul le numéro de l'école est public — l'école joint la famille,
// jamais l'inverse (aucun numéro personnel de parent sur la fiche).
// Chaque scan en mode caméléon alerte parents + école (heure serveur),
// anti-abus : scans en rafale regroupés (le premier alerte toujours).
// État du jour : textes neutres, sans accord de genre — la carte est
// aussi utilisée hors de l'école (week-end, famille, amis).
// MODE DÉMO : ?heure=17:35&date=2027-01-04 simule un jour et une heure.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MapPin, Phone, ShieldAlert, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { alerteScanUrgence } from "@/core/cameleon";
import { getPublicEleveData, libelleClasse } from "@/core/school";
import { formatPhone } from "@/lib/utils";
import CarteActions from "./carte-actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return { title: `Carte scolaire ${code} — Smart School` };
}

export default async function CartePubliquePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await params;
  const sp = await searchParams;

  // Mode démo : simule le jour et l'heure (heure de Dakar du JOUR demandé)
  // pour présenter la carte, sans attendre 17h30.
  let demoNow: Date | undefined;
  const heureDemo = typeof sp.heure === "string" ? sp.heure : Array.isArray(sp.heure) ? sp.heure[0] : undefined;
  const dateDemo = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const todayIso = dateDemo
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const hDemo = heureDemo && /^\d{1,2}:\d{2}$/.test(heureDemo) ? heureDemo.split(":") : null;
  const h = hDemo ? Number(hDemo[0]) : Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dakar", hour: "2-digit", hour12: false }).format(new Date()));
  const m = hDemo ? Number(hDemo[1] ?? "0") : Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dakar", minute: "2-digit" }).format(new Date()));
  if (Number.isFinite(h) && Number.isFinite(m)) {
    demoNow = new Date(`${todayIso}T00:00:00.000Z`);
    demoNow = new Date(demoNow.getTime() + (h * 60 + m) * 60000);
  }

  const data = await getPublicEleveData(code, demoNow);
  if (!data) notFound();

  // SCAN = ALERTE IMMÉDIATE en mode caméléon : parents + école reçoivent
  // « Carte de [prénom] scannée à [heure] » avant même un clic.
  if (data.mode === "CAMELEON" && data.eleve) {
    const eleveRow = await db.eleve.findUnique({
      where: { carteCode: code.trim().toUpperCase() },
      select: { id: true, organisationId: true },
    });
    if (eleveRow) {
      await alerteScanUrgence(eleveRow.organisationId, eleveRow.id, null).catch(() => undefined);
    }
  }

  // Palette école : le vert bouteille par défaut ; la couleur de l'école
  // (config) reste prioritaire si elle a été personnalisée.
  const primary = data.org.themePrimary || "#14532D";

  // État du jour : couleur du bandeau selon la situation.
  const ETAT_CLASSES: Record<string, string> = {
    AUCUN_POINTAGE: "bg-[#FEF3C7] text-[#D97706]",
    A_LECOLE: "bg-[#DCFCE7] text-[#14532D]",
    SORTIE: "bg-[#F5F0E8] text-[#78716C]",
    ABSENCE_DECLAREE: "bg-[#FEF3C7] text-[#D97706]",
    WEEKEND: "bg-[#F5F0E8] text-[#78716C]",
    FERMETURE: "bg-[#F5F0E8] text-[#78716C]",
  };
  const etat = data.etatJour;

  return (
    <div className="theme-ecole flex min-h-screen flex-col">
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        {/* Bandeau école — « Carte scolaire » */}
        <div className="rounded-2xl p-4 text-white shadow-[0_1px_3px_rgba(0,0,0,0.06)]" style={{ backgroundColor: primary }} role="banner">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-white/85">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Carte scolaire
          </p>
          <div className="mt-3 flex items-center gap-3">
            {data.org.logo ? (
              <img src={data.org.logo} alt={`Logo ${data.org.name}`} className="size-14 rounded-xl object-cover ring-2 ring-white/40" />
            ) : (
              <span className="flex size-14 items-center justify-center rounded-xl bg-white/15 text-lg font-bold" aria-hidden="true">
                {data.org.name.slice(0, 2).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-lg font-bold">{data.org.name}</p>
              {data.org.neighborhood ? (
                <p className="flex items-center gap-1 text-sm text-white/80">
                  <MapPin className="size-3.5" aria-hidden="true" />
                  {data.org.neighborhood}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {data.mode === "DESACTIVE" || !data.eleve ? (
          /* ── CARTE DÉSACTIVÉE PAR LA DIRECTION : aucune information ── */
          <section className="mt-4" aria-label="Carte désactivée">
            <div className="rounded-2xl border border-[#E7DFD3] bg-white p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              <p className="flex items-center justify-center gap-2 text-lg font-bold text-[#1C1917]">
                <ShieldAlert className="size-5 text-[#D97706]" aria-hidden="true" />
                Carte désactivée
              </p>
              <p className="mt-2 text-sm leading-relaxed text-[#78716C]">
                Cette carte QR a été désactivée par la direction de {data.org.name}. Aucune information
                n&apos;est affichée. Si vous avez trouvé cette carte, contactez directement l&apos;école
                {data.org.phone ? ` au ${formatPhone(data.org.phone)}` : ""}.
              </p>
            </div>
          </section>
        ) : (
          /* ── FICHE ÉLÈVE : identité, urgence permanent, appel école,
              état du jour neutre, signalement secondaire, WhatsApp. ── */
          <section className="mt-4 space-y-3" aria-label="Fiche élève">
            {/* Identité : photo entièrement dégagée (le nom de l'école est
                sous la photo, jamais incrusté dessus), prénom en 800,
                classe en badge vert clair. */}
            <div className="rounded-2xl border border-[#E7DFD3] bg-white p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              {data.eleve.photoUrl ? (
                <img
                  src={data.eleve.photoUrl}
                  alt={`Photo de ${data.eleve.firstName}`}
                  className="mx-auto size-28 rounded-2xl object-cover ring-2 ring-[#E7DFD3]"
                />
              ) : null}
              <p className="mt-2 text-xs font-semibold uppercase tracking-widest text-[#78716C]">
                {data.org.name}
              </p>
              <p className="mt-1 text-3xl font-extrabold text-[#1C1917]">{data.eleve.firstName}</p>
              <p className="mt-1.5 inline-flex rounded-full bg-[#DCFCE7] px-3 py-1 text-sm font-semibold text-[#14532D]">
                {libelleClasse(data.eleve.classeName)}
                {data.eleve.anneeLabel ? ` · Année ${data.eleve.anneeLabel}` : ""}
              </p>
              {data.eleve.allergies ? (
                <p className="mt-3 rounded-xl border-2 border-[#D97706] bg-[#FEF3C7] p-2 text-sm font-bold text-[#D97706]">
                  ⚠️ Allergies graves : {data.eleve.allergies} — en cas de malaise, appelez immédiatement l&apos;école et le 15 (SAMU).
                </p>
              ) : null}
            </div>

            {/* Bandeau d'urgence PERMANENT — tous les jours, week-end et
                vacances compris. */}
            <p
              className="rounded-xl bg-[#FEE2E2] p-3 text-center text-sm font-extrabold uppercase tracking-wide text-[#DC2626]"
              role="alert"
            >
              Si cet enfant est perdu, contactez l&apos;école en urgence
            </p>

            {/* Action principale : Appeler l'école — vert plein, 52px. */}
            {data.org.phone ? (
              <a
                href={`tel:${data.org.phone}`}
                className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] text-base font-semibold text-white transition-colors hover:bg-[#0F3D22]"
              >
                <Phone className="size-5" aria-hidden="true" />
                Appeler l&apos;école — {formatPhone(data.org.phone)}
              </a>
            ) : null}

            {/* État du jour : textes neutres, sous les boutons d'action. */}
            {etat ? (
              <p className={`rounded-xl p-3 text-center text-sm font-semibold ${ETAT_CLASSES[etat.type] ?? ETAT_CLASSES.WEEKEND}`}>
                {etat.texte}
              </p>
            ) : null}
            {data.horaires && (etat?.type === "AUCUN_POINTAGE" || etat?.type === "A_LECOLE" || etat?.type === "SORTIE" || etat?.type === "ABSENCE_DECLAREE") ? (
              <p className="text-center text-xs text-[#78716C]">
                Horaires de l&apos;école : {data.horaires.ouverture} – {data.horaires.fermeture}
                {data.horaires.source === "CLASSE" ? " (horaires de la classe)" : ""}.
              </p>
            ) : null}

            {/* Signaler un problème — bouton SECONDAIRE (blanc, bordure et
                texte orange) : jamais plus visible que l'appel. */}
            <CarteActions schoolName={data.org.name} schoolPhone={data.org.phone} code={code} />
          </section>
        )}

        <p className="mt-6 text-center text-xs text-[#78716C]">
          Carte officielle {data.org.name} — service SmartOne Smart School
        </p>
      </main>
    </div>
  );
}
