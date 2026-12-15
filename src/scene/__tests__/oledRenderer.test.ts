import { describe, expect, it } from "vitest";
import {
  computeFilterResponseMagnitude,
  computeTransientOverlayAlpha,
  formatKnobOverlayText,
  getNextOledMode,
  OLED_MODES,
  TRANSIENT_OVERLAY_DURATION_MS,
} from "@/scene/oledRenderer";

describe("oledRenderer utilities", () => {
  it("cycles cleanly through all 4 hardware OLED modes", () => {
    expect(OLED_MODES).toEqual(["TAPE", "SCOPE", "SEQ", "SYNTH"]);
    expect(getNextOledMode("TAPE", 1)).toBe("SCOPE");
    expect(getNextOledMode("SCOPE", 1)).toBe("SEQ");
    expect(getNextOledMode("SEQ", 1)).toBe("SYNTH");
    expect(getNextOledMode("SYNTH", 1)).toBe("TAPE");
    expect(getNextOledMode("TAPE", -1)).toBe("SYNTH");
  });

  it("formats transient encoder overlay readouts accurately", () => {
    expect(formatKnobOverlayText("cutoff", 0)).toBe("CUTOFF  80 Hz");
    expect(formatKnobOverlayText("cutoff", 1)).toBe("CUTOFF  16.00 kHz");
    expect(formatKnobOverlayText("space", 0.38)).toBe("SPACE MIX  38%");
  });

  it("keeps transient overlay fully opaque while dragging or before 1050ms, then fades cleanly by 1400ms", () => {
    expect(computeTransientOverlayAlpha(5000, true)).toBe(1);
    expect(computeTransientOverlayAlpha(400, false)).toBe(1);
    expect(computeTransientOverlayAlpha(1050, false)).toBe(1);

    const midFade = computeTransientOverlayAlpha(1225, false);
    expect(midFade).toBeGreaterThan(0.45);
    expect(midFade).toBeLessThan(0.55);

    expect(computeTransientOverlayAlpha(TRANSIENT_OVERLAY_DURATION_MS, false)).toBe(0);
    expect(computeTransientOverlayAlpha(-10, false)).toBe(0);
  });

  it("computes resonant 24dB/oct filter curve with high-frequency rolloff and resonance peak", () => {
    const passband = computeFilterResponseMagnitude(120, 2000, 0.2);
    const stopband = computeFilterResponseMagnitude(12000, 2000, 0.2);
    expect(passband).toBeGreaterThan(stopband * 5);

    const lowResPeak = computeFilterResponseMagnitude(2000, 2000, 0.0);
    const highResPeak = computeFilterResponseMagnitude(2000, 2000, 0.9);
    expect(highResPeak).toBeGreaterThan(lowResPeak);
  });
});
