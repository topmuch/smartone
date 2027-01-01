// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte caméléon élève /e/<carteCode> (SANS authentification).
// MODE NORMAL (cours) : prénom, photo, école, classe réelle (CP A…),
//   horaires, état du jour, allergies graves VISIBLES, Appeler l'école,
//   « Signaler un problème » (texte/vocal + position volontaire).
// MODE CAMÉLÉON (urgence : pas de sortie scannée après l'heure limite, ou
//   parent) : « Aidez-nous à contacter les parents », WhatsApp + téléphone
//   DIRECTS vers le parent désigné s'il a autorisé l'affichage, sinon vers
//   l'école/astreinte — contact immédiat, aucun compte à créer, aucun relais.
//   Chaque scan notifie parents + école AVANT même un clic ; anti-abus :
//   les scans en rafale sont regroupés (le premier alerte toujours).
// MODE SECOURS (hors horaires, sortie connue) : contacts de récupération.
// MODE DÉMO : ?heure=17:35 simule l'heure pour la présentation.
// Palette : thème école premium (vert bouteille + crème), identique à
//   l'application — le rouge n'apparaît que sur la bande d'alerte urgence.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock, MapPin, Phone, ShieldAlert, ShieldCheck, Siren } from "lucide-react";
import { db } from "@/lib/db";
import { alerteScanUrgence } from "@/core/cameleon";
import { getPublicEleveData, libelleClasse } from "@/core/school";
import { formatPhone } from "@/lib/utils";
import CarteActions from "./carte-actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return { title: `Carte élève ${code} — Smart School` };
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

  // Mode démo : simule l'heure (heure de Dakar du JOUR même) pour montrer la
  // bascule caméléon en présentation, sans attendre 17h30.
  let demoNow: Date | undefined;
  const heureDemo = typeof sp.heure === "string" ? sp.heure : Array.isArray(sp.heure) ? sp.heure[0] : undefined;
  const dateDemo = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const todayIso = dateDemo
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const hDemo = heureDemo && /^\d{1,2}:\d{2}$/.test(heureDemo) ? heureDemo.split(":") : null;
  const h = hDemo ? Number(hDemo[0]) : Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dakar", hour: "2-digit", hour12: false }).format(new Date()));
  const m = hDemo ? Number(hDemo[1] ?? "0") : Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dakar", minute: "2-digit" }).format(new Date()));
  if (Number.isFinite(h) && Number.isFinite(m)) {
    // Date du jour (Dakar = UTC) à l'heure demandée — mode démo présentation.
    demoNow = new Date(`${todayIso}T00:00:00.000Z`);
    demoNow = new Date(demoNow.getTime() + (h * 60 + m) * 60000);
  }

  const data = await getPublicEleveData(code, demoNow);
  if (!data) notFound();

  // SCAN = ALERTE IMMÉDIATE en mode caméléon : parents + école reçoivent
  // « Carte de [prénom] scannée à [heure] » avant même un clic. Anti-abus :
  // scans répétés regroupés (le premier alerte toujours). Position si partagée
  // ensuite via le bouton dédié.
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

  return (
    <div className="theme-ecole flex min-h-screen flex-col" style={{ backgroundColor: "#FAF6EF" }}>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        {/* Bandeau école — initiales correctes (ex : EM pour École Mermoz) */}
        <div className="rounded-2xl p-4 text-white shadow-[0_1px_3px_rgba(0,0,0,0.06)]" style={{ backgroundColor: primary }} role="banner">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-white/85">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Carte élève — scannez en cas de besoin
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
          {data.org.phone ? (
            <a
              href={`tel:${data.org.phone}`}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white/15 text-base font-semibold text-white transition-colors hover:bg-white/25"
            >
              <Phone className="size-4" aria-hidden="true" />
              Appeler l&apos;école — {formatPhone(data.org.phone)}
            </a>
          ) : null}
        </div>

        {data.mode === "DESACTIVE" ? (
          /* ── CARTE DÉSACTIVÉE PAR LA DIRECTION ── */
          <section className="mt-4 space-y-4" aria-label="Carte désactivée">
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
        ) : data.mode === "CAMELEON" && data.eleve ? (
          /* ── MODE CAMÉLÉON : AIDEZ-NOUS À CONTACTER LES PARENTS ──
              Rouge UNIQUEMENT sur la bande d'alerte — le reste garde la
              palette normale. */
          <section className="mt-4 space-y-4" aria-label="Mode urgence caméléon">
            <div className="rounded-2xl bg-[#FEE2E2] p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.06)]" style={{ border: "2px solid #DC2626" }}>
              <p className="flex items-center justify-center gap-2 text-base font-bold uppercase tracking-wide text-[#DC2626]">
                <Siren className="size-5" aria-hidden="true" />
                Aidez-nous à contacter les parents de cet enfant
              </p>
              {data.eleve.photoUrl ? (
                <div className="relative mx-auto mt-4 w-fit">
                  <img src={data.eleve.photoUrl} alt={`Photo de ${data.eleve.firstName}`} className="size-28 rounded-2xl object-cover ring-2 ring-[#E7DFD3]" />
                  {/* Filigrane école : la photo ne peut pas être réutilisée ailleurs */}
                  <span className="absolute inset-x-0 bottom-0 rounded-b-2xl bg-black/50 px-2 py-0.5 text-center text-[11px] font-bold uppercase tracking-wide text-white">
                    {data.org.name}
                  </span>
                </div>
              ) : null}
              <p className="mt-3 text-3xl font-extrabold text-[#1C1917]">{data.eleve.firstName}</p>
              <p className="mt-1 text-sm text-[#78716C]">
                {data.eleve.classeName} · {data.org.name}
              </p>
              {data.eleve.allergies ? (
                <p className="mt-3 rounded-xl border-2 border-[#D97706] bg-[#FEF3C7] p-2 text-sm font-bold text-[#D97706]">
                  ⚠️ Allergies graves : {data.eleve.allergies}
                </p>
              ) : null}
              <p className="mt-3 text-xs text-[#78716C]">
                Contactez les parents ci-dessous ou remettez l&apos;enfant à l&apos;école. Le scan de cette carte a déjà
                alerté la famille et l&apos;école (heure serveur). Votre position est partagée uniquement si vous appuyez
                sur le bouton dédié.
              </p>
            </div>

            <CarteActions
              primary="#DC2626"
              urgenceContact={data.urgenceContact}
              schoolPhone={data.urgenceContact ? null : (data.org.astreintePhone ?? data.org.phone)}
              schoolName={data.org.name}
              code={code}
            />
          </section>
        ) : data.mode === "ECOLE" && data.eleve ? (
          /* ── MODE NORMAL (cours) : fiche école ── */
          <section className="mt-4 space-y-4" aria-label="Fiche école">
            <div className="rounded-2xl border border-[#E7DFD3] bg-white p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              {data.eleve.photoUrl ? (
                <div className="relative mx-auto w-fit">
                  <img src={data.eleve.photoUrl} alt={`Photo de ${data.eleve.firstName}`} className="size-24 rounded-2xl object-cover ring-2 ring-[#E7DFD3]" />
                  {/* Filigrane école : empêche la réutilisation de la photo */}
                  <span className="absolute inset-x-0 bottom-0 rounded-b-2xl bg-black/50 px-2 py-0.5 text-center text-[11px] font-bold uppercase tracking-wide text-white">
                    {data.org.name}
                  </span>
                </div>
              ) : null}
              <p className="text-xs font-semibold uppercase tracking-widest text-[#78716C]">Élève</p>
              <p className="mt-1 text-3xl font-extrabold text-[#1C1917]">{data.eleve.firstName}</p>
              <p className="mt-1.5 inline-flex rounded-full bg-[#DCFCE7] px-3 py-1 text-sm font-semibold text-[#14532D]">
                {libelleClasse(data.eleve.classeName)}
                {data.eleve.anneeLabel ? ` · Année ${data.eleve.anneeLabel}` : ""}
              </p>
            </div>

            {/* Allergies graves : toujours visibles */}
            {data.eleve.allergies ? (
              <p className="rounded-2xl border-2 border-[#D97706] bg-[#FEF3C7] p-3 text-center text-sm font-bold text-[#D97706]">
                ⚠️ Allergies graves : {data.eleve.allergies} — en cas de malaise, appelez immédiatement l&apos;école et le 15 (SAMU).
              </p>
            ) : null}

            <div className="rounded-2xl border border-[#E7DFD3] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              <p className="flex items-center gap-2 text-sm font-bold text-[#1C1917]">
                <Clock className="size-4 text-[#14532D]" aria-hidden="true" />
                État du jour
              </p>
              <p className="mt-2 text-xl font-semibold text-[#14532D]">{data.jourLabel}</p>
              {data.horaires ? (
                <p className="mt-2 text-xs text-[#78716C]">
                  Horaires de l&apos;école : {data.horaires.ouverture} – {data.horaires.fermeture}
                  {data.horaires.source === "CLASSE" ? " (horaires de la classe)" : ""}.
                </p>
              ) : null}
            </div>

            {/* Bouton « Signaler un problème » : 1 clic, sans appeler */}
            <CarteActions
              primary={primary}
              urgenceContact={null}
              schoolPhone={data.org.phone}
              schoolName={data.org.name}
              code={code}
              signaler
            />
          </section>
        ) : data.eleve ? (
          /* ── MODE SECOURS (hors horaires, sortie connue) ── */
          <section className="mt-4 space-y-4" aria-label="Fiche de secours">
            <div className="rounded-2xl border border-[#E7DFD3] bg-white p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#78716C]">Élève de cette école</p>
              <p className="mt-1 text-3xl font-extrabold text-[#1C1917]">{data.eleve.firstName}</p>
              <p className="mt-1.5 inline-flex rounded-full bg-[#DCFCE7] px-3 py-1 text-sm font-semibold text-[#14532D]">
                {libelleClasse(data.eleve.classeName)}
              </p>
              <p className="mt-2 rounded-xl bg-[#F5F0E8] py-2 text-sm font-semibold text-[#78716C]">
                Dernier état connu : {data.jourLabel}
              </p>
            </div>

            {data.org.neighborhood ? (
              <p className="rounded-xl border border-[#D97706] bg-[#FEF3C7] p-3 text-center text-sm font-semibold text-[#D97706]">
                Zone de l&apos;école : <span className="font-bold">{data.org.neighborhood}</span>. Si vous avez trouvé cet
                enfant, contactez immédiatement une personne autorisée ci-dessous.
              </p>
            ) : null}

            <CarteActions
              primary={primary}
              urgenceContact={null}
              schoolPhone={data.org.phone}
              schoolName={data.org.name}
              code={code}
              secours={data.tuteurs}
            />
          </section>
        ) : null}

        {data.ferme ? (
          <p className="mt-4 rounded-xl border border-[#E7DFD3] bg-[#F5F0E8] p-3 text-center text-sm font-semibold text-[#78716C]">
            École fermée aujourd&apos;hui — {data.ferme.label}.
          </p>
        ) : null}

        <p className="mt-6 text-center text-xs text-[#78716C]">
          Carte officielle {data.org.name} — service SmartOne Smart School
        </p>
      </main>
    </div>
  );
}
