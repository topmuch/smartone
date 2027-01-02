import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import CarteClient from "./carte-client";

export const metadata = {
  title: "Smart School — Carte scolaire",
};

/** Carte scolaire imprimable : session vérifiée côté serveur, rôle directeur côté API. */
export default async function CarteElevePage({ params }: { params: Promise<{ eleveId: string }> }) {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school");
  const { eleveId } = await params;
  return <CarteClient eleveId={eleveId} />;
}
