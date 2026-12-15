import { describe, expect, it } from "vitest";
import {
  calculateLoopFrameCount,
  encodeStereoWavPcm16,
  floatSampleToInt16,
  formatWavFilename,
} from "@/audio/wavExporter";

function readAscii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

describe("wavExporter (16-bit Stereo PCM RIFF/WAVE)", () => {
  it("writes a valid 44-byte RIFF/WAVE stereo 16-bit PCM header and sample payload", () => {
    const sampleRate = 48000;
    const left1 = new Float32Array([0, 0.5, -0.5, 1.0]);
    const right1 = new Float32Array([-1.0, 0.25, -0.25, 0]);
    const left2 = new Float32Array([0.1, -0.1]);
    const right2 = new Float32Array([0.2, -0.2]);

    const buffer = encodeStereoWavPcm16(
      [left1, left2],
      [right1, right2],
      sampleRate
    );
    const expectedFrames = 6;
    const expectedDataBytes = expectedFrames * 2 * 2;
    expect(buffer.byteLength).toBe(44 + expectedDataBytes);

    const view = new DataView(buffer);
    expect(readAscii(view, 0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + expectedDataBytes);
    expect(readAscii(view, 8, 4)).toBe("WAVE");
    expect(readAscii(view, 12, 4)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readAscii(view, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(expectedDataBytes);

    // Frame 0: L=0, R=-32768
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(-32768);
    // Frame 3: L=32767, R=0
    expect(view.getInt16(44 + 3 * 4, true)).toBe(32767);
    expect(view.getInt16(44 + 3 * 4 + 2, true)).toBe(0);
  });

  it("clamps hot signals and non-finite inputs strictly within [-32768, 32767] without wraparound", () => {
    expect(floatSampleToInt16(1.85)).toBe(32767);
    expect(floatSampleToInt16(500)).toBe(32767);
    expect(floatSampleToInt16(-2.5)).toBe(-32768);
    expect(floatSampleToInt16(-999)).toBe(-32768);
    expect(floatSampleToInt16(Number.NaN)).toBe(0);
    expect(floatSampleToInt16(Number.POSITIVE_INFINITY)).toBe(0);
    expect(floatSampleToInt16(Number.NEGATIVE_INFINITY)).toBe(0);

    const buffer = encodeStereoWavPcm16(
      [new Float32Array([2.5, -2.5])],
      [new Float32Array([Number.NaN, 1.0])],
      44100,
      2
    );
    const view = new DataView(buffer);
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(32767);
  });

  it("calculates exact 4-bar and 8-bar loop frame counts across BPMs and sample rates", () => {
    // At 120 BPM, 1 beat = 0.5s, 4 bars (16 beats) = 8.0s
    expect(calculateLoopFrameCount(4, 120, 48000)).toBe(384000);
    expect(calculateLoopFrameCount(8, 120, 48000)).toBe(768000);
    // At 60 BPM, 4 bars = 16.0s
    expect(calculateLoopFrameCount(4, 60, 44100)).toBe(705600);
    // At 180 BPM, 4 bars = 16 * (60/180) = 5.333333...s
    expect(calculateLoopFrameCount(4, 180, 48000)).toBe(256000);
  });

  it("formats clean hardware .wav filenames", () => {
    expect(formatWavFilename(120, "01 FIELD LEAD", "4bar")).toBe(
      "chronodeck-120bpm-01-field-lead-4bar.wav"
    );
    expect(formatWavFilename(98.2, "TAPE PAD", "live")).toBe(
      "chronodeck-98bpm-tape-pad-live.wav"
    );
  });
});
