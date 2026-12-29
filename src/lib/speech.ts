"use client";

/**
 * Assistant vocal d'accueil à la guérite — voix féminine française.
 * Utilise la synthèse vocale du navigateur (Web Speech API), sans service externe.
 * La voix est choisie parmi les voix françaises disponibles avec une préférence féminine.
 */

const FEMALE_VOICE_HINTS =
  /amelie|amélie|audrey|awa|caroline|chantal|céline|celine|josephine|joséphine|julie|manon|marie|virginie|salomé|salome|eloise|élloise|femal|féminin|female| GOOGLE/i;

/** Voix française disponible, préférablement féminine (sinon première voix fr). */
export function pickFrenchVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const fr = voices.filter((v) => v.lang?.toLowerCase().startsWith("fr"));
  return fr.find((v) => FEMALE_VOICE_HINTS.test(v.name)) ?? fr[0] ?? null;
}

/** Lecture à voix haute (voix féminine si disponible). Silencieux si l'API est absente. */
export function speakFrench(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "fr-FR";
  utter.rate = 0.98;
  utter.pitch = 1.08; // légèrement plus aigu → timbre féminin naturel
  utter.volume = 1;
  const voice = pickFrenchVoice();
  if (voice) utter.voice = voice;
  synth.speak(utter);
}

type GreetingInput = {
  status: "AUTHORIZED" | "DENIED" | "EXPIRED";
  kind: string;
  personName: string;
  civility?: string | null;
  direction: "ENTRY" | "EXIT";
  reason?: string;
};

/** Message d'accueil parlé selon le résultat du scan et l'heure de la journée. */
export function buildVoiceGreeting(result: GreetingInput): string {
  const hour = new Date().getHours();
  const evening = hour >= 18 || hour < 5;

  if (result.status === "EXPIRED") {
    return "QR expiré. Veuillez demander un nouveau code.";
  }
  if (result.status === "DENIED") {
    return "Accès refusé. Veuillez vérifier auprès du syndic.";
  }

  // Scan autorisé — l'invité sans nom n'est pas accueilli par son nom.
  const known = result.personName && result.personName !== "Inconnu";
  const civility =
    result.civility === "MME" ? "Madame " : result.civility === "MR" ? "Monsieur " : "";
  const who = known ? `${civility}${result.personName}` : "";

  if (result.direction === "ENTRY") {
    if (!who) return evening ? "Bienvenue !" : "Bonjour, bienvenue !";
    return evening ? `Bonsoir ${who}, bienvenue !` : `Bonjour ${who}, bienvenue !`;
  }
  if (!who) return evening ? "Bonne soirée !" : "Bonne journée !";
  return evening ? `Bonne soirée ${who} !` : `Bonne journée ${who} !`;
}
