// ─────────────────────────────────────────────────────────────
// SCHOOL — Tuteurs (personnes autorisées à récupérer). DIRECTEUR uniquement.
// POST   {orgId, eleveId, name, phone, relation, photoUrl (obligatoire), isPrimary?, peutRecuperer?, email?, confirmReuse?}
//        → compte créé au besoin : l'EMAIL DU PARENT fourni devient son
//          identifiant de connexion (sinon identifiant généré
//          prenom.nom@smartone.pro) ; le numéro fonctionne aussi à la
//          connexion ; mot de passe lisible à partager par WhatsApp
//        → appartenance PARENT de l'école
//        → QR tuteur : « TUT-<tuteurId> »
//        → Garde-fous numéro : MAX_TUTEURS_PAR_NUMERO fiches max par numéro ;
//          numéro déjà titulaire d'un compte → 409 needsConfirmation
//          (rattachement uniquement après confirmation explicite confirmReuse)
// DELETE ?orgId&id
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { resolveOrCreateAccount } from "@/core/credentials";
import { MAX_TUTEURS_PAR_NUMERO, relationLabel } from "@/core/school";
import { normalizePhone } from "@/lib/utils";
import { normalizeEmail } from "@/lib/passwords";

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

  // Garde-fou numéro (anti « tous les parents dans un même compte ») : un
  // numéro ne peut couvrir que MAX fiches tuteur — au-delà, refus explicite.
  const fichesMemeNumero = await db.tuteur.count({ where: { phone } });
  if (fichesMemeNumero >= MAX_TUTEURS_PAR_NUMERO) {
    return jsonError(
      `Ce numéro est déjà présent sur ${fichesMemeNumero} fiches tuteur (maximum ${MAX_TUTEURS_PAR_NUMERO}). Deux parents différents doivent avoir des numéros différents — vérifiez la saisie.`,
      400
    );
  }

  // Rattachement JAMAIS silencieux : si le numéro correspond à un compte
  // existant, le directeur doit confirmer qu'il s'agit de la même personne
  // (ex : même parent pour 2 enfants) → relancer avec confirmReuse: true.
  const compteNumero = await db.user.findUnique({
    where: { phone },
    select: { id: true, name: true, email: true },
  });
  if (compteNumero && body?.confirmReuse !== true) {
    return jsonOk(
      {
        error: `Le numéro ${phone} appartient déjà au compte de ${compteNumero.name} (${compteNumero.email ?? "sans identifiant email"}). S'agit-il de la même personne ?`,
        needsConfirmation: { name: compteNumero.name, login: compteNumero.email ?? phone },
      },
      409
    );
  }

  // Email du parent (optionnel) : s'il est fourni, il devient l'identifiant de
  // connexion du compte (au lieu de l'identifiant généré). Un compte existant
  // avec le même email est refusé avec un message explicite (jamais de fusion).
  const email = body?.email && typeof body.email === "string" && body.email.trim()
    ? normalizeEmail(body.email)
    : null;
  if (body?.email && typeof body.email === "string" && body.email.trim() && !email) {
    return jsonError("Adresse email invalide.", 400);
  }

  // Identité : compte réutilisé ou créé avec identifiants générés, puis
  // rattaché comme PARENT de l'école (espace /school/parent).
  const resolution = await resolveOrCreateAccount({
    name,
    phone,
    email,
    isVerifiedOnCreate: false,
    roleOnCreate: "MEMBRE",
  });
  if (!resolution.ok) {
    return jsonError(resolution.message, resolution.status);
  }
  await db.membreOrganisation
    .upsert({
      where: { organisationId_userId: { organisationId: orgId, userId: resolution.user.id } },
      create: { organisationId: orgId, userId: resolution.user.id, role: "PARENT" },
      update: { status: "ACTIVE" },
    })
    .catch(() => undefined);

  const tuteur = await db.tuteur.create({
    data: {
      eleveId,
      userId: resolution.user.id,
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
        hasAccount: true,
        qrCode: `TUT-${tuteur.id}`,
      },
      // Identifiants générés (nouveau compte sans mot de passe) — à transmettre
      // au parent par WhatsApp. null si le compte existait déjà avec un mot de passe.
      credentials: resolution.credentials,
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
