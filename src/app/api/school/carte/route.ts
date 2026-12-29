// ─────────────────────────────────────────────────────────────
// SCHOOL — Données de la carte élève QR (DIRECTEUR uniquement).
// GET ?eleveId → { eleve, classe, anneeScolaire, orgName, orgLogo, carteCode, qrUrl }
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const eleveId = new URL(request.url).searchParams.get("eleveId");
  if (!eleveId) return jsonError("eleveId requis", 400);

  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    include: {
      classe: { select: { id: true, name: true } },
      annee: { select: { label: true } },
      organisation: { select: { id: true, name: true, logo: true } },
      tuteurs: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, relation: true } },
    },
  });
  if (!eleve) return jsonError("Élève introuvable", 404);

  const { error: err } = await requireMembre(eleve.organisation.id, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  return jsonOk({
    eleve: {
      id: eleve.id,
      firstName: eleve.firstName,
      lastName: eleve.lastName,
      matricule: eleve.matricule,
      birthDate: eleve.birthDate,
      photoUrl: eleve.photoUrl,
      carteCode: eleve.carteCode,
      statut: eleve.statut,
    },
    classe: eleve.classe,
    anneeScolaire: eleve.annee?.label ?? null,
    orgId: eleve.organisation.id,
    orgName: eleve.organisation.name,
    orgLogo: eleve.organisation.logo,
    carteCode: eleve.carteCode,
    qrUrl: `/e/${eleve.carteCode}`,
    // QR tuteurs imprimables : « TUT-<tuteurId> » (scan vigile pour finaliser une sortie)
    tuteurs: eleve.tuteurs.map((t) => ({ id: t.id, name: t.name, relation: t.relation, qrCode: `TUT-${t.id}` })),
  });
}
