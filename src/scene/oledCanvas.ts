import * as THREE from "three";
import type { KnobId, SynthPatchParams } from "@/audio/types";
import {
  formatKnobDisplay,
  KNOB_META,
  KNOB_ORDER,
  midiToNoteName,
} from "@/store/keyboardMap";
import type { ChassisFinish } from "@/store/useSynthStore";

export const OLED_WIDTH = 1024;
export const OLED_HEIGHT = 440;

export interface OledSnapshot {
  finish: ChassisFinish;
  knobs: SynthPatchParams;
  activeKnob: KnobId | null;
  lastTouchedKnob: KnobId;
  octave: number;
  pressedNotes: Record<number, boolean>;
  demoActiveNote: number | null;
  lastNote: number | null;
  isPlaying: boolean;
  isRecording: boolean;
  isDemoGroove: boolean;
  bpm: number;
  currentStep: number;
  sequencerSteps: boolean[];
}

export class OledScreenRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D | null;
  private reelAngle = 0;
  private tapeSeconds = 0;
  private wavePhase = 0;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = OLED_WIDTH;
    this.canvas.height = OLED_HEIGHT;
    this.ctx = this.canvas.getContext("2d");

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  public render(snapshot: OledSnapshot, dtSeconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const clampedDt = Math.min(0.1, Math.max(0, dtSeconds));
    const running = snapshot.isPlaying || snapshot.isDemoGroove;
    const speedMultiplier = running ? snapshot.bpm / 120 : 0.08;

    this.reelAngle = (this.reelAngle + clampedDt * 2.2 * speedMultiplier) % (Math.PI * 2);
    if (running) {
      this.tapeSeconds += clampedDt;
    }
    this.wavePhase += clampedDt * (running ? 9.5 : 2.6);

    // 1. True black OLED base + precision grid border
    ctx.fillStyle = "#040608";
    ctx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

    ctx.strokeStyle = "#171C24";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, OLED_WIDTH - 20, OLED_HEIGHT - 20);

    // Subtle horizontal dividers
    ctx.beginPath();
    ctx.moveTo(22, 66);
    ctx.lineTo(OLED_WIDTH - 22, 66);
    ctx.moveTo(22, 344);
    ctx.lineTo(OLED_WIDTH - 22, 344);
    ctx.moveTo(474, 76);
    ctx.lineTo(474, 334);
    ctx.stroke();

    // 2. Top Telemetry Header
    ctx.textBaseline = "middle";
    ctx.font = '700 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#F3F5F8";
    ctx.textAlign = "left";
    ctx.fillText("CHRONODECK MK-I", 28, 38);

    ctx.font = '600 20px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#94A3B8";
    ctx.textAlign = "center";
    ctx.fillText(
      `${snapshot.bpm.toFixed(1)} BPM   OCT ${snapshot.octave}`,
      504,
      38
    );

    // Status pills (right aligned)
    let pillX = OLED_WIDTH - 28;
    const drawPill = (text: string, fg: string, border: string, bg: string) => {
      ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
      const w = ctx.measureText(text).width + 22;
      const x = pillX - w;
      ctx.fillStyle = bg;
      ctx.fillRect(x, 22, w, 30);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, 22, w, 30);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.fillText(text, x + w / 2, 38);
      pillX = x - 10;
    };

    drawPill(
      snapshot.finish === "FIELD_SILVER" ? "SILVER" : "GRAPHITE",
      "#CBD5E1",
      "#334155",
      "#0D1117"
    );

    if (snapshot.isDemoGroove) {
      drawPill("DEMO", "#FF8547", "#FF5500", "#2A1205");
    }
    if (snapshot.isRecording) {
      drawPill("REC", "#FCA5A5", "#EF4444", "#2D0A0A");
    }
    drawPill(
      snapshot.isPlaying ? "PLAY" : "STOP",
      snapshot.isPlaying ? "#4ADE80" : "#94A3B8",
      snapshot.isPlaying ? "#22C55E" : "#334155",
      snapshot.isPlaying ? "#082615" : "#0D1117"
    );

    // 3. Left Zone: Twin Spinning Tape Reels
    this.drawTapeDeck(ctx, running);

    // 4. Right Zone: Active Parameter Readout & 4-Channel Meters
    this.drawTelemetryMeters(ctx, snapshot);

    // 5. Bottom Strip: Active Notes + Reactive Scope + 16-Step Mini Bar
    this.drawBottomStrip(ctx, snapshot);

    this.texture.needsUpdate = true;
  }

  private drawTapeDeck(ctx: CanvasRenderingContext2D, running: boolean): void {
    const leftCx = 148;
    const rightCx = 346;
    const cy = 192;
    const outerR = 76;

    // Tape path guides & ribbon connecting reels
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(leftCx - outerR + 12, cy + 44);
    ctx.lineTo(106, 294);
    ctx.lineTo(388, 294);
    ctx.lineTo(rightCx + outerR - 12, cy + 44);
    ctx.stroke();

    // Guide rollers
    for (const rx of [106, 247, 388]) {
      ctx.fillStyle = "#1E293B";
      ctx.beginPath();
      ctx.arc(rx, 294, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#64748B";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Draw both reels
    this.drawSingleReel(ctx, leftCx, cy, outerR, this.reelAngle, running);
    this.drawSingleReel(ctx, rightCx, cy, outerR, this.reelAngle * 0.94 + 0.7, running);

    // Tape time counter
    const mins = Math.floor(this.tapeSeconds / 60);
    const secs = this.tapeSeconds % 60;
    const counter = `${String(mins).padStart(2, "0")}:${secs
      .toFixed(1)
      .padStart(4, "0")}`;

    ctx.font = '700 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = running ? "#FF6A1A" : "#E2E8F0";
    ctx.textAlign = "center";
    ctx.fillText(`TAPE  ${counter}`, 247, 323);
  }

  private drawSingleReel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    angle: number,
    running: boolean
  ): void {
    // Outer metallic flange
    ctx.strokeStyle = running ? "#CBD5E1" : "#64748B";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    // Magnetic tape spool ring
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 15, 0, Math.PI * 2);
    ctx.stroke();

    // 3 rotating spokes
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16);
      ctx.lineTo(Math.cos(a) * (outerR - 22), Math.sin(a) * (outerR - 22));
      ctx.stroke();

      // Cutout dot on spoke
      ctx.fillStyle = "#FF5500";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 34, Math.sin(a) * 34, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Center hub
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(cx, cy, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawTelemetryMeters(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    const focusId = snapshot.activeKnob ?? snapshot.lastTouchedKnob;
    const focusMeta = KNOB_META[focusId];
    const focusVal = snapshot.knobs[focusId];

    // Top-right focus readout
    ctx.textAlign = "left";
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#94A3B8";
    ctx.fillText(
      snapshot.activeKnob ? `ACTIVE // ${focusMeta.label}` : `PARAM // ${focusMeta.label}`,
      496,
      98
    );

    ctx.font = '700 46px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = focusMeta.oledAccentHex;
    ctx.fillText(formatKnobDisplay(focusId, focusVal), 496, 146);

    // 4 vertical segmented bar meters
    const barStartX = 502;
    const barStep = 124;
    const barW = 86;
    const barTop = 186;
    const barH = 114;

    KNOB_ORDER.forEach((id, idx) => {
      const meta = KNOB_META[id];
      const val = snapshot.knobs[id];
      const x = barStartX + idx * barStep;
      const isFocused = id === focusId;

      ctx.strokeStyle = isFocused ? meta.oledAccentHex : "#263040";
      ctx.lineWidth = isFocused ? 2 : 1.5;
      ctx.strokeRect(x, barTop, barW, barH);

      const segments = 10;
      const litSegments = Math.round(val * segments);
      const segGap = 3;
      const segH = (barH - 12 - (segments - 1) * segGap) / segments;

      for (let s = 0; s < segments; s++) {
        const segY = barTop + barH - 6 - (s + 1) * segH - s * segGap;
        ctx.fillStyle = s < litSegments ? meta.oledAccentHex : "#11161F";
        ctx.fillRect(x + 6, segY, barW - 12, segH);
      }

      ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = isFocused ? "#F8FAFC" : "#94A3B8";
      ctx.textAlign = "center";
      ctx.fillText(meta.shortLabel, x + barW / 2, barTop + barH + 20);
    });
  }

  private drawBottomStrip(
    ctx: CanvasRenderingContext2D,
    snapshot: OledSnapshot
  ): void {
    const activeMidiList = Object.keys(snapshot.pressedNotes)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);

    if (
      snapshot.demoActiveNote !== null &&
      !activeMidiList.includes(snapshot.demoActiveNote)
    ) {
      activeMidiList.push(snapshot.demoActiveNote);
    }

    const noteString =
      activeMidiList.length > 0
        ? activeMidiList.slice(0, 4).map(midiToNoteName).join(" ")
        : snapshot.lastNote !== null
          ? `LAST ${midiToNoteName(snapshot.lastNote)}`
          : "READY";

    ctx.textAlign = "left";
    ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = activeMidiList.length > 0 ? "#FF6A1A" : "#94A3B8";
    ctx.fillText(`KEY  ${noteString}`, 28, 376);

    // Reactive synth oscilloscope trace
    const scopeX = 270;
    const scopeW = 330;
    const scopeMidY = 384;
    const energy =
      activeMidiList.length > 0
        ? 14
        : snapshot.isPlaying || snapshot.isDemoGroove
          ? 7
          : 2;
    const cutoffFactor = 1.4 + snapshot.knobs.cutoff * 3.8;
    const resonanceFactor = snapshot.knobs.resonance * 0.55;

    ctx.strokeStyle = activeMidiList.length > 0 ? "#FF6A1A" : "#38BDF8";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let px = 0; px <= scopeW; px += 4) {
      const t = (px / scopeW) * Math.PI * 2 * cutoffFactor;
      const harmonic =
        Math.sin(t + this.wavePhase) +
        resonanceFactor * Math.sin(t * 2.6 - this.wavePhase * 1.4);
      const env = Math.sin((px / scopeW) * Math.PI);
      const py = scopeMidY + harmonic * energy * env;
      if (px === 0) ctx.moveTo(scopeX + px, py);
      else ctx.lineTo(scopeX + px, py);
    }
    ctx.stroke();

    // 16-step mini sequencer matrix
    const seqX = 626;
    const stepW = 20;
    const gap = 3.5;
    for (let i = 0; i < 16; i++) {
      const x = seqX + i * (stepW + gap);
      const isCurrent = i === snapshot.currentStep;
      const isEnabled = snapshot.sequencerSteps[i] ?? false;

      if (isCurrent && (snapshot.isPlaying || snapshot.isDemoGroove)) {
        ctx.fillStyle = "#FF5500";
      } else if (isEnabled) {
        ctx.fillStyle = "#9A3412";
      } else {
        ctx.fillStyle = "#161B24";
      }
      ctx.fillRect(x, 366, stepW, 34);

      if (isCurrent) {
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, 366, stepW, 34);
      }
    }
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
