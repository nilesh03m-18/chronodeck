import { describe, expect, it } from "vitest";
import {
  computeAlignedTransportPhase,
  computeClockSyncSample,
  smoothClockSync,
} from "@/lib/jamClock";

describe("jamClock", () => {
  it("computes symmetric NTP RTT and server offset accurately", () => {
    // Client sent at 1000, received at 1040 (40ms RTT), server clock is +500ms ahead -> midpoint 1020 + 500 = 1520
    const sample = computeClockSyncSample(1000, 1040, 1520);
    expect(sample.rttMs).toBe(40);
    expect(sample.offsetMs).toBe(500);
  });

  it("adopts first sample immediately and smooths subsequent samples", () => {
    const first = smoothClockSync(
      { pingMs: null, serverTimeOffsetMs: 0 },
      { rttMs: 24, offsetMs: 120 }
    );
    expect(first.pingMs).toBe(24);
    expect(first.serverTimeOffsetMs).toBe(120);

    const second = smoothClockSync(first, { rttMs: 44, offsetMs: 160 }, 0.25);
    expect(second.pingMs).toBe(29);
    expect(second.serverTimeOffsetMs).toBe(130);
  });

  it("aligns beat phase across 64 tape steps and pattern wrap-around", () => {
    // At 120 BPM, 1 sixteenth step = 125ms
    const phase = computeAlignedTransportPhase({
      startedAtServerMs: 1000,
      startStep: 4,
      bpm: 120,
      estimatedServerNowMs: 1000 + 3 * 125 + 50, // 3.4 steps elapsed -> step 7, 60% remaining (75ms)
      patternLength: 16,
    });

    expect(phase.currentTapeStep).toBe(7);
    expect(phase.currentPatternStep).toBe(7);
    expect(phase.nextTapeStep).toBe(8);
    expect(phase.delaySeconds).toBeCloseTo(0.075, 4);

    // 64-step wrap-around check
    const wrapped = computeAlignedTransportPhase({
      startedAtServerMs: 5000,
      startStep: 62,
      bpm: 120,
      estimatedServerNowMs: 5000 + 4 * 125 + 25,
      patternLength: 8,
    });
    expect(wrapped.currentTapeStep).toBe(2);
    expect(wrapped.currentPatternStep).toBe(2);
    expect(wrapped.nextTapeStep).toBe(3);
  });

  it("handles future scheduled transport anchors gracefully", () => {
    const phase = computeAlignedTransportPhase({
      startedAtServerMs: 2500,
      startStep: 0,
      bpm: 120,
      estimatedServerNowMs: 2400,
      patternLength: 16,
    });

    expect(phase.currentTapeStep).toBe(0);
    expect(phase.nextTapeStep).toBe(0);
    expect(phase.delaySeconds).toBeCloseTo(0.1, 4);
  });
});
