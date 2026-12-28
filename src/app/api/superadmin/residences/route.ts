import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomChars(length: number) {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  }
  return out;
}

/** Code de rattachement lisible basé sur le nom : ex "PAL-4X9K2Q" (unique). */
async function generateJoinCode(name: string): Promise<string> {
  const stripped = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const base = (stripped.slice(0, 3) || "RES").padEnd(3, "X");
  for (let i = 0; i < 25; i++) {
    const code = `${base}-${randomChars(4)}`;
    const exists = await db.residence.findUnique({ where: { joinCode: code } });
    if (!exists) return code;
  }
  return `${base}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

async function getResidence(id: string) {
  return db.residence.findUnique({ where: { id }, include: { subscription: true } });
}

/** Liste des résidences avec compteurs et syndics. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const residences = await db.residence.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      housings: { select: { id: true } },
      users: { where: { role: "MANAGER" }, select: { id: true, name: true } },
      subscription: { select: { id: true, plan: true, status: true, endsAt: true } },
    },
  });

  const payload = residences.map((r) => ({
    id: r.id,
    name: r.name,
    neighborhood: r.neighborhood,
    address: r.address,
    joinCode: r.joinCode,
    status: r.status,
    subscription: r.subscription
      ? {
          plan: r.subscription.plan,
          status: r.subscription.status,
          endsAt: r.subscription.endsAt ? r.subscription.endsAt.toISOString() : null,
        }
      : null,
    logementsCount: r.housings.length,
    managers: r.users.map((u) => u.name),
  }));

  return jsonOk({ residences: payload });
}

/** Créer une résidence avec code de rattachement unique généré côté serveur. */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; neighborhood?: string; address?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const neighborhood = body.neighborhood?.trim();
  const address = body.address?.trim();
  if (!name || !neighborhood || !address) {
    return jsonError("Le nom, le quartier et l'adresse sont requis.");
  }
  if (name.length > 100) return jsonError("Le nom est trop long (100 caractères max).");

  const joinCode = await generateJoinCode(name);
  const residence = await db.residence.create({
    data: { name, neighborhood, address, joinCode },
  });

  return jsonOk(
    {
      ok: true,
      id: residence.id,
      joinCode: residence.joinCode,
    },
    201
  );
}

/** Modifier une résidence ou régénérer son code de rattachement. */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: {
    id?: string;
    name?: string;
    neighborhood?: string;
    address?: string;
    action?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id) return jsonError("Identifiant de la résidence manquant.");
  const residence = await getResidence(body.id);
  if (!residence) return jsonError("Résidence introuvable.", 404);

  if (body.action === "regenerate") {
    const joinCode = await generateJoinCode(residence.name);
    await db.residence.update({ where: { id: residence.id }, data: { joinCode } });
    return jsonOk({ ok: true, joinCode });
  }

  if (body.action === "suspend" || body.action === "activate") {
    const status = body.action === "suspend" ? "SUSPENDED" : "ACTIVE";
    await db.residence.update({ where: { id: residence.id }, data: { status } });
    if (body.action === "suspend") {
      // Déconnexion immédiate des utilisateurs de la résidence (staff + résidents).
      await db.session.deleteMany({
        where: {
          user: {
            OR: [
              { residenceId: residence.id },
              { memberships: { some: { logement: { residenceId: residence.id } } } },
            ],
          },
        },
      });
      if (residence.subscription) {
        await db.subscription.update({
          where: { id: residence.subscription.id },
          data: { status: "SUSPENDED" },
        });
      }
    } else if (residence.subscription) {
      await db.subscription.update({
        where: { id: residence.subscription.id },
        data: { status: "ACTIVE" },
      });
    }
    return jsonOk({ ok: true, status });
  }

  const name = body.name?.trim();
  const neighborhood = body.neighborhood?.trim();
  const address = body.address?.trim();
  if (!name || !neighborhood || !address) {
    return jsonError("Le nom, le quartier et l'adresse sont requis.");
  }

  await db.residence.update({
    where: { id: residence.id },
    data: { name, neighborhood, address },
  });
  return jsonOk({ ok: true });
}

/** Supprimer une résidence (bloquée si logements ou staff rattachés). */
export async function DELETE(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de la résidence manquant.");

  const residence = await getResidence(id);
  if (!residence) return jsonError("Résidence introuvable.", 404);

  const logements = await db.logement.count({ where: { residenceId: id } });
  if (logements > 0) {
    return jsonError(
      `Supprimez d'abord les logements (${logements} logement${logements > 1 ? "s" : ""} rattaché${logements > 1 ? "s" : ""}).`,
      400
    );
  }

  const staff = await db.user.count({ where: { residenceId: id, role: { in: ["GUARD", "MANAGER"] } } });
  if (staff > 0) {
    return jsonError(
      "Retirez d'abord les gardiens et syndics rattachés à cette résidence.",
      400
    );
  }

  // Sécurité : purge des comptes restants (résidents sans logement, comptes orphelins).
  const remainingUsers = await db.user.findMany({
    where: { residenceId: id },
    select: { id: true, phone: true },
  });
  const staffUserIds = remainingUsers.map((u) => u.id);
  const staffPhones = remainingUsers.map((u) => u.phone);

  await db.$transaction([
    db.notification.deleteMany({ where: { userId: { in: staffUserIds } } }),
    db.session.deleteMany({ where: { userId: { in: staffUserIds } } }),
    db.otpCode.deleteMany({ where: { phone: { in: staffPhones } } }),
    db.user.deleteMany({ where: { residenceId: id } }),
    db.subscription.deleteMany({ where: { residenceId: id } }),
    db.announcement.deleteMany({ where: { residenceId: id } }),
    db.report.deleteMany({ where: { residenceId: id } }),
    db.residence.delete({ where: { id } }),
  ]);

  return jsonOk({ ok: true });
}
