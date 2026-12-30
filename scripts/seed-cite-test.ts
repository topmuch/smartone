/**
 * Données de test bloc 3 — Smart Cité :
 *   Residence + Villa 12 + propriétaire Diallo + conjointe + enfant (11 ans)
 *   + nounou (personnel de maison) + gardien + syndic.
 * Mots de passe : « test1234 » pour tous les comptes @test.smartone.
 * Idempotent : réutilise les comptes existants (upsert par email).
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/passwords";

const db = new PrismaClient();

const PASSWORD = "test1234";

async function upsertUser(p: {
  email: string;
  name: string;
  phone: string;
  role: string;
  civility?: string;
  residenceId?: string;
}) {
  const existing = await db.user.findUnique({ where: { email: p.email } });
  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        name: p.name,
        role: p.role,
        civility: p.civility ?? existing.civility,
        residenceId: p.residenceId ?? existing.residenceId,
        isVerified: true,
      },
    });
    return db.user.findUnique({ where: { email: p.email } });
  }
  const passwordHash = await hashPassword(PASSWORD);
  return db.user.create({
    data: {
      email: p.email,
      name: p.name,
      phone: p.phone,
      role: p.role,
      civility: p.civility,
      residenceId: p.residenceId,
      passwordHash,
      isVerified: true,
    },
  });
}

async function main() {
  const passwordHash = await hashPassword(PASSWORD);

  // Résidence
  let residence = await db.residence.findFirst({ where: { name: "Almadies Riviera" } });
  if (!residence) {
    residence = await db.residence.create({
      data: {
        name: "Almadies Riviera",
        neighborhood: "Almadies",
        address: "Route des Almadies, Dakar",
        joinCode: `RIV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      },
    });
  }

  // Gardien + Syndic rattachés à la résidence
  const gardien = await upsertUser({
    email: "gardien@test.smartone",
    name: "Omar Guèye (Guérite)",
    phone: "+221770000101",
    role: "GUARD",
    residenceId: residence.id,
  });
  const syndic = await upsertUser({
    email: "syndic@test.smartone",
    name: "Awa Sène (Syndic)",
    phone: "+221770000102",
    role: "MANAGER",
    residenceId: residence.id,
  });

  // Villa 12
  let logement = await db.logement.findFirst({ where: { name: "Villa 12", residenceId: residence.id } });
  if (!logement) {
    logement = await db.logement.create({
      data: {
        residenceId: residence.id,
        name: "Villa 12",
        type: "VILLA",
        qrHouseCode: `MAISON-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
        ownerName: "Mamadou Diallo",
        ownerPhone: "+221770000103",
        ownerEmail: "diallo@test.smartone",
      },
    });
  }

  // Famille Diallo
  const papa = await upsertUser({
    email: "diallo@test.smartone",
    name: "Mamadou Diallo",
    phone: "+221770000103",
    role: "RESIDENT",
    civility: "MR",
  });
  const maman = await upsertUser({
    email: "awa.diallo@test.smartone",
    name: "Awa Diallo",
    phone: "+221770000104",
    role: "RESIDENT",
    civility: "MME",
  });
  const enfant = await upsertUser({
    email: "fatima.diallo@test.smartone",
    name: "Fatima Diallo",
    phone: "+221770000105",
    role: "RESIDENT",
    civility: "MME",
  });
  const nounou = await upsertUser({
    email: "nounou.fatou@test.smartone",
    name: "Nounou Fatou",
    phone: "+221770000106",
    role: "RESIDENT",
    civility: "MME",
  });

  // Rattachements au logement
  const links: Array<[string, string, boolean, string]> = [
    [papa.id, "RESIDENT", true, "principal"],
    [maman.id, "CONJOINT", false, "conjoint"],
    [enfant.id, "ENFANT", false, "enfant"],
    [nounou.id, "PERSONNEL", false, "personnel"],
  ];
  for (const [userId, type, isPrimary] of links) {
    const existing = await db.logementMember.findUnique({
      where: { userId_logementId: { userId, logementId: logement.id } },
    });
    const data = {
      type,
      isPrimary,
      // L'enfant a 11 ans → sortie seule bloquée tant que le parent ne l'autorise pas.
      ...(userId === enfant.id ? { dateNaissance: new Date("2014-05-10T00:00:00") } : {}),
    };
    if (existing) {
      await db.logementMember.update({ where: { id: existing.id }, data });
    } else {
      await db.logementMember.create({ data: { userId, logementId: logement.id, ...data } });
    }
  }

  console.log(JSON.stringify({
    residenceId: residence.id,
    logementId: logement.id,
    users: {
      gardien: { email: "gardien@test.smartone", id: gardien?.id },
      syndic: { email: "syndic@test.smartone", id: syndic?.id },
      papa: { email: "diallo@test.smartone", id: papa?.id },
      enfant: { email: "fatima.diallo@test.smartone", id: enfant?.id },
    },
    enfantQrPayload: enfant ? `SMART1|M:${enfant.id}` : null,
    password: PASSWORD,
  }, null, 2));

  // Le hash est généré ici uniquement pour montrer la cohérence du seed.
  void passwordHash;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
