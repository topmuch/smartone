import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { requireResidentModule } from "@/core/modules";

async function resolveLogementFor(userId: string) {
  const memberships = await resolveResidentMemberships(userId);
  return memberships[0] ?? null;
}

/** GET /api/app/shopping — liste de courses du logement du résident. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "courses");
  if (moduleError) return moduleError;

  const membership = await resolveLogementFor(user.id);
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  const items = await db.shoppingItem.findMany({
    where: { logementId: membership.logementId },
    orderBy: [{ done: "asc" }, { createdAt: "asc" }],
  });
  return jsonOk({ items });
}

/** POST /api/app/shopping — ajoute un article. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "courses");
  if (moduleError) return moduleError;

  const membership = await resolveLogementFor(user.id);
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  let body: { name?: string; quantity?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const name = (body.name ?? "").trim();
  if (name.length < 2) {
    return jsonError("Indiquez l'article à acheter (2 caractères minimum).");
  }
  const quantity = Math.min(99, Math.max(1, Math.trunc(Number(body.quantity ?? 1)) || 1));

  const item = await db.shoppingItem.create({
    data: { logementId: membership.logementId, name, quantity },
  });
  return jsonOk({ ok: true, item }, 201);
}

/** PATCH /api/app/shopping — coche / décoche un article. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "courses");
  if (moduleError) return moduleError;

  const membership = await resolveLogementFor(user.id);
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  let body: { id?: string; done?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id || typeof body.done !== "boolean") {
    return jsonError("Article ou état manquant.");
  }

  const existing = await db.shoppingItem.findUnique({ where: { id: body.id } });
  if (!existing || existing.logementId !== membership.logementId) {
    return jsonError("Article introuvable dans votre logement.", 404);
  }

  const item = await db.shoppingItem.update({
    where: { id: body.id },
    data: { done: body.done },
  });
  return jsonOk({ ok: true, item });
}

/** DELETE /api/app/shopping?id=… — supprime un article. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "courses");
  if (moduleError) return moduleError;

  const membership = await resolveLogementFor(user.id);
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return jsonError("Identifiant de l'article manquant.");
  }

  const existing = await db.shoppingItem.findUnique({ where: { id } });
  if (!existing || existing.logementId !== membership.logementId) {
    return jsonError("Article introuvable dans votre logement.", 404);
  }

  await db.shoppingItem.delete({ where: { id } });
  return jsonOk({ ok: true, deletedId: id });
}
