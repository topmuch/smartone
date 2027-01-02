import { redirect } from "next/navigation";

export const metadata = { title: "Partenaires — Administration" };

/** Les partenaires sont désormais un onglet de la rubrique « Modules » —
 *  cette ancienne URL redirige vers cet onglet. */
export default function SuperAdminPartenairesPage() {
  redirect("/superadmin/modules?tab=partenaires");
}
