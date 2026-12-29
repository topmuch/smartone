// ─────────────────────────────────────────────────────────────
// SCHOOL — Tuteurs (personnes autorisées à récupérer). DIRECTEUR uniquement.
// POST   {orgId, eleveId, name, phone, relation, photoUrl (obligatoire), isPrimary?, peutRecuperer?}
//        → lien auto au compte PWA si le téléphone correspond à un User
//        → QR tuteur : « TUT-<tuteurId> »
// DELETE ?orgId&id
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { relationLabel } from "@/core/school";
import { normalizePhone } from "@/lib/utils";

const MAX_PHOTO_CHARS = 600_000;

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const phoneRaw = typeof body?.phone === "string" ? body.phone.trim() : "";
  const relation = typeof body?.relation === "string" ? body.relation : "TUTEUR";
  const photoUrl = typeof body?.photoUrl === "string" ? body.photoUrl : "";
  if (!orgId || !eleveId || !name || !phoneRaw) {
    return jsonError("orgId, eleveId, name et phone requis", 400);
  }
  if (!photoUrl.startsWith("data:image/") || photoUrl.length > MAX_PHOTO_CHARS) {
    return jsonError("Photo du tuteur obligatoire (dataURL image, 600 Ko max)", 400);
  }
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findUnique({ where: { id: eleveId } });
  if (!eleve || eleve.organisationId !== orgId) return jsonError("Élève introuvable", 404);

  const phone = normalizePhone(phoneRaw);
  const account = await db.user.findUnique({ where: { phone }, select: { id: true } });

  const tuteur = await db.tuteur.create({
    data: {
      eleveId,
      userId: account?.id ?? null,
      name,
      phone,
      relation: ["PERE", "MERE", "TUTEUR", "AUTRE"].includes(relation) ? relation : "TUTEUR",
      photoUrl,
      isPrimary: body?.isPrimary === true,
      peutRecuperer: body?.peutRecuperer === false ? false : true,
    },
  });

  return jsonOk(
    {
      tuteur: {
        id: tuteur.id,
        name: tuteur.name,
        phone: tuteur.phone,
        relation: relationLabel(tuteur.relation),
        isPrimary: tuteur.isPrimary,
        peutRecuperer: tuteur.peutRecuperer,
        hasAccount: Boolean(tuteur.userId),
        qrCode: `TUT-${tuteur.id}`,
      },
    },
    201
  );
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

  const tuteur = await db.tuteur.findUnique({ where: { id }, include: { eleve: { select: { organisationId: true } } } });
  if (!tuteur || tuteur.eleve.organisationId !== orgId) return jsonError("Tuteur introuvable", 404);

  await db.tuteur.delete({ where: { id } });
  return jsonOk({ id, deleted: true });
}
