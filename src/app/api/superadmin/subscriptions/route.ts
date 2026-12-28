import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";

const VALID_PLANS = ["TRIAL", "STANDARD", "PREMIUM"];

function addMonths(base: Date, months: number) {
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d;
}

function subscriptionPayload(s: {
  id: string;
  plan: string;
  status: string;
  startsAt: Date;
  endsAt: Date | null;
  residenceId: string;
}) {
  return {
    id: s.id,
    residenceId: s.residenceId,
    plan: s.plan,
    status: s.status,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt ? s.endsAt.toISOString() : null,
  };
}

/** Liste de toutes les résidences avec leur abonnement. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const residences = await db.residence.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      neighborhood: true,
      status: true,
      subscription: {
        select: { id: true, plan: true, status: true, startsAt: true, endsAt: true, residenceId: true },
      },
    },
  });

  return jsonOk({
    residences: residences.map((r) => ({
      id: r.id,
      name: r.name,
      neighborhood: r.neighborhood,
      residenceStatus: r.status,
      subscription: r.subscription ? subscriptionPayload(r.subscription) : null,
    })),
  });
}

/** Créer / activer un abonnement pour une résidence (plan + durée en mois). */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { residenceId?: string; plan?: string; months?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const residenceId = body.residenceId;
  const plan = body.plan?.trim() ?? "STANDARD";
  const months = Math.max(1, Math.min(36, Number(body.months) || 1));
  if (!residenceId) return jsonError("Résidence manquante.");
  if (!VALID_PLANS.includes(plan)) return jsonError("Plan invalide (TRIAL, STANDARD ou PREMIUM).");

  const residence = await db.residence.findUnique({ where: { id: residenceId } });
  if (!residence) return jsonError("Résidence introuvable.", 404);

  const existing = await db.subscription.findUnique({ where: { residenceId } });
  if (existing) return jsonError("Cette résidence a déjà un abonnement. Utilisez Prolonger.", 409);

  const now = new Date();
  const subscription = await db.subscription.create({
    data: {
      residenceId,
      plan,
      status: "ACTIVE",
      startsAt: now,
      endsAt: addMonths(now, months),
    },
  });

  await notifyUsers({
    userIds: (
      await db.user.findMany({ where: { residenceId, role: "MANAGER" }, select: { id: true } })
    ).map((u) => u.id),
    title: "Abonnement activé",
    body: `L'abonnement ${plan} de la résidence ${residence.name} est actif pour ${months} mois.`,
    type: "INFO",
  });

  return jsonOk({ ok: true, subscription: subscriptionPayload(subscription) }, 201);
}

/** Actions sur un abonnement : prolonger, suspendre, réactiver. */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { residenceId?: string; action?: string; months?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.residenceId || !body.action) return jsonError("Résidence ou action manquante.");
  const subscription = await db.subscription.findUnique({ where: { residenceId: body.residenceId } });
  if (!subscription) return jsonError("Aucun abonnement pour cette résidence.", 404);
  const residence = await db.residence.findUnique({ where: { id: body.residenceId } });
  if (!residence) return jsonError("Résidence introuvable.", 404);

  async function notify(title: string, message: string) {
    await notifyUsers({
      userIds: (
        await db.user.findMany({ where: { residenceId: residence!.id, role: "MANAGER" }, select: { id: true } })
      ).map((u) => u.id),
      title,
      body: message,
      type: "INFO",
    });
  }

  if (body.action === "extend") {
    const months = Math.max(1, Math.min(36, Number(body.months) || 1));
    const base = subscription.endsAt && subscription.endsAt > new Date() ? subscription.endsAt : new Date();
    const updated = await db.subscription.update({
      where: { id: subscription.id },
      data: { endsAt: addMonths(base, months), status: "ACTIVE" },
    });
    if (residence.status === "SUSPENDED") {
      await db.residence.update({ where: { id: residence.id }, data: { status: "ACTIVE" } });
    }
    await notify(
      "Abonnement prolongé",
      `L'abonnement de la résidence ${residence.name} a été prolongé de ${months} mois.`
    );
    return jsonOk({ ok: true, subscription: subscriptionPayload(updated) });
  }

  if (body.action === "suspend") {
    const updated = await db.subscription.update({
      where: { id: subscription.id },
      data: { status: "SUSPENDED" },
    });
    await db.residence.update({ where: { id: residence.id }, data: { status: "SUSPENDED" } });
    await db.session.deleteMany({
      where: { user: { OR: [{ residenceId: residence.id }, { memberships: { some: { logement: { residenceId: residence.id } } } }] } },
    });
    await notify(
      "Abonnement suspendu",
      `L'abonnement de la résidence ${residence.name} a été suspendu. L'accès est bloqué jusqu'à régularisation.`
    );
    return jsonOk({ ok: true, subscription: subscriptionPayload(updated) });
  }

  if (body.action === "reactivate") {
    const updated = await db.subscription.update({
      where: { id: subscription.id },
      data: { status: "ACTIVE" },
    });
    await db.residence.update({ where: { id: residence.id }, data: { status: "ACTIVE" } });
    await notify(
      "Abonnement réactivé",
      `L'abonnement de la résidence ${residence.name} est de nouveau actif. Bienvenue !`
    );
    return jsonOk({ ok: true, subscription: subscriptionPayload(updated) });
  }

  return jsonError("Action inconnue (extend, suspend ou reactivate attendus).");
}

/** Supprimer l'abonnement d'une résidence (la résidence reste, sans abonnement). */
export async function DELETE(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const residenceId = new URL(request.url).searchParams.get("residenceId");
  if (!residenceId) return jsonError("Résidence manquante.");

  const subscription = await db.subscription.findUnique({ where: { residenceId } });
  if (!subscription) return jsonError("Aucun abonnement pour cette résidence.", 404);

  await db.subscription.delete({ where: { id: subscription.id } });
  return jsonOk({ ok: true });
}
