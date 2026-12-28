import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { SERVICE_CATEGORIES } from "@/lib/constants";

/** GET /api/superadmin/services — médecins de la plateforme + comptes rattachables. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const [doctors, doctorAccounts] = await Promise.all([
    db.service.findMany({
      where: { category: SERVICE_CATEGORIES.DOCTOR },
      orderBy: { createdAt: "desc" },
    }),
    db.user.findMany({
      where: { role: { in: ["RESIDENT", "GUARD", "MANAGER"] } },
      select: { id: true, name: true, phone: true, role: true },
      orderBy: { name: "asc" },
      take: 200,
    }),
  ]);

  return jsonOk({
    doctors: doctors.map((d) => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      phone: d.phone,
      zone: d.zone,
      isOnDuty: d.isOnDuty,
      available: d.available,
      houseCall: d.houseCall,
      userId: d.userId,
    })),
    accounts: doctorAccounts,
  });
}

/** PUT /api/superadmin/services — met à jour un médecin de garde. */
export async function PUT(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: {
    id?: string;
    name?: string;
    specialty?: string;
    phone?: string;
    zone?: string;
    isOnDuty?: boolean;
    available?: boolean;
    houseCall?: boolean;
    userId?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id) return jsonError("Médecin manquant.");

  const doctor = await db.service.findUnique({ where: { id: body.id } });
  if (!doctor || doctor.category !== SERVICE_CATEGORIES.DOCTOR) return jsonError("Médecin introuvable.", 404);

  // Validation du compte rattaché (doit exister et ne pas être déjà médecin d'un autre service)
  let userId: string | null | undefined = undefined;
  if (body.userId !== undefined) {
    if (body.userId === null) {
      userId = null;
    } else {
      const account = await db.user.findUnique({ where: { id: body.userId }, select: { id: true } });
      if (!account) return jsonError("Compte SmartOne introuvable pour ce médecin.", 404);
      const taken = await db.service.findFirst({
        where: { userId: body.userId, id: { not: doctor.id } },
        select: { id: true },
      });
      if (taken) return jsonError("Ce compte est déjà rattaché à un autre médecin.");
      userId = body.userId;
    }
  }

  await db.service.update({
    where: { id: doctor.id },
    data: {
      name: body.name !== undefined ? body.name.trim().slice(0, 120) || doctor.name : doctor.name,
      specialty: body.specialty !== undefined ? body.specialty.trim().slice(0, 120) || null : doctor.specialty,
      phone: body.phone !== undefined ? body.phone.trim().slice(0, 30) || doctor.phone : doctor.phone,
      zone: body.zone !== undefined ? body.zone.trim().slice(0, 120) : doctor.zone,
      isOnDuty: body.isOnDuty !== undefined ? Boolean(body.isOnDuty) : doctor.isOnDuty,
      available: body.available !== undefined ? Boolean(body.available) : doctor.available,
      houseCall: body.houseCall !== undefined ? Boolean(body.houseCall) : doctor.houseCall,
      ...(userId !== undefined ? { userId } : {}),
    },
  });

  return jsonOk({ ok: true });
}

/** POST /api/superadmin/services — ajouter un médecin de garde. */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; specialty?: string; phone?: string; zone?: string; userId?: string | null };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const name = body.name?.trim();
  if (!name) return jsonError("Nom du médecin requis.");
  const phone = body.phone?.trim() || null;

  let userId: string | null = null;
  if (body.userId) {
    const account = await db.user.findUnique({ where: { id: body.userId }, select: { id: true } });
    if (!account) return jsonError("Compte SmartOne introuvable pour ce médecin.", 404);
    const taken = await db.service.findFirst({ where: { userId: body.userId }, select: { id: true } });
    if (taken) return jsonError("Ce compte est déjà rattaché à un autre médecin.");
    userId = body.userId;
  }

  const created = await db.service.create({
    data: {
      category: SERVICE_CATEGORIES.DOCTOR,
      name: name.slice(0, 120),
      phone: phone ?? "",
      zone: body.zone?.trim() || "Dakar",
      specialty: body.specialty?.trim() || null,
      houseCall: true,
      isOnDuty: true,
      available: true,
      verified: true,
      userId,
    },
  });
  return jsonOk({ ok: true, id: created.id }, 201);
}
