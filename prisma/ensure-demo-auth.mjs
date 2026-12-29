/**
 * Synchronise les identifiants de démonstration (email + mot de passe) sur la base
 * au démarrage du conteneur. Utile pour les volumes créés avant l'introduction
 * de la connexion email + mot de passe :
 *   - le compte démo existe déjà → on complète son email et son mot de passe
 *     UNIQUEMENT s'il n'en possède pas encore (jamais d'écrasement d'un mot de
 *     passe choisi par l'habitant) ;
 *   - le compte n'existe pas → création minimale (rôle correct, vérifié).
 * Idempotent : peut tourner à chaque démarrage sans effet de bord.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

// Les mêmes comptes que sur l'écran de connexion et prisma/seed.ts.
const DEMO_ACCOUNTS = [
  { phone: "+221770000000", name: "Super Admin SmartOne", email: "admin@smartone.pro", password: "Admin2026!", role: "SUPERADMIN", civility: null },
  { phone: "+221771234567", name: "Moussa Diagne", email: "syndic.almadies@smartone.pro", password: "Syndic2026!", role: "MANAGER", civility: "MR" },
  { phone: "+221775550000", name: "Cheikh Ndiaye", email: "gardien.almadies@smartone.pro", password: "Gardien2026!", role: "GUARD", civility: "MR" },
  { phone: "+221776000000", name: "Awa Ndiaye", email: "resident@smartone.pro", password: "Resident2026!", role: "RESIDENT", civility: "MME" },
];

const ROUNDS = 10;

async function main() {
  let synced = 0;
  let created = 0;
  for (const account of DEMO_ACCOUNTS) {
    const passwordHash = await bcrypt.hash(account.password, ROUNDS);

    let user = await db.user.findUnique({ where: { phone: account.phone } });
    if (!user) {
      const emailTaken = await db.user.findUnique({ where: { email: account.email } });
      if (emailTaken) continue; // l'email appartient à un autre compte — on ne touche à rien
      user = await db.user.create({
        data: {
          phone: account.phone,
          name: account.name,
          email: account.email,
          role: account.role,
          civility: account.civility,
          isVerified: true,
          passwordHash,
        },
      });
      created++;
      console.log(`[demo-auth] compte créé : ${account.email} (${account.role})`);
      continue;
    }

    // Civilité pour l'accueil vocal à la guérite (ne surcharge jamais une valeur choisie).
    if (account.civility && !user.civility) {
      await db.user.update({ where: { id: user.id }, data: { civility: account.civility } });
      user.civility = account.civility;
    }

    if (user.passwordHash) continue; // mot de passe déjà défini — on ne l'écrase jamais

    const emailTaken = user.email !== account.email
      ? await db.user.findUnique({ where: { email: account.email } })
      : null;
    if (emailTaken) continue;

    await db.user.update({
      where: { id: user.id },
      data: { email: account.email, passwordHash },
    });
    synced++;
    console.log(`[demo-auth] identifiants ajoutés : ${account.email} (${account.role})`);
  }
  console.log(`[demo-auth] terminé — ${synced} compte(s) complété(s), ${created} créé(s)`);
}

main()
  .catch((e) => {
    console.error("[demo-auth] erreur :", e.message);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
