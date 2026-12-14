import { describe, expect, it } from "vitest";
import {
  clamp01,
  CODE_TO_SEMITONE,
  formatKnobDisplay,
  isSharpSemitone,
  KEY_COUNT,
  midiToNoteName,
  octaveToBaseMidi,
} from "@/store/keyboardMap";

describe("keyboardMap utilities", () => {
  it("maps octave numbers to MIDI C-root bases", () => {
    expect(octaveToBaseMidi(4)).toBe(60);
    expect(octaveToBaseMidi(2)).toBe(36);
    expect(octaveToBaseMidi(6)).toBe(84);
  });

  it("formats MIDI note numbers to chromatic names accurately", () => {
    expect(midiToNoteName(60)).toBe("C4");
    expect(midiToNoteName(61)).toBe("C#4");
    expect(midiToNoteName(69)).toBe("A4");
    expect(midiToNoteName(83)).toBe("B5");
  });

  it("identifies sharp/flat semitones across a 24-key layout", () => {
    let naturals = 0;
    let sharps = 0;
    for (let s = 0; s < KEY_COUNT; s++) {
      if (isSharpSemitone(s)) sharps += 1;
      else naturals += 1;
    }
    expect(naturals).toBe(14);
    expect(sharps).toBe(10);
  });

  it("maps laptop keyboard codes across chromatic semitones", () => {
    expect(CODE_TO_SEMITONE.KeyA).toBe(0);
    expect(CODE_TO_SEMITONE.KeyW).toBe(1);
    expect(CODE_TO_SEMITONE.KeyF).toBe(5);
    expect(CODE_TO_SEMITONE.KeyK).toBe(12);
    expect(CODE_TO_SEMITONE.Quote).toBe(17);
  });

  it("clamps normalized values strictly to [0, 1]", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(1.8)).toBe(1);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(Number.NaN)).toBe(0);
  });

  it("formats cutoff in Hz/kHz and other knobs as percentage", () => {
    expect(formatKnobDisplay("cutoff", 0)).toBe("60 Hz");
    expect(formatKnobDisplay("cutoff", 1)).toBe("18.00 kHz");
    expect(formatKnobDisplay("resonance", 0.28)).toBe("28%");
    expect(formatKnobDisplay("warmth", 1.5)).toBe("100%");
    expect(formatKnobDisplay("space", -0.2)).toBe("0%");
  });
});
