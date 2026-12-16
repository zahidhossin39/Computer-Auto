import React, { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, ExternalLink, GripVertical, Mic, MicOff, Palette, X } from "lucide-react";
import { RobotMascot3D } from "./RobotMascot3D";
import {
  DEFAULT_MASCOT_CUSTOMIZATION,
  MASCOT_PRESETS,
  extractMascotCustomization,
  type MascotCustomization,
} from "./mascotRig";
import {
  getInitialState,
  isTauriEnv,
  openMainWindow,
  saveSettings,
  setOverlaySize,
  subscribeBridgeEvents,
  toggleMic,
  toggleOverlay,
} from "../lib/bridge";
import type { AppSettings, BridgeEvent, MascotState } from "../types";

type OverlayScale = "mini" | "compact" | "standard";

const BASE_HEIGHTS = [0.34, 0.58, 0.9, 0.58, 0.34];

const STATUS_LABELS: Record<MascotState, string> = {
  ready: "Ready",
  listening: "Listening",
  processing: "Thinking",
  executing: "Working",
  guardrail: "Confirm",
  error: "Error",
};

const NEXT_SCALE: Record<OverlayScale, OverlayScale> = {
  mini: "compact",
  compact: "standard",
  standard: "mini",
};

const SCALE_BADGE: Record<OverlayScale, string> = {
  mini: "S",
  compact: "M",
  standard: "L",
};

export const FloatingOverlay: React.FC = () => {
  const [mascotState, setMascotState] = useState<MascotState>("ready");
  const [audioLevel, setAudioLevel] = useState(0);
  const [scale, setScale] = useState<OverlayScale>("compact");
  const [customization, setCustomization] = useState<MascotCustomization>(
    DEFAULT_MASCOT_CUSTOMIZATION
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [waveTick, setWaveTick] = useState(0);

  const applySettingsSnapshot = useCallback((settings?: Partial<AppSettings> | null) => {
    if (!settings) return;
    setCustomization(extractMascotCustomization(settings));
    if (
      settings.mascot_scale === "mini" ||
      settings.mascot_scale === "compact" ||
      settings.mascot_scale === "standard"
    ) {
      setScale(settings.mascot_scale);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    let unlistenBridge: (() => void) | undefined;
    let unlistenCustom: (() => void) | null = null;
    let unlistenScale: (() => void) | null = null;

    void (async () => {
      unlistenBridge = await subscribeBridgeEvents((ev: BridgeEvent) => {
        if (!mounted) return;
        if (ev.event === "state") {
          setMascotState(ev.state);
          if (ev.state !== "listening") {
            setAudioLevel(0);
          }
        } else if (ev.event === "audio_level") {
          setAudioLevel(ev.level);
        } else if (ev.event === "settings") {
          applySettingsSnapshot(ev.data);
        }
      });

      if (!mounted) {
        unlistenBridge?.();
        return;
      }

      await getInitialState().catch(() => {
        // Browser preview fallback keeps defaults
      });

      if (isTauriEnv()) {
        unlistenCustom = await listen<Partial<AppSettings>>(
          "mascot://customization",
          (event) => {
            if (mounted) applySettingsSnapshot(event.payload);
          }
        );
        unlistenScale = await listen<string>("mascot://scale", (event) => {
          if (
            mounted &&
            (event.payload === "mini" ||
              event.payload === "compact" ||
              event.payload === "standard")
          ) {
            setScale(event.payload);
          }
        });
      }
    })();

    return () => {
      mounted = false;
      unlistenBridge?.();
      if (unlistenCustom) unlistenCustom();
      if (unlistenScale) unlistenScale();
    };
  }, [applySettingsSnapshot]);

  // Smooth RAF animation tick for the Silent Voice style 5-bar pill waveform
  useEffect(() => {
    let raf = 0;
    const step = (ts: number) => {
      setWaveTick(ts * 0.001);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const timer = window.setTimeout(() => setMenuOpen(false), 7000);
    return () => window.clearTimeout(timer);
  }, [menuOpen]);

  const handleStartDrag = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, [data-no-drag='true']")) return;
    if (isTauriEnv()) {
      void getCurrentWindow().startDragging();
    }
  }, []);

  const handleCyclePreset = useCallback(() => {
    const idx = MASCOT_PRESETS.findIndex((p) => p.id === customization.preset);
    const next = MASCOT_PRESETS[(idx + 1) % MASCOT_PRESETS.length];
    const nextCustom: MascotCustomization = {
      ...customization,
      preset: next.id,
      bodyColor: next.bodyColor,
      trimColor: next.trimColor,
      cupColor: next.cupColor,
    };
    setCustomization(nextCustom);
    void saveSettings({
      mascot_preset: next.id,
      mascot_body_color: next.bodyColor,
      mascot_trim_color: next.trimColor,
      mascot_cup_color: next.cupColor,
    });
  }, [customization]);

  const handleCycleScale = useCallback(() => {
    const next = NEXT_SCALE[scale];
    setScale(next);
    void setOverlaySize(next);
  }, [scale]);

  const barHeights = useMemo(() => {
    return BASE_HEIGHTS.map((base, idx) => {
      if (mascotState === "listening") {
        const wave = 0.55 + 0.45 * Math.sin(waveTick * 9.5 + idx * 1.15);
        const energy = Math.min(1, 0.25 + audioLevel * 1.35 * wave);
        return Math.max(0.22, Math.min(1, base * (0.45 + energy * 0.85)));
      }
      if (mascotState === "processing" || mascotState === "executing") {
        const pulse = 0.5 + 0.5 * Math.sin(waveTick * 7.0 + idx * 0.9);
        return Math.max(0.26, Math.min(1, base * (0.42 + pulse * 0.65)));
      }
      const breathe = 0.5 + 0.5 * Math.sin(waveTick * 2.2 + idx * 0.8);
      return Math.max(0.22, base * (0.42 + breathe * 0.26));
    });
  }, [mascotState, audioLevel, waveTick]);

  const avatarDim = scale === "mini" ? 40 : scale === "standard" ? 58 : 48;
  const barMaxPx = scale === "mini" ? 16 : scale === "standard" ? 26 : 20;

  const accentBorder =
    mascotState === "listening"
      ? "rgba(74, 222, 128, 0.65)"
      : mascotState === "processing" || mascotState === "executing"
      ? "rgba(56, 189, 248, 0.65)"
      : mascotState === "guardrail" || mascotState === "error"
      ? "rgba(251, 113, 133, 0.72)"
      : "rgba(255, 255, 255, 0.14)";

  const accentBarColor =
    mascotState === "listening"
      ? "#4ade80"
      : mascotState === "processing" || mascotState === "executing"
      ? "#38bdf8"
      : mascotState === "guardrail" || mascotState === "error"
      ? "#fb7185"
      : customization.bodyColor || "#b5ca4a";

  return (
    <div
      onMouseDown={handleStartDrag}
      onDoubleClick={(e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest("button[data-no-dbl='true']")) {
          void openMainWindow();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen((prev) => !prev);
      }}
      style={{
        backgroundColor: "#0e1116",
        borderColor: accentBorder,
      }}
      className="w-screen h-screen rounded-full border flex items-center justify-between px-1.5 gap-1.5 overflow-hidden select-none cursor-grab active:cursor-grabbing text-[#E6E0E9] shadow-2xl"
      title="Drag to move • Click Mochi to talk • Right-click to customize"
    >
      {/* Left: Interactive Mini 3D Mochi Buddy */}
      <div
        data-no-drag="true"
        style={{ width: avatarDim, height: avatarDim }}
        className="relative shrink-0 rounded-full overflow-hidden bg-[#171922] border border-white/10 flex items-center justify-center"
      >
        <RobotMascot3D
          state={mascotState}
          audioLevel={audioLevel}
          theme="dark"
          compact
          mini
          customization={customization}
          onClick={() => void toggleMic()}
        />
        <span
          style={{ backgroundColor: accentBarColor }}
          className="pointer-events-none absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full ring-2 ring-[#0e1116]"
        />
      </div>

      {/* Right: Silent Voice-style Pill Body OR Inline Quick Customize Strip */}
      {menuOpen ? (
        <div className="flex-1 min-w-0 flex items-center justify-end gap-1 pr-1">
          <button
            type="button"
            data-no-drag="true"
            onClick={handleCyclePreset}
            title={`Theme: ${customization.preset} (click to cycle)`}
            className="h-7 px-2 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1 text-[10px] font-semibold transition-colors"
          >
            <Palette className="w-3 h-3" />
            <span
              style={{ backgroundColor: customization.bodyColor }}
              className="w-2.5 h-2.5 rounded-full border border-white/40"
            />
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={handleCycleScale}
            title={`Pill size: ${scale} (click to resize)`}
            className="h-7 px-2 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold transition-colors"
          >
            {SCALE_BADGE[scale]}
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={() => void openMainWindow()}
            title="Open Computer-Auto Studio"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={() => void toggleOverlay()}
            title="Hide Floating Mochi"
            className="w-7 h-7 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 flex items-center justify-center transition-colors"
          >
            <X className="w-3 h-3" />
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={() => setMenuOpen(false)}
            title="Done"
            className="w-6 h-6 rounded-full hover:bg-white/15 flex items-center justify-center text-[#938F99]"
          >
            <Check className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5 pr-1">
          {/* 5-bar Silent Voice Waveform + State label */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-[3px] h-7">
              {barHeights.map((ratio, idx) => (
                <span
                  key={idx}
                  style={{
                    height: `${Math.round(ratio * barMaxPx)}px`,
                    backgroundColor: accentBarColor,
                  }}
                  className="w-[3px] rounded-full transition-[height,background-color] duration-75"
                />
              ))}
            </div>
            {scale !== "mini" && (
              <span className="text-[11px] font-semibold tracking-tight text-[#E6E0E9]/90 truncate">
                {STATUS_LABELS[mascotState]}
              </span>
            )}
          </div>

          {/* Right action buttons + subtle drag grip */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              data-no-drag="true"
              data-no-dbl="true"
              onClick={() => void toggleMic()}
              title={mascotState === "listening" ? "Stop listening" : "Start listening"}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                mascotState === "listening"
                  ? "bg-emerald-500/25 text-emerald-300 hover:bg-emerald-500/35"
                  : "hover:bg-white/10 text-[#CAC4D0]"
              }`}
            >
              {mascotState === "listening" ? (
                <MicOff className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
            </button>
            {scale === "standard" && (
              <GripVertical className="w-3.5 h-3.5 text-white/25 pointer-events-none" />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
