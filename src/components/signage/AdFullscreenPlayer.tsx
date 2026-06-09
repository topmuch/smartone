"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, MonitorPlay, WifiOff } from "lucide-react";

// ─── Types ─────────────────────────────────────────────────────────────────────

interface AdData {
  id: string;
  type: "YOUTUBE" | "VIDEO" | "IMAGE";
  url: string;
  durationSeconds: number;
  name?: string;
}

interface AdFullscreenPlayerProps {
  stationId: string;
}

// ═══════════════════════════════════════════════════════════════════════════════
//
// LECTEUR PUBLICITAIRE FULLSCREEN KIOSK v2
//
// Types supportés :
//   - IMAGE   : Affiche une image statique pendant durationSeconds
//   - VIDEO   : Lit une vidéo .mp4 (autoplay, muted)
//   - YOUTUBE : Embed YouTube avec autoplay=1&mute=1
//     Supporte : watch, embed, youtu.be, shorts, live, mobile URLs
//
// Diagnostic : Ouvrez la console du navigateur (F12) et filtrez [AdPlayer]
//
// ═══════════════════════════════════════════════════════════════════════════════

export default function AdFullscreenPlayer({ stationId }: AdFullscreenPlayerProps) {
  const [activeAd, setActiveAd] = useState<AdData | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [visible, setVisible] = useState(false);
  const [lastCheckResult, setLastCheckResult] = useState<string>("—");
  const [youtubeError, setYoutubeError] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cooldownUntilRef = useRef<number>(0); // timestamp when cooldown ends
  const pollCountRef = useRef(0);

  // ─── YouTube URL parser (supporte tous les formats) ────────────────────────
  const getYouTubeEmbedUrl = useCallback((url: string): string | null => {
    if (!url) return null;

    // Supporte : watch, embed, youtu.be, shorts, live, mobile, v=
    let videoId: string | null = null;

    // Format 1: youtu.be/VIDEO_ID
    const beMatch = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (beMatch) videoId = beMatch[1];

    // Format 2: youtube.com/watch?v=VIDEO_ID
    if (!videoId) {
      const watchMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
      if (watchMatch) videoId = watchMatch[1];
    }

    // Format 3: youtube.com/embed/VIDEO_ID
    if (!videoId) {
      const embedMatch = url.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
      if (embedMatch) videoId = embedMatch[1];
    }

    // Format 4: youtube.com/shorts/VIDEO_ID
    if (!videoId) {
      const shortsMatch = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
      if (shortsMatch) videoId = shortsMatch[1];
    }

    // Format 5: youtube.com/live/VIDEO_ID
    if (!videoId) {
      const liveMatch = url.match(/youtube\.com\/live\/([a-zA-Z0-9_-]{11})/);
      if (liveMatch) videoId = liveMatch[1];
    }

    // Format 6: youtube.com/v/VIDEO_ID (ancien format)
    if (!videoId) {
      const vMatch = url.match(/youtube\.com\/v\/([a-zA-Z0-9_-]{11})/);
      if (vMatch) videoId = vMatch[1];
    }

    if (!videoId) {
      console.warn("[AdPlayer] ⚠️ Impossible d'extraire l'ID YouTube depuis:", url);
      return null;
    }

    return `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&loop=1&enablejsapi=1&playsinline=1&origin=${typeof window !== "undefined" ? window.location.origin : ""}`;
  }, []);

  // ─── 1. Polling : vérifier périodiquement s'il y a une pub à jouer ──────────
  useEffect(() => {
    if (activeAd) return; // Ne pas vérifier si une pub est déjà en cours

    const checkAd = async () => {
      // Vérifier le cooldown (basé sur le timestamp, pas un boolean)
      const now = Date.now();
      if (now < cooldownUntilRef.current) {
        console.log(`[AdPlayer] ⏳ Cooldown actif (${Math.ceil((cooldownUntilRef.current - now) / 1000)}s restantes)`);
        return;
      }

      pollCountRef.current += 1;
      const pollNum = pollCountRef.current;

      try {
        const res = await fetch(
          `/api/kiosk-ads/check?stationId=${stationId}`
        );

        if (!res.ok) {
          const text = await res.text();
          console.error(`[AdPlayer] ❌ API erreur ${res.status}: ${text}`);
          setLastCheckResult(`Erreur HTTP ${res.status}`);
          return;
        }

        const ad = await res.json();

        if (ad) {
          console.log(`[AdPlayer] 📺 Pub détectée ! (#${pollNum})`, {
            name: ad.name,
            type: ad.type,
            url: ad.url?.substring(0, 60) + "...",
            duration: ad.durationSeconds + "s",
          });
          setActiveAd(ad);
          setTimeLeft(ad.durationSeconds);
          setVisible(true);
          setYoutubeError(false);
          setLastCheckResult(`▶ "${ad.name}" (${ad.type})`);
        } else {
          setLastCheckResult("Aucune pub dispo");
          if (pollNum <= 3 || pollNum % 6 === 0) {
            console.log(`[AdPlayer] 🔍 Check #${pollNum}: aucune pub à jouer (intervalle pas écoulé ou aucune pub active)`);
          }
        }
      } catch (err) {
        console.error("[AdPlayer] ❌ Erreur réseau:", err);
        setLastCheckResult("Erreur réseau");
      }
    };

    // Vérifier immédiatement
    checkAd();

    // Puis toutes les 10 secondes
    const interval = setInterval(checkAd, 10000);
    return () => clearInterval(interval);
  }, [stationId, activeAd]);

  // ─── 2. Compte à rebours + fermeture automatique ───────────────────────────
  useEffect(() => {
    if (!visible || !activeAd) return;

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          console.log(`[AdPlayer] ✅ Fin de pub "${activeAd.name}" (${activeAd.type})`);
          setVisible(false);
          // Cooldown de 5s APRÈS fermeture
          cooldownUntilRef.current = Date.now() + 5000;
          setTimeout(() => setActiveAd(null), 600); // Délai pour animation de sortie
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [visible, activeAd]);

  // ─── 3. Reset youtubeError quand la pub change ─────────────────────────────
  useEffect(() => {
    setYoutubeError(false);
  }, [activeAd?.id]);

  // ─── 4. Bouton de fermeture manuelle ───────────────────────────────────────
  const handleClose = useCallback(() => {
    if (!activeAd) return;
    console.log(`[AdPlayer] 🖐️ Fermeture manuelle de "${activeAd.name}"`);
    setVisible(false);
    cooldownUntilRef.current = Date.now() + 5000;
    setTimeout(() => setActiveAd(null), 600);
    if (timerRef.current) clearInterval(timerRef.current);
  }, [activeAd]);

  // ─── 5. Debug overlay (petit badge en bas à droite, discret) ────────────────
  const [showDebug, setShowDebug] = useState(false);
  const debugClickCount = useRef(0);
  const debugTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDebugToggle = useCallback(() => {
    debugClickCount.current += 1;
    if (debugClickCount.current >= 5) {
      setShowDebug((prev) => !prev);
      debugClickCount.current = 0;
    }
    if (debugTimer.current) clearTimeout(debugTimer.current);
    debugTimer.current = setTimeout(() => {
      debugClickCount.current = 0;
    }, 2000);
  }, []);

  return (
    <>
      {/* ─── Debug badge discret (cliquer 5x pour afficher) ─────────────── */}
      <div
        className="fixed bottom-2 right-2 z-[200] cursor-pointer select-none"
        onClick={handleDebugToggle}
        title="5 clics = debug"
      >
        {showDebug ? (
          <div className="bg-black/80 text-emerald-400 text-[10px] font-mono px-2 py-1 rounded border border-emerald-800/50 shadow-lg">
            <div>AdPlayer: {lastCheckResult}</div>
            <div>Polls: {pollCountRef.current}</div>
            <div>
              Cooldown:{" "}
              {Date.now() < cooldownUntilRef.current
                ? `${Math.ceil((cooldownUntilRef.current - Date.now()) / 1000)}s`
                : "OFF"}
            </div>
          </div>
        ) : (
          <div className="w-3 h-3 rounded-full bg-emerald-500/20" />
        )}
      </div>

      {/* ─── Fullscreen Ad Overlay ─────────────────────────────────────── */}
      <AnimatePresence>
        {visible && activeAd && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="fixed inset-0 z-[100] bg-black flex items-center justify-center overflow-hidden"
          >
            {/* Barre de progression en haut */}
            <div className="absolute top-0 left-0 w-full h-2 bg-slate-800 z-[101]">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-orange-600 transition-all duration-1000 ease-linear"
                style={{
                  width: `${(timeLeft / activeAd.durationSeconds) * 100}%`,
                }}
              />
            </div>

            {/* Bouton de fermeture (semi-transparent) */}
            <button
              onClick={handleClose}
              className="absolute top-4 right-4 z-[102] flex items-center gap-2 bg-red-600/70 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-bold opacity-40 hover:opacity-100 transition-all cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span className="text-sm">{timeLeft}s</span>
            </button>

            {/* Type badge */}
            <div className="absolute top-4 left-4 z-[101]">
              <div className="flex items-center gap-2 bg-black/50 text-white/70 px-3 py-1.5 rounded-lg text-xs font-medium">
                <MonitorPlay className="h-3 w-3" />
                <span>{activeAd.type}</span>
                {activeAd.name && (
                  <span className="text-white/40">· {activeAd.name}</span>
                )}
              </div>
            </div>

            {/* CONTENU MÉDIA */}
            <div className="w-full h-full flex items-center justify-center bg-black">
              {activeAd.type === "YOUTUBE" && (() => {
                const embedUrl = getYouTubeEmbedUrl(activeAd.url);
                if (!embedUrl) {
                  console.error("[AdPlayer] ❌ URL YouTube invalide:", activeAd.url);
                  return (
                    <div className="flex flex-col items-center gap-4 text-white/60">
                      <WifiOff className="h-16 w-16" />
                      <p className="text-lg font-medium">URL YouTube non reconnue</p>
                      <p className="text-sm text-white/40 font-mono max-w-lg break-all">
                        {activeAd.url}
                      </p>
                    </div>
                  );
                }
                return (
                  <iframe
                    key={activeAd.id}
                    src={embedUrl}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    title={activeAd.name ?? "Publicité"}
                    onError={() => {
                      console.error("[AdPlayer] ❌ Erreur chargement iframe YouTube:", activeAd.url);
                      setYoutubeError(true);
                    }}
                  />
                );
              })()}

              {activeAd.type === "VIDEO" && (
                <video
                  key={activeAd.id}
                  src={activeAd.url}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-contain"
                  onError={() => {
                    console.error("[AdPlayer] ❌ Erreur chargement vidéo:", activeAd.url);
                  }}
                />
              )}

              {activeAd.type === "IMAGE" && (
                <motion.img
                  key={activeAd.id}
                  src={activeAd.url}
                  alt={activeAd.name ?? "Publicité"}
                  className="w-full h-full object-contain bg-black"
                  initial={{ scale: 1.05, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.8 }}
                  onError={() => {
                    console.error("[AdPlayer] ❌ Erreur chargement image:", activeAd.url);
                  }}
                />
              )}
            </div>

            {/* Label "Publicité" discret en bas */}
            <div className="absolute bottom-4 left-4 z-[101]">
              <span className="text-xs text-white/30 font-medium tracking-wider uppercase">
                Publicité
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
