// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Auto-rattachement d'un parent à son enfant.
// POST { code } → code de récupération imprimé sur la CARTE QR de l'enfant
// (ELV-XXXXXX, ou contenu du QR /e/ELV-XXXXXX collé/scanné tel quel).
// Le parent se rattache LUI-MÊME, sans passer par la direction :
//  - fiche Tuteur liée à son compte (relation AUTRE, non primaire),
//  - adhésion PARENT à l'école (visible dans « Mes organisations »),
//  - événement journalisé dans le journal infalsifiable.
// Règle : chaque numéro parent peut se rattacher à plusieurs enfants (cas
// légitime fratrie), mais un enfant ne reçoit pas de doublon du même compte.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { libelleClasse } from "@/core/school";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { journaliserEvenementCarte } from "@/core/cameleon";
import { notifyUsers } from "@/lib/notify";

function extractCode(raw: string): string {
  const value = raw.trim();
  const idx = value.lastIndexOf("/e/");
  if (idx >= 0) {
    try {
      return decodeURIComponent(value.slice(idx + 3)).trim();
    } catch {
      return value.slice(idx + 3).trim();
    }
  }
  return value;
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const code = typeof body?.code === "string" ? extractCode(body.code) : "";
  if (!code) return jsonError("Entrez le code de récupération imprimé sur la carte de votre enfant.", 400);

  const eleve = await db.eleve.findUnique({
    where: { carteCode: code.toUpperCase() },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      classe: { select: { name: true } },
      organisationId: true,
      organisation: { select: { name: true, type: true, status: true } },
      statut: true,
    },
  });
  if (!eleve || eleve.organisation.type !== "SCHOOL") {
    return jsonError("Code inconnu. Vérifiez le code ELV-… imprimé sur la carte QR de votre enfant.", 404);
  }
  if (eleve.statut !== "ACTIF") {
    return jsonError("Cette carte n'est plus active (élève sorti de l'école). Contactez la direction.", 400);
  }

  // Déjà tuteur avec ce compte ? Rien à faire.
  const deja = await db.tuteur.findFirst({ where: { eleveId: eleve.id, userId: user.id }, select: { id: true } });
  if (deja) {
    return jsonOk({ ok: true, dejaRattache: true, eleve: { firstName: eleve.firstName, classeName: libelleClasse(eleve.classe.name), organisationName: eleve.organisation.name } });
  }

  // Garde-fou : un même numéro parent ne couvre qu'un nombre raisonnable d'enfants.
  const nbEnfants = await db.tuteur.count({ where: { userId: user.id } });
  if (nbEnfants >= 8) {
    return jsonError("Ce compte est déjà rattaché au maximum d'enfants autorisés. Contactez la direction.", 400);
  }

  const tuteur = await db.tuteur.create({
    data: {
      eleveId: eleve.id,
      userId: user.id,
      name: user.name,
      phone: user.phone,
      relation: "AUTRE",
      photoUrl: "",
      isPrimary: false,
      peutRecuperer: true,
      urgenceContact: false,
    },
    select: { id: true },
  });

  // Adhésion PARENT à l'école (l'espace parent suit la fiche tuteur).
  await db.membreOrganisation
    .upsert({
      where: { organisationId_userId: { organisationId: eleve.organisationId, userId: user.id } },
      create: { organisationId: eleve.organisationId, userId: user.id, role: "PARENT", status: "ACTIVE" },
      update: {},
    })
    .catch(() => undefined);

  await journaliserEvenementCarte({
    organisationId: eleve.organisationId,
    eleveId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    direction: "RATTACHEMENT_PARENT",
    method: "PARENT_PWA",
  });

  // La direction est informée du nouveau rattachement (traçabilité).
  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: `Parent auto-rattaché à ${eleve.firstName}`,
      body: `${user.name} (${user.phone}) s'est rattaché lui-même à ${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) avec le code de récupération de la carte. Vous pouvez vérifier la fiche tuteur dans Élèves.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({
    ok: true,
    tuteurId: tuteur.id,
    eleve: { firstName: eleve.firstName, classeName: libelleClasse(eleve.classe.name), organisationName: eleve.organisation.name },
  });
}
