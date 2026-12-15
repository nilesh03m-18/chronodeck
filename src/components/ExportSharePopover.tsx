"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  Disc3,
  Link2,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { getAudioEngine } from "@/audio/engine";
import { MAX_LIVE_CAPTURE_SECONDS } from "@/audio/wavExporter";
import { buildPatchShareUrl, encodePatchState } from "@/lib/patchCodec";
import { captureAndDownloadSnapshotCard } from "@/lib/snapshotCard";
import { formatDprDisplay, type QualityOverride } from "@/scene/performanceTier";
import { useExportStore } from "@/store/useExportStore";
import { useJamStore } from "@/store/jamStore";
import { extractPatchCodecPayload, useSynthStore } from "@/store/useSynthStore";
import { useTelemetryStore } from "@/store/useTelemetryStore";

interface ExportSharePopoverProps {
  open: boolean;
  onClose: () => void;
  roomCode: string | null;
}

const QUALITY_OPTIONS: readonly QualityOverride[] = ["AUTO", "HIGH", "ECO"];

export function ExportSharePopover({
  open,
  onClose,
  roomCode,
}: ExportSharePopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [copiedPatch, setCopiedPatch] = useState(false);

  const wavMode = useExportStore((s) => s.wavMode);
  const wavElapsedSec = useExportStore((s) => s.wavElapsedSec);
  const wavTargetSec = useExportStore((s) => s.wavTargetSec);
  const wavPeak = useExportStore((s) => s.wavPeak);
  const isCapturingSnapshot = useExportStore((s) => s.isCapturingSnapshot);

  const dpr = useTelemetryStore((s) => s.dpr);
  const autoQualityTier = useTelemetryStore((s) => s.autoQualityTier);
  const qualityOverride = useTelemetryStore((s) => s.qualityOverride);
  const effectiveQualityTier = useTelemetryStore((s) => s.effectiveQualityTier);
  const setQualityOverride = useTelemetryStore((s) => s.setQualityOverride);

  const foleyMuted = useSynthStore((s) => s.foleyMuted);
  const toggleFoleyMuted = useSynthStore((s) => s.toggleFoleyMuted);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        onClose();
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (panelRef.current && target && !panelRef.current.contains(target)) {
        const trigger = (e.target as HTMLElement | null)?.closest?.(
          '[data-share-trigger="true"]'
        );
        if (!trigger) {
          onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isWavBusy = wavMode !== "idle";

  const handleCopyPatchUrl = () => {
    if (typeof window === "undefined") return;
    const token = encodePatchState(extractPatchCodecPayload());
    const shareUrl = buildPatchShareUrl(window.location.origin, "/", token);

    if (!roomCode && window.history?.replaceState) {
      window.history.replaceState(null, "", `/?p=${encodeURIComponent(token)}`);
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(shareUrl).catch(() => undefined);
    }

    getAudioEngine().triggerFoleySwitch();
    setCopiedPatch(true);
    window.setTimeout(() => setCopiedPatch(false), 1600);
    useJamStore
      .getState()
      .showHudToast("PATCH URL COPIED", `${token.length} CHARS · READY TO SHARE`);
  };

  const handleBounceBars = (bars: 4 | 8) => {
    void getAudioEngine().startWavLoopBounce(bars);
  };

  const handleToggleLiveWav = () => {
    const engine = getAudioEngine();
    if (isWavBusy) {
      engine.stopWavLiveCapture();
    } else {
      void engine.startWavLiveCapture();
    }
  };

  const handleSnapshotCard = () => {
    const s = useSynthStore.getState();
    void captureAndDownloadSnapshotCard({
      finish: s.finish,
      bpm: s.bpm,
      swing: s.swing,
      patchIndex: s.patchIndex,
      knobs: s.knobs,
      drumLanes: s.drumLanes,
      synthSteps: s.synthSteps,
      roomCode,
    });
  };

  const peakPct = Math.round(Math.min(1, Math.max(0, wavPeak)) * 100);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Export and Share Tools"
      className="animate-hud-toast pointer-events-auto fixed top-12 right-3 z-30 w-[296px] max-w-[calc(100vw-24px)] rounded-[6px] border border-white/[0.10] bg-[#101317]/95 p-3.5 font-mono text-[#ECEEF2] backdrop-blur-xl sm:right-5"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#FF5500]" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
            EXPORT &amp; SHARE
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close export menu"
          className="cursor-pointer rounded-[4px] border border-white/[0.08] bg-white/[0.04] p-1 text-[#8A9099] transition-colors hover:text-[#ECEEF2]"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      {/* 1. URL-Encoded Patch Codec */}
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#8A9099]">
          <span>URL PATCH CODEC</span>
          <span className="text-[#717882]">?P=V1_</span>
        </div>
        <button
          type="button"
          onClick={handleCopyPatchUrl}
          className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2.5 py-2 text-[10px] uppercase tracking-[0.13em] text-[#ECEEF2] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08]"
        >
          <span className="inline-flex items-center gap-2">
            {copiedPatch ? (
              <Check className="h-3.5 w-3.5 text-[#10B981]" />
            ) : (
              <Link2 className="h-3.5 w-3.5 text-[#FF5500]" />
            )}
            <span>{copiedPatch ? "PATCH URL COPIED" : "COPY PATCH URL"}</span>
          </span>
          <span className="text-[9px] text-[#717882]">PATTERN + TAPE</span>
        </button>
      </div>

      {/* 2. Lossless Stereo 16-bit PCM .WAV Export */}
      <div className="mt-3.5 space-y-2 border-t border-white/[0.07] pt-3">
        <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#8A9099]">
          <span>LOSSLESS .WAV (16-BIT)</span>
          <span className="tabular-nums text-[#717882]">
            {isWavBusy
              ? `${wavElapsedSec.toFixed(1)}S${
                  wavTargetSec !== null ? ` / ${wavTargetSec.toFixed(1)}S` : ""
                }`
              : "POST-LIMITER"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={isWavBusy}
            onClick={() => handleBounceBars(4)}
            className="cursor-pointer rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2 py-1.5 text-[10px] uppercase tracking-[0.13em] text-[#ECEEF2] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-45"
          >
            4 BARS LOOP
          </button>
          <button
            type="button"
            disabled={isWavBusy}
            onClick={() => handleBounceBars(8)}
            className="cursor-pointer rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2 py-1.5 text-[10px] uppercase tracking-[0.13em] text-[#ECEEF2] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-45"
          >
            8 BARS LOOP
          </button>
        </div>

        <button
          type="button"
          onClick={handleToggleLiveWav}
          className={`flex w-full cursor-pointer items-center justify-between rounded-[4px] border px-2.5 py-2 text-[10px] font-semibold uppercase tracking-[0.13em] transition-colors ${
            isWavBusy
              ? "border-[#FF5500] bg-[#FF5500] text-[#111317] hover:bg-[#FF661A]"
              : "border-white/[0.10] bg-white/[0.04] text-[#ECEEF2] hover:border-white/[0.20] hover:bg-white/[0.08]"
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {isWavBusy ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <Disc3 className="h-3.5 w-3.5 text-[#FF5500]" />
            )}
            <span>
              {isWavBusy
                ? wavMode === "live"
                  ? "STOP REC .WAV"
                  : "STOP BOUNCE"
                : "START REC .WAV"}
            </span>
          </span>
          <span
            className={`text-[9px] tabular-nums ${
              isWavBusy ? "text-[#111317]/80" : "text-[#717882]"
            }`}
          >
            {isWavBusy ? `${peakPct}% PK` : `MAX ${MAX_LIVE_CAPTURE_SECONDS}S`}
          </span>
        </button>

        {isWavBusy && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full bg-[#10B981] transition-[width] duration-75"
              style={{ width: `${peakPct}%` }}
            />
          </div>
        )}
      </div>

      {/* 3. Studio Snapshot Card Generator */}
      <div className="mt-3.5 space-y-1.5 border-t border-white/[0.07] pt-3">
        <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#8A9099]">
          <span>STUDIO SNAPSHOT CARD</span>
          <span className="text-[#717882]">1600×900 PNG</span>
        </div>
        <button
          type="button"
          disabled={isCapturingSnapshot}
          onClick={handleSnapshotCard}
          className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-2.5 py-2 text-[10px] uppercase tracking-[0.13em] text-[#ECEEF2] transition-colors hover:border-white/[0.20] hover:bg-white/[0.08] disabled:opacity-50"
        >
          <span className="inline-flex items-center gap-2">
            <Camera className="h-3.5 w-3.5 text-[#8A9099]" />
            <span>
              {isCapturingSnapshot ? "RENDERING..." : "SAVE CARD PNG"}
            </span>
          </span>
          <span className="text-[9px] text-[#717882]">7×16 GRID</span>
        </button>
      </div>

      {/* 4. Adaptive GPU Performance Tier & Mobile Foley */}
      <div className="mt-3.5 space-y-2 border-t border-white/[0.07] pt-3">
        <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#8A9099]">
          <span>GPU QUALITY</span>
          <span className="tabular-nums text-[#717882]">
            {qualityOverride === "AUTO"
              ? `AUTO · ${autoQualityTier}`
              : effectiveQualityTier}{" "}
            · DPR {formatDprDisplay(dpr)}
          </span>
        </div>
        <div
          className="grid grid-cols-3 gap-0.5 rounded-[5px] border border-white/[0.08] bg-white/[0.04] p-0.5"
          role="group"
          aria-label="GPU Quality Tier"
        >
          {QUALITY_OPTIONS.map((opt) => {
            const active = qualityOverride === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setQualityOverride(opt)}
                className={`cursor-pointer rounded-[4px] py-1 text-[9.5px] uppercase tracking-[0.13em] transition-colors ${
                  active
                    ? "bg-[#E8EAEF] font-semibold text-[#111317]"
                    : "text-[#8A9099] hover:text-[#ECEEF2]"
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={toggleFoleyMuted}
          className="flex w-full cursor-pointer items-center justify-between rounded-[4px] border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[9.5px] uppercase tracking-[0.13em] text-[#8A9099] transition-colors hover:text-[#ECEEF2] lg:hidden"
        >
          <span className="inline-flex items-center gap-1.5">
            {foleyMuted ? (
              <VolumeX className="h-3 w-3" />
            ) : (
              <Volume2 className="h-3 w-3" />
            )}
            <span>HARDWARE FOLEY</span>
          </span>
          <span>{foleyMuted ? "MUTED" : "ACTIVE"}</span>
        </button>
      </div>
    </div>
  );
}
