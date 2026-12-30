// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte caméléon élève /e/<carteCode> (SANS authentification).
// Pendant les heures de classe : fiche école (prénom, classe, état du jour).
// Hors horaires (+ délai configuré) : fiche de secours (tuteurs, WhatsApp
// prérempli, position volontaire). Carte désactivée : fiche neutre.
// Aucune donnée sensible : jamais le nom complet ni l'adresse du domicile.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock, MapPin, Phone, ShieldAlert, ShieldCheck } from "lucide-react";
import { getPublicEleveData } from "@/core/school";
import SecoursActions from "./secours-actions";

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
          {data.org.phone ? (
            <a
              href={`tel:${data.org.phone}`}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/15 text-sm font-bold text-white transition-colors hover:bg-white/25"
            >
              <Phone className="size-4" aria-hidden="true" />
              Appeler l&apos;école — {data.org.phone}
            </a>
          ) : null}
        </div>

        {data.mode === "DESACTIVE" ? (
          /* ── CARTE DÉSACTIVÉE PAR LA DIRECTION ── */
          <section className="mt-4 space-y-4" aria-label="Carte désactivée">
            <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
              <p className="flex items-center justify-center gap-2 text-lg font-bold text-stone-800">
                <ShieldAlert className="size-5 text-amber-600" aria-hidden="true" />
                Carte désactivée
              </p>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">
                Cette carte QR a été désactivée par la direction de {data.org.name}. Aucune information
                n&apos;est affichée. Si vous avez trouvé cette carte, contactez directement l&apos;école
                {data.org.phone ? ` au ${data.org.phone}` : ""}.
              </p>
            </div>
          </section>
        ) : data.mode === "ECOLE" && data.eleve ? (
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
              {data.horaires ? (
                <p className="mt-2 text-xs text-stone-500">
                  Horaires du jour : {data.horaires.ouverture} – {data.horaires.fermeture}
                  {data.horaires.source === "CLASSE" ? " (horaires de la classe)" : ""} · fiche de secours
                  activée après {data.horaires.bascule}.
                </p>
              ) : (
                <p className="mt-1 text-xs text-stone-500">
                  Informations en temps réel fournies par l&apos;école (horodatage serveur).
                </p>
              )}
            </div>
          </section>
        ) : (
          /* ── HORS HORAIRES : fiche de secours ── */
          <section className="mt-4 space-y-4" aria-label="Fiche de secours">
            <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-widest text-stone-400">Élève de cette école</p>
              <p className="mt-1 text-3xl font-bold text-stone-900">{data.eleve?.firstName}</p>
              <p className="mt-1 text-sm text-stone-600">{data.eleve?.classeName}</p>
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

            <SecoursActions tuteurs={data.tuteurs} primary={primary} />
          </section>
        )}

        <p className="mt-6 text-center text-xs text-stone-400">
          Carte officielle {data.org.name} — service SmartOne Smart School
        </p>
      </main>
    </div>
  );
}
