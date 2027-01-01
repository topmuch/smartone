import { redirect } from "next/navigation";

export const metadata = { title: "Conciergerie — Administration" };

/** La conciergerie est désormais un onglet de la rubrique « Modules » —
 *  cette ancienne URL redirige vers cet onglet. */
export default function SuperAdminConciergePage() {
  redirect("/superadmin/modules?tab=conciergerie");
}
