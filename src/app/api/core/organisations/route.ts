// ─────────────────────────────────────────────────────────────
// CORE — Mes organisations + création (superadmin)
// GET : liste des organisations dont je suis membre actif (sélecteur multi-produits).
// POST : création d'une organisation Smart School ou Smart Business
//        (Smart Cité continue de passer par la création de résidences).
// PATCH : config / statut d'une organisation.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { organisationsDuUser, membreUserIdsOfOrg, ROLE_LABELS, type OrgType } from "@/core/org";
import { resolveOrCreateAccount, checkIdentityConflict, type GeneratedCredentials } from "@/core/credentials";
import { notifyUsers } from "@/lib/notify";
import { normalizeEmail } from "@/lib/passwords";

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomChars(length: number) {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  return out;
}
function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 9 && digits.startsWith("7")) return `+221${digits}`;
  return digits;
}

/** GET — mes organisations (tout utilisateur connecté).
 *  `isTuteur` : l'utilisateur a une fiche tuteur d'élève dans cette organisation
 *  (source de vérité de l'accès parent) — un directeur également parent d'un
 *  élève garde son rôle staff ET accède à l'espace parent /school/parent. */
export async function GET() {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgs = await organisationsDuUser(user.id);
  const tuteurOrgIds = new Set(
    (
      await db.tuteur.findMany({
        where: { userId: user.id },
        select: { eleve: { select: { organisationId: true } } },
      })
    ).map((t) => t.eleve.organisationId)
  );
  return jsonOk({
    organisations: orgs.map((o) => ({ ...o, isTuteur: tuteurOrgIds.has(o.organisation.id) })),
  });
}

/**
 * POST — crée une organisation (superadmin uniquement).
 * Body : {
 *   name, type: "SCHOOL"|"BUSINESS", neighborhood?, address?, lat?, lng?,
 *   config?: { horaires, alertes, theme },
 *   classes?: ["CM2-A", "CM2-B"],            // school
 *   boutiques?: [{ name, lat?, lng?, rayonM?, horaireParJour? }], // business
 *   responsables?: [{ phone, name?, role: "DIRECTEUR"|"PATRON"|"MANAGER"|"GARDIEN"|"ENSEIGNANT" }]
 * }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  if (!body?.name || !body?.type) return jsonError("name et type requis", 400);
  const type = body.type as OrgType;
  if (type === "CITE") return jsonError("Utilisez la création de résidences pour Smart Cité", 400);
  if (!["SCHOOL", "BUSINESS"].includes(type)) return jsonError("type invalide", 400);

  const config = JSON.stringify(body.config ?? {});
  // Pré-validation des responsables SANS écriture : rôles valides, numéros
  // normalisés, conflits numéro/email détectés AVANT de créer l'organisation
  // (jamais d'organisation créée à moitié).
  const preparedResponsables: { name: string; phone: string; email: string | null; role: string }[] = [];
  for (const resp of body.responsables ?? []) {
    if (!resp?.phone || !resp?.role) continue;
    const allowed =
      type === "SCHOOL"
        ? ["DIRECTEUR", "ENSEIGNANT", "GARDIEN", "PARENT"]
        : ["PATRON", "MANAGER", "EMPLOYE", "GARDIEN"];
    if (!allowed.includes(resp.role)) {
      return jsonError(`Rôle ${resp.role} invalide pour ce type d'organisation`, 400);
    }
    const phone = normalizePhone(resp.phone);
    const email = resp.email ? normalizeEmail(String(resp.email)) : null;
    if (resp.email && !email) {
      return jsonError(`Adresse email invalide pour ${resp.name || "le responsable"}.`, 400);
    }
    const conflict = await checkIdentityConflict(phone, email);
    if (conflict) {
      return jsonError(conflict, 409);
    }
    preparedResponsables.push({ name: String(resp.name || phone), phone, email, role: resp.role });
  }

  const organisation = await db.organisation.create({
    data: {
      name: String(body.name),
      type,
      logo: body.logo ?? null,
      neighborhood: body.neighborhood ?? null,
      address: body.address ?? null,
      latitude: typeof body.lat === "number" ? body.lat : null,
      longitude: typeof body.lng === "number" ? body.lng : null,
      config,
    },
  });

  // Unités initiales : classes (school) / boutiques (business)
  if (type === "SCHOOL" && Array.isArray(body.classes)) {
    for (const className of body.classes) {
      if (!className) continue;
      await db.unite.create({
        data: { organisationId: organisation.id, type: "CLASSE", name: String(className), details: "{}" },
      });
    }
  }
  if (type === "BUSINESS" && Array.isArray(body.boutiques)) {
    for (const b of body.boutiques) {
      if (!b?.name) continue;
      await db.unite.create({
        data: {
          organisationId: organisation.id,
          type: "BOUTIQUE",
          name: String(b.name),
          code: `BQE-${organisation.id.slice(-4).toUpperCase()}-${randomChars(4)}`,
          details: JSON.stringify({
            lat: typeof b.lat === "number" ? b.lat : null,
            lng: typeof b.lng === "number" ? b.lng : null,
            rayonM: typeof b.rayonM === "number" ? b.rayonM : 150,
            horaireParJour: b.horaireParJour ?? {},
          }),
        },
      });
    }
  }

  // Responsables : compte avec identifiants générés (email + mot de passe
  // partageables par WhatsApp/email). Un compte existant est réutilisé SANS
  // jamais toucher à son rôle global ni à son mot de passe (contextes étanches).
  const membres: { name: string; phone: string; email: string; role: string; existing: boolean; credentials: GeneratedCredentials | null }[] = [];
  for (const resp of preparedResponsables) {
    const resolution = await resolveOrCreateAccount({
      name: resp.name,
      phone: resp.phone,
      email: resp.email,
      roleOnCreate: "MEMBRE",
    });
    if (!resolution.ok) {
      return jsonError(resolution.message, resolution.status);
    }
    // Appartenance : créée, ou rôle mis à jour si la personne est déjà membre.
    await db.membreOrganisation.upsert({
      where: { organisationId_userId: { organisationId: organisation.id, userId: resolution.user.id } },
      create: { organisationId: organisation.id, userId: resolution.user.id, role: resp.role },
      update: { role: resp.role, status: "ACTIVE" },
    });
    membres.push({
      name: resolution.user.name,
      phone: resp.phone,
      email: resolution.user.email ?? resp.email ?? "",
      role: resp.role,
      existing: !resolution.created,
      credentials: resolution.credentials,
    });
  }

  return jsonOk({
    organisation: { id: organisation.id, name: organisation.name, type: organisation.type },
    membres,
  });
}

/** PATCH — config / statut / modules d'une organisation (superadmin). */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  if (!body?.id) return jsonError("id requis", 400);
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string") data.name = body.name;
  if (typeof body.logo === "string" || body.logo === null) data.logo = body.logo;
  if (typeof body.address === "string" || body.address === null) data.address = body.address;
  if (typeof body.neighborhood === "string" || body.neighborhood === null) data.neighborhood = body.neighborhood;
  if (body.config) data.config = JSON.stringify(body.config);
  // Statut : validation d'une inscription PENDING, suspension, réactivation.
  if (typeof body.status === "string") {
    if (!["PENDING", "ACTIVE", "SUSPENDED"].includes(body.status))
      return jsonError("status invalide (PENDING, ACTIVE ou SUSPENDED)", 400);
    data.status = body.status;
  }
  const org = await db.organisation.update({ where: { id: body.id }, data });
  // Validation d'une auto-inscription : on prévient le patron que sa boutique
  // est ouverte (notification in-app + Web Push).
  if (body.status === "ACTIVE") {
    const patronIds = await membreUserIdsOfOrg(org.id, ["PATRON", "DIRECTEUR", "SYNDIC"]);
    await notifyUsers({
      userIds: patronIds,
      title: org.type === "BUSINESS" ? "Boutique validée — bienvenue !" : "Organisation validée — bienvenue !",
      body: `${org.name} a été validée par l'équipe SmartOne. Votre espace ${
        org.type === "BUSINESS" ? "Smart Business" : org.type === "SCHOOL" ? "Smart School" : "Smart Cité"
      } est maintenant actif.`,
      type: "INFO",
      push: true,
    });
  }
  return jsonOk({ id: org.id, updated: true });
}

// Tables filles d'une organisation, dans l'ordre de suppression (FK). Utilisé
// par DELETE (refus d'une auto-inscription) et par la purge complète.
async function deleteOrganisationCascade(orgId: string): Promise<boolean> {
  const periodeIds = (await db.periodePaie.findMany({ where: { organisationId: orgId }, select: { id: true } })).map((p) => p.id);
  const eleveIds = (await db.eleve.findMany({ where: { organisationId: orgId }, select: { id: true } })).map((e) => e.id);
  const busIds = (await db.bus.findMany({ where: { organisationId: orgId }, select: { id: true } })).map((b) => b.id);
  const steps: Promise<unknown>[] = [
    db.factureOrg.deleteMany({ where: { organisationId: orgId } }),
    db.abonnementOrg.deleteMany({ where: { organisationId: orgId } }),
    db.lignePaie.deleteMany({ where: { periodeId: { in: periodeIds } } }),
    db.periodePaie.deleteMany({ where: { organisationId: orgId } }),
    db.affectationBus.deleteMany({ where: { OR: [{ busId: { in: busIds } }, { eleveId: { in: eleveIds } }] } }),
    db.affectationEmploye.deleteMany({ where: { unite: { organisationId: orgId } } }),
    db.lignePaie.deleteMany({ where: { employe: { organisationId: orgId } } }),
    db.employe.deleteMany({ where: { organisationId: orgId } }),
    db.statutBoutiqueJour.deleteMany({ where: { unite: { organisationId: orgId } } }),
    db.bus.deleteMany({ where: { organisationId: orgId } }),
    db.alerteNonArrive.deleteMany({ where: { organisationId: orgId } }),
    db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.tuteur.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.eleve.deleteMany({ where: { organisationId: orgId } }),
    db.anneeScolaire.deleteMany({ where: { organisationId: orgId } }),
    db.messagesVocaux.deleteMany({ where: { organisationId: orgId } }),
    db.invites.deleteMany({ where: { organisationId: orgId } }),
    db.scans.deleteMany({ where: { organisationId: orgId } }),
    db.unite.deleteMany({ where: { organisationId: orgId } }),
    db.membreOrganisation.deleteMany({ where: { organisationId: orgId } }),
  ];
  for (const step of steps) {
    await step.catch(() => undefined);
  }
  try {
    await db.organisation.delete({ where: { id: orgId } });
    return true;
  } catch {
    return false;
  }
}

/** DELETE — supprimer une organisation (refus d'une auto-inscription PENDING,
 *  ou purge complète décidée par le superadmin). */
export async function DELETE(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("id requis", 400);
  const org = await db.organisation.findUnique({ where: { id } });
  if (!org) return jsonError("Organisation introuvable", 404);
  const patronIds = org.status === "PENDING"
    ? await membreUserIdsOfOrg(id, ["PATRON"])
    : [];
  const deleted = await deleteOrganisationCascade(id);
  if (!deleted) {
    return jsonError("Suppression impossible — des données liées subsistent (archives, paie, élèves…). Suspendez plutôt l'organisation.", 409);
  }
  if (org.status === "PENDING") {
    await notifyUsers({
      userIds: patronIds,
      title: "Inscription refusée",
      body: `Votre demande d'inscription pour « ${org.name} » n'a pas été validée par l'équipe SmartOne. Contactez le support pour plus d'informations.`,
      type: "INFO",
      push: true,
    });
  }
  return jsonOk({ id, deleted: true });
}
