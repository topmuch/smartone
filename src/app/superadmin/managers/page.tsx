import { redirect } from "next/navigation";

export const metadata = { title: "Gestionnaires — Administration" };

/** Les gestionnaires (syndics) sont désormais un onglet de la rubrique
 *  « Résidences » — cette ancienne URL redirige vers cet onglet. */
export default function SuperAdminManagersPage() {
  redirect("/superadmin?tab=gestionnaires");
}
