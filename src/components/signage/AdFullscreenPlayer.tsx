"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { X, Play, Loader2 } from "lucide-react";

interface AdData {
  id: string;
  type: "YOUTUBE" | "VIDEO" | "IMAGE";
  url: string;
  durationSeconds: number;
  name?: string;
}

export default function AdFullscreenPlayer({ stationId }: { stationId: string }) {
  const [activeAd, setActiveAd] = useState<AdData | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testLog, setTestLog] = useState<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const addLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString("fr-FR");
    setTestLog((prev) => [...prev.slice(-9), `[${ts}] ${msg}`]);
  }, []);

  const getYouTubeVideoId = (url: string): string | null => {
    if (!url) return null;
    let id = null;
    const be = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (be) id = be[1];
    if (!id) { const w = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/); if (w) id = w[1]; }
    if (!id) { const e = url.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/); if (e) id = e[1]; }
    if (!id) { const s = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/); if (s) id = s[1]; }
    if (!id) { const l = url.match(/youtube\.com\/live\/([a-zA-Z0-9_-]{11})/); if (l) id = l[1]; }
    return id;
  };

  const forcePlay = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    addLog("Recherche pub...");
    try {
      const res = await fetch(`/api/kiosk-ads/check?stationId=${stationId}`);
      const text = await res.text();
      if (!res.ok) { setError(`HTTP ${res.status}`); addLog(`❌ HTTP ${res.status}`); return; }
      if (!text || text === "null") { setError("Aucune pub active en base"); addLog("⚠️ Aucune pub"); return; }
      const ad: AdData = JSON.parse(text);
      const vid = ad.type === "YOUTUBE" ? getYouTubeVideoId(ad.url) : null;
      addLog(`✅ "${ad.name}" (${ad.type})${vid ? " YT:" + vid : ""}`);
      setActiveAd(ad);
      setTimeLeft(ad.durationSeconds);
      setVisible(true);
    } catch (e) {
      setError(String(e));
      addLog(`❌ ${e}`);
    } finally {
      setLoading(false);
    }
  }, [stationId, loading, addLog]);

  // Auto poll every 10s
  useEffect(() => {
    if (activeAd) return;
    const poll = async () => {
      try {
        const res = await fetch(`/api/kiosk-ads/check?stationId=${stationId}`);
        const text = await res.text();
        if (!text || text === "null") return;
        const ad: AdData = JSON.parse(text);
        setActiveAd(ad);
        setTimeLeft(ad.durationSeconds);
        setVisible(true);
      } catch { /* silent */ }
    };
    poll();
    const iv = setInterval(poll, 10000);
    return () => clearInterval(iv);
  }, [stationId, activeAd]);

  // Countdown
  useEffect(() => {
    if (!visible || !activeAd) return;
    timerRef.current = setInterval(() => {
      setTimeLeft((p) => {
        if (p <= 1) {
          setVisible(false);
          setTimeout(() => setActiveAd(null), 500);
          return 0;
        }
        return p - 1;
      });
    }, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [visible, activeAd]);

  const close = () => {
    setVisible(false);
    if (timerRef.current) clearInterval(timerRef.current);
    setTimeout(() => setActiveAd(null), 500);
  };

  return (
    <>
      {/* TEST BUTTON - bottom right of kiosk */}
      {!visible && (
        <div className="fixed bottom-4 right-4 z-[90] max-w-xs bg-slate-900/90 border border-slate-700/50 rounded-xl shadow-2xl p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
            📺 Test Publicité
          </div>
          <button
            onClick={forcePlay}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-500 disabled:bg-amber-800 text-white font-semibold py-2 px-4 rounded-lg cursor-pointer text-sm"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {loading ? "Chargement..." : "Tester une pub"}
          </button>
          {error && (
            <div className="bg-red-900/40 border border-red-700/50 rounded-lg p-2">
              <p className="text-red-300 text-xs">{error}</p>
            </div>
          )}
          {testLog.length > 0 && (
            <div className="bg-black/40 rounded-lg p-2 max-h-28 overflow-y-auto">
              {testLog.map((l, i) => (
                <p
                  key={i}
                  className={`text-[10px] font-mono leading-tight ${
                    l.includes("✅")
                      ? "text-emerald-400"
                      : l.includes("❌") || l.includes("⚠️")
                        ? "text-red-400"
                        : "text-slate-400"
                  }`}
                >
                  {l}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FULLSCREEN AD OVERLAY */}
      {visible && activeAd && (
        <div className="fixed inset-0 z-[100] bg-black flex items-center justify-center">
          {/* Progress bar */}
          <div className="absolute top-0 left-0 w-full h-2 bg-slate-800 z-[101]">
            <div
              className="h-full bg-amber-500 transition-all duration-1000"
              style={{ width: `${(timeLeft / activeAd.durationSeconds) * 100}%` }}
            />
          </div>
          {/* Close button */}
          <button
            onClick={close}
            className="absolute top-4 right-4 z-[102] flex items-center gap-2 bg-red-600/70 hover:bg-red-600 text-white px-4 py-2 rounded-lg font-bold opacity-40 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span className="text-sm">{timeLeft}s</span>
          </button>
          {/* Media content */}
          <div className="w-full h-full flex items-center justify-center bg-black">
            {activeAd.type === "YOUTUBE" && (() => {
              const vid = getYouTubeVideoId(activeAd.url);
              if (!vid) return <div className="text-white/60 text-center p-8">URL YouTube invalide<br /><code className="text-xs text-white/30">{activeAd.url}</code></div>;
              return (
                <iframe
                  key={activeAd.id}
                  src={`https://www.youtube.com/embed/${vid}?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&loop=1&playsinline=1`}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  title={activeAd.name ?? "Pub"}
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
              />
            )}
            {activeAd.type === "IMAGE" && (
              <img
                key={activeAd.id}
                src={activeAd.url}
                alt={activeAd.name ?? "Pub"}
                className="w-full h-full object-contain bg-black"
              />
            )}
          </div>
          <div className="absolute bottom-4 left-4 z-[101]">
            <span className="text-xs text-white/30 uppercase">Publicité</span>
          </div>
        </div>
      )}
    </>
  );
}
