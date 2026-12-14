import { describe, expect, it } from "vitest";
import {
  computeLookaheadSteps,
  createTapeSaturationCurve,
  cutoffNormToHz,
  generateReverbImpulseResponse,
  midiToFreq,
  quantizeDetentIndex,
  resonanceNormToQ,
  stepDurationSeconds,
  SYNTH_PATCHES,
} from "@/audio/dspMath";
import { VoiceAllocator } from "@/audio/voiceAllocator";

describe("dspMath & VoiceAllocator", () => {
  it("converts MIDI note numbers to accurate equal-temperament frequencies", () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 4);
    expect(midiToFreq(81)).toBeCloseTo(880, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
  });

  it("maps cutoff logarithmically from 80 Hz to 16,000 Hz", () => {
    expect(cutoffNormToHz(0)).toBeCloseTo(80, 4);
    expect(cutoffNormToHz(1)).toBeCloseTo(16000, 4);
    // Geometric midpoint: sqrt(80 * 16000) ≈ 1131.37 Hz
    expect(cutoffNormToHz(0.5)).toBeCloseTo(Math.sqrt(80 * 16000), 3);
    expect(cutoffNormToHz(-0.4)).toBeCloseTo(80, 4);
    expect(cutoffNormToHz(1.6)).toBeCloseTo(16000, 4);
  });

  it("clamps resonance strictly below self-oscillation instability", () => {
    expect(resonanceNormToQ(0)).toBeCloseTo(0.55, 4);
    expect(resonanceNormToQ(1)).toBeCloseTo(0.94, 4);
    expect(resonanceNormToQ(1)).toBeLessThan(1.0);
  });

  it("builds bounded asymmetric tape saturation curves with zero DC bias at center", () => {
    const curve = createTapeSaturationCurve(0.85, 2049);
    expect(curve.length).toBe(2049);

    const centerIdx = (curve.length - 1) / 2;
    expect(curve[centerIdx]).toBe(0);

    let maxVal = -Infinity;
    let minVal = Infinity;
    for (let i = 0; i < curve.length; i++) {
      const val = curve[i] ?? 0;
      expect(Number.isFinite(val)).toBe(true);
      maxVal = Math.max(maxVal, val);
      minVal = Math.min(minVal, val);
    }
    expect(maxVal).toBeLessThanOrEqual(1);
    expect(minVal).toBeGreaterThanOrEqual(-1);

    // Asymmetric check: positive & negative extremes differ in magnitude
    const upperMid = curve[Math.floor(curve.length * 0.75)] ?? 0;
    const lowerMid = curve[Math.floor(curve.length * 0.25)] ?? 0;
    expect(Math.abs(upperMid)).not.toBeCloseTo(Math.abs(lowerMid), 2);
  });

  it("generates decorrelated decaying stereo reverb impulse responses", () => {
    const sampleRate = 48000;
    const ir = generateReverbImpulseResponse(sampleRate, 1.5, 2.8);
    expect(ir.left.length).toBe(72000);
    expect(ir.right.length).toBe(72000);

    let earlyEnergy = 0;
    let lateEnergy = 0;
    let diffEnergy = 0;
    for (let i = 0; i < 4800; i++) {
      const l = ir.left[i] ?? 0;
      const r = ir.right[i] ?? 0;
      earlyEnergy += l * l;
      diffEnergy += (l - r) * (l - r);
    }
    for (let i = 48000; i < 72000; i++) {
      const l = ir.left[i] ?? 0;
      lateEnergy += l * l;
    }

    expect(earlyEnergy).toBeGreaterThan(lateEnergy * 5);
    expect(diffEnergy).toBeGreaterThan(0.01);
  });

  it("computes lookahead 16th-note step timings cleanly without drift", () => {
    expect(stepDurationSeconds(120)).toBeCloseTo(0.125, 6);
    const plan = computeLookaheadSteps(1.0, 0.95, 0.32, 120);
    expect(plan.times.length).toBe(3);
    expect(plan.times[0]).toBeCloseTo(1.0, 6);
    expect(plan.times[1]).toBeCloseTo(1.125, 6);
    expect(plan.times[2]).toBeCloseTo(1.25, 6);
    expect(plan.nextStepTime).toBeCloseTo(1.375, 6);
  });

  it("quantizes rotary encoder values into discrete 2.5% detents", () => {
    expect(quantizeDetentIndex(0)).toBe(0);
    expect(quantizeDetentIndex(0.01)).toBe(0);
    expect(quantizeDetentIndex(0.026)).toBe(1);
    expect(quantizeDetentIndex(0.5)).toBe(20);
    expect(quantizeDetentIndex(1.0)).toBe(40);
  });

  it("defines 4 distinct studio synth patches", () => {
    expect(SYNTH_PATCHES).toHaveLength(4);
    expect(SYNTH_PATCHES.map((p) => p.displayLabel)).toEqual([
      "01 FIELD LEAD",
      "02 TAPE PAD",
      "03 SUB PLUCK",
      "04 BRASS KEYS",
    ]);
  });

  it("allocates 8 voices polyphonically, re-triggers matching notes, and steals oldest voice", () => {
    const allocator = new VoiceAllocator(8);

    // Fill all 8 voices cleanly
    for (let n = 0; n < 8; n++) {
      const res = allocator.noteOn(60 + n, 0.8);
      expect(res.slotIndex).toBe(n);
      expect(res.stolenMidi).toBeNull();
    }

    // Re-trigger existing note 62 -> reuses slot 2 without stealing
    const retrigger = allocator.noteOn(62, 0.9);
    expect(retrigger.slotIndex).toBe(2);
    expect(retrigger.stolenMidi).toBeNull();

    // Release note 65 (slot 5) -> 9th note prefers releasing slot 5
    expect(allocator.noteOff(65)).toEqual([5]);
    const ninth = allocator.noteOn(72, 0.85);
    expect(ninth.slotIndex).toBe(5);
    expect(ninth.stolenMidi).toBe(65);

    // All 8 active -> steals oldest active note (MIDI 60 on slot 0)
    const tenth = allocator.noteOn(74, 0.85);
    expect(tenth.slotIndex).toBe(0);
    expect(tenth.stolenMidi).toBe(60);
  });
});
