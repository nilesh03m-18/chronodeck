import * as THREE from "three";
import {
  cutoffNormToHz,
  getPatchDefinition,
  MAX_CUTOFF_HZ,
  MIN_CUTOFF_HZ,
  resonanceNormToQ,
} from "@/audio/dspMath";
import type {
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
} from "@/audio/types";
import {
  formatKnobDisplay,
  KNOB_META,
  midiToNoteName,
} from "@/store/keyboardMap";
import {
  DRUM_LANE_ORDER,
  type DrumLanesState,
  LANE_LABELS,
  type OledMode,
  SEQUENCER_LANE_ORDER,
  type SequencerLaneId,
  type SynthStepCell,
  type TapeScrubImpulse,
  type TapeTrackId,
  type TapeTracksTuple,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";
import type { ChassisFinish } from "@/store/useSynthStore";

export const OLED_WIDTH = 1024;
export const OLED_HEIGHT = 440;

export const OLED_MODES: readonly OledMode[] = [
  "TAPE",
  "SCOPE",
  "SEQ",
  "SYNTH",
];

export const TRANSIENT_OVERLAY_DURATION_MS = 1400;
export const TRANSIENT_OVERLAY_FADE_MS = 350;
export const ACTIVITY_TOAST_DURATION_MS = 1500;
export const ACTIVITY_TOAST_FADE_MS = 350;

export function getNextOledMode(current: OledMode, delta = 1): OledMode {
  const idx = OLED_MODES.indexOf(current);
  const count = OLED_MODES.length;
  const nextIdx = (((idx + delta) % count) + count) % count;
  return OLED_MODES[nextIdx] ?? "TAPE";
}

export function computeTransientOverlayAlpha(
  elapsedMs: number,
  isDragging: boolean
): number {
  if (isDragging) return 1;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  if (elapsedMs >= TRANSIENT_OVERLAY_DURATION_MS) return 0;
  const fadeStart = TRANSIENT_OVERLAY_DURATION_MS - TRANSIENT_OVERLAY_FADE_MS;
  if (elapsedMs <= fadeStart) return 1;
  return Math.max(
    0,
    Math.min(1, (TRANSIENT_OVERLAY_DURATION_MS - elapsedMs) / TRANSIENT_OVERLAY_FADE_MS)
  );
}

export function computeActivityToastAlpha(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  if (elapsedMs >= ACTIVITY_TOAST_DURATION_MS) return 0;
  const fadeStart = ACTIVITY_TOAST_DURATION_MS - ACTIVITY_TOAST_FADE_MS;
  if (elapsedMs <= fadeStart) return 1;
  return Math.max(
    0,
    Math.min(
      1,
      (ACTIVITY_TOAST_DURATION_MS - elapsedMs) / ACTIVITY_TOAST_FADE_MS
    )
  );
}

export function formatKnobOverlayText(id: KnobId, value: number): string {
  return `${KNOB_META[id].label}  ${formatKnobDisplay(id, value)}`;
}

/**
 * 24 dB/oct resonant low-pass magnitude approximation for vector OLED filter plotting.
 */
export function computeFilterResponseMagnitude(
  freqHz: number,
  cutoffHz: number,
  resonanceNorm: number
): number {
  const ratio = Math.max(0.01, freqHz / Math.max(20, cutoffHz));
  const r2 = ratio * ratio;
  const q = 0.707 + Math.min(1, Math.max(0, resonanceNorm)) * 3.8;
  const denom = Math.sqrt(Math.pow(1 - r2, 2) + Math.pow(ratio / q, 2));
  // 4-pole slope rolloff above cutoff while preserving resonance bump around ratio = 1
  const pole2 = 1 / Math.max(0.15, denom);
  const extraRoll = ratio > 1 ? 1 / (1 + Math.pow(ratio - 1, 2) * 1.8) : 1;
  return Math.min(1.65, Math.max(0.02, pole2 * extraRoll));
}

export interface OledSnapshot {
  finish: ChassisFinish;
  oledMode: OledMode;
  knobs: SynthPatchParams;
  activeKnob: KnobId | null;
  lastTouchedKnob: KnobId;
  lastKnobChangeAt: number;
  nowMs: number;
  octave: number;
  pressedNotes: Record<number, boolean>;
  loopActiveNotes: Record<number, boolean>;
  demoActiveNote: number | null;
  lastNote: number | null;
  isPlaying: boolean;
  isRecording: boolean;
  isDemoGroove: boolean;
  bpm: number;
  swing: number;
  patternLength: number;
  currentStep: number;
  tapeStep: number;
  selectedLane: SequencerLaneId;
  drumLanes: DrumLanesState;
  synthSteps: readonly SynthStepCell[];
  tapeTracks: TapeTracksTuple;
  activeTapeTrack: TapeTrackId;
  tapeQuantize: boolean;
  tapeScrubImpulse: TapeScrubImpulse;
  audioStatus: AudioStatus;
  patchIndex: SynthPatchId;
  waveform: Float32Array<ArrayBuffer> | null;
  fftData: Uint8Array<ArrayBuffer> | null;
  audioRms: number;
  jamRoomCode?: string | null;
  jamPlayerCount?: number;
  activityToast?: { text: string; colorHex: string; createdAt: number } | null;
  wavCapture?: {
    active: boolean;
    elapsedSec: number;
    targetSec: number | null;
    peak: number;
  } | null;
}

export class OledScreenRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D | null;

  private reelAngle = 0;
  private scrubVelocity = 0;
  private lastScrubVersion = 0;
  private tapeSeconds = 0;
  private wavePhase = 0;
  private recPhase = 0;
  private frameAccumSec = 0;
  private hasRendered = false;
  private lastStaticSig = "";

  // Zero-alloc reusable buffers inside useFrame
  private readonly fftBands = new Float32Array(32);
  private readonly fftPeaks = new Float32Array(32);
  private readonly filterCurveY = new Float32Array(64);
  private readonly activeMidiBuf = new Int16Array(12);
  private activeMidiCount = 0;

  constructor(anisotropy = 16) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = OLED_WIDTH;
    this.canvas.height = OLED_HEIGHT;
    this.ctx = this.canvas.getContext("2d");

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  public setAnisotropy(anisotropy: number): void {
    this.texture.anisotropy = anisotropy;
    this.texture.needsUpdate = true;
  }

  private collectActiveMidi(snapshot: OledSnapshot): void {
    this.activeMidiCount = 0;
    for (const key of Object.keys(snapshot.pressedNotes)) {
      if (this.activeMidiCount >= 12) break;
      const n = Number(key);
      if (Number.isFinite(n)) {
        this.activeMidiBuf[this.activeMidiCount++] = n;
      }
    }
    for (const key of Object.keys(snapshot.loopActiveNotes)) {
      if (this.activeMidiCount >= 12) break;
      const n = Number(key);
      if (Number.isFinite(n) && !snapshot.pressedNotes[n]) {
        this.activeMidiBuf[this.activeMidiCount++] = n;
      }
    }
    if (
      snapshot.demoActiveNote !== null &&
      this.activeMidiCount < 12 &&
      !snapshot.pressedNotes[snapshot.demoActiveNote] &&
      !snapshot.loopActiveNotes[snapshot.demoActiveNote]
    ) {
      this.activeMidiBuf[this.activeMidiCount++] = snapshot.demoActiveNote;
    }
  }

  private computeStaticSignature(snapshot: OledSnapshot): string {
    let tapeCount = 0;
    let trackFlags = 0;
    for (let i = 0; i < 4; i++) {
      const trk = snapshot.tapeTracks[i];
      if (!trk) continue;
      tapeCount += trk.events.length;
      if (trk.muted) trackFlags |= 1 << (i * 2);
      if (trk.solo) trackFlags |= 1 << (i * 2 + 1);
    }

    let laneSum = 0;
    for (let i = 0; i < 16; i++) {
      if (snapshot.synthSteps[i]?.active) laneSum += 1 << i;
      for (let d = 0; d < DRUM_LANE_ORDER.length; d++) {
        const v = DRUM_LANE_ORDER[d];
        if (v && snapshot.drumLanes[v][i]?.active) {
          laneSum ^= (i + 1) * (d + 3);
        }
      }
    }

    return [
      snapshot.oledMode,
      snapshot.finish,
      snapshot.patchIndex,
      snapshot.bpm.toFixed(1),
      snapshot.swing,
      snapshot.patternLength,
      snapshot.octave,
      snapshot.currentStep,
      snapshot.tapeStep,
      snapshot.selectedLane,
      snapshot.activeTapeTrack,
      snapshot.tapeQuantize ? 1 : 0,
      snapshot.isPlaying ? 1 : 0,
      snapshot.isRecording ? 1 : 0,
      snapshot.audioStatus,
      snapshot.lastNote ?? -1,
      this.activeMidiCount,
      snapshot.knobs.cutoff.toFixed(3),
      snapshot.knobs.resonance.toFixed(3),
      snapshot.knobs.warmth.toFixed(3),
      snapshot.knobs.space.toFixed(3),
      tapeCount,
      trackFlags,
      laneSum,
      snapshot.jamRoomCode ?? "",
      snapshot.jamPlayerCount ?? 0,
      snapshot.activityToast?.createdAt ?? 0,
      snapshot.wavCapture?.active ? 1 : 0,
    ].join("|");
  }

  public render(snapshot: OledSnapshot, dtSeconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const clampedDt = Math.min(0.1, Math.max(0, dtSeconds));

    if (snapshot.tapeScrubImpulse.version !== this.lastScrubVersion) {
      this.lastScrubVersion = snapshot.tapeScrubImpulse.version;
      this.scrubVelocity = snapshot.tapeScrubImpulse.dir * 26;
    }

    this.collectActiveMidi(snapshot);

    const transportActive = snapshot.isPlaying || snapshot.isDemoGroove;
    const audioActive =
      transportActive ||
      this.activeMidiCount > 0 ||
      snapshot.audioRms > 0.0022;

    const overlayElapsed = snapshot.nowMs - snapshot.lastKnobChangeAt;
    const overlayAlpha = computeTransientOverlayAlpha(
      overlayElapsed,
      snapshot.activeKnob !== null
    );
    const toastAlpha = snapshot.activityToast
      ? computeActivityToastAlpha(snapshot.nowMs - snapshot.activityToast.createdAt)
      : 0;

    // 60fps render cap
    this.frameAccumSec += clampedDt;
    if (this.hasRendered && this.frameAccumSec < 1 / 60 - 0.001) {
      return;
    }
    const stepDt = this.hasRendered ? this.frameAccumSec : clampedDt;
    this.frameAccumSec = 0;

    const staticSig = this.computeStaticSignature(snapshot);
    const needsDynamicFrame =
      !this.hasRendered ||
      audioActive ||
      snapshot.isRecording ||
      Boolean(snapshot.wavCapture?.active) ||
      overlayAlpha > 0.005 ||
      toastAlpha > 0.005 ||
      Math.abs(this.scrubVelocity) > 0.02 ||
      staticSig !== this.lastStaticSig;

    if (!needsDynamicFrame) {
      return;
    }

    this.hasRendered = true;
    this.lastStaticSig = staticSig;

    // Advance smooth physical animations
    const bpmMul = transportActive
      ? snapshot.bpm / 120
      : audioActive
        ? 0.55
        : 0;
    const effectiveVel = bpmMul * 2.2 + this.scrubVelocity;
    if (Math.abs(effectiveVel) > 0.001) {
      this.reelAngle =
        (((this.reelAngle + stepDt * effectiveVel) % (Math.PI * 2)) +
          Math.PI * 2) %
        (Math.PI * 2);
    }
    this.scrubVelocity *= Math.exp(-5.4 * stepDt);
    if (Math.abs(this.scrubVelocity) < 0.02) {
      this.scrubVelocity = 0;
    }

    if (transportActive) {
      this.tapeSeconds += stepDt;
    } else {
      // Keep counter anchored accurately to scrubbed tape step when paused
      const stepSec = 60 / Math.max(40, snapshot.bpm) / 4;
      this.tapeSeconds = snapshot.tapeStep * stepSec;
    }
    this.wavePhase += stepDt * (transportActive ? 9.5 : 2.6);
    this.recPhase += stepDt * 7.2;

    // Update smoothed 32-band logarithmic FFT bars with zero allocations
    this.updateFftBands(snapshot.fftData, stepDt);

    // 1. True black OLED base + precision bezel grid
    ctx.fillStyle = "#040608";
    ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, OLED_WIDTH - 20, OLED_HEIGHT - 20);

    // 2. Shared Top Telemetry Header
    this.drawHeader(ctx, snapshot);

    // 3. Active Screen Mode
    if (snapshot.oledMode === "TAPE") {
      this.drawTapeMode(ctx, snapshot, audioActive);
    } else if (snapshot.oledMode === "SCOPE") {
      this.drawScopeMode(ctx, snapshot);
    } else if (snapshot.oledMode === "SEQ") {
      this.drawSeqMode(ctx, snapshot);
    } else {
      this.drawSynthMode(ctx, snapshot);
    }

    // 4. Transient 1.4s Knob Parameter Bar across all modes
    if (overlayAlpha > 0.005) {
      this.drawTransientKnobOverlay(ctx, snapshot, overlayAlpha);
    }

    // 5. Remote Multiplayer Activity Micro-Toast (1.5s)
    if (toastAlpha > 0.005 && snapshot.activityToast) {
      this.drawActivityToast(
        ctx,
        snapshot.activityToast,
        toastAlpha,
        overlayAlpha > 0.005
      );
    }

    // 6. Live .WAV Export Telemetry Strip
    if (snapshot.wavCapture?.active) {
      this.drawWavCaptureBar(
        ctx,
        snapshot.wavCapture,
        overlayAlpha > 0.005 || toastAlpha > 0.005
      );
    }

    this.texture.needsUpdate = true;
  }

  private updateFftBands(
    fftData: Uint8Array<ArrayBuffer> | null,
    dt: number
  ): void {
    const decay = Math.exp(-9 * dt);
    const peakDecay = Math.exp(-2.4 * dt);

    if (!fftData || fftData.length < 32) {
      for (let b = 0; b < 32; b++) {
        this.fftBands[b] = (this.fftBands[b] ?? 0) * decay;
        this.fftPeaks[b] = Math.max(
          this.fftBands[b] ?? 0,
          (this.fftPeaks[b] ?? 0) * peakDecay
        );
      }
      return;
    }

    const maxBin = fftData.length - 1;
    for (let b = 0; b < 32; b++) {
      const norm0 = b / 32;
      const norm1 = (b + 1) / 32;
      const binStart = Math.max(
        1,
        Math.floor(Math.pow(maxBin, norm0 * 0.92 + 0.04))
      );
      const binEnd = Math.max(
        binStart + 1,
        Math.min(maxBin, Math.ceil(Math.pow(maxBin, norm1 * 0.92 + 0.04)))
      );

      let sum = 0;
      for (let i = binStart; i <= binEnd; i++) {
        sum += fftData[i] ?? 0;
      }
      const raw = sum / ((binEnd - binStart + 1) * 255);
      const prev = this.fftBands[b] ?? 0;
      const smoothed =
        raw > prev ? prev + (raw - prev) * 0.65 : prev * decay;
      this.fftBands[b] = smoothed;
      const prevPeak = this.fftPeaks[b] ?? 0;
      this.fftPeaks[b] =
        smoothed >= prevPeak ? smoothed : Math.max(smoothed, prevPeak * peakDecay);
    }
  }

  private drawHeader(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 62);
    ctx.lineTo(OLED_WIDTH - 20, 62);
    ctx.stroke();

    ctx.textBaseline = "middle";
    ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#F3F5F8";
    ctx.textAlign = "left";
    ctx.fillText("CHRONODECK MK-I", 26, 36);

    // Subtle clickable OLED Mode badge + 4 dot indicators
    const modeX = 248;
    const modeW = 104;
    ctx.fillStyle = "#11161F";
    ctx.fillRect(modeX, 20, modeW, 30);
    ctx.strokeStyle = "#2E3A4D";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(modeX, 20, modeW, 30);
    ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#FF6A1A";
    ctx.textAlign = "center";
    ctx.fillText(snapshot.oledMode, modeX + modeW / 2, 32);

    for (let i = 0; i < OLED_MODES.length; i++) {
      const m = OLED_MODES[i];
      ctx.fillStyle = m === snapshot.oledMode ? "#FF5500" : "#334155";
      ctx.fillRect(modeX + 30 + i * 12, 44, 8, 3);
    }

    // Center Patch + BPM + Bar:Step
    const patch = getPatchDefinition(snapshot.patchIndex);
    const bar = Math.floor(snapshot.tapeStep / 16) + 1;
    const stepInBar = (snapshot.tapeStep % 16) + 1;
    ctx.font = '600 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#94A3B8";
    ctx.textAlign = "center";
    ctx.fillText(
      `${patch.displayLabel} · ${snapshot.bpm.toFixed(1)} BPM · B${bar}:${String(
        stepInBar
      ).padStart(2, "0")}`,
      snapshot.jamRoomCode ? 566 : 598,
      36
    );

    // Right status tallies
    let pillX = OLED_WIDTH - 24;
    const drawPill = (text: string, fg: string, border: string, bg: string) => {
      ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
      const w = ctx.measureText(text).width + 20;
      const x = pillX - w;
      ctx.fillStyle = bg;
      ctx.fillRect(x, 21, w, 28);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, 21, w, 28);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.fillText(text, x + w / 2, 36);
      pillX = x - 8;
    };

    if (snapshot.isRecording) {
      const pulse = 0.5 + 0.5 * Math.sin(this.recPhase);
      drawPill(
        "REC",
        pulse > 0.35 ? "#FF8A50" : "#FCA5A5",
        "#FF5500",
        pulse > 0.35 ? "#3E1405" : "#220A04"
      );
    }

    drawPill(
      snapshot.isPlaying ? "PLAY" : "STOP",
      snapshot.isPlaying ? "#34D399" : "#94A3B8",
      snapshot.isPlaying ? "#10B981" : "#334155",
      snapshot.isPlaying ? "#072619" : "#0D1117"
    );

    if (snapshot.jamRoomCode) {
      drawPill(
        `RM ${snapshot.jamRoomCode} · ${snapshot.jamPlayerCount ?? 1}P`,
        "#E2E8F0",
        "#334155",
        "#11161F"
      );
    }
  }

  private drawWaveformTrace(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot,
    x: number,
    midY: number,
    width: number,
    maxAmp: number
  ): void {
    const wave = snapshot.waveform;
    const hasLiveAudio =
      snapshot.audioStatus === "ready" &&
      wave !== null &&
      wave.length > 64 &&
      (snapshot.audioRms > 0.0018 || this.activeMidiCount > 0);

    if (hasLiveAudio && wave) {
      let triggerIdx = 0;
      const searchEnd = Math.floor(wave.length * 0.5);
      for (let idx = 1; idx < searchEnd; idx++) {
        if ((wave[idx - 1] ?? 0) <= 0 && (wave[idx] ?? 0) > 0) {
          triggerIdx = idx;
          break;
        }
      }
      const spanSamples = Math.min(256, wave.length - triggerIdx);
      const gainScale = Math.min(
        maxAmp,
        Math.max(maxAmp * 0.55, (maxAmp * 0.78) / Math.max(0.08, snapshot.audioRms * 2.2))
      );

      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let px = 0; px <= width; px += 3) {
        const samplePos =
          triggerIdx + Math.floor((px / width) * (spanSamples - 1));
        const sample = wave[samplePos] ?? 0;
        const clamped = Math.max(-1, Math.min(1, sample * 1.8));
        const py = midY - clamped * gainScale;
        if (px === 0) ctx.moveTo(x + px, py);
        else ctx.lineTo(x + px, py);
      }
      ctx.stroke();

      ctx.strokeStyle = "#6EE7B7";
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else if (this.activeMidiCount > 0 || snapshot.isPlaying) {
      const energy = this.activeMidiCount > 0 ? maxAmp * 0.52 : maxAmp * 0.28;
      const cutoffFactor = 1.4 + snapshot.knobs.cutoff * 3.8;
      const resonanceFactor = snapshot.knobs.resonance * 0.55;

      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let px = 0; px <= width; px += 4) {
        const t = (px / width) * Math.PI * 2 * cutoffFactor;
        const harmonic =
          Math.sin(t + this.wavePhase) +
          resonanceFactor * Math.sin(t * 2.6 - this.wavePhase * 1.4);
        const env = Math.sin((px / width) * Math.PI);
        const py = midY + harmonic * energy * env;
        if (px === 0) ctx.moveTo(x + px, py);
        else ctx.lineTo(x + px, py);
      }
      ctx.stroke();
    } else {
      ctx.strokeStyle =
        snapshot.audioStatus === "ready" ? "#065F46" : "#1E293B";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x, midY);
      ctx.lineTo(x + width, midY);
      ctx.stroke();
    }
  }

  private drawTapeMode(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot,
    audioActive: boolean
  ): void {
    // Upper separator
    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(466, 72);
    ctx.lineTo(466, 242);
    ctx.moveTo(22, 248);
    ctx.lineTo(OLED_WIDTH - 22, 248);
    ctx.stroke();

    // Twin Tape Reels (Upper-Left)
    const leftCx = 148;
    const rightCx = 338;
    const cy = 148;
    const outerR = 60;
    const reelsMoving = audioActive || Math.abs(this.scrubVelocity) > 0.05;

    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftCx - outerR + 10, cy + 36);
    ctx.lineTo(116, 224);
    ctx.lineTo(370, 224);
    ctx.lineTo(rightCx + outerR - 10, cy + 36);
    ctx.stroke();

    this.drawSingleReel(ctx, leftCx, cy, outerR, this.reelAngle, reelsMoving);
    this.drawSingleReel(
      ctx,
      rightCx,
      cy,
      outerR,
      this.reelAngle * 0.94 + 0.7,
      reelsMoving
    );

    const mins = Math.floor(this.tapeSeconds / 60);
    const secs = this.tapeSeconds % 60;
    const counter = `${String(mins).padStart(2, "0")}:${secs
      .toFixed(1)
      .padStart(4, "0")}`;
    ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = reelsMoving ? "#FF6A1A" : "#E2E8F0";
    ctx.textAlign = "center";
    ctx.fillText(`TAPE  ${counter}`, 243, 236);

    // Upper-Right: Live Waveform + Active Track & Quantize Readout
    const activeTrk = snapshot.tapeTracks[snapshot.activeTapeTrack];
    ctx.textAlign = "left";
    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = activeTrk?.colorHex ?? "#FF5500";
    ctx.fillText(`ARM // ${activeTrk?.name ?? "TRK 01"}`, 488, 92);

    ctx.textAlign = "right";
    ctx.fillStyle = snapshot.tapeQuantize ? "#10B981" : "#94A3B8";
    ctx.fillText(
      `Q: ${snapshot.tapeQuantize ? "1/16 LOCK" : "FREE"} · SWG ${snapshot.swing}%`,
      OLED_WIDTH - 28,
      92
    );

    ctx.strokeStyle = "#17202C";
    ctx.strokeRect(488, 112, OLED_WIDTH - 516, 122);
    this.drawWaveformTrace(ctx, snapshot, 496, 173, OLED_WIDTH - 532, 46);

    // Lower Zone: 4-Track x 4-Bar (64-step) Quantized Tape Timeline
    const laneLeft = 108;
    const laneRight = OLED_WIDTH - 26;
    const laneW = laneRight - laneLeft;
    const startY = 262;
    const rowH = 34;
    const rowGap = 6;

    // Bar grid lines (Bars 1..4)
    for (let bar = 0; bar <= 4; bar++) {
      const gx = laneLeft + (bar / 4) * laneW;
      ctx.strokeStyle = bar === 0 || bar === 4 ? "#263040" : "#1B2330";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gx, startY - 4);
      ctx.lineTo(gx, startY + 4 * (rowH + rowGap) - rowGap + 4);
      ctx.stroke();
    }

    for (let t = 0; t < 4; t++) {
      const track = snapshot.tapeTracks[t];
      if (!track) continue;
      const ry = startY + t * (rowH + rowGap);
      const isActiveTrack = t === snapshot.activeTapeTrack;

      // Track label cell
      ctx.fillStyle = isActiveTrack ? "#161C26" : "#0B0E14";
      ctx.fillRect(24, ry, 76, rowH);
      ctx.strokeStyle = isActiveTrack ? track.colorHex : "#1E2633";
      ctx.lineWidth = isActiveTrack ? 1.8 : 1;
      ctx.strokeRect(24, ry, 76, rowH);

      ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = track.muted ? "#475569" : track.colorHex;
      ctx.textAlign = "left";
      ctx.fillText(track.name, 31, ry + 13);

      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = track.solo
        ? "#FBBF24"
        : track.muted
          ? "#EF4444"
          : "#64748B";
      ctx.fillText(
        track.solo ? "SOLO" : track.muted ? "MUTE" : `${track.events.length} EV`,
        31,
        ry + 27
      );

      // Track background lane
      ctx.fillStyle = isActiveTrack ? "#0C1119" : "#070A0F";
      ctx.fillRect(laneLeft, ry, laneW, rowH);
      ctx.strokeStyle = "#171F2C";
      ctx.lineWidth = 1;
      ctx.strokeRect(laneLeft, ry, laneW, rowH);

      // Recorded tape overdub regions
      ctx.save();
      ctx.globalAlpha = track.muted ? 0.28 : 0.92;
      for (let eIdx = 0; eIdx < track.events.length; eIdx++) {
        const ev = track.events[eIdx];
        if (!ev) continue;
        const x0 = laneLeft + (ev.startStep / TAPE_TOTAL_STEPS) * laneW;
        const w = Math.max(
          5,
          (ev.durationSteps / TAPE_TOTAL_STEPS) * laneW - 1
        );
        const clampedW = Math.min(w, laneRight - x0);
        const pitchNorm = Math.min(1, Math.max(0, (ev.midi - 36) / 48));
        const yOff = Math.round((1 - pitchNorm) * (rowH - 12));
        ctx.fillStyle = track.colorHex;
        ctx.fillRect(x0, ry + 3 + yOff, clampedW, 8);
      }
      ctx.restore();
    }

    // Playhead cursor across all 4 tape tracks
    const headX = laneLeft + (snapshot.tapeStep / TAPE_TOTAL_STEPS) * laneW;
    ctx.strokeStyle = snapshot.isRecording ? "#FF5500" : "#10B981";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(headX, startY - 6);
    ctx.lineTo(headX, startY + 4 * (rowH + rowGap));
    ctx.stroke();
  }

  private drawSingleReel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    angle: number,
    running: boolean
  ): void {
    ctx.strokeStyle = running ? "#CBD5E1" : "#64748B";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
      ctx.lineTo(Math.cos(a) * (outerR - 18), Math.sin(a) * (outerR - 18));
      ctx.stroke();

      ctx.fillStyle = "#FF5500";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 28, Math.sin(a) * 28, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  private drawScopeMode(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    // Left half: Time-Domain Graticule Oscilloscope
    const scopeBoxX = 26;
    const scopeBoxY = 80;
    const scopeBoxW = 468;
    const scopeBoxH = 264;

    ctx.fillStyle = "#06090D";
    ctx.fillRect(scopeBoxX, scopeBoxY, scopeBoxW, scopeBoxH);
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(scopeBoxX, scopeBoxY, scopeBoxW, scopeBoxH);

    // Subtle graticule crosshair
    ctx.strokeStyle = "#111A24";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 1; gx < 4; gx++) {
      const x = scopeBoxX + (scopeBoxW / 4) * gx;
      ctx.moveTo(x, scopeBoxY);
      ctx.lineTo(x, scopeBoxY + scopeBoxH);
    }
    for (let gy = 1; gy < 4; gy++) {
      const y = scopeBoxY + (scopeBoxH / 4) * gy;
      ctx.moveTo(scopeBoxX, y);
      ctx.lineTo(scopeBoxX + scopeBoxW, y);
    }
    ctx.stroke();

    ctx.font = '700 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#64748B";
    ctx.textAlign = "left";
    ctx.fillText("TIME DOMAIN // ZERO-X LOCK", scopeBoxX + 12, scopeBoxY + 18);

    this.drawWaveformTrace(
      ctx,
      snapshot,
      scopeBoxX + 14,
      scopeBoxY + scopeBoxH * 0.54,
      scopeBoxW - 28,
      86
    );

    // Right half: 32-Band Logarithmic FFT Spectrum Analyzer + Peak-Hold
    const fftX = 514;
    const fftY = 80;
    const fftW = 484;
    const fftH = 264;

    ctx.fillStyle = "#06090D";
    ctx.fillRect(fftX, fftY, fftW, fftH);
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(fftX, fftY, fftW, fftH);

    ctx.font = '700 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#64748B";
    ctx.textAlign = "left";
    ctx.fillText("32-BAND LOG FFT // PEAK HOLD", fftX + 12, fftY + 18);

    const plotLeft = fftX + 14;
    const plotBottom = fftY + fftH - 16;
    const plotH = fftH - 48;
    const slotW = (fftW - 28) / 32;
    const barW = Math.max(6, slotW - 4);

    for (let b = 0; b < 32; b++) {
      const val = Math.min(1, this.fftBands[b] ?? 0);
      const peak = Math.min(1, this.fftPeaks[b] ?? 0);
      const bx = plotLeft + b * slotW + 2;
      const bh = Math.max(2, Math.round(val * plotH));

      ctx.fillStyle = val > 0.72 ? "#FF5500" : "#10B981";
      ctx.fillRect(bx, plotBottom - bh, barW, bh);

      if (peak > 0.03) {
        const py = plotBottom - Math.round(peak * plotH);
        ctx.fillStyle = "#ECEEF2";
        ctx.fillRect(bx, py - 2, barW, 2);
      }
    }

    // Bottom Telemetry Strip: Active Chord / Note + RMS + Octave
    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(26, 358);
    ctx.lineTo(OLED_WIDTH - 26, 358);
    ctx.stroke();

    let noteText =
      snapshot.lastNote !== null
        ? `LAST ${midiToNoteName(snapshot.lastNote)}`
        : "READY";
    if (this.activeMidiCount > 0) {
      let acc = "";
      const limit = Math.min(6, this.activeMidiCount);
      for (let i = 0; i < limit; i++) {
        const n = this.activeMidiBuf[i] ?? 60;
        acc += (i > 0 ? " " : "") + midiToNoteName(n);
      }
      noteText = acc;
    }

    ctx.textAlign = "left";
    ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = this.activeMidiCount > 0 ? "#FF6A1A" : "#94A3B8";
    ctx.fillText(`NOTES  ${noteText}`, 28, 392);

    ctx.textAlign = "right";
    ctx.font = '600 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#64748B";
    const rmsDb =
      snapshot.audioRms > 0.0001
        ? `${(20 * Math.log10(snapshot.audioRms)).toFixed(1)} dB`
        : "-inf dB";
    ctx.fillText(
      `RMS ${rmsDb}  ·  OCT ${snapshot.octave}  ·  LEN ${snapshot.patternLength}/16`,
      OLED_WIDTH - 28,
      392
    );
  }

  private drawSeqMode(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    const labelX = 28;
    const gridLeft = 128;
    const gridRight = OLED_WIDTH - 28;
    const gridW = gridRight - gridLeft;
    const startY = 82;
    const rowH = 40;
    const rowGap = 8;
    const colW = gridW / 16;

    // 7 lanes x 16 step dot-matrix grid
    for (let r = 0; r < SEQUENCER_LANE_ORDER.length; r++) {
      const laneId = SEQUENCER_LANE_ORDER[r];
      if (!laneId) continue;
      const meta = LANE_LABELS[laneId];
      const ry = startY + r * (rowH + rowGap);
      const isSelected = laneId === snapshot.selectedLane;

      if (isSelected) {
        ctx.fillStyle = "#111722";
        ctx.fillRect(labelX - 4, ry - 2, OLED_WIDTH - 48, rowH + 4);
        ctx.fillStyle = meta.colorHex;
        ctx.fillRect(labelX - 4, ry - 2, 4, rowH + 4);
      }

      ctx.textAlign = "left";
      ctx.font = isSelected
        ? '700 16px "JetBrains Mono", ui-monospace, monospace'
        : '600 15px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = isSelected ? "#F8FAFC" : "#717882";
      ctx.fillText(meta.label, labelX + 10, ry + rowH / 2);

      for (let step = 0; step < 16; step++) {
        const cx = gridLeft + step * colW + 4;
        const cw = colW - 8;
        const isCurrent = step === snapshot.currentStep;
        const inPattern = step < snapshot.patternLength;
        const isBeat = step % 4 === 0;

        let active = false;
        if (laneId === "synth") {
          active = Boolean(snapshot.synthSteps[step]?.active);
        } else {
          active = Boolean(snapshot.drumLanes[laneId][step]?.active);
        }

        if (!inPattern) {
          ctx.fillStyle = "#080B0F";
        } else if (active) {
          ctx.fillStyle =
            isCurrent && snapshot.isPlaying ? "#10B981" : meta.colorHex;
        } else {
          ctx.fillStyle = isBeat ? "#171E29" : "#10151D";
        }
        ctx.fillRect(cx, ry + 5, cw, rowH - 10);

        if (isCurrent && snapshot.isPlaying) {
          ctx.strokeStyle = "#34D399";
          ctx.lineWidth = 2;
          ctx.strokeRect(cx - 1, ry + 3, cw + 2, rowH - 6);
        } else if (isSelected && inPattern) {
          ctx.strokeStyle = "#263040";
          ctx.lineWidth = 1;
          ctx.strokeRect(cx, ry + 5, cw, rowH - 10);
        }
      }
    }
  }

  private drawSynthMode(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    const patch = getPatchDefinition(snapshot.patchIndex);

    // Left Zone: Patch Oscillator Mix + ADSR Vector Envelope
    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(26, 78, 360, 260);

    ctx.textAlign = "left";
    ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#FF6A1A";
    ctx.fillText(patch.displayLabel, 44, 106);

    ctx.font = '600 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#64748B";
    ctx.fillText(
      `DETUNE ${patch.detuneCents}c  ·  SLOP ${patch.slopCents}c`,
      44,
      132
    );

    const oscBars: readonly [string, number, string][] = [
      ["SAW", patch.sawMix, "#FF5500"],
      ["PLS", patch.pulseMix, "#3B82F6"],
      ["TRI", patch.triMix, "#EAB308"],
      ["SUB", patch.subMix, "#10B981"],
    ];

    for (let i = 0; i < oscBars.length; i++) {
      const entry = oscBars[i];
      if (!entry) continue;
      const [label, mix, color] = entry;
      const y = 160 + i * 24;
      ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = "#94A3B8";
      ctx.fillText(label, 44, y + 6);
      ctx.fillStyle = "#11161F";
      ctx.fillRect(88, y, 224, 12);
      ctx.fillStyle = color;
      ctx.fillRect(88, y, Math.round(224 * Math.min(1, mix)), 12);
      ctx.textAlign = "right";
      ctx.fillStyle = "#CBD5E1";
      ctx.fillText(`${Math.round(mix * 100)}%`, 366, y + 6);
      ctx.textAlign = "left";
    }

    // ADSR Contour Graph
    const adsrX = 44;
    const adsrY = 322;
    const adsrW = 322;
    const adsrH = 54;
    const aNorm = Math.min(0.28, Math.max(0.04, patch.ampA * 0.9));
    const dNorm = Math.min(0.32, Math.max(0.1, patch.ampD * 0.4));
    const sY = adsrY - patch.ampS * adsrH;

    ctx.strokeStyle = "#10B981";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(adsrX, adsrY);
    ctx.lineTo(adsrX + adsrW * aNorm, adsrY - adsrH);
    ctx.lineTo(adsrX + adsrW * (aNorm + dNorm), sY);
    ctx.lineTo(adsrX + adsrW * 0.78, sY);
    ctx.lineTo(adsrX + adsrW, adsrY);
    ctx.stroke();

    // Right Zone: Live 24 dB/oct Resonant Filter Frequency Response Curve
    const fltX = 406;
    const fltY = 78;
    const fltW = 592;
    const fltH = 260;

    ctx.fillStyle = "#06090D";
    ctx.fillRect(fltX, fltY, fltW, fltH);
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(fltX, fltY, fltW, fltH);

    const cutoffHz = cutoffNormToHz(snapshot.knobs.cutoff);
    const resoQ = resonanceNormToQ(snapshot.knobs.resonance);

    ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#94A3B8";
    ctx.textAlign = "left";
    ctx.fillText(
      `24dB/OCT LADDER // CUT ${formatKnobDisplay("cutoff", snapshot.knobs.cutoff)}`,
      fltX + 16,
      fltY + 22
    );
    ctx.textAlign = "right";
    ctx.fillStyle = "#3B82F6";
    ctx.fillText(`Q ${resoQ.toFixed(2)}`, fltX + fltW - 16, fltY + 22);

    const baseLineY = fltY + fltH - 28;
    const unitHeight = fltH - 96;

    // 0 dB reference line
    ctx.strokeStyle = "#17202C";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(fltX + 14, baseLineY - unitHeight * 0.62);
    ctx.lineTo(fltX + fltW - 14, baseLineY - unitHeight * 0.62);
    ctx.stroke();

    // Filter frequency response polyline
    ctx.strokeStyle = "#FF5500";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const t = i / 63;
      const freq =
        MIN_CUTOFF_HZ * Math.pow(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ, t);
      const mag = computeFilterResponseMagnitude(
        freq,
        cutoffHz,
        snapshot.knobs.resonance
      );
      const px = fltX + 16 + t * (fltW - 32);
      const py = baseLineY - mag * unitHeight * 0.62;
      this.filterCurveY[i] = py;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Signal Orange cutoff cursor dot on curve
    const cutX = fltX + 16 + snapshot.knobs.cutoff * (fltW - 32);
    const cutMag = computeFilterResponseMagnitude(
      cutoffHz,
      cutoffHz,
      snapshot.knobs.resonance
    );
    const cutY = baseLineY - cutMag * unitHeight * 0.62;
    ctx.fillStyle = "#ECEEF2";
    ctx.beginPath();
    ctx.arc(cutX, cutY, 5, 0, Math.PI * 2);
    ctx.fill();

    // Bottom Gauges: TAPE WARMTH + SPACE MIX
    const drawGauge = (
      x: number,
      label: string,
      val: number,
      color: string
    ) => {
      ctx.textAlign = "left";
      ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = "#94A3B8";
      ctx.fillText(label, x, 376);
      ctx.fillStyle = "#11161F";
      ctx.fillRect(x, 392, 464, 18);
      ctx.fillStyle = color;
      ctx.fillRect(x, 392, Math.round(464 * val), 18);
      ctx.textAlign = "right";
      ctx.fillStyle = "#ECEEF2";
      ctx.fillText(`${Math.round(val * 100)}%`, x + 464, 376);
    };

    drawGauge(26, "TAPE WARMTH", snapshot.knobs.warmth, "#EAB308");
    drawGauge(534, "SPACE MIX", snapshot.knobs.space, "#3B82F6");
  }

  private drawTransientKnobOverlay(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot,
    alpha: number
  ): void {
    const id = snapshot.activeKnob ?? snapshot.lastTouchedKnob;
    const meta = KNOB_META[id];
    const val = snapshot.knobs[id];

    ctx.save();
    ctx.globalAlpha = alpha;

    const bx = 28;
    const by = 368;
    const bw = OLED_WIDTH - 56;
    const bh = 54;

    ctx.fillStyle = "rgba(7, 9, 13, 0.94)";
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = meta.oledAccentHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#ECEEF2";
    ctx.fillText(formatKnobOverlayText(id, val), bx + 18, by + 27);

    // Sleek progress meter inside right side of transient bar
    const meterX = bx + 360;
    const meterW = bw - 380;
    ctx.fillStyle = "#161D28";
    ctx.fillRect(meterX, by + 18, meterW, 18);
    ctx.fillStyle = meta.oledAccentHex;
    ctx.fillRect(meterX, by + 18, Math.round(meterW * val), 18);

    ctx.restore();
  }

  private drawActivityToast(
    ctx: CanvasRenderingContext2D,
    toast: { text: string; colorHex: string },
    alpha: number,
    stackAboveKnobBar: boolean
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    const textW = ctx.measureText(toast.text).width;
    const bw = Math.min(OLED_WIDTH - 56, Math.max(240, textW + 58));
    const bh = 36;
    const bx = (OLED_WIDTH - bw) / 2;
    const by = stackAboveKnobBar ? 324 : 382;

    ctx.fillStyle = "rgba(8, 11, 16, 0.94)";
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = toast.colorHex;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = toast.colorHex;
    ctx.beginPath();
    ctx.arc(bx + 20, by + bh / 2, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ECEEF2";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(toast.text, bx + 34, by + bh / 2);

    ctx.restore();
  }

  private drawWavCaptureBar(
    ctx: CanvasRenderingContext2D,
    capture: {
      active: boolean;
      elapsedSec: number;
      targetSec: number | null;
      peak: number;
    },
    shiftUp: boolean
  ): void {
    const bx = 28;
    const by = shiftUp ? 320 : 374;
    const bw = OLED_WIDTH - 56;
    const bh = 44;

    ctx.fillStyle = "rgba(11, 13, 15, 0.94)";
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = "#FF5500";
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = "#FF5500";
    ctx.beginPath();
    ctx.arc(bx + 22, by + bh / 2, 5, 0, Math.PI * 2);
    ctx.fill();

    const elapsedLabel = `${capture.elapsedSec.toFixed(1).padStart(4, "0")}S`;
    const totalLabel =
      capture.targetSec !== null
        ? ` / ${capture.targetSec.toFixed(1)}S`
        : "";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#ECEEF2";
    ctx.fillText(`BOUNCING .WAV · ${elapsedLabel}${totalLabel}`, bx + 38, by + bh / 2);

    // Stereo peak meter on right side of capture strip
    const meterW = 240;
    const meterX = bx + bw - meterW - 18;
    const meterY = by + 15;
    const meterH = 14;
    ctx.fillStyle = "#161D28";
    ctx.fillRect(meterX, meterY, meterW, meterH);
    const clampedPeak = Math.min(1, Math.max(0, capture.peak));
    ctx.fillStyle = clampedPeak > 0.92 ? "#EF4444" : "#10B981";
    ctx.fillRect(meterX, meterY, Math.round(meterW * clampedPeak), meterH);
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
