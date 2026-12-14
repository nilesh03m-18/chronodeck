"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Volume2, VolumeX, X } from "lucide-react";
import { getPatchDefinition } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import { HelpOverlay } from "@/components/HelpOverlay";
import { type CameraPreset, useSynthStore } from "@/store/useSynthStore";
import { useTelemetryStore } from "@/store/useTelemetryStore";

const CAMERA_OPTIONS: readonly { id: CameraPreset; label: string }[] = [
  { id: "studio", label: "1: STUDIO" },
  { id: "play", label: "2: PLAY" },
  { id: "oled", label: "3: OLED MACRO" },
];

export function StudioHud() {
  const finish = useSynthStore((s) => s.finish);
  const setFinish = useSynthStore((s) => s.setFinish);
  const cameraPreset = useSynthStore((s) => s.cameraPreset);
  const setCameraPreset = useSynthStore((s) => s.setCameraPreset);
  const showShortcuts = useSynthStore((s) => s.showShortcuts);
  const toggleShortcuts = useSynthStore((s) => s.toggleShortcuts);
  const setShowShortcuts = useSynthStore((s) => s.setShowShortcuts);
  const audioStatus = useSynthStore((s) => s.audioStatus);
  const patchIndex = useSynthStore((s) => s.patchIndex);
  const cyclePatch = useSynthStore((s) => s.cyclePatch);
  const foleyMuted = useSynthStore((s) => s.foleyMuted);
  const toggleFoleyMuted = useSynthStore((s) => s.toggleFoleyMuted);

  const fps = useTelemetryStore((s) => s.fps);
  const dpr = useTelemetryStore((s) => s.dpr);

  const [showJamToast, setShowJamToast] = useState(false);

  useEffect(() => {
    if (!showJamToast) return;
    const timer = window.setTimeout(() => {
      setShowJamToast(false);
    }, 4000);

    const handleEscape = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        setShowJamToast(false);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [showJamToast]);

  const isSilver = finish === "FIELD_SILVER";
  const currentPatch = getPatchDefinition(patchIndex);

  const audioDotClass =
    audioStatus === "ready"
      ? "bg-[#10B981] shadow-[0_0_6px_rgba(16,185,129,0.85)]"
      : audioStatus === "error"
        ? "bg-[#EF4444]"
        : "bg-[#F59E0B] shadow-[0_0_6px_rgba(245,158,11,0.65)]";

  const audioTextClass =
    audioStatus === "ready"
      ? "text-[#5BB98C]"
      : audioStatus === "error"
        ? "text-[#FCA5A5]"
        : "text-[#D99B38]";

  const audioLabel =
    audioStatus === "ready"
      ? "AUDIO READY"
      : audioStatus === "error"
        ? "AUDIO FAULT"
        : "AUDIO STANDBY";

  const hintTextClass = isSilver ? "text-[#15171B]/55" : "text-white/45";
  const helpTriggerClass = isSilver
    ? showShortcuts
      ? "text-[#15171B] font-semibold"
      : "text-[#15171B]/65 hover:text-[#15171B]"
    : showShortcuts
      ? "text-white font-semibold"
      : "text-white/55 hover:text-white/90";

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* 1. Top Whisper-Thin Telemetry Bar (Full-Width, 44px Height) */}
      <header className="pointer-events-auto grid h-11 w-full grid-cols-[1fr_auto_1fr] items-center border-b border-white/[0.07] bg-[#0B0D0F]/72 px-5 backdrop-blur-md">
        {/* Left: Wordmark + Safe Audio Status + Foley Mute */}
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="whitespace-nowrap font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
            CHRONODECK // MK-I
          </span>
          <button
            type="button"
            onClick={() => void getAudioEngine().unlock()}
            title={
              audioStatus === "ready"
                ? "Audio engine running"
                : "Click to initialize Web Audio synthesizer"
            }
            className={`hidden cursor-pointer items-center gap-2 whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.14em] transition-colors sm:inline-flex ${audioTextClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${audioDotClass}`} />
            <span>{audioLabel}</span>
          </button>
          <button
            type="button"
            onClick={toggleFoleyMuted}
            aria-label={foleyMuted ? "Unmute hardware foley" : "Mute hardware foley"}
            aria-pressed={!foleyMuted}
            className={`hidden cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors lg:inline-flex ${
              foleyMuted
                ? "border-white/[0.06] bg-white/[0.02] text-[#717882] hover:text-[#8A9099]"
                : "border-white/[0.10] bg-white/[0.05] text-[#B8BEC8] hover:text-[#ECEEF2]"
            }`}
          >
            {foleyMuted ? (
              <VolumeX className="h-2.5 w-2.5" />
            ) : (
              <Volume2 className="h-2.5 w-2.5" />
            )}
            <span>FOLEY</span>
          </button>
        </div>

        {/* Center: Sleek Recessed Finish Switch */}
        <div
          className="inline-flex items-center justify-self-center rounded-[5px] border border-white/[0.08] bg-white/[0.04] p-0.5"
          role="group"
          aria-label="Chassis Finish"
        >
          <button
            type="button"
            onClick={() => setFinish("FIELD_SILVER")}
            className={`cursor-pointer whitespace-nowrap rounded-[4px] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] transition-all duration-150 ${
              isSilver
                ? "bg-[#E8EAEF] font-semibold text-[#111317]"
                : "text-[#8A9099] hover:text-[#ECEEF2]"
            }`}
          >
            FIELD SILVER
          </button>
          <button
            type="button"
            onClick={() => setFinish("STEALTH_GRAPHITE")}
            className={`cursor-pointer whitespace-nowrap rounded-[4px] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] transition-all duration-150 ${
              !isSilver
                ? "bg-[#E8EAEF] font-semibold text-[#111317]"
                : "text-[#8A9099] hover:text-[#ECEEF2]"
            }`}
          >
            STEALTH GRAPHITE
          </button>
        </div>

        {/* Right: Telemetry Readout + Signal Orange Primary CTA */}
        <div className="flex items-center justify-end gap-4 justify-self-end">
          <div className="hidden items-center gap-3 whitespace-nowrap font-mono text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#717882] md:flex">
            <span>{fps} FPS</span>
            <span>DPR {dpr.toFixed(1)}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowJamToast(true)}
            className="cursor-pointer whitespace-nowrap rounded-[4px] bg-[#FF5500] px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#111317] transition-colors hover:bg-[#FF661A] active:translate-y-px"
          >
            CREATE JAM ROOM
          </button>
        </div>
      </header>

      {/* Phase 4 Jam Room Stub Toast */}
      {showJamToast && (
        <div
          className="animate-hud-toast pointer-events-auto fixed top-14 right-5 z-20 flex items-start gap-3 rounded-[5px] border border-white/[0.10] bg-[#101317]/92 px-3.5 py-2.5 font-mono backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF5500]" />
          <div className="space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              JAM ROOM // PHASE 4
            </div>
            <div className="text-[10px] tracking-[0.06em] text-[#8A9099]">
              Multiplayer room sync coming in Phase 4.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowJamToast(false)}
            aria-label="Dismiss notification"
            className="cursor-pointer p-0.5 text-[#8A9099] transition-colors hover:text-[#ECEEF2]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* 2. Bottom Edge Floating Controls (90%+ Open 3D Stage) */}
      <footer className="flex items-center justify-between gap-4 px-5 pb-4">
        {/* Bottom-Left: Recessed Camera Selector + Synth Patch Selector Pills */}
        <div className="flex items-center gap-2.5">
          <nav
            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-[6px] border border-white/[0.08] bg-[#121519]/80 p-0.5 backdrop-blur-md"
            aria-label="Camera Presets"
          >
            {CAMERA_OPTIONS.map((opt) => {
              const active = cameraPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCameraPreset(opt.id)}
                  className={`cursor-pointer whitespace-nowrap rounded-[4px] px-2.5 py-1 font-mono text-[10px] tabular-nums uppercase tracking-[0.14em] transition-colors ${
                    active
                      ? "bg-white/[0.10] font-medium text-[#ECEEF2]"
                      : "text-[#8A9099] hover:text-[#ECEEF2]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </nav>

          <div
            className="pointer-events-auto hidden items-center rounded-[6px] border border-white/[0.08] bg-[#121519]/80 p-0.5 font-mono backdrop-blur-md sm:inline-flex"
            role="group"
            aria-label="Synth Patch"
          >
            <button
              type="button"
              onClick={() => cyclePatch(-1)}
              aria-label="Previous synth patch"
              className="cursor-pointer rounded-[4px] p-1 text-[#8A9099] transition-colors hover:bg-white/[0.08] hover:text-[#ECEEF2]"
            >
              <ChevronLeft className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => cyclePatch(1)}
              aria-label="Cycle synth patch"
              className="cursor-pointer whitespace-nowrap px-2 py-0.5 text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#ECEEF2] transition-colors hover:text-white"
            >
              {currentPatch.displayLabel}
            </button>
            <button
              type="button"
              onClick={() => cyclePatch(1)}
              aria-label="Next synth patch"
              className="cursor-pointer rounded-[4px] p-1 text-[#8A9099] transition-colors hover:bg-white/[0.08] hover:text-[#ECEEF2]"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Bottom-Right: Borderless Low-Opacity Shortcut Hint Strip + ? HELP */}
        <div
          className={`flex items-center gap-4 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${hintTextClass}`}
        >
          <span className="hidden sm:inline">A–K PLAY</span>
          <span className="hidden sm:inline">Z/X OCTAVE</span>
          <span className="hidden md:inline">[ / ] PATCH</span>
          <button
            type="button"
            onClick={toggleShortcuts}
            aria-label="Toggle keyboard shortcuts"
            aria-expanded={showShortcuts}
            className={`pointer-events-auto cursor-pointer whitespace-nowrap transition-colors ${helpTriggerClass}`}
          >
            ? HELP
          </button>
        </div>
      </footer>

      {/* 3. Dark Braun Technical Spec Sheet Overlay */}
      <HelpOverlay
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
      />
    </div>
  );
}
