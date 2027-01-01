// ─────────────────────────────────────────────────────────────
// Smart Business — AUTO-INSCRIPTION DU PATRON (petites boutiques)
// POST { boutiqueName, name, phone, email, password }
// Le patron crée lui-même sa boutique sur la plateforme, sans passer
// par le superadmin : compte + organisation BUSINESS + adhésion PATRON
// + première boutique (QR mural BQE-…). Session ouverte directement,
// MAIS l'organisation naît au statut PENDING : tout l'espace reste en
// attente jusqu'à la validation du superadmin (voir requireMembre).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { checkIdentityConflict } from "@/core/credentials";
import { hashPassword, normalizeEmail, validatePasswordStrength } from "@/lib/passwords";
import { formatNomPropre, normalizePhone } from "@/lib/utils";
import { createSession } from "@/lib/auth";

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomChars(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  }
  return out;
}

/** Horaire par défaut d'une petite boutique : lundi → samedi, 8h – 18h. */
function horaireDefaut(): Record<string, { openHour: number; closeHour: number }> {
  const out: Record<string, { openHour: number; closeHour: number }> = {};
  for (const d of ["1", "2", "3", "4", "5", "6"]) out[d] = { openHour: 8, closeHour: 18 };
  return out;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const boutiqueName = typeof body?.boutiqueName === "string" ? body.boutiqueName.trim() : "";
  // Nom forcé au format propre : « fATOU nIANG » devient « FATOU NIANG ».
  const name = formatNomPropre(typeof body?.name === "string" ? body.name : "");
  const email = normalizeEmail(typeof body?.email === "string" ? body.email : "");
  const password = typeof body?.password === "string" ? body.password : "";

  if (boutiqueName.length < 2) return jsonError("Le nom de la boutique est requis", 400);
  if (name.length < 2) return jsonError("Votre nom complet est requis", 400);

  const phone = normalizePhone(typeof body?.phone === "string" ? body.phone : "");
  if (!/^\+\d{8,15}$/.test(phone)) return jsonError("Numéro de téléphone invalide (ex. 77 123 45 67)", 400);
  if (!email) return jsonError("Adresse email invalide — elle servira d'identifiant de connexion", 400);
  const passwordError = validatePasswordStrength(password);
  if (passwordError) return jsonError(passwordError, 400);

  // Règles d'identité de la plateforme : jamais de fusion silencieuse.
  const conflict = await checkIdentityConflict(phone, email);
  if (conflict) return jsonError(conflict, 409);

  const byEmail = await db.user.findUnique({ where: { email } });
  if (byEmail?.passwordHash) {
    return jsonError("Un compte existe déjà avec cet email — connectez-vous depuis la page de connexion.", 409);
  }

  // Transaction : compte + organisation + adhésion PATRON + première boutique.
  const passwordHash = await hashPassword(password);
  const result = await db.$transaction(async (tx) => {
    let user = byEmail;
    if (user) {
      // Compte pré-créé (par une école, une résidence…) mais jamais activé :
      // l'auto-inscription fixe le mot de passe choisi et complète le nom.
      user = await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, ...(name !== user.name ? { name } : {}) },
      });
    } else {
      user = await tx.user.create({
        // MEMBRE : compte Smart Business (patron) — jamais un « RESIDENT »
        // fantôme : le rôle cité ne s'applique qu'aux comptes de résidence.
        data: { phone, name, email, passwordHash, role: "MEMBRE", isVerified: true },
      });
    }

    const organisation = await tx.organisation.create({
      data: {
        name: boutiqueName,
        type: "BUSINESS",
        // Auto-inscription : la boutique attend la validation du superadmin
        // avant que l'espace commerce ne devienne opérationnel.
        status: "PENDING",
        config: JSON.stringify({ alertes: { absenceMinute: 15 } }),
      },
    });
    await tx.membreOrganisation.create({
      data: { organisationId: organisation.id, userId: user.id, role: "PATRON" },
    });
    const boutique = await tx.unite.create({
      data: {
        organisationId: organisation.id,
        type: "BOUTIQUE",
        name: boutiqueName,
        code: `BQE-${randomChars(6)}`,
        details: JSON.stringify({ lat: null, lng: null, rayonM: 150, horaireParJour: horaireDefaut() }),
      },
    });
    return { user, organisation, boutique };
  });

  await createSession(result.user.id);

  return jsonOk(
    {
      organisation: { id: result.organisation.id, name: result.organisation.name, status: result.organisation.status },
      boutique: { id: result.boutique.id, name: result.boutique.name, code: result.boutique.code },
    },
    201
  );
}
