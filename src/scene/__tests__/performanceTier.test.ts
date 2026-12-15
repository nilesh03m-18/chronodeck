import { describe, expect, it } from "vitest";
import {
  computeResponsiveCameraPose,
  createPerformanceHysteresisState,
  detectInitialQualityTier,
  DOWNGRADE_COOLING_MS,
  evaluateQualityTransition,
  QUALITY_PROFILES,
  resolveEffectiveQualityTier,
} from "@/scene/performanceTier";

describe("performanceTier (Adaptive GPU Scaling & Portrait Camera)", () => {
  it("applies hysteresis so brief FPS dips never oscillate quality tiers", () => {
    let state = createPerformanceHysteresisState("HIGH");

    // Brief 500ms drop to 40 FPS does not downgrade
    state = evaluateQualityTransition(state, 40, 1000);
    expect(state.tier).toBe("HIGH");
    state = evaluateQualityTransition(state, 40, 1800);
    expect(state.tier).toBe("HIGH");

    // Recovery back to 60 FPS resets drop timers
    state = evaluateQualityTransition(state, 60, 2200);
    expect(state.tier).toBe("HIGH");

    // Sustained < 48 FPS for >= 2500ms transitions HIGH -> BALANCED
    state = evaluateQualityTransition(state, 44, 3000);
    state = evaluateQualityTransition(state, 44, 5600);
    expect(state.tier).toBe("BALANCED");

    // Sustained < 38 FPS for >= 1500ms transitions BALANCED -> ECO
    state = evaluateQualityTransition(state, 30, 6000);
    state = evaluateQualityTransition(state, 30, 7600);
    expect(state.tier).toBe("ECO");
  });

  it("enforces downgrade cooldown before allowing quality recovery", () => {
    let state = createPerformanceHysteresisState("HIGH");
    state = evaluateQualityTransition(state, 32, 1000);
    state = evaluateQualityTransition(state, 32, 3200);
    expect(state.tier).toBe("ECO");

    // High FPS inside 8s cooldown window stays ECO
    state = evaluateQualityTransition(state, 60, 3200 + DOWNGRADE_COOLING_MS - 500);
    expect(state.tier).toBe("ECO");

    // After cooldown expires + 4s sustained >= 54 FPS, recovers ECO -> BALANCED
    const afterCooldown = 3200 + DOWNGRADE_COOLING_MS + 100;
    state = evaluateQualityTransition(state, 59, afterCooldown);
    expect(state.tier).toBe("ECO");
    state = evaluateQualityTransition(state, 59, afterCooldown + 4100);
    expect(state.tier).toBe("BALANCED");

    // Sustained >= 57 FPS for 5s recovers BALANCED -> HIGH
    state = evaluateQualityTransition(state, 60, afterCooldown + 4200);
    state = evaluateQualityTransition(state, 60, afterCooldown + 9300);
    expect(state.tier).toBe("HIGH");
  });

  it("resolves manual quality overrides and initial mobile device hints", () => {
    expect(resolveEffectiveQualityTier("ECO", "AUTO")).toBe("ECO");
    expect(resolveEffectiveQualityTier("ECO", "HIGH")).toBe("HIGH");
    expect(resolveEffectiveQualityTier("HIGH", "ECO")).toBe("ECO");
    expect(QUALITY_PROFILES.ECO.enableBloom).toBe(false);
    expect(QUALITY_PROFILES.HIGH.maxDpr).toBe(2);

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
