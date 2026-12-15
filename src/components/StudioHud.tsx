"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Volume2, VolumeX, X } from "lucide-react";
import { getPatchDefinition } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import { HelpOverlay } from "@/components/HelpOverlay";
import { getFactoryGroove } from "@/store/factoryGrooves";
import {
  LANE_LABELS,
  SEQUENCER_LANE_ORDER,
} from "@/store/sequencerTypes";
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

  const selectedLane = useSynthStore((s) => s.selectedLane);
  const setSelectedLane = useSynthStore((s) => s.setSelectedLane);
  const clearActiveLane = useSynthStore((s) => s.clearActiveLane);
  const activeGrooveId = useSynthStore((s) => s.activeGrooveId);
  const cycleFactoryGroove = useSynthStore((s) => s.cycleFactoryGroove);
  const bpm = useSynthStore((s) => s.bpm);
  const setBpm = useSynthStore((s) => s.setBpm);
  const swing = useSynthStore((s) => s.swing);
  const setSwing = useSynthStore((s) => s.setSwing);

  const tapeTracks = useSynthStore((s) => s.tapeTracks);
  const activeTapeTrack = useSynthStore((s) => s.activeTapeTrack);
  const setActiveTapeTrack = useSynthStore((s) => s.setActiveTapeTrack);
  const toggleTapeTrackMute = useSynthStore((s) => s.toggleTapeTrackMute);
  const tapeQuantize = useSynthStore((s) => s.tapeQuantize);
  const toggleTapeQuantize = useSynthStore((s) => s.toggleTapeQuantize);

  const fps = useTelemetryStore((s) => s.fps);
  const dpr = useTelemetryStore((s) => s.dpr);

  const [showJamToast, setShowJamToast] = useState(false);

  const bpmDragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const swingDragRef = useRef<{ startY: number; startVal: number } | null>(
    null
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (bpmDragRef.current) {
        const dy = bpmDragRef.current.startY - e.clientY;
        setBpm(bpmDragRef.current.startVal + dy * 0.45);
      } else if (swingDragRef.current) {
        const dy = swingDragRef.current.startY - e.clientY;
        setSwing(swingDragRef.current.startVal + dy * 0.35);
      }
    };
    const handlePointerUp = () => {
      bpmDragRef.current = null;
      swingDragRef.current = null;
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [setBpm, setSwing]);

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
  const grooveLabel = activeGrooveId
    ? getFactoryGroove(activeGrooveId).shortLabel
    : "CUSTOM";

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
            aria-label={
              foleyMuted ? "Unmute hardware foley" : "Mute hardware foley"
            }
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
      <footer className="flex items-center justify-between gap-3 px-5 pb-4">
        {/* Bottom-Left: Recessed Camera Selector + Synth Patch Selector */}
        <div className="flex items-center gap-2">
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
                  className={`cursor-pointer whitespace-nowrap rounded-[4px] px-2 py-1 font-mono text-[10px] tabular-nums uppercase tracking-[0.13em] transition-colors ${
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
            className="pointer-events-auto hidden items-center rounded-[6px] border border-white/[0.08] bg-[#121519]/80 p-0.5 font-mono backdrop-blur-md xl:inline-flex"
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
              className="cursor-pointer whitespace-nowrap px-1.5 py-0.5 text-[10px] tabular-nums uppercase tracking-[0.12em] text-[#ECEEF2] transition-colors hover:text-white"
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

        {/* Bottom-Center: Whisper-Thin 7-Lane Sequencer + 4-Track Tape + Tempo/Groove Pill */}
        <div
          className="pointer-events-auto hidden items-center gap-1.5 rounded-[6px] border border-white/[0.08] bg-[#121519]/80 px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums uppercase tracking-[0.12em] backdrop-blur-md lg:inline-flex"
          role="region"
          aria-label="Sequencer and Tape Strip"
        >
          {/* 7 Sequencer Lanes */}
          <div className="inline-flex items-center gap-0.5" role="group" aria-label="Sequencer Lane">
            {SEQUENCER_LANE_ORDER.map((laneId) => {
              const meta = LANE_LABELS[laneId];
              const active = selectedLane === laneId;
              return (
                <button
                  key={laneId}
                  type="button"
                  onClick={() => setSelectedLane(laneId)}
                  className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-1 transition-colors ${
                    active
                      ? "bg-white/[0.12] font-semibold text-[#ECEEF2]"
                      : "text-[#8A9099] hover:text-[#ECEEF2]"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: active ? meta.colorHex : "rgba(255,255,255,0.18)",
                    }}
                  />
                  <span>{meta.short}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={clearActiveLane}
              title="Clear selected sequencer lane"
              className="cursor-pointer rounded-[4px] px-1.5 py-1 text-[#717882] transition-colors hover:bg-white/[0.06] hover:text-[#ECEEF2]"
            >
              CLR
            </button>
          </div>

          <span className="h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />

          {/* 4-Track Tape Selector + Quantize */}
          <div className="inline-flex items-center gap-0.5" role="group" aria-label="Tape Tracks">
            {tapeTracks.map((trk) => {
              const isSelected = activeTapeTrack === trk.id;
              return (
                <button
                  key={trk.id}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      toggleTapeTrackMute(trk.id);
                    } else {
                      setActiveTapeTrack(trk.id);
                    }
                  }}
                  title={
                    isSelected
                      ? `Track ${trk.id + 1}: click again to ${trk.muted ? "unmute" : "mute"}`
                      : `Select Tape Track ${trk.id + 1}`
                  }
                  className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-1 transition-colors ${
                    isSelected
                      ? "bg-white/[0.12] font-semibold text-[#ECEEF2]"
                      : "text-[#8A9099] hover:text-[#ECEEF2]"
                  } ${trk.muted ? "line-through opacity-45" : ""}`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: trk.colorHex }}
                  />
                  <span>T{trk.id + 1}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={toggleTapeQuantize}
              aria-pressed={tapeQuantize}
              title="Toggle 1/16 tape quantize"
              className={`cursor-pointer rounded-[4px] px-1.5 py-1 transition-colors ${
                tapeQuantize
                  ? "text-[#10B981] hover:bg-white/[0.06]"
                  : "text-[#717882] hover:text-[#ECEEF2]"
              }`}
            >
              Q
            </button>
          </div>

          <span className="h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />

          {/* Factory Groove & Drag BPM/Swing */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => cycleFactoryGroove(1)}
              title="Cycle Factory Groove (Night Drive / Tokyo Tape / Acid Field)"
              className="cursor-pointer whitespace-nowrap rounded-[4px] px-1.5 py-1 text-[#B8BEC8] transition-colors hover:bg-white/[0.08] hover:text-[#ECEEF2]"
            >
              {grooveLabel}
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                bpmDragRef.current = { startY: e.clientY, startVal: bpm };
              }}
              onClick={() => {
                if (bpmDragRef.current === null) return;
              }}
              title="Drag vertically to adjust BPM (60-180)"
              className="cursor-ns-resize whitespace-nowrap rounded-[4px] px-1.5 py-1 text-[#ECEEF2] transition-colors hover:bg-white/[0.08]"
            >
              {Math.round(bpm)} BPM
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                swingDragRef.current = { startY: e.clientY, startVal: swing };
              }}
              title="Drag vertically to adjust Swing (0-65%)"
              className="cursor-ns-resize whitespace-nowrap rounded-[4px] px-1.5 py-1 text-[#8A9099] transition-colors hover:bg-white/[0.08] hover:text-[#ECEEF2]"
            >
              {swing}%
            </button>
          </div>
        </div>

        {/* Bottom-Right: Borderless Low-Opacity Shortcut Hint Strip + ? HELP */}
        <div
          className={`flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.13em] transition-colors ${hintTextClass}`}
        >
          <span className="hidden 2xl:inline">A–K PLAY</span>
          <span className="hidden sm:inline">TAB OLED</span>
          <span className="hidden md:inline">R REC</span>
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
