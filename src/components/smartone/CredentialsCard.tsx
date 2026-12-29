"use client";

// ─────────────────────────────────────────────────────────────
// Carte d'identifiants générés — affichée UNE fois après création de compte.
// Partage : WhatsApp (wa.me), email (mailto), copie 1-clic.
// Le mot de passe n'est jamais re-affiché ensuite (seul le hash est stocké).
// ─────────────────────────────────────────────────────────────
import { useState } from "react";
import { Check, Copy, KeyRound, Mail, MessageCircle, User } from "lucide-react";
import { Button } from "@/components/ui/button";

export type CredentialsEntry = {
  name: string;
  roleLabel: string;
  phone?: string | null;
  email?: string | null;
  /** null = compte existant, mot de passe déjà défini (conservé). */
  credentials: { login: string; password: string } | null;
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 gap-1.5"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard indisponible */
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copié" : label}
    </Button>
  );
}

function whatsappUrl(phone: string | null | undefined, text: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function CredentialsCard({
  entry,
  space,
  url,
}: {
  entry: CredentialsEntry;
  /** Espace produit : "Smart School — École Al Azhar", "résidence Les Almadies"... */
  space: string;
  url?: string;
}) {
  const loginUrl = url ?? "https://smartone.qrtags.pro/login";
  const message = [
    `Bonjour ${entry.name}, voici vos identifiants SmartOne (${space}) :`,
    ``,
    `Identifiant : ${entry.credentials?.login ?? entry.email}`,
    ...(entry.credentials ? [`Mot de passe : ${entry.credentials.password}`] : []),
    ``,
    `Connexion : ${loginUrl}`,
    `Changez votre mot de passe depuis votre profil après la première connexion.`,
  ].join("\n");
  const wa = whatsappUrl(entry.phone, message);

  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-medium">
          {entry.name}
          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {entry.roleLabel}
          </span>
        </p>
      </div>

      {entry.credentials ? (
        <div className="space-y-1.5 rounded-md bg-muted/50 p-2.5 font-mono text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="break-all">{entry.credentials.login}</span>
          </p>
          <p className="flex flex-wrap items-center gap-2">
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="break-all">{entry.credentials.password}</span>
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Compte existant — identifiant&nbsp;: <span className="font-mono">{entry.email}</span>.
          Le mot de passe déjà défini est conservé.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {entry.credentials && (
          <CopyButton value={`${entry.credentials.login} / ${entry.credentials.password}`} label="Copier" />
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer">
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5">
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </Button>
          </a>
        )}
        <a
          href={`mailto:?subject=${encodeURIComponent("Vos identifiants SmartOne")}&body=${encodeURIComponent(message)}`}
        >
          <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5">
            <Mail className="h-3.5 w-3.5" /> Email
          </Button>
        </a>
      </div>
    </div>
  );
}

/** Liste d'identifiants (plusieurs responsables créés d'un coup). */
export function CredentialsList({
  entries,
  space,
  url,
}: {
  entries: CredentialsEntry[];
  space: string;
  url?: string;
}) {
  return (
    <div className="space-y-2">
      {entries.map((e, i) => (
        <CredentialsCard key={`${e.name}-${i}`} entry={e} space={space} url={url} />
      ))}
    </div>
  );
}
