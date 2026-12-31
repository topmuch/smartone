// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte d'invitation du visiteur /i/<qrCode> (SANS authentification).
// C'est le [lien QR] envoyé par WhatsApp : le visiteur ouvre la page, voit son
// QR à présenter au vigile et son code de secours à 6 chiffres. Aucune donnée
// sensible : nom du visiteur, nom du résident, villa/résidence, fenêtre horaire.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarDays, Clock, Home, KeyRound, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { invitationQrPayload } from "@/lib/qr";
import { INVITATION_TYPE_LABELS } from "@/lib/constants";
import { QrImage } from "@/components/smartone/QrImage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return { title: `Invitation ${code} — SmartOne` };
}

export default async function InvitationPubliquePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const invitation = await db.invitation.findUnique({
    where: { qrCode: decodeURIComponent(code).trim().toUpperCase().startsWith("INV-") ? decodeURIComponent(code).trim().toUpperCase() : decodeURIComponent(code).trim() },
    include: { logement: { include: { residence: true } } },
  });
  if (!invitation) notFound();

  const now = new Date();
  const revoked = invitation.status === "REVOKED";
  const expired = revoked ? false : invitation.endAt < now;
  const notYet = expired ? false : invitation.startAt > now;
  const usedEntry = Boolean(invitation.entryAt);
  const usedExit = Boolean(invitation.exitAt);
  const primaire = await db.logementMember.findFirst({
    where: { logementId: invitation.logementId, isPrimary: true },
    include: { user: { select: { name: true } } },
  });

  return (
    <div className="flex min-h-screen flex-col bg-stone-100">
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        <div className="rounded-2xl bg-[#052a1f] p-4 text-white shadow-md" role="banner">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-white/85">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Invitation SmartOne — présentez ce QR à la guérite
          </p>
          <div className="mt-3">
            <p className="text-lg font-bold">{invitation.guestName}</p>
            <p className="text-sm text-white/85">
              {INVITATION_TYPE_LABELS[invitation.type] ?? "Invité"} chez {primaire?.user.name ?? "votre hôte"}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-white/80">
              <Home className="size-3.5" aria-hidden="true" />
              {invitation.logement.name} · {invitation.logement.residence.name}
            </p>
          </div>
        </div>

        {revoked ? (
          <section className="mt-4 rounded-2xl border border-red-300 bg-red-50 p-5 text-center shadow-sm">
            <p className="text-lg font-bold text-red-800">❌ Invitation révoquée</p>
            <p className="mt-2 text-sm text-red-700">
              Le résident a révoqué ce QR — l&apos;accès est refusé à la guérite.
            </p>
          </section>
        ) : (
          <section className="mt-4 space-y-4" aria-label="QR d'invitation">
            <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
              {expired ? (
                <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-800">
                  ⏰ Fenêtre horaire terminée — ce QR n&apos;est plus accepté.
                </p>
              ) : notYet ? (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                  Valide à partir du{" "}
                  {invitation.startAt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}{" "}
                  à {invitation.startAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.
                </p>
              ) : usedExit ? (
                <p className="rounded-xl bg-stone-100 px-3 py-2 text-sm font-semibold text-stone-700">
                  Entrée et sortie enregistrées — usage unique terminé.
                </p>
              ) : null}
              <div className="mt-3 flex justify-center rounded-2xl border border-border bg-white p-3">
                <QrImage value={invitationQrPayload(invitation.qrCode)} size={200} />
              </div>
              <p className="mt-3 font-mono text-lg font-bold tracking-wider text-emerald-800">{invitation.qrCode}</p>
            </div>

            <div className="rounded-2xl border bg-white p-5 shadow-sm">
              <p className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <KeyRound className="size-4 text-emerald-700" aria-hidden="true" />
                Code de secours (sans smartphone)
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Sans smartphone ou sans batterie, donnez simplement ce code à 6 chiffres au vigile —
                mêmes règles que le QR (usage unique, même fenêtre).
              </p>
              <p className="mt-3 text-center font-mono text-3xl font-extrabold tracking-[0.35em] text-emerald-900">
                {invitation.codeSecours ?? "—"}
              </p>
            </div>

            <div className="rounded-2xl border bg-white p-5 shadow-sm">
              <p className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <CalendarDays className="size-4 text-emerald-700" aria-hidden="true" />
                Votre fenêtre de visite
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-stone-700">
                <Clock className="size-3.5 text-stone-400" aria-hidden="true" />
                {invitation.startAt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} ·{" "}
                {invitation.startAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} →{" "}
                {invitation.endAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Usage unique : 1 entrée + 1 sortie maximum, uniquement dans cette fenêtre horaire.
              </p>
            </div>
          </section>
        )}

        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          SmartOne — accès sécurisé de {invitation.logement.residence.name}
        </p>
      </main>
    </div>
  );
}
