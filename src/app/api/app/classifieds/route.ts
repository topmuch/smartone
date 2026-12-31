import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { CLASSIFIED_CATEGORY_LABELS, CLASSIFIED_CATEGORIES } from "@/lib/constants";
import { notifyUsers, allUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

const MAX_PHOTOS = 3;
const MAX_PHOTO_CHARS = 700_000;
const EXPIRY_DAYS = 14;

/** GET /api/app/classifieds — fil des annonces de la résidence (résidents uniquement). */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonOk({ classifieds: [] });
  const residence = memberships[0]?.logement.residence;
  if (!residence) return jsonOk({ classifieds: [] });
  const residenceId = residence.id;
  const myLogementIds = memberships.map((m) => m.logementId);
  const categorie = new URL(request.url).searchParams.get("categorie");

  const classifieds = await db.classified.findMany({
    where: {
      residenceId,
      statut: { in: ["ACTIVE", "SOLD"] },
      ...(categorie && (Object.values(CLASSIFIED_CATEGORIES) as string[]).includes(categorie) ? { categorie } : {}),
    },
    include: { author: { select: { name: true } }, logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 80,
  });

  return jsonOk({
    classifieds: classifieds.map((c) => ({
      id: c.id,
      categorie: c.categorie,
      titre: c.titre,
      description: c.description,
      prix: c.prix,
      photos: JSON.parse(c.photos) as string[],
      statut: c.statut,
      createdAt: c.createdAt.toISOString(),
      expiresAt: c.expiresAt.toISOString(),
      authorName: c.author.name,
      logementName: c.logement.name,
      mine: myLogementIds.includes(c.logementId),
    })),
  });
}

/** POST /api/app/classifieds — publier une annonce (expire après 14 jours). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;

  let body: { categorie?: string; titre?: string; description?: string; prix?: number | null; photos?: string[]; logementId?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const categorie = body.categorie?.trim();
  const titre = body.titre?.trim();
  const description = body.description?.trim();
  if (!categorie || !(Object.values(CLASSIFIED_CATEGORIES) as string[]).includes(categorie)) {
    return jsonError("Catégorie invalide.");
  }
  if (!titre || titre.length > 100) return jsonError("Titre requis (100 caractères max).");
  if (!description || description.length > 2000) return jsonError("Description requise (2000 caractères max).");

  const photos = Array.isArray(body.photos) ? body.photos.slice(0, MAX_PHOTOS) : [];
  if (photos.some((p) => typeof p !== "string" || p.length > MAX_PHOTO_CHARS)) {
    return jsonError("Photos trop volumineuses (3 max, compressées automatiquement).");
  }

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const logement =
    (body.logementId && memberships.find((m) => m.logementId === body.logementId)?.logement) ||
    memberships.find((m) => m.isPrimary)?.logement ||
    memberships[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  const expiresAt = new Date(Date.now() + EXPIRY_DAYS * 86_400_000);
  const classified = await db.classified.create({
    data: {
      residenceId: logement.residenceId,
      logementId: logement.id,
      authorId: user.id,
      categorie,
      titre,
      description,
      prix: body.prix != null ? Math.max(0, Math.min(100_000_000, Number(body.prix))) : null,
      photos: JSON.stringify(photos),
      expiresAt,
    },
  });

  // Notification temps réel aux autres résidents de la même résidence
  const neighbors = (await allUserIdsOfResidence(logement.residenceId)).filter((uid) => uid !== user.id);
  if (neighbors.length > 0) {
    await notifyUsers({
      userIds: neighbors,
      title: `Nouvelle annonce (${CLASSIFIED_CATEGORY_LABELS[categorie] ?? categorie})`,
      body: `${logement.name} : « ${titre} »${body.prix != null ? ` — ${Number(body.prix).toLocaleString("fr-FR")} FCFA` : ""}. Consultez le fil des annonces.`,
      type: "CLASSIFIED",
    });
  }

  return jsonOk({ ok: true, id: classified.id, expiresAt: expiresAt.toISOString() }, 201);
}
