import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import PointerClient from "./pointer-client";

export const metadata = { title: "Pointer — Smart Business" };

/**
 * Page ouverte par le QR mural de la boutique (/business/pointer?u=<uniteId>).
 * Session obligatoire : l'employé non connecté est renvoyé au login puis
 * revient ici automatiquement (next=).
 */
export default async function BusinessPointerPage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; code?: string }>;
}) {
  const user = await getAuthorizedUser([]);
  const params = await searchParams;
  const target = `/business/pointer${params.u ? `?u=${params.u}` : params.code ? `?code=${params.code}` : ""}`;
  if (!user) redirect(`/login?next=${encodeURIComponent(target)}`);
  return <PointerClient initialU={params.u ?? null} initialCode={params.code ?? null} />;
}
