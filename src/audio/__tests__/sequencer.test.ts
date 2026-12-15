import { describe, expect, it } from "vitest";
import {
  computeLookaheadWindow,
  computeSwingOffsetSeconds,
} from "@/audio/sequencer";
import {
  FACTORY_GROOVE_ORDER,
  getFactoryGroove,
} from "@/store/factoryGrooves";

describe("sequencer lookahead, swing & factory grooves", () => {
  it("computes swing offset only on odd 16th-note steps within 0%..65%", () => {
    // At 120 BPM, 16th-note step = 0.125s
    expect(computeSwingOffsetSeconds(0, 120, 50)).toBe(0);
    expect(computeSwingOffsetSeconds(2, 120, 65)).toBe(0);
    expect(computeSwingOffsetSeconds(1, 120, 0)).toBe(0);
    // 50% swing -> 0.5 * 0.5 * 0.125 = 0.03125s
    expect(computeSwingOffsetSeconds(1, 120, 50)).toBeCloseTo(0.03125, 6);
    // Clamped at 65% max -> 0.65 * 0.5 * 0.125 = 0.040625s
    expect(computeSwingOffsetSeconds(3, 120, 95)).toBeCloseTo(0.040625, 6);
  });

  it("schedules drift-free lookahead windows across patternLength wrap and 64-step tape counter", () => {
    const plan = computeLookaheadWindow({
      nextGridStepTime: 1.0,
      currentTime: 0.96,
      lookaheadSeconds: 0.3, // up to 1.26s -> steps at 1.0, 1.125, 1.25
      bpm: 120,
      swingPercent: 20,
      startTapeStep: 14,
      patternLength: 16,
    });

    expect(plan.events).toHaveLength(3);
    expect(plan.events[0]?.tapeStep).toBe(14);
    expect(plan.events[0]?.patternStep).toBe(14);
    expect(plan.events[0]?.playTime).toBeCloseTo(1.0, 6);

    expect(plan.events[1]?.tapeStep).toBe(15);
    expect(plan.events[1]?.patternStep).toBe(15);
    // Odd step has swing offset
    expect(plan.events[1]?.playTime).toBeGreaterThan(1.125);

    expect(plan.events[2]?.tapeStep).toBe(16);
    expect(plan.events[2]?.patternStep).toBe(0);
    expect(plan.nextTapeStep).toBe(17);
    expect(plan.nextGridStepTime).toBeCloseTo(1.375, 6);
  });

  it("wraps patternStep cleanly for odd pattern lengths such as 7 steps", () => {
    const plan = computeLookaheadWindow({
      nextGridStepTime: 2.0,
      currentTime: 2.0,
      lookaheadSeconds: 0.26,
      bpm: 120,
      swingPercent: 0,
      startTapeStep: 6,
      patternLength: 7,
    });

    expect(plan.events.map((e) => e.patternStep)).toEqual([6, 0, 1]);
    expect(plan.events.map((e) => e.tapeStep)).toEqual([6, 7, 8]);
  });

  it("provides 3 complete Factory Grooves (Night Drive, Tokyo Tape, Acid Field)", () => {
    expect(FACTORY_GROOVE_ORDER).toEqual([
      "night-drive",
      "tokyo-tape",
      "acid-field",
    ]);

    const nightDrive = getFactoryGroove("night-drive");
    expect(nightDrive.displayLabel).toBe("01 NIGHT DRIVE");
    expect(nightDrive.bpm).toBe(120);

    const tokyo = getFactoryGroove("tokyo-tape");
    expect(tokyo.displayLabel).toBe("02 TOKYO TAPE");
    expect(tokyo.bpm).toBe(98);

    const acid = getFactoryGroove("acid-field");
    expect(acid.displayLabel).toBe("03 ACID FIELD");
    expect(acid.bpm).toBe(128);
  });
});
