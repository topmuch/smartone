"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Globe, Loader2, Mail, SendHorizonal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { EmailSettings, SeoSettings } from "@/lib/settings";

export function SettingsClient({
  seo,
  email,
  emailConfigured,
}: {
  seo: SeoSettings;
  email: EmailSettings;
  emailConfigured: boolean;
}) {
  const router = useRouter();
  const [seoForm, setSeoForm] = useState(seo);
  const [emailForm, setEmailForm] = useState(email);
  const [notificationsOn, setNotificationsOn] = useState(email.notificationsEnabled);
  const [savingSeo, setSavingSeo] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);

  async function saveSeo() {
    setSavingSeo(true);
    const res = await fetch("/api/superadmin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section: "seo", data: seoForm }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    setSavingSeo(false);
    if (!res.ok) {
      toast.error((json.error as string) ?? "Échec de l'enregistrement");
      return;
    }
    toast.success("Paramètres SEO enregistrés. Appliqués au site et aux partages.");
    router.refresh();
  }

  async function saveEmail() {
    setSavingEmail(true);
    const res = await fetch("/api/superadmin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        section: "email",
        data: { ...emailForm, notificationsEnabled: notificationsOn },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    setSavingEmail(false);
    if (!res.ok) {
      toast.error((json.error as string) ?? "Échec de l'enregistrement");
      return;
    }
    toast.success("Paramètres email enregistrés.");
    router.refresh();
  }

  async function sendTest() {
    const to = testTo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      toast.error("Entrez une adresse email de test valide.");
      return;
    }
    setTesting(true);
    const res = await fetch("/api/superadmin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    setTesting(false);
    if (!res.ok) {
      toast.error((json.error as string) ?? "Échec de l'envoi");
      return;
    }
    toast.success(`Email de test envoyé à ${to}. Vérifiez la boîte de réception.`);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Paramètres</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Référencement du site public et configuration des notifications email.
        </p>
      </div>

      {/* SEO */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-emerald-600" />
            Paramètres SEO
          </CardTitle>
          <CardDescription>
            Titre et description affichés dans Google et lors des partages sur les réseaux sociaux.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="seo-title">Titre du site</Label>
            <Input
              id="seo-title"
              value={seoForm.siteTitle}
              maxLength={120}
              onChange={(e) => setSeoForm({ ...seoForm, siteTitle: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">{seoForm.siteTitle.length}/120 caractères</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="seo-desc">Description (meta description)</Label>
            <textarea
              id="seo-desc"
              className="flex min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={seoForm.siteDescription}
              maxLength={400}
              onChange={(e) => setSeoForm({ ...seoForm, siteDescription: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">{seoForm.siteDescription.length}/400 caractères</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="seo-keywords">Mots-clés (séparés par des virgules)</Label>
            <Input
              id="seo-keywords"
              placeholder="résidence Dakar, QR accès, syndic…"
              value={seoForm.keywords}
              onChange={(e) => setSeoForm({ ...seoForm, keywords: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="seo-og">Image de partage (URL Open Graph)</Label>
            <Input
              id="seo-og"
              placeholder="https://…/smartone-cover.jpg"
              value={seoForm.ogImage}
              onChange={(e) => setSeoForm({ ...seoForm, ogImage: e.target.value })}
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={saveSeo} disabled={savingSeo} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {savingSeo ? "Enregistrement…" : "Enregistrer le SEO"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Email */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-emerald-600" />
            Paramètres email &amp; notifications
          </CardTitle>
          <CardDescription>
            Serveur SMTP utilisé pour l&apos;envoi des codes de connexion et des notifications.
            {emailConfigured ? " SMTP actuellement configuré." : " SMTP non configuré."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="m-host">Hôte SMTP</Label>
              <Input
                id="m-host"
                placeholder="smtp.gmail.com"
                value={emailForm.host}
                onChange={(e) => setEmailForm({ ...emailForm, host: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="m-port">Port</Label>
              <Input
                id="m-port"
                type="number"
                placeholder="587"
                value={String(emailForm.port)}
                onChange={(e) => setEmailForm({ ...emailForm, port: Number(e.target.value) || 587 })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="m-user">Utilisateur SMTP</Label>
              <Input
                id="m-user"
                placeholder="notifications@smartone.pro"
                value={emailForm.user}
                onChange={(e) => setEmailForm({ ...emailForm, user: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="m-pass">Mot de passe / App password</Label>
              <Input
                id="m-pass"
                type="password"
                placeholder={emailConfigured ? "******** (inchangé)" : "mot de passe"}
                value={emailForm.password}
                onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="m-from">Email d&apos;expédition</Label>
              <Input
                id="m-from"
                placeholder="no-reply@smartone.pro"
                value={emailForm.fromEmail}
                onChange={(e) => setEmailForm({ ...emailForm, fromEmail: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="m-fromname">Nom d&apos;expédition</Label>
              <Input
                id="m-fromname"
                placeholder="SmartOne"
                value={emailForm.fromName}
                onChange={(e) => setEmailForm({ ...emailForm, fromName: e.target.value })}
              />
            </div>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <p className="text-sm font-semibold">Notifications email</p>
              <p className="text-xs text-muted-foreground">
                Envoie les codes OTP et les alertes importantes par email, en complément du SMS.
              </p>
            </div>
            <Switch checked={notificationsOn} onCheckedChange={setNotificationsOn} aria-label="Notifications email" />
          </div>
          <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2 sm:w-64">
              <Label htmlFor="m-test">Email de test</Label>
              <Input
                id="m-test"
                type="email"
                placeholder="vous@exemple.com"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={sendTest} disabled={testing}>
                {testing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <SendHorizonal className="mr-1.5 h-4 w-4" />}
                Envoyer un test
              </Button>
              <Button onClick={saveEmail} disabled={savingEmail} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {savingEmail ? "Enregistrement…" : "Enregistrer l'email"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
