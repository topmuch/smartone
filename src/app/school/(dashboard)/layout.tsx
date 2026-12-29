import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { ProShell } from "@/components/smartone/ProShell";

/** Coquille directorat école : sidebar type syndic. Le rôle (directeur/enseignant)
 *  reste vérifié côté client par chaque page via /api/core/organisations. */
export default async function SchoolDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school");

  return (
    <ProShell product="school" userName={user.name}>
      {children}
    </ProShell>
  );
}
