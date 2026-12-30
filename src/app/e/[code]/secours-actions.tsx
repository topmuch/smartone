"use client";

// ─────────────────────────────────────────────────────────────
// Fiche de secours (hors horaires scolaires) — actions client :
// WhatsApp prérempli + transmission volontaire de la position.
// La géolocalisation n'est JAMAIS déclenchée silencieusement :
// l'utilisateur doit appuyer sur le bouton et donner son accord
// (le QR Code ne peut pas géolocaliser un téléphone à son insu).
// ─────────────────────────────────────────────────────────────
import { useState } from "react";
import { Loader2, MapPin, MessageCircle, Navigation, Phone } from "lucide-react";

export type TuteurSecours = { name: string; phone: string; relation: string };

const MESSAGE_PREREMPLI =
  "Bonjour, j'ai votre enfant avec moi et je souhaite vous contacter pour vous informer de sa situation. Merci de me rappeler dès que possible.";

function whatsappHref(phone: string, message: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}

export default function SecoursActions({ tuteurs, primary }: { tuteurs: TuteurSecours[]; primary: string }) {
  const [locating, setLocating] = useState(false);
  const [position, setPosition] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  const message = position
    ? `${MESSAGE_PREREMPLI}\n\nMa position actuelle : https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`
    : MESSAGE_PREREMPLI;

  function partagerPosition() {
    if (!("geolocation" in navigator)) {
      setGeoError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setLocating(false);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Position refusée. Vous pouvez toujours contacter les parents par WhatsApp ou par appel."
            : "Position indisponible pour le moment."
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-center text-sm font-bold text-stone-700">Personnes autorisées à récupérer l&apos;enfant</p>
      {tuteurs.length === 0 ? (
        <p className="rounded-xl border bg-white p-4 text-center text-sm text-stone-600">
          Aucun contact de secours enregistré. Veuillez remettre l&apos;enfant à l&apos;école la plus proche ou
          contacter la direction.
        </p>
      ) : (
        tuteurs.map((t) => (
          <div key={t.phone} className="rounded-2xl border bg-white p-4 shadow-sm">
            <p className="text-base font-bold text-stone-900">{t.name}</p>
            <p className="text-sm text-stone-500">{t.relation} de l&apos;élève</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a
                href={whatsappHref(t.phone, message)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                WhatsApp
              </a>
              <a
                href={`tel:${t.phone}`}
                className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition-colors hover:bg-stone-50"
                style={{ borderColor: primary, color: primary }}
              >
                <Phone className="size-4" aria-hidden="true" />
                Appeler
              </a>
            </div>
          </div>
        ))
      )}

      {/* Transmission volontaire de la position (consentement requis) */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
        <p className="flex items-center gap-2 text-sm font-bold text-blue-900">
          <Navigation className="size-4" aria-hidden="true" />
          Transmettre la position de l&apos;enfant aux parents
        </p>
        <p className="mt-1 text-xs leading-relaxed text-blue-800">
          Sur votre accord uniquement : votre position est ajoutée au message WhatsApp prérempli envoyé aux parents.
          Aucune position n&apos;est transmise sans votre action explicite.
        </p>
        {position ? (
          <div className="mt-3 rounded-xl bg-white p-3 text-sm">
            <p className="flex items-center gap-2 font-semibold text-emerald-800">
              <MapPin className="size-4" aria-hidden="true" />
              Position capturée (précision ±{Math.round(position.accuracy)} m)
            </p>
            <a
              href={`https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block break-all text-xs font-medium text-blue-700 underline"
            >
              https://maps.google.com/?q={position.lat.toFixed(5)},{position.lng.toFixed(5)}
            </a>
            <p className="mt-1 text-xs text-stone-500">
              Cette position est désormais incluse dans les messages WhatsApp ci-dessus.
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={partagerPosition}
            disabled={locating}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 text-sm font-bold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {locating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
            {locating ? "Capture de la position…" : "Partager ma position avec les parents"}
          </button>
        )}
        {geoError ? <p className="mt-2 text-xs font-medium text-red-700">{geoError}</p> : null}
      </div>
    </div>
  );
}
