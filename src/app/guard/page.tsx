import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ScanClient from "./scan-client";

export const metadata = {
  title: "Scanner",
};

/** Écran principal de la guérite : scan QR + saisie manuelle. */
export default async function GuardScanPage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard");

  const residence = user.residenceId
    ? await db.residence.findUnique({ where: { id: user.residenceId }, select: { name: true, logo: true } })
    : null;

  // Le layout affiche déjà la carte "Aucune résidence affectée" dans ce cas.
  if (!residence) return null;

  return <ScanClient residenceName={residence.name} residenceLogo={residence.logo} />;
}
