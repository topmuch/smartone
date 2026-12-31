import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { generateEvenementToken } from "@/lib/qr";
import { notifyUsers, allUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/community/events — créer un événement de résidence
 * (résident ou syndic) : { title, description, category, location, date, startMin, endMin?, capacity? }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT", "MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;

  let body: {
    title?: string;
    description?: string;
    category?: string;
    location?: string;
    date?: string;
    startMin?: number;
    endMin?: number;
    capacity?: number | null;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const title = body.title?.trim();
  const location = body.location?.trim();
  const description = body.description?.trim();
  if (!title || !location || !description) return jsonError("Titre, lieu et description requis.");
  if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return jsonError("Date invalide.");
  if (body.date < new Date().toISOString().slice(0, 10)) return jsonError("Impossible de créer un événement dans le passé.");
  const startMin = Number(body.startMin);
  if (!Number.isInteger(startMin) || startMin < 0 || startMin >= 1440) return jsonError("Heure de début invalide.");
  const endMin = body.endMin != null ? Number(body.endMin) : Math.min(1440, startMin + 120);

  const residenceId =
    user.role === "MANAGER" ? user.residenceId : (await resolveResidentMemberships(user.id))[0]?.logement.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée.", 403);

  const evenement = await db.evenement.create({
    data: {
      residenceId,
      createdBy: user.id,
      title,
      description,
      category: body.category ?? "AUTRE",
      location,
      date: body.date,
      startMin,
      endMin,
      capacity: body.capacity != null && Number.isInteger(body.capacity) && body.capacity > 0 ? body.capacity : null,
      qrToken: generateEvenementToken(),
    },
  });

  await notifyUsers({
    userIds: (await allUserIdsOfResidence(residenceId)).filter((id) => id !== user.id),
    title: `Nouvel événement : ${title}`,
    body: `${description}\nLe ${body.date} à ${Math.floor(startMin / 60)}h${String(startMin % 60).padStart(2, "0")} — ${location}. Inscription en 1 clic dans l'onglet Communauté.`,
    type: "COMMUNITY",
  });

  return jsonOk({ ok: true, id: evenement.id }, 201);
}
