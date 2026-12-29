// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte caméléon élève /e/<carteCode> (SANS authentification).
// Pendant les heures de classe : fiche école (prénom, classe, état du jour).
// Hors horaires : fiche de secours (tuteurs avec WhatsApp/Appel, zone,
// dernier état connu). Aucune donnée sensible : jamais le nom complet ni
// l'adresse du domicile.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock, MapPin, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { getPublicEleveData } from "@/core/school";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return { title: `Carte élève ${code} — Smart School` };
}

export default async function CartePubliquePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await getPublicEleveData(code);
  if (!data) notFound();

  const primary = data.org.themePrimary || "#065f46";

  return (
    <div className="flex min-h-screen flex-col bg-stone-100" style={{ backgroundColor: "#f5f5f4" }}>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        {/* Bandeau */}
        <div
          className="rounded-2xl p-4 text-white shadow-md"
          style={{ backgroundColor: primary }}
          role="banner"
        >
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-white/85">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Carte élève — scannez en cas de besoin
          </p>
          <div className="mt-3 flex items-center gap-3">
            {data.org.logo ? (
              <img src={data.org.logo} alt={`Logo ${data.org.name}`} className="size-14 rounded-xl object-cover ring-2 ring-white/40" />
            ) : (
              <span
                className="flex size-14 items-center justify-center rounded-xl bg-white/15 text-lg font-bold"
                aria-hidden="true"
              >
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

        {data.mode === "ECOLE" ? (
          /* ── PENDANT LES COURS : fiche école ── */
          <section className="mt-4 space-y-4" aria-label="Fiche école">
            <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-widest text-stone-400">Élève</p>
              <p className="mt-1 text-3xl font-bold text-stone-900">{data.eleve.firstName}</p>
              <p className="mt-1 text-sm text-stone-600">
                {data.eleve.classeName}
                {data.eleve.anneeLabel ? ` · Année ${data.eleve.anneeLabel}` : ""}
              </p>
            </div>

            <div className="rounded-2xl border bg-white p-5 shadow-sm">
              <p className="flex items-center gap-2 text-sm font-bold text-stone-800">
                <Clock className="size-4 text-emerald-700" aria-hidden="true" />
                État du jour
              </p>
              <p className="mt-2 text-xl font-semibold text-emerald-800">{data.jourLabel}</p>
              <p className="mt-1 text-xs text-stone-500">
                Informations en temps réel fournies par l&apos;école (horodatage serveur).
              </p>
            </div>
          </section>
        ) : (
          /* ── HORS HORAIRES : fiche de secours ── */
          <section className="mt-4 space-y-4" aria-label="Fiche de secours">
            <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-widest text-stone-400">Élève de cette école</p>
              <p className="mt-1 text-3xl font-bold text-stone-900">{data.eleve.firstName}</p>
              <p className="mt-1 text-sm text-stone-600">{data.eleve.classeName}</p>
              <p className="mt-2 rounded-lg bg-stone-50 py-2 text-sm font-semibold text-stone-700">
                Dernier état connu : {data.jourLabel}
              </p>
            </div>

            {data.org.neighborhood ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center text-sm text-amber-900">
                Zone de l&apos;école : <span className="font-bold">{data.org.neighborhood}</span>. Si vous avez trouvé cet
                enfant, contactez immédiatement une personne autorisée ci-dessous.
              </p>
            ) : null}

            <div className="space-y-3">
              <p className="text-center text-sm font-bold text-stone-700">Personnes autorisées à récupérer l&apos;enfant</p>
              {data.tuteurs.length === 0 ? (
                <p className="rounded-xl border bg-white p-4 text-center text-sm text-stone-600">
                  Aucun contact de secours enregistré. Veuillez remettre l&apos;enfant à l&apos;école {data.org.name}
                  {data.org.neighborhood ? ` (${data.org.neighborhood})` : ""}.
                </p>
              ) : (
                data.tuteurs.map((t) => (
                  <div key={t.phone} className="rounded-2xl border bg-white p-4 shadow-sm">
                    <p className="text-base font-bold text-stone-900">{t.name}</p>
                    <p className="text-sm text-stone-500">{t.relation} de l&apos;élève</p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <a
                        href={`https://wa.me/${t.phone.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
                      >
                        <MessageCircle className="size-4" aria-hidden="true" />
                        WhatsApp
                      </a>
                      <a
                        href={`tel:${t.phone}`}
                        className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition-colors hover:bg-stone-50"
                        style={{ borderColor: primary, color: primary }}
                      >
                        <Phone className="size-4" aria-hidden="true" />
                        Appeler
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        <p className="mt-6 text-center text-xs text-stone-400">
          Carte officielle {data.org.name} — service SmartOne Smart School
        </p>
      </main>
    </div>
  );
}
