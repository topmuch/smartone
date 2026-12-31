"use client";

// ─────────────────────────────────────────────────────────────
// Carte d'identifiants générés — affichée UNE fois après création de compte.
// Partage : WhatsApp (wa.me), email (mailto), copie 1-clic.
// Le mot de passe n'est jamais re-affiché ensuite (seul le hash est stocké).
// ─────────────────────────────────────────────────────────────
import { useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Mail, MessageCircle, Phone, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/utils";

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

/** Bloc identifiants avec bascule afficher / masquer (le mot de passe se masque à l'écran). */
function CredentialsBlock({ credentials }: { credentials: { login: string; password: string } }) {
  const [visible, setVisible] = useState(true);
  return (
    <div className="space-y-1.5 rounded-md bg-muted/50 p-2.5 font-mono text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="break-all">{credentials.login}</span>
      </p>
      <p className="flex flex-wrap items-center gap-2">
        <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="break-all">{visible ? credentials.password : "••••••••••"}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto h-7 gap-1 px-2 font-sans text-xs"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {visible ? "Masquer" : "Afficher"}
        </Button>
      </p>
    </div>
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
    `Identifiant : ${entry.credentials?.login ?? entry.email}${entry.phone ? ` (ou votre numéro ${formatPhone(entry.phone)})` : ""}`,
    ...(entry.credentials ? [`Mot de passe : ${entry.credentials.password}`] : []),
    ``,
    `Connexion : ${loginUrl}`,
    ...(entry.phone ? [`Vous pouvez vous connecter avec cet identifiant OU directement avec votre numéro de téléphone ${formatPhone(entry.phone)}.`] : []),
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
        <CredentialsBlock credentials={entry.credentials} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Compte existant — identifiant&nbsp;: <span className="font-mono">{entry.email}</span>.
          Le mot de passe déjà défini est conservé.
        </p>
      )}

      {entry.phone && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Phone className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            Connexion possible avec cet identifiant <span className="font-medium">ou directement avec le numéro du compte&nbsp;: {formatPhone(entry.phone)}</span> — aucune adresse email personnelle n&apos;est requise.
          </span>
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
