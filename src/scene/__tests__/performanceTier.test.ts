import { describe, expect, it } from "vitest";
import {
  BALANCED_DOWNGRADE_MS,
  computeResponsiveCameraPose,
  computeTargetDpr,
  createPerformanceHysteresisState,
  detectInitialQualityTier,
  DOWNGRADE_COOLING_MS,
  ECO_DOWNGRADE_MS,
  evaluateQualityTransition,
  formatDprDisplay,
  QUALITY_PROFILES,
  resolveEffectiveQualityTier,
  STARTUP_WARMUP_MS,
} from "@/scene/performanceTier";

describe("performanceTier (Adaptive GPU Scaling & Portrait Camera)", () => {
  it("enforces the 5s startup warmup grace period and preserves DPR in BALANCED", () => {
    const startMs = 1000;
    let state = createPerformanceHysteresisState("HIGH", startMs);

    // Even severe shader-compile frame drops inside the 5s startup warmup MUST NOT downgrade
    state = evaluateQualityTransition(state, 18, startMs + 500);
    state = evaluateQualityTransition(state, 18, startMs + STARTUP_WARMUP_MS - 100);
    expect(state.tier).toBe("HIGH");

    // Once past warmup, brief dips below 30 FPS reset if FPS recovers before 3s
    const afterWarmup = startMs + STARTUP_WARMUP_MS;
    state = evaluateQualityTransition(state, 26, afterWarmup);
    state = evaluateQualityTransition(state, 26, afterWarmup + 1500);
    expect(state.tier).toBe("HIGH");
    state = evaluateQualityTransition(state, 58, afterWarmup + 1800);
    expect(state.tier).toBe("HIGH");

    // Sustained < 30 FPS (but >= 24 FPS) for >= 3s steps HIGH -> BALANCED, keeping maxDpr = 2
    const dropStart = afterWarmup + 2000;
    state = evaluateQualityTransition(state, 27, dropStart);
    state = evaluateQualityTransition(state, 27, dropStart + BALANCED_DOWNGRADE_MS + 50);
    expect(state.tier).toBe("BALANCED");
    expect(QUALITY_PROFILES.BALANCED.maxDpr).toBe(2);
    expect(QUALITY_PROFILES.BALANCED.enableBloom).toBe(false);
    expect(computeTargetDpr(2, state.tier)).toBe(2);

    // Sustained < 24 FPS for >= 3s steps BALANCED -> ECO, reducing DPR to 1
    const ecoStart = dropStart + BALANCED_DOWNGRADE_MS + 500;
    state = evaluateQualityTransition(state, 20, ecoStart);
    state = evaluateQualityTransition(state, 20, ecoStart + ECO_DOWNGRADE_MS + 50);
    expect(state.tier).toBe("ECO");
    expect(QUALITY_PROFILES.ECO.maxDpr).toBe(1);
    expect(computeTargetDpr(2, state.tier)).toBe(1);
  });

  it("enforces downgrade cooldown before allowing quality recovery", () => {
    let state = createPerformanceHysteresisState("HIGH", 0);
    const dropStart = STARTUP_WARMUP_MS + 100;
    state = evaluateQualityTransition(state, 20, dropStart);
    state = evaluateQualityTransition(state, 20, dropStart + ECO_DOWNGRADE_MS + 50);
    expect(state.tier).toBe("ECO");

    // High FPS inside 8s cooldown window stays ECO
    const downgradedAt = state.lastDowngradeAtMs;
    state = evaluateQualityTransition(state, 60, downgradedAt + DOWNGRADE_COOLING_MS - 500);
    expect(state.tier).toBe("ECO");

    // After cooldown expires + 4s sustained >= 45 FPS, recovers ECO -> BALANCED
    const afterCooldown = downgradedAt + DOWNGRADE_COOLING_MS + 100;
    state = evaluateQualityTransition(state, 50, afterCooldown);
    expect(state.tier).toBe("ECO");
    state = evaluateQualityTransition(state, 50, afterCooldown + 4100);
    expect(state.tier).toBe("BALANCED");

    // Sustained >= 52 FPS for 5s recovers BALANCED -> HIGH
    state = evaluateQualityTransition(state, 58, afterCooldown + 4200);
    state = evaluateQualityTransition(state, 58, afterCooldown + 9300);
    expect(state.tier).toBe("HIGH");
  });

  it("honors native DPR up to 2, formats telemetry cleanly, and detects initial tiers", () => {
    expect(resolveEffectiveQualityTier("ECO", "AUTO")).toBe("ECO");
    expect(resolveEffectiveQualityTier("ECO", "HIGH")).toBe("HIGH");
    expect(resolveEffectiveQualityTier("HIGH", "ECO")).toBe("ECO");
    expect(QUALITY_PROFILES.ECO.enableBloom).toBe(false);
    expect(QUALITY_PROFILES.HIGH.maxDpr).toBe(2);
    expect(QUALITY_PROFILES.HIGH.bloomMultisampling).toBe(4);

    expect(computeTargetDpr(2, "HIGH")).toBe(2);
    expect(computeTargetDpr(3, "HIGH")).toBe(2);
    expect(computeTargetDpr(1.5, "HIGH")).toBe(1.5);
    expect(computeTargetDpr(1.25, "BALANCED")).toBe(1.25);
    expect(computeTargetDpr(2, "ECO")).toBe(1);

    expect(formatDprDisplay(2)).toBe("2.0");
    expect(formatDprDisplay(1.5)).toBe("1.5");
    expect(formatDprDisplay(1.25)).toBe("1.25");

    expect(
      detectInitialQualityTier({
        hardwareConcurrency: 12,
        coarsePointer: false,
        viewportWidth: 1440,
      })
    ).toBe("HIGH");
    expect(
      detectInitialQualityTier({
        hardwareConcurrency: 4,
        coarsePointer: true,
        viewportWidth: 390,
      })
    ).toBe("BALANCED");
  });

  it("preserves exact desktop camera coordinates while pulling back for portrait mobile screens", () => {
    const desktopStudio = computeResponsiveCameraPose("studio", 16 / 9);
    expect(desktopStudio.distanceMultiplier).toBe(1);
    expect(desktopStudio.position).toEqual([1.95, 1.85, 2.45]);
    expect(desktopStudio.target).toEqual([0.0, 0.14, 0.02]);

    const mobilePortrait = computeResponsiveCameraPose("studio", 390 / 844);
    expect(mobilePortrait.distanceMultiplier).toBeGreaterThan(2.0);
    expect(mobilePortrait.target).toEqual(desktopStudio.target);
    expect(mobilePortrait.position[2]).toBeGreaterThan(desktopStudio.position[2]);

    const mobileOled = computeResponsiveCameraPose("oled", 390 / 844);
    expect(mobileOled.distanceMultiplier).toBeGreaterThan(1.8);
    expect(mobileOled.target).toEqual([-0.49, 0.27, -0.295]);
  });
});
