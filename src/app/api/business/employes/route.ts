// ─────────────────────────────────────────────────────────────
// Smart Business — Employés (profils de pointage + paie)
// GET    : employés + affectations + état du jour — PATRON|MANAGER
// POST   : création (identifiants générés au besoin + QR rotatif) — PATRON|MANAGER
// PATCH  : édition + réécriture des affectations — PATRON|MANAGER
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { newTotpSecret } from "@/core/totp";
import { resolveOrCreateAccount } from "@/core/credentials";
import { jourIso, jourSemaineIso, LABELS_INDISPONIBILITE, presencesDuJour, SALARY_TYPES } from "@/core/business";
import { formatNomPropre, normalizePhone } from "@/lib/utils";
import { requireModule, organisationOrgKey } from "@/core/modules";

function orgIdFrom(request: Request): string | null {
  return new URL(request.url).searchParams.get("orgId");
}

type AffectationInput = { uniteId?: unknown; days?: unknown; startHour?: unknown; endHour?: unknown };

/** Valide et normalise une liste d'affectations. Retourne un message d'erreur ou null. */
async function validateAffectations(
  orgId: string,
  input: unknown
): Promise<{ affectations: { uniteId: string; days: string; startHour: number; endHour: number }[] } | { error: string }> {
  if (!Array.isArray(input) || input.length === 0) {
    return { affectations: [] };
  }
  const out: { uniteId: string; days: string; startHour: number; endHour: number }[] = [];
  for (const raw of input as AffectationInput[]) {
    const uniteId = typeof raw?.uniteId === "string" ? raw.uniteId : "";
    if (!uniteId) return { error: "Chaque affectation doit référencer une boutique" };
    const unite = await db.unite.findFirst({ where: { id: uniteId, organisationId: orgId, type: "BOUTIQUE" } });
    if (!unite) return { error: "Boutique inconnue dans les affectations" };
    const days = Array.isArray(raw?.days)
      ? (raw.days as unknown[]).filter((d): d is number => typeof d === "number" && d >= 1 && d <= 7).join(",")
      : typeof raw?.days === "string"
        ? raw.days.split(",").map((s) => s.trim()).filter((s) => /^[1-7]$/.test(s)).join(",")
        : "";
    if (!days) return { error: "Sélectionnez au moins un jour d'affectation" };
    const startHour = Math.round(Number(raw?.startHour));
    const endHour = Math.round(Number(raw?.endHour));
    if (!Number.isFinite(startHour) || !Number.isFinite(endHour) || startHour < 0 || startHour > 23 || endHour < 1 || endHour > 24 || endHour <= startHour) {
      return { error: "Horaires d'affectation invalides (ex. 8h → 18h)" };
    }
    out.push({ uniteId, days, startHour, endHour });
  }
  return { affectations: out };
}

/** GET ?orgId — employés avec affectations et état du jour. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const jour = jourIso();
  const jourSemaine = jourSemaineIso();
  const [employes, presences, indisponibilitesJour] = await Promise.all([
    db.employe.findMany({
      where: { organisationId: orgId },
      orderBy: { createdAt: "asc" },
      include: {
        user: { select: { id: true, name: true, phone: true, email: true } },
        affectations: { include: { unite: { select: { id: true, name: true } } } },
      },
    }),
    presencesDuJour(orgId),
    // Jours autorisés du jour : jamais « Absent » sur l'écran Employés non plus.
    db.indisponibiliteEmploye.findMany({
      where: { date: jour, employe: { organisationId: orgId, active: true } },
      select: { id: true, employeId: true, type: true, note: true },
    }),
  ]);
  const presencesById = new Map(presences.map((p) => [p.employeId, p]));
  const indisponiblesById = new Map(indisponibilitesJour.map((i) => [i.employeId, i]));

  const rows = employes.map((e) => {
    const presence = presencesById.get(e.id) ?? null;
    const attendu = e.affectations.some((a) =>
      a.days.split(",").map((s) => s.trim()).includes(String(jourSemaine))
    );
    const indispo = indisponiblesById.get(e.id) ?? null;
    let statutJour: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR" | "AUTORISE";
    if (indispo && !presence?.present && !(presence && !presence.present && presence.sortieAt)) statutJour = "AUTORISE";
    else if (presence?.present) statutJour = "PRESENT";
    else if (presence && !presence.present && presence.sortieAt) statutJour = "SORTI";
    else if (attendu) statutJour = "ABSENT";
    else statutJour = "A_VENIR";
    return {
      id: e.id,
      name: e.user.name,
      phone: e.user.phone,
      email: e.user.email,
      photoUrl: e.selfieRefUrl ?? null,
      poste: e.poste,
      salaryType: e.salaryType,
      salaireBase: e.salaireBase,
      tauxHeureSup: e.tauxHeureSup,
      active: e.active,
      affectations: e.affectations.map((a) => ({
        uniteId: a.uniteId,
        uniteName: a.unite.name,
        days: a.days,
        startHour: a.startHour,
        endHour: a.endHour,
      })),
      jour: {
        statut: statutJour,
        entreeAt: presence?.entreeAt?.toISOString() ?? null,
        sortieAt: presence?.sortieAt?.toISOString() ?? null,
        retardMinutes: presence?.retardMinutes ?? 0,
        // Journée autorisée déclarée par le patron (badge + libellé exact).
        indispoId: indispo?.id ?? null,
        indispoType: indispo?.type ?? null,
        indispoLabel: indispo ? LABELS_INDISPONIBILITE[indispo.type] ?? indispo.type : null,
        indispoNote: indispo?.note ?? null,
      },
    };
  });

  return jsonOk({ employes: rows });
}

/** POST ?orgId { name, phone, poste?, salaryType, salaireBase, tauxHeureSup?, affectations:[...] } */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  // Nom forcé au format propre : « fATOU nIANG » devient « FATOU NIANG ».
  const name = formatNomPropre(typeof body?.name === "string" ? body.name : "");
  const phoneRaw = typeof body?.phone === "string" ? body.phone : "";
  if (!name) return jsonError("Nom de l'employé requis", 400);
  if (!phoneRaw) return jsonError("Téléphone requis (partage WhatsApp des identifiants)", 400);
  const phone = normalizePhone(phoneRaw);
  if (!/^\+\d{8,15}$/.test(phone)) return jsonError("Numéro de téléphone invalide", 400);

  const salaryType = typeof body?.salaryType === "string" && SALARY_TYPES.includes(body.salaryType)
    ? (body.salaryType as (typeof SALARY_TYPES)[number])
    : null;
  if (!salaryType) return jsonError("Type de salaire invalide (MENSUEL, JOURNALIER ou HORAIRE)", 400);
  const salaireBase = Math.round(Number(body?.salaireBase));
  if (!Number.isFinite(salaireBase) || salaireBase < 0) return jsonError("Salaire de base invalide", 400);
  const tauxHeureSup = Number.isFinite(Number(body?.tauxHeureSup)) && Number(body?.tauxHeureSup) > 0
    ? Math.round(Number(body.tauxHeureSup))
    : 0;

  const check = await validateAffectations(orgId, body?.affectations);
  if ("error" in check) return jsonError(check.error, 400);

  // Compte : créé au besoin avec identifiants générés (email + mot de passe à
  // partager par WhatsApp), sinon réutilisé sans toucher au mot de passe existant.
  const resolution = await resolveOrCreateAccount({ name, phone, roleOnCreate: "MEMBRE" });
  if (!resolution.ok) return jsonError(resolution.message, resolution.status);
  const account = resolution.user;
  // Compte existant avec un nom mal formaté → réécrit au format propre.
  if (account.name !== name) {
    await db.user.update({ where: { id: account.id }, data: { name } });
  }

  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: account.id } },
  });
  if (membre && membre.role !== "EMPLOYE") {
    return jsonError(`Ce numéro est déjà membre de l'organisation avec le rôle ${membre.role}`, 409);
  }

  const existant = await db.employe.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: account.id } },
  });
  if (existant) return jsonError("Cet utilisateur est déjà employé de l'organisation", 409);

  const employe = await db.$transaction(async (tx) => {
    if (!membre) {
      await tx.membreOrganisation.create({
        data: { organisationId: orgId, userId: account.id, role: "EMPLOYE" },
      });
    }
    const created = await tx.employe.create({
      data: {
        organisationId: orgId,
        userId: account.id,
        poste: typeof body?.poste === "string" && body.poste.trim() ? body.poste.trim() : null,
        salaryType,
        salaireBase,
        tauxHeureSup,
        totpSecret: newTotpSecret(),
      },
    });
    if (check.affectations.length > 0) {
      await tx.affectationEmploye.createMany({
        data: check.affectations.map((a) => ({ employeId: created.id, ...a })),
      });
    }
    return created;
  });

  return jsonOk(
    {
      employe: {
        id: employe.id,
        name,
        phone,
        poste: employe.poste,
        salaryType: employe.salaryType,
        salaireBase: employe.salaireBase,
        tauxHeureSup: employe.tauxHeureSup,
      },
      // Identifiants générés (nouveau compte sans mot de passe) — à transmettre
      // à l'employé par WhatsApp. null si le compte existait déjà.
      credentials: resolution.credentials,
    },
    201
  );
}

/** PATCH ?orgId { id, poste?, salaryType?, salaireBase?, tauxHeureSup?, active?, affectations? } */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string") return jsonError("id employé requis", 400);

  const employe = await db.employe.findFirst({ where: { id: body.id, organisationId: orgId } });
  if (!employe) return jsonError("Employé introuvable", 404);

  const salaryType =
    body?.salaryType === undefined
      ? undefined
      : typeof body.salaryType === "string" && SALARY_TYPES.includes(body.salaryType)
        ? (body.salaryType as (typeof SALARY_TYPES)[number])
        : null;
  if (salaryType === null) return jsonError("Type de salaire invalide", 400);

  const salaireBase =
    body?.salaireBase === undefined
      ? undefined
      : Number.isFinite(Number(body.salaireBase)) && Number(body.salaireBase) >= 0
        ? Math.round(Number(body.salaireBase))
        : null;
  if (salaireBase === null) return jsonError("Salaire de base invalide", 400);

  const tauxHeureSup =
    body?.tauxHeureSup === undefined
      ? undefined
      : Number.isFinite(Number(body.tauxHeureSup)) && Number(body.tauxHeureSup) >= 0
        ? Math.round(Number(body.tauxHeureSup))
        : null;
  if (tauxHeureSup === null) return jsonError("Taux heure supplémentaire invalide", 400);

  const check = body?.affectations === undefined ? { affectations: null } : await validateAffectations(orgId, body.affectations);
  if ("error" in check) return jsonError(check.error, 400);

  await db.$transaction(async (tx) => {
    await tx.employe.update({
      where: { id: employe.id },
      data: {
        ...(typeof body?.poste === "string" ? { poste: body.poste.trim() || null } : {}),
        ...(salaryType !== undefined ? { salaryType } : {}),
        ...(salaireBase !== undefined ? { salaireBase } : {}),
        ...(tauxHeureSup !== undefined ? { tauxHeureSup } : {}),
        ...(typeof body?.active === "boolean" ? { active: body.active } : {}),
      },
    });
    if (check.affectations) {
      // Réécriture complète du planning hebdomadaire.
      await tx.affectationEmploye.deleteMany({ where: { employeId: employe.id } });
      if (check.affectations.length > 0) {
        await tx.affectationEmploye.createMany({
          data: check.affectations.map((a) => ({ employeId: employe.id, ...a })),
        });
      }
    }
  });

  return jsonOk({ employe: { id: employe.id, updated: true } });
}
