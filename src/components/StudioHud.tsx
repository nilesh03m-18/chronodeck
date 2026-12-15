"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  LogOut,
  Share2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { getPatchDefinition } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import { ExportSharePopover } from "@/components/ExportSharePopover";
import { HelpOverlay } from "@/components/HelpOverlay";
import { JoinRoomModal } from "@/components/JoinRoomModal";
import { getActiveJamClient } from "@/lib/jamClient";
import { generateRoomCode } from "@/lib/jamProtocol";
import { formatDprDisplay } from "@/scene/performanceTier";
import { getFactoryGroove } from "@/store/factoryGrooves";
import { useExportStore } from "@/store/useExportStore";
import { useJamStore } from "@/store/jamStore";
import {
  LANE_LABELS,
  SEQUENCER_LANE_ORDER,
} from "@/store/sequencerTypes";
import { type CameraPreset, useSynthStore } from "@/store/useSynthStore";
import { useTelemetryStore } from "@/store/useTelemetryStore";

const CAMERA_OPTIONS: readonly {
  id: CameraPreset;
  label: string;
  shortLabel: string;
}[] = [
  { id: "studio", label: "1: STUDIO", shortLabel: "1" },
  { id: "play", label: "2: PLAY", shortLabel: "2" },
  { id: "oled", label: "3: OLED MACRO", shortLabel: "3" },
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

  const wavMode = useExportStore((s) => s.wavMode);
  const wavElapsedSec = useExportStore((s) => s.wavElapsedSec);

  const router = useRouter();
  const roomCode = useJamStore((s) => s.roomCode);
  const connectionStatus = useJamStore((s) => s.connectionStatus);
  const errorMessage = useJamStore((s) => s.errorMessage);
  const reconnectAttempt = useJamStore((s) => s.reconnectAttempt);
  const isServerWaking = useJamStore((s) => s.isServerWaking);
  const players = useJamStore((s) => s.players);
  const selfPlayerId = useJamStore((s) => s.selfPlayerId);
  const pingMs = useJamStore((s) => s.pingMs);
  const hudToast = useJamStore((s) => s.hudToast);
  const showHudToast = useJamStore((s) => s.showHudToast);
  const clearHudToast = useJamStore((s) => s.clearHudToast);

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showSharePopover, setShowSharePopover] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [editingCallsign, setEditingCallsign] = useState(false);
  const [callsignDraft, setCallsignDraft] = useState("");
  const copyTimerRef = useRef<number | null>(null);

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
    if (!hudToast) return;
    const timer = window.setTimeout(() => {
      clearHudToast();
    }, 3600);

    const handleEscape = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        clearHudToast();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [hudToast, clearHudToast]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const copyRoomUrl = (code: string) => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/room/${code}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).catch(() => undefined);
    }
    setCopiedLink(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedLink(false);
    }, 1800);
    showHudToast("LINK COPIED", `/ROOM/${code}`);
  };

  const handleCreateRoom = () => {
    const nextCode = generateRoomCode();
    copyRoomUrl(nextCode);
    router.push(`/room/${nextCode}`);
  };

  const handleLeaveRoom = () => {
    setEditingCallsign(false);
    router.push("/");
  };

  const handleSubmitCallsign = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = callsignDraft.trim().toUpperCase().slice(0, 12);
    if (cleaned) {
      getActiveJamClient()?.updateCallsign(cleaned);
    }
    setEditingCallsign(false);
  };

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
  const isWavRecording = wavMode !== "idle";

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* 1. Top Whisper-Thin Telemetry Bar (Full-Width, 44px Height) */}
      <header className="pointer-events-auto grid h-11 w-full grid-cols-[1fr_auto_1fr] items-center gap-1.5 border-b border-white/[0.07] bg-[#0B0D0F]/72 px-3 backdrop-blur-md sm:gap-2 sm:px-5">
        {/* Left: Wordmark + Safe Audio Status + Foley Mute */}
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
          <span className="whitespace-nowrap font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2] sm:text-[11px]">
            <span className="sm:hidden">CHRONODECK</span>
            <span className="hidden sm:inline">CHRONODECK // MK-I</span>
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
            className={`cursor-pointer whitespace-nowrap rounded-[4px] px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.12em] transition-all duration-150 sm:px-3 sm:text-[10px] sm:tracking-[0.14em] ${
              isSilver
                ? "bg-[#E8EAEF] font-semibold text-[#111317]"
                : "text-[#8A9099] hover:text-[#ECEEF2]"
            }`}
          >
            <span className="sm:hidden">SILVER</span>
            <span className="hidden sm:inline">FIELD SILVER</span>
          </button>
          <button
            type="button"
            onClick={() => setFinish("STEALTH_GRAPHITE")}
            className={`cursor-pointer whitespace-nowrap rounded-[4px] px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.12em] transition-all duration-150 sm:px-3 sm:text-[10px] sm:tracking-[0.14em] ${
              !isSilver
                ? "bg-[#E8EAEF] font-semibold text-[#111317]"
                : "text-[#8A9099] hover:text-[#ECEEF2]"
            }`}
          >
            <span className="sm:hidden">GRAPHITE</span>
            <span className="hidden sm:inline">STEALTH GRAPHITE</span>
          </button>
        </div>

        {/* Right: Telemetry Readout + Export/Share + Room Controls */}
        <div className="flex items-center justify-end gap-1.5 justify-self-end sm:gap-2.5">
          <div className="hidden items-center gap-3 whitespace-nowrap font-mono text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#717882] xl:flex">
            <span>{fps} FPS</span>
            <span>DPR {formatDprDisplay(dpr)}</span>
          </div>

          <button
            type="button"
            data-share-trigger="true"
            onClick={() => setShowSharePopover((prev) => !prev)}
            aria-expanded={showSharePopover}
            title="Share patch URL, bounce lossless .WAV, or save snapshot card"
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border px-2 py-1 font-mono text-[10px] tabular-nums uppercase tracking-[0.13em] transition-colors sm:px-2.5 sm:py-1.5 ${
              isWavRecording
                ? "border-[#FF5500] bg-[#FF5500]/20 font-semibold text-[#FF8A50]"
                : showSharePopover
                  ? "border-white/[0.24] bg-white/[0.10] text-[#ECEEF2]"
                  : "border-white/[0.10] bg-white/[0.04] text-[#B8BEC8] hover:border-white/[0.20] hover:bg-white/[0.08] hover:text-[#ECEEF2]"
            }`}
          >
            {isWavRecording ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-[#FF5500]" />
                <span>WAV {wavElapsedSec.toFixed(1)}S</span>
              </>
            ) : (
              <>
                <Share2 className="h-3 w-3" />
                <span className="hidden sm:inline">SHARE</span>
              </>
            )}
          </button>

          {roomCode ? (
            <div className="flex items-center gap-2 font-mono">
              {/* Hairline Room Badge + Copy Link */}
              <button
                type="button"
                onClick={() => copyRoomUrl(roomCode)}
                title={`Copy invite link for Room ${roomCode}`}
                className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[#ECEEF2] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08]"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectionStatus === "connected"
                      ? "bg-[#10B981] shadow-[0_0_6px_rgba(16,185,129,0.85)]"
                      : connectionStatus === "full" || connectionStatus === "error"
                        ? "bg-[#EF4444]"
                        : "bg-[#F59E0B]"
                  }`}
                />
                <span>ROOM {roomCode}</span>
                {copiedLink ? (
                  <Check className="h-3 w-3 text-[#10B981]" />
                ) : (
                  <Copy className="h-3 w-3 text-[#8A9099]" />
                )}
              </button>

              {/* Player Presence Dots (Click self dot to edit callsign) */}
              {editingCallsign ? (
                <form
                  onSubmit={handleSubmitCallsign}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-white/[0.14] bg-[#101317] px-1.5 py-0.5"
                >
                  <input
                    type="text"
                    value={callsignDraft}
                    onChange={(e) =>
                      setCallsignDraft(e.target.value.toUpperCase().slice(0, 12))
                    }
                    autoFocus
                    onBlur={() => setEditingCallsign(false)}
                    onKeyDown={(e) => {
                      if (e.code === "Escape") {
                        setEditingCallsign(false);
                      }
                    }}
                    maxLength={12}
                    aria-label="Edit operator callsign"
                    className="w-20 bg-transparent font-mono text-[10px] uppercase tracking-[0.12em] text-[#ECEEF2] focus:outline-none"
                  />
                </form>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/[0.08] bg-white/[0.03] px-2 py-1"
                  aria-label="Connected players"
                >
                  {players.length === 0 ? (
                    <span className="text-[9px] uppercase tracking-[0.14em] text-[#717882]">
                      {isServerWaking || connectionStatus === "reconnecting"
                        ? "WAKE"
                        : connectionStatus === "connecting"
                          ? "SYNC"
                          : "WAIT"}
                    </span>
                  ) : (
                    players.map((p) => {
                      const isSelf = p.id === selfPlayerId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            if (isSelf) {
                              setCallsignDraft(p.callsign);
                              setEditingCallsign(true);
                            }
                          }}
                          title={
                            isSelf
                              ? `${p.callsign} (YOU) — click to rename`
                              : p.callsign
                          }
                          aria-label={
                            isSelf ? `${p.callsign} (you)` : p.callsign
                          }
                          className={`group relative flex h-3 w-3 items-center justify-center rounded-full transition-transform ${
                            isSelf ? "cursor-pointer hover:scale-110" : "cursor-default"
                          }`}
                          style={{
                            backgroundColor: p.colorHex,
                            boxShadow: isSelf
                              ? "0 0 0 1.5px rgba(236,238,242,0.8)"
                              : undefined,
                          }}
                        />
                      );
                    })
                  )}
                </div>
              )}

              {/* Live Ping Readout */}
              <span className="hidden whitespace-nowrap font-mono text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#717882] sm:inline">
                {pingMs !== null ? `${pingMs}ms` : "--ms"}
              </span>

              {/* Subtle Leave Room Button */}
              <button
                type="button"
                onClick={handleLeaveRoom}
                title="Leave Jam Room and return to solo mode"
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[#8A9099] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[#ECEEF2]"
              >
                <LogOut className="h-3 w-3" />
                <span className="hidden sm:inline">LEAVE</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setShowJoinModal(true)}
                className="hidden cursor-pointer whitespace-nowrap rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#B8BEC8] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08] hover:text-[#ECEEF2] sm:inline-flex"
              >
                JOIN
              </button>
              <button
                type="button"
                onClick={handleCreateRoom}
                className="cursor-pointer whitespace-nowrap rounded-[4px] bg-[#FF5500] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#111317] transition-colors hover:bg-[#FF661A] active:translate-y-px sm:px-3.5 sm:py-1.5 sm:tracking-[0.14em]"
              >
                <span className="sm:hidden">JAM</span>
                <span className="hidden sm:inline">CREATE JAM ROOM</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Link Copied / Room Status Toast */}
      {hudToast && (
        <div
          className="animate-hud-toast pointer-events-auto fixed top-14 right-5 z-20 flex items-start gap-3 rounded-[5px] border border-white/[0.10] bg-[#101317]/92 px-3.5 py-2.5 font-mono backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF5500]" />
          <div className="space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              {hudToast.title}
            </div>
            <div className="text-[10px] tracking-[0.10em] text-[#8A9099]">
              {hudToast.detail}
            </div>
          </div>
          <button
            type="button"
            onClick={clearHudToast}
            aria-label="Dismiss notification"
            className="cursor-pointer p-0.5 text-[#8A9099] transition-colors hover:text-[#ECEEF2]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Cold-Start Server Wake / Non-Intrusive Reconnect Pill */}
      {roomCode &&
        (connectionStatus === "reconnecting" ||
          (connectionStatus === "connecting" && isServerWaking)) && (
          <div
            className="pointer-events-none fixed top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-[5px] border border-white/[0.10] bg-[#101317]/90 px-3.5 py-1.5 font-mono text-[10px] tabular-nums uppercase tracking-[0.14em] text-[#ECEEF2] backdrop-blur-md"
            role="status"
            aria-live="polite"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F59E0B]" />
            <span>WAKING JAM SERVER...</span>
            {reconnectAttempt > 0 && (
              <span className="text-[#8A9099]">RETRY {reconnectAttempt}</span>
            )}
          </div>
        )}

      {/* Room Full / Critical Connection Recovery Banner */}
      {roomCode && connectionStatus === "full" && (
        <div
          className="pointer-events-auto fixed top-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-[6px] border border-[#EF4444]/40 bg-[#101317]/95 px-4 py-2.5 font-mono backdrop-blur-xl"
          role="alert"
        >
          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
          <span className="text-[10px] uppercase tracking-[0.14em] text-[#ECEEF2]">
            {errorMessage ?? `ROOM ${roomCode} FULL (4/4)`}
          </span>
          <button
            type="button"
            onClick={handleCreateRoom}
            className="cursor-pointer rounded-[4px] bg-[#FF5500] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#111317] hover:bg-[#FF661A]"
          >
            NEW ROOM
          </button>
          <button
            type="button"
            onClick={handleLeaveRoom}
            className="cursor-pointer rounded-[4px] border border-white/[0.12] px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-[#8A9099] hover:text-[#ECEEF2]"
          >
            SOLO
          </button>
        </div>
      )}

      {/* 2. Bottom Edge Floating Controls (90%+ Open 3D Stage) */}
      <footer className="flex items-center justify-between gap-2 px-3 pb-3 sm:gap-3 sm:px-5 sm:pb-4">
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
                  className={`cursor-pointer whitespace-nowrap rounded-[4px] px-2.5 py-1 font-mono text-[10px] tabular-nums uppercase tracking-[0.13em] transition-colors sm:px-2 ${
                    active
                      ? "bg-white/[0.10] font-medium text-[#ECEEF2]"
                      : "text-[#8A9099] hover:text-[#ECEEF2]"
                  }`}
                >
                  <span className="sm:hidden">{opt.shortLabel}</span>
                  <span className="hidden sm:inline">{opt.label}</span>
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

      {/* 3. Export / Share / Adaptive GPU Popover */}
      <ExportSharePopover
        open={showSharePopover}
        onClose={() => setShowSharePopover(false)}
        roomCode={roomCode}
      />

      {/* 4. Dark Braun Technical Spec Sheet Overlay */}
      <HelpOverlay
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
      />

      {/* 5. Manual Room Code Join Modal */}
      {showJoinModal && (
        <JoinRoomModal onClose={() => setShowJoinModal(false)} />
      )}
    </div>
  );
}
