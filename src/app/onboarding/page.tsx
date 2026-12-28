import { redirect } from "next/navigation";
import { Suspense } from "react";
import OnboardingClient from "./onboarding-client";
import { getSessionUser } from "@/lib/auth";

export const metadata = { title: "Rattacher mon logement" };

export default async function OnboardingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/onboarding");
  if (user.role !== "RESIDENT") {
    redirect("/login");
  }
  return (
    <Suspense>
      <OnboardingClient userName={user.name} />
    </Suspense>
  );
}
