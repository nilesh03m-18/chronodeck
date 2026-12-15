import { getPatchDefinition } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import type { SynthPatchId, SynthPatchParams } from "@/audio/types";
import { triggerBlobDownload } from "@/audio/wavExporter";
import { captureLiveSceneCanvas } from "@/lib/sceneCapture";
import { useExportStore } from "@/store/useExportStore";
import { useJamStore } from "@/store/jamStore";
import { formatKnobDisplay, KNOB_META, KNOB_ORDER } from "@/store/keyboardMap";
import {
  type DrumLanesState,
  LANE_LABELS,
  SEQUENCER_LANE_ORDER,
  SEQUENCER_STEPS,
  type SynthStepCell,
} from "@/store/sequencerTypes";
import type { ChassisFinish } from "@/store/useSynthStore";

export const SNAPSHOT_CARD_WIDTH = 1600;
export const SNAPSHOT_CARD_HEIGHT = 900;

export interface SnapshotCardMeta {
  finish: ChassisFinish;
  bpm: number;
  swing: number;
  patchIndex: SynthPatchId;
  knobs: SynthPatchParams;
  drumLanes: DrumLanesState;
  synthSteps: readonly SynthStepCell[];
  roomCode: string | null;
  siteLabel?: string;
}

export function formatSnapshotFilename(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const stamp = [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
    "-",
    pad2(date.getHours()),
    pad2(date.getMinutes()),
    pad2(date.getSeconds()),
  ].join("");
  return `chronodeck-card-${stamp}.png`;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const sw = source.width || dw;
  const sh = source.height || dh;
  const srcRatio = sw / Math.max(1, sh);
  const dstRatio = dw / Math.max(1, dh);

  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcRatio > dstRatio) {
    sWidth = sh * dstRatio;
    sx = (sw - sWidth) * 0.5;
  } else {
    sHeight = sw / dstRatio;
    sy = (sh - sHeight) * 0.5;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.drawImage(source, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Composites an offscreen 1600x900 Braun / Teenage Engineering gallery snapshot card.
 */
export function renderStudioSnapshotCard(
  sourceCanvas: HTMLCanvasElement,
  meta: SnapshotCardMeta
): HTMLCanvasElement {
  const card = document.createElement("canvas");
  card.width = SNAPSHOT_CARD_WIDTH;
  card.height = SNAPSHOT_CARD_HEIGHT;
  const ctx = card.getContext("2d");
  if (!ctx) return card;

  // 1. Matte obsidian outer card mat & hairline border
  ctx.fillStyle = "#0B0D0F";
  ctx.fillRect(0, 0, SNAPSHOT_CARD_WIDTH, SNAPSHOT_CARD_HEIGHT);

  const frameX = 28;
  const frameY = 28;
  const frameW = SNAPSHOT_CARD_WIDTH - 56;
  const frameH = SNAPSHOT_CARD_HEIGHT - 56;
  ctx.strokeStyle = "#232830";
  ctx.lineWidth = 1;
  ctx.strokeRect(frameX + 0.5, frameY + 0.5, frameW - 1, frameH - 1);

  // 2. Top metadata bar (y: 28 .. 90)
  const headerBottomY = 90;
  ctx.beginPath();
  ctx.moveTo(frameX, headerBottomY + 0.5);
  ctx.lineTo(frameX + frameW, headerBottomY + 0.5);
  ctx.strokeStyle = "#232830";
  ctx.stroke();

  const finishLabel =
    meta.finish === "FIELD_SILVER" ? "FIELD SILVER" : "STEALTH GRAPHITE";
  const patchLabel = getPatchDefinition(meta.patchIndex).displayLabel;
  const siteLabel = (
    meta.siteLabel ??
    process.env.NEXT_PUBLIC_SITE_LABEL ??
    "CHRONODECK.APP"
  ).toUpperCase();

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FF5500";
  ctx.beginPath();
  ctx.arc(frameX + 28, 59, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#ECEEF2";
  ctx.fillText("CHRONODECK // MK-I", frameX + 46, 59);

  const titleWidth = ctx.measureText("CHRONODECK // MK-I").width;
  ctx.font = '500 14px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#8A9099";
  ctx.fillText(`·  ${finishLabel}`, frameX + 62 + titleWidth, 59);

  // Top-right exact active telemetry + optional room badge
  let rightCursorX = frameX + frameW - 24;
  if (meta.roomCode) {
    const roomText = `ROOM ${meta.roomCode}`;
    ctx.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
    const pillW = ctx.measureText(roomText).width + 24;
    const pillX = rightCursorX - pillW;
    ctx.fillStyle = "#141820";
    ctx.fillRect(pillX, 44, pillW, 30);
    ctx.strokeStyle = "#2D3542";
    ctx.strokeRect(pillX + 0.5, 44.5, pillW - 1, 29);
    ctx.fillStyle = "#FF5500";
    ctx.textAlign = "center";
    ctx.fillText(roomText, pillX + pillW / 2, 59);
    rightCursorX = pillX - 18;
  }

  ctx.textAlign = "right";
  ctx.font = '600 16px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#ECEEF2";
  ctx.fillText(
    `${meta.bpm.toFixed(1)} BPM · ${patchLabel}`,
    rightCursorX,
    59
  );

  // 3. Center 3D Hardware Viewport
  const stageX = 48;
  const stageY = 108;
  const stageW = SNAPSHOT_CARD_WIDTH - 96;
  const stageH = 610;
  ctx.fillStyle = meta.finish === "FIELD_SILVER" ? "#E6E9EF" : "#101217";
  ctx.fillRect(stageX, stageY, stageW, stageH);
  drawCoverImage(ctx, sourceCanvas, stageX, stageY, stageW, stageH);
  ctx.strokeStyle = "#232830";
  ctx.strokeRect(stageX + 0.5, stageY + 0.5, stageW - 1, stageH - 1);

  // 4. Bottom Telemetry & 7x16 Vector Pattern Strip (y: 736 .. 872)
  const footerTopY = 736;
  ctx.beginPath();
  ctx.moveTo(frameX, footerTopY + 0.5);
  ctx.lineTo(frameX + frameW, footerTopY + 0.5);
  ctx.strokeStyle = "#232830";
  ctx.stroke();

  // Procedural 7x16 sequencer mini-grid on bottom-left
  const gridLabelX = 52;
  const gridCellsX = 104;
  const gridTopY = 754;
  const cellW = 30;
  const cellH = 11;
  const colGap = 5;
  const rowGap = 4;

  ctx.textAlign = "left";
  ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';

  for (let r = 0; r < SEQUENCER_LANE_ORDER.length; r++) {
    const laneId = SEQUENCER_LANE_ORDER[r];
    if (!laneId) continue;
    const laneMeta = LANE_LABELS[laneId];
    const rowY = gridTopY + r * (cellH + rowGap);

    ctx.fillStyle = "#8A9099";
    ctx.fillText(laneMeta.short, gridLabelX, rowY + cellH / 2 + 0.5);

    for (let step = 0; step < SEQUENCER_STEPS; step++) {
      const beatOffset = Math.floor(step / 4) * 6;
      const cellX = gridCellsX + step * (cellW + colGap) + beatOffset;
      const isActive =
        laneId === "synth"
          ? Boolean(meta.synthSteps[step]?.active)
          : Boolean(meta.drumLanes[laneId][step]?.active);

      ctx.fillStyle = isActive ? laneMeta.colorHex : "#161B23";
      ctx.fillRect(cellX, rowY, cellW, cellH);
    }
  }

  // Knob parameter readouts + footer watermark on bottom-right
  const knobStartX = 832;
  const knobColW = 116;
  for (let k = 0; k < KNOB_ORDER.length; k++) {
    const knobId = KNOB_ORDER[k];
    if (!knobId) continue;
    const knobMeta = KNOB_META[knobId];
    const kx = knobStartX + k * knobColW;

    ctx.fillStyle = knobMeta.oledAccentHex;
    ctx.fillRect(kx, 760, 8, 8);

    ctx.textAlign = "left";
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#8A9099";
    ctx.fillText(knobMeta.shortLabel, kx + 14, 764);

    ctx.font = '700 15px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#ECEEF2";
    ctx.fillText(formatKnobDisplay(knobId, meta.knobs[knobId]), kx, 788);
  }

  ctx.textAlign = "left";
  ctx.font = '500 12px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#717882";
  ctx.fillText(`SWING ${meta.swing}%  ·  7×16 SEQUENCER`, knobStartX, 842);

  ctx.textAlign = "right";
  ctx.font = '700 14px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#8A9099";
  ctx.fillText(siteLabel, frameX + frameW - 24, 842);

  return card;
}

export async function captureAndDownloadSnapshotCard(
  meta: SnapshotCardMeta
): Promise<string | null> {
  if (typeof document === "undefined") return null;

  const exportStore = useExportStore.getState();
  if (exportStore.isCapturingSnapshot) return null;
  exportStore.setCapturingSnapshot(true);

  try {
    const sourceCanvas = captureLiveSceneCanvas();
    if (!sourceCanvas) {
      useJamStore
        .getState()
        .showHudToast("SNAPSHOT UNAVAILABLE", "3D STAGE NOT READY");
      return null;
    }

    const cardCanvas = renderStudioSnapshotCard(sourceCanvas, meta);
    const filename = formatSnapshotFilename();

    const blob = await new Promise<Blob | null>((resolve) => {
      cardCanvas.toBlob((result) => resolve(result), "image/png");
    });

    if (!blob) {
      useJamStore
        .getState()
        .showHudToast("SNAPSHOT FAILED", "PNG ENCODE ERROR");
      return null;
    }

    triggerBlobDownload(blob, filename);
    getAudioEngine().triggerFoleyShutter();
    useJamStore.getState().showHudToast("SNAPSHOT SAVED", filename);
    return filename;
  } finally {
    exportStore.setCapturingSnapshot(false);
  }
}
