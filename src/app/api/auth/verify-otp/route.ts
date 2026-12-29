import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { normalizePhone } from "@/lib/utils";
import { createSession, homeForRole } from "@/lib/auth";
import { syncParentAccess } from "@/core/school";

/** Étape 2 : vérification du code OTP + création de session. */
export async function POST(request: Request) {
  let body: { phone?: string; code?: string; name?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const phone = normalizePhone(body.phone ?? "");
  const code = (body.code ?? "").trim();
  const name = (body.name ?? "").trim();

  if (!/^\+\d{8,15}$/.test(phone) || !/^\d{6}$/.test(code)) {
    return jsonError("Numéro ou code invalide.");
  }

  const otp = await db.otpCode.findFirst({
    where: { phone, consumed: false, expiresAt: { gte: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!otp || otp.code !== code) {
    return jsonError("Code incorrect ou expiré.", 403);
  }

  let user = await db.user.findUnique({ where: { phone } });
  if (!user) {
    if (!name || name.length < 2) {
      // Nouveau numéro : on demande le nom SANS consommer le code —
      // le second appel (avec le nom) doit encore trouver l'OTP valide.
      return jsonOk({ needsName: true });
    }
    user = await db.user.create({
      data: { phone, name, role: "RESIDENT", isVerified: false },
    });
  }

  // Résidence suspendue : connexion bloquée (staff via residenceId, résidents via logement).
  let residenceId: string | null = user.residenceId ?? null;
  if (!residenceId) {
    const membership = await db.logementMember.findFirst({
      where: { userId: user.id },
      select: { logement: { select: { residenceId: true } } },
    });
    residenceId = membership?.logement.residenceId ?? null;
  }
  if (residenceId) {
    const residence = await db.residence.findUnique({ where: { id: residenceId } });
    if (residence?.status === "SUSPENDED") {
      return jsonError(
        `La résidence ${residence.name} est actuellement suspendue. Contactez l'administration SmartOne.`,
        403
      );
    }
  }

  // Consommation atomique du code (updateMany conditionnel) : si deux requêtes
  // simultanées présentent le même code, une seule ouvre la session.
  const consumed = await db.otpCode.updateMany({
    where: { id: otp.id, consumed: false },
    data: { consumed: true },
  });
  if (consumed.count === 0) {
    return jsonError("Code incorrect ou expiré.", 403);
  }

  await createSession(user.id);

  // Liaison parent : fiches tuteur créées par le directeur avant le compte du parent
  await syncParentAccess(user.id);

  const membershipCount = await db.logementMember.count({ where: { userId: user.id } });
  const orgCount = await db.membreOrganisation.count({ where: { userId: user.id, status: "ACTIVE" } });
  const needsOnboarding = user.role === "RESIDENT" && membershipCount === 0 && orgCount === 0;

  return jsonOk({
    role: user.role,
    isNew: false,
    needsOnboarding,
    next: needsOnboarding ? "/onboarding" : homeForRole(user.role),
  });
}
