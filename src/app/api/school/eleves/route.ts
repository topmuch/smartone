// ─────────────────────────────────────────────────────────────
// SCHOOL — Élèves. DIRECTEUR uniquement.
// GET    ?orgId&classeId?&q? → élèves + tuteurs + état du jour
// POST   {orgId, classeId, firstName, lastName, matricule?, birthDate?, photoUrl?, tuteurs:[...]}
//        → carteCode unique ELV-XXXXXX, lien auto des tuteurs par téléphone
// PATCH  {orgId, id, ...champs, classeId?, statut?}
// DELETE ?orgId&id → statut « SORTI » (jamais de suppression physique)
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { dakarDateStr, generateUniqueCarteCode, jourStateForEleves, statutDuJour } from "@/core/school";
import { normalizePhone } from "@/lib/utils";

const MAX_PHOTO_CHARS = 600_000; // dataURL compressé côté client
const RELATIONS = ["PERE", "MERE", "TUTEUR", "AUTRE"];

type TuteurInput = {
  name?: unknown;
  phone?: unknown;
  relation?: unknown;
  photoUrl?: unknown;
  isPrimary?: unknown;
};

function validPhoto(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("data:image/")) return undefined;
  if (value.length > MAX_PHOTO_CHARS) return undefined;
  return value;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const classeId = params.get("classeId");
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const today = dakarDateStr();

  const eleves = await db.eleve.findMany({
    where: {
      organisationId: orgId,
      ...(classeId ? { classeId } : {}),
    },
    include: {
      classe: { select: { name: true } },
      annee: { select: { label: true } },
      tuteurs: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        include: { user: { select: { email: true } } },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  const filtered = q
    ? eleves.filter((e) => `${e.firstName} ${e.lastName} ${e.matricule ?? ""}`.toLowerCase().includes(q))
    : eleves;

  const jour = await jourStateForEleves(orgId, filtered.map((e) => e.id), today);

  return jsonOk({
    eleves: filtered.map((e) => {
      const j = jour.get(e.id);
      return {
        id: e.id,
        firstName: e.firstName,
        lastName: e.lastName,
        sexe: e.sexe === "M" ? "M" : "F",
        matricule: e.matricule,
        birthDate: e.birthDate,
        allergies: e.allergies,
        photoUrl: e.photoUrl,
        carteCode: e.carteCode,
        statut: e.statut,
        carteActive: e.carteActive,
        sortieAutonome: e.sortieAutonome,
        classeId: e.classeId,
        classeName: e.classe.name,
        anneeLabel: e.annee?.label ?? null,
        tuteurs: e.tuteurs.map((t) => ({
          id: t.id,
          name: t.name,
          phone: t.phone,
          relation: t.relation,
          photoUrl: t.photoUrl,
          isPrimary: t.isPrimary,
          peutRecuperer: t.peutRecuperer,
          hasAccount: Boolean(t.userId),
          login: t.user?.email ?? null,
          qrCode: `TUT-${t.id}`,
        })),
        jour: {
          entreeAt: j?.entreeAt?.toISOString() ?? null,
          sortieAt: j?.sortieAt?.toISOString() ?? null,
          declareAbsence: j?.declareAbsence ?? false,
          statut: j ? statutDuJour(j) : "ABSENT",
        },
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const classeId = typeof body?.classeId === "string" ? body.classeId : null;
  const firstName = typeof body?.firstName === "string" ? body.firstName.trim() : "";
  const lastName = typeof body?.lastName === "string" ? body.lastName.trim() : "";
  if (!orgId || !classeId || !firstName || !lastName) {
    return jsonError("orgId, classeId, firstName et lastName requis", 400);
  }
  // Sexe OBLIGATOIRE à la création (accord « récupéré(e) » à la sortie).
  const sexe = body?.sexe === "M" ? "M" : body?.sexe === "F" ? "F" : null;
  if (!sexe) return jsonError("Le sexe de l'élève est obligatoire (M ou F)", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const classe = await db.unite.findUnique({ where: { id: classeId } });
  if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") {
    return jsonError("Classe invalide", 400);
  }

  const photoUrl = validPhoto(body?.photoUrl);
  if (photoUrl === undefined) return jsonError("Photo élève invalide (dataURL image attendu, 600 Ko max)", 400);

  const rawTuteurs = Array.isArray(body?.tuteurs) ? (body.tuteurs as TuteurInput[]) : [];
  const tuteursData: { name: string; phone: string; relation: string; photoUrl: string; isPrimary: boolean; userId: string | null }[] = [];
  for (const t of rawTuteurs) {
    const name = typeof t.name === "string" ? t.name.trim() : "";
    const phoneRaw = typeof t.phone === "string" ? t.phone.trim() : "";
    const relation = typeof t.relation === "string" && RELATIONS.includes(t.relation) ? t.relation : "TUTEUR";
    const photo = validPhoto(t.photoUrl);
    if (!name || !phoneRaw) return jsonError("Chaque tuteur requiert un nom et un téléphone", 400);
    if (!photo) return jsonError("Photo du tuteur obligatoire", 400);
    const phone = normalizePhone(phoneRaw);
    const account = await db.user.findUnique({ where: { phone }, select: { id: true } });
    tuteursData.push({
      name,
      phone,
      relation,
      photoUrl: photo,
      isPrimary: t.isPrimary === true,
      userId: account?.id ?? null,
    });
  }
  if (tuteursData.length === 0) return jsonError("Au moins un tuteur est requis", 400);
  if (!tuteursData.some((t) => t.isPrimary)) {
    const first = tuteursData[0];
    if (first) first.isPrimary = true;
  }

  const annee = await db.anneeScolaire.findFirst({ where: { organisationId: orgId, isActive: true } });
  const carteCode = await generateUniqueCarteCode();

  const eleve = await db.eleve.create({
    data: {
      organisationId: orgId,
      classeId,
      anneeScolaireId: annee?.id ?? null,
      firstName,
      lastName,
      sexe,
      matricule: typeof body?.matricule === "string" && body.matricule.trim() ? body.matricule.trim() : null,
      birthDate: typeof body?.birthDate === "string" && body.birthDate ? body.birthDate : null,
      allergies: typeof body?.allergies === "string" && body.allergies.trim() ? body.allergies.trim().slice(0, 200) : null,
      photoUrl,
      carteCode,
      tuteurs: { create: tuteursData },
    },
    include: { tuteurs: true },
  });

  return jsonOk(
    {
      eleve: {
        id: eleve.id,
        firstName: eleve.firstName,
        lastName: eleve.lastName,
        carteCode: eleve.carteCode,
        tuteurs: eleve.tuteurs.map((t) => ({ id: t.id, name: t.name, hasAccount: Boolean(t.userId) })),
      },
    },
    201
  );
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const id = typeof body?.id === "string" ? body.id : null;
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findUnique({ where: { id } });
  if (!eleve || eleve.organisationId !== orgId) return jsonError("Élève introuvable", 404);

  const data: Record<string, unknown> = {};
  if (typeof body?.firstName === "string" && body.firstName.trim()) data.firstName = body.firstName.trim();
  if (typeof body?.lastName === "string" && body.lastName.trim()) data.lastName = body.lastName.trim();
  if (body?.sexe === "M" || body?.sexe === "F") data.sexe = body.sexe;
  if (typeof body?.matricule === "string") data.matricule = body.matricule.trim() || null;
  if (typeof body?.birthDate === "string") data.birthDate = body.birthDate || null;
  if (typeof body?.notes === "string") data.notes = body.notes;
  if (typeof body?.allergies === "string") data.allergies = body.allergies.trim().slice(0, 200) || null;
  const photo = validPhoto(body?.photoUrl);
  if (photo !== undefined && photo !== null) data.photoUrl = photo;
  if (body?.statut === "ACTIF" || body?.statut === "SORTI") data.statut = body.statut;
  if (typeof body?.carteActive === "boolean") data.carteActive = body.carteActive;
  if (typeof body?.classeId === "string" && body.classeId !== eleve.classeId) {
    const classe = await db.unite.findUnique({ where: { id: body.classeId } });
    if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") {
      return jsonError("Nouvelle classe invalide", 400);
    }
    data.classeId = body.classeId;
  }
  if (Object.keys(data).length === 0) return jsonError("Aucun champ à mettre à jour", 400);

  const updated = await db.eleve.update({ where: { id }, data });
  return jsonOk({ eleve: { id: updated.id, statut: updated.statut, carteActive: updated.carteActive, classeId: updated.classeId } });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const id = params.get("id");
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findUnique({ where: { id } });
  if (!eleve || eleve.organisationId !== orgId) return jsonError("Élève introuvable", 404);

  await db.eleve.update({ where: { id }, data: { statut: "SORTI" } });
  return jsonOk({ id, statut: "SORTI" });
}
