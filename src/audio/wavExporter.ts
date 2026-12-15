import { MAX_BPM, MIN_BPM } from "@/store/sequencerTypes";

export const WAV_CAPTURE_WORKLET_URL = "/worklets/wav-capture.js";
export const MAX_LIVE_CAPTURE_SECONDS = 60;

export function calculateLoopFrameCount(
  bars: 4 | 8,
  bpm: number,
  sampleRate: number
): number {
  const safeBpm = Number.isFinite(bpm)
    ? Math.min(MAX_BPM, Math.max(MIN_BPM, bpm))
    : 120;
  const safeRate = Number.isFinite(sampleRate)
    ? Math.max(8000, Math.round(sampleRate))
    : 48000;
  // 4 beats per 4/4 bar
  const durationSeconds = bars * 4 * (60 / safeBpm);
  return Math.max(1, Math.round(durationSeconds * safeRate));
}

export function floatSampleToInt16(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  const clamped = Math.max(-1, Math.min(1, sample));
  if (clamped < 0) {
    return Math.max(-32768, Math.round(clamped * 32768));
  }
  return Math.min(32767, Math.round(clamped * 32767));
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes stereo Float32 chunks into a standard 44-byte RIFF/WAVE 16-bit PCM ArrayBuffer.
 */
export function encodeStereoWavPcm16(
  leftChunks: readonly Float32Array[],
  rightChunks: readonly Float32Array[],
  sampleRate: number,
  exactFrameCount?: number
): ArrayBuffer {
  const safeRate = Number.isFinite(sampleRate)
    ? Math.max(8000, Math.round(sampleRate))
    : 48000;

  let availableFrames = 0;
  for (let i = 0; i < leftChunks.length; i++) {
    availableFrames += leftChunks[i]?.length ?? 0;
  }

  const totalFrames =
    exactFrameCount !== undefined
      ? Math.max(0, Math.floor(exactFrameCount))
      : availableFrames;

  const numChannels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = safeRate * blockAlign;
  const dataByteLength = totalFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  // RIFF Header
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");

  // fmt subchunk
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data subchunk
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  // Interleaved L/R 16-bit PCM samples
  let frameCursor = 0;
  for (let c = 0; c < leftChunks.length && frameCursor < totalFrames; c++) {
    const chL = leftChunks[c];
    const chR = rightChunks[c] ?? chL;
    if (!chL) continue;

    for (let i = 0; i < chL.length && frameCursor < totalFrames; i++) {
      const sampleL = chL[i] ?? 0;
      const sampleR = chR?.[i] ?? sampleL;
      const byteOffset = 44 + frameCursor * blockAlign;
      view.setInt16(byteOffset, floatSampleToInt16(sampleL), true);
      view.setInt16(byteOffset + 2, floatSampleToInt16(sampleR), true);
      frameCursor += 1;
    }
  }

  return buffer;
}

export function formatWavFilename(
  bpm: number,
  patchName: string,
  suffix?: string
): string {
  const safeBpm = Math.round(
    Number.isFinite(bpm) ? Math.min(MAX_BPM, Math.max(MIN_BPM, bpm)) : 120
  );
  const patchSlug =
    patchName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "synth";
  const suffixSlug = suffix
    ? `-${suffix.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
    : "";
  return `chronodeck-${safeBpm}bpm-${patchSlug}${suffixSlug}.wav`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}
