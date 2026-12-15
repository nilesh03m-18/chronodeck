import { describe, expect, it } from "vitest";
import {
  buildRecordedTapeEvent,
  getAudibleTapeTracks,
  getTapeEventsForStep,
  quantizeTapeStep,
  wrapTapeStep,
} from "@/audio/tapeLooper";
import { createInitialTapeTracks } from "@/store/factoryGrooves";

describe("4-track quantized tape looper", () => {
  it("wraps and quantizes 4-bar 64-step positions accurately", () => {
    expect(wrapTapeStep(-1)).toBe(63);
    expect(wrapTapeStep(64)).toBe(0);
    expect(quantizeTapeStep(63.8, true)).toBe(0);
    expect(quantizeTapeStep(12.4, true)).toBe(12);
    expect(quantizeTapeStep(12.6, true)).toBe(13);
    expect(quantizeTapeStep(12.42, false)).toBeCloseTo(12.42, 2);
  });

  it("builds quantized and unquantized TapeNoteEvents cleanly across bar wrap", () => {
    const evQuantized = buildRecordedTapeEvent(
      {
        midi: 60,
        velocity: 0.85,
        patchIndex: 0,
        startRawStep: 62.9,
        takeId: 1,
      },
      1.1,
      true,
      "ev-1"
    );
    expect(evQuantized.startStep).toBe(63);
    expect(evQuantized.durationSteps).toBe(2);

    const evFree = buildRecordedTapeEvent(
      {
        midi: 64,
        velocity: 0.72,
        patchIndex: 1,
        startRawStep: 4.2,
        takeId: 1,
      },
      4.25,
      false,
      "ev-2"
    );
    expect(evFree.startStep).toBeCloseTo(4.2, 2);
    expect(evFree.durationSteps).toBeGreaterThanOrEqual(0.25);
  });

  it("enforces studio Solo / Mute priority across the 4 tape tracks", () => {
    const tracks = createInitialTapeTracks();
    tracks[0].muted = true;
    expect(getAudibleTapeTracks(tracks).map((t) => t.id)).toEqual([1, 2, 3]);

    tracks[2].solo = true;
    expect(getAudibleTapeTracks(tracks).map((t) => t.id)).toEqual([2]);

    tracks[2].solo = false;
    tracks[0].muted = false;
    expect(getAudibleTapeTracks(tracks).map((t) => t.id)).toEqual([0, 1, 2, 3]);
  });

  it("retrieves matching audible tape events for a target step window", () => {
    const tracks = createInitialTapeTracks();
    tracks[0].events.push({
      id: "e1",
      takeId: 1,
      midi: 60,
      velocity: 0.8,
      patchIndex: 0,
      startStep: 8.25,
      durationSteps: 2,
    });
    tracks[1].muted = true;
    tracks[1].events.push({
      id: "e2",
      takeId: 1,
      midi: 67,
      velocity: 0.8,
      patchIndex: 0,
      startStep: 8,
      durationSteps: 1,
    });

    const step8 = getTapeEventsForStep(tracks, 8);
    expect(step8).toHaveLength(1);
    expect(step8[0]?.trackId).toBe(0);
    expect(step8[0]?.offsetSteps).toBeCloseTo(0.25, 3);
  });
});
