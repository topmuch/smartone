import { redirect } from "next/navigation";
import { BadgeCheck, Building2, Info, KeyRound, Smartphone } from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { memberQrPayload } from "@/lib/qr";
import { QrDownloadButton, QrImage } from "@/components/smartone/QrImage";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MEMBER_TYPE_LABELS } from "@/lib/constants";
import { formatPhone } from "@/lib/utils";
import { LogoutButton, NotificationPermissionButton, PasswordSetupForm } from "./profile-client";

export default async function ProfilePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });

  const qrValue = memberQrPayload(user.id);
  const qrFilename = `qr-personnel-${user.name.replace(/\s+/g, "-").toLowerCase()}.png`;

  const account = await db.user.findUnique({
    where: { id: user.id },
    select: { email: true, passwordHash: true },
  });

  return (
    <div className="flex flex-col gap-4">
      {/* Carte profil */}
      <section className="rounded-2xl bg-[#052a1f] p-5 text-emerald-50 shadow-md" aria-labelledby="profile-title">
        <div className="flex items-center gap-4">
          <UserAvatar name={user.name} photo={user.photo} color={colorForId(user.id)} className="h-16 w-16 border-2 border-emerald-300/40 text-lg" />
          <div className="min-w-0">
            <h1 id="profile-title" className="truncate text-xl font-bold tracking-tight">
              {user.name}
            </h1>
            <p className="text-sm text-emerald-200">{formatPhone(user.phone)}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge className="border-emerald-300/30 bg-emerald-400/15 text-emerald-100">Résident</Badge>
              {user.isVerified && (
                <Badge className="border-amber-300/40 bg-amber-400/20 text-amber-200">
                  <BadgeCheck className="mr-1 h-3 w-3" aria-hidden="true" /> Compte vérifié
                </Badge>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* QR personnel */}
      <Card>
        <CardHeader className="items-center pb-2 text-center">
          <CardTitle className="flex items-center justify-center gap-2 text-base">
            <Smartphone className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Mon QR personnel
          </CardTitle>
          <CardDescription>Votre identité d&apos;accès à la résidence</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3">
          <div className="rounded-2xl border border-border bg-white p-3 shadow-sm">
            <QrImage value={qrValue} size={220} />
          </div>
          <QrDownloadButton value={qrValue} filename={qrFilename} />
          <p className="text-center text-xs text-muted-foreground">
            Montrez ce QR au gardien à chaque entrée et sortie de la résidence.
          </p>
        </CardContent>
      </Card>

      {/* Rattachements */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Mes rattachements
          </CardTitle>
          <CardDescription>Vos logements et rôles dans chaque résidence</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {memberships.length === 0 && (
            <p className="text-sm text-muted-foreground">Aucun rattachement. Rejoignez une résidence pour commencer.</p>
          )}
          {memberships.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {m.logement.name}
                  {m.isPrimary && (
                    <Badge className="ml-2 border-emerald-200 bg-emerald-100 text-[10px] text-emerald-800">Principal</Badge>
                  )}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {m.logement.residence.name} · {m.logement.residence.neighborhood}
                </p>
              </div>
              <Badge variant="secondary" className="shrink-0">
                {MEMBER_TYPE_LABELS[m.type] ?? "Membre"}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Connexion email + mot de passe */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Connexion par email
          </CardTitle>
          <CardDescription>
            {account?.passwordHash
              ? "Vos identifiants email + mot de passe sont actifs."
              : "Activez un email et un mot de passe pour vous connecter sans SMS."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordSetupForm initialEmail={account?.email ?? null} hasPassword={Boolean(account?.passwordHash)} />
        </CardContent>
      </Card>

      {/* Notifications navigateur */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Info className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Alertes
          </CardTitle>
          <CardDescription>Recevez les alertes « enfant rentré » et alertes sécurité</CardDescription>
        </CardHeader>
        <CardContent>
          <NotificationPermissionButton />
        </CardContent>
      </Card>

      {/* Déconnexion */}
      <Card>
        <CardContent className="p-4">
          <LogoutButton />
        </CardContent>
      </Card>
    </div>
  );
}
