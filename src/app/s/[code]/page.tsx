// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte QR du personnel /s/<qrCode> (SANS authentification).
// C'est le [lien carte] envoyé automatiquement par WhatsApp à la déclaration
// (point 19) : l'employé ouvre la page et présente son QR à la guérite.
// Aucune donnée sensible : nom, rôle, jours et horaires autorisés — jamais le
// téléphone complet ni la pièce d'identité.
// ─────────────────────────────────────────────────────────────
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarDays, Clock, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { staffQrPayload } from "@/lib/qr";
import { STAFF_TYPE_LABELS } from "@/lib/constants";
import { QrImage } from "@/components/smartone/QrImage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return { title: `Carte personnel ${code} — SmartOne` };
}

const DAY_LABELS = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

function joursLabel(days: number[]): string {
  if (days.length === 0) return "aucun jour";
  const tri = [...days].sort((a, b) => a - b);
  const groupes: string[] = [];
  let debut = tri[0]!;
  let prec = debut;
  for (const d of tri.slice(1)) {
    if (d === prec + 1) {
      prec = d;
      continue;
    }
    groupes.push(debut === prec ? DAY_LABELS[debut]! : `${DAY_LABELS[debut]}-${DAY_LABELS[prec]}`);
    debut = d;
    prec = d;
  }
  groupes.push(debut === prec ? DAY_LABELS[debut]! : `${DAY_LABELS[debut]}-${DAY_LABELS[prec]}`);
  return groupes.join(", ");
}

export default async function CartePersonnelPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const staff = await db.staffMember.findUnique({
    where: { qrCode: decodeURIComponent(code).trim() },
    include: { assignments: true, owner: { include: { residence: true } } },
  });
  if (!staff) notFound();

  const actif = staff.active && !staff.retiredAt;
  const assignment = staff.assignments[0] ?? null;
  const fenetre = assignment
    ? `${assignment.startHour}h${String(assignment.startMinute).padStart(2, "0")} - ${assignment.endHour}h${String(assignment.endMinute).padStart(2, "0")}`
    : null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#f6f7f4] p-5">
      <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-lg">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">Carte SmartOne</p>
          <h1 className="text-xl font-extrabold text-stone-900">{staff.name}</h1>
          <p className="text-sm text-stone-500">
            {STAFF_TYPE_LABELS[staff.type] ?? staff.type} · {staff.owner.name} · {staff.owner.residence.name}
          </p>
          {!actif ? (
            <p className="mt-2 w-full rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700 ring-1 ring-red-200">
              Carte inactive — présentez-vous au syndic.
            </p>
          ) : null}
        </div>

        {actif ? (
          <>
            <div className="mt-5 flex justify-center rounded-2xl border border-stone-200 bg-white p-4">
              <QrImage value={staffQrPayload(staff.qrCode)} size={210} />
            </div>
            <p className="mt-3 text-center font-mono text-xs tracking-wider text-stone-500">{staff.qrCode}</p>
            {assignment ? (
              <div className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-4 text-sm text-stone-700">
                <p className="flex items-start gap-2">
                  <CalendarDays className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>
                    <b>Jours autorisés :</b> {joursLabel(assignment.days.split(",").map(Number))}
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <Clock className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>
                    <b>Horaires :</b> {fenetre} (± {assignment.toleranceBefore} min)
                  </span>
                </p>
              </div>
            ) : null}
            <p className="mt-4 flex items-start gap-2 text-xs text-stone-500">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
              Présentez ce QR à la guérite à CHAQUE entrée et sortie : c'est ce qui enregistre votre service et vos heures.
            </p>
          </>
        ) : null}
      </div>
      <p className="mt-4 text-center text-[11px] text-stone-400">SmartOne — Smart Cité · carte permanente du personnel de maison</p>
    </main>
  );
}
