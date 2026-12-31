import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import VisiteursClient from "./visiteurs-client";

export const metadata = { title: "Registre des visiteurs" };

/** Registre des visiteurs sans smartphone : enregistrement + validation propriétaire. */
export default async function GuardVisiteursPage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard/visiteurs");

  const residenceId = user.residenceId;
  // Le layout affiche déjà la carte "Aucune résidence affectée" dans ce cas.
  if (!residenceId) return null;

  const logements = await db.logement.findMany({
    where: { residenceId, qrSuspended: false },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return <VisiteursClient logements={logements} />;
}
