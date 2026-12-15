import type { CameraPreset } from "@/store/useSynthStore";

export type QualityTier = "HIGH" | "BALANCED" | "ECO";
export type QualityOverride = "AUTO" | "HIGH" | "ECO";

export interface QualityProfile {
  readonly tier: QualityTier;
  readonly maxDpr: number;
  readonly enableBloom: boolean;
  readonly bloomMultisampling: number;
  readonly contactShadowResolution: number;
  readonly directionalShadowMapSize: number;
}

export const QUALITY_PROFILES: Readonly<Record<QualityTier, QualityProfile>> = {
  HIGH: {
    tier: "HIGH",
    maxDpr: 2,
    enableBloom: true,
    bloomMultisampling: 4,
    contactShadowResolution: 512,
    directionalShadowMapSize: 2048,
  },
  BALANCED: {
    tier: "BALANCED",
    maxDpr: 2,
    enableBloom: false,
    bloomMultisampling: 0,
    contactShadowResolution: 256,
    directionalShadowMapSize: 1024,
  },
  ECO: {
    tier: "ECO",
    maxDpr: 1,
    enableBloom: false,
    bloomMultisampling: 0,
    contactShadowResolution: 128,
    directionalShadowMapSize: 512,
  },
};

export const STARTUP_WARMUP_MS = 5000;
export const DOWNGRADE_COOLING_MS = 8000;
export const BALANCED_FPS_THRESHOLD = 30;
export const BALANCED_DOWNGRADE_MS = 3000;
export const ECO_FPS_THRESHOLD = 24;
export const ECO_DOWNGRADE_MS = 3000;
export const RECOVER_TO_BALANCED_FPS = 45;
export const RECOVER_TO_HIGH_FPS = 52;

export interface PerformanceHysteresisState {
  tier: QualityTier;
  startedAtMs: number;
  lowFpsSinceMs: number | null;
  ecoFpsSinceMs: number | null;
  highFpsSinceMs: number | null;
  lastDowngradeAtMs: number;
}

export function createPerformanceHysteresisState(
  initialTier: QualityTier = "HIGH",
  startedAtMs = 0
): PerformanceHysteresisState {
  return {
    tier: initialTier,
    startedAtMs,
    lowFpsSinceMs: null,
    ecoFpsSinceMs: null,
    highFpsSinceMs: null,
    lastDowngradeAtMs: -Infinity,
  };
}

/**
 * Clamp native devicePixelRatio cleanly against the active GPU tier cap without ever blurring below 1.0.
 */
export function computeTargetDpr(
  nativeDevicePixelRatio: number,
  tier: QualityTier
): number {
  const safeNative =
    Number.isFinite(nativeDevicePixelRatio) && nativeDevicePixelRatio > 0
      ? nativeDevicePixelRatio
      : 1;
  return Math.max(1, Math.min(safeNative, QUALITY_PROFILES[tier].maxDpr));
}

/**
 * Format DPR cleanly (e.g. 2 -> "2.0", 1.5 -> "1.5", 1.25 -> "1.25").
 */
export function formatDprDisplay(dpr: number): string {
  const safe = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const rounded2 = Math.round(safe * 100) / 100;
  if (Math.abs(rounded2 * 10 - Math.round(rounded2 * 10)) < 0.01) {
    return rounded2.toFixed(1);
  }
  return rounded2.toFixed(2);
}

/**
 * Hysteresis state machine preventing GPU tier oscillation across noisy frame timings
 * and protecting startup shader/AudioWorklet initialization with a 5-second grace period.
 */
export function evaluateQualityTransition(
  prev: PerformanceHysteresisState,
  fps: number,
  nowMs: number
): PerformanceHysteresisState {
  if (!Number.isFinite(fps) || fps <= 0) {
    return prev;
  }

  const { tier, startedAtMs, lastDowngradeAtMs } = prev;
  if (nowMs - startedAtMs < STARTUP_WARMUP_MS) {
    if (
      prev.lowFpsSinceMs !== null ||
      prev.ecoFpsSinceMs !== null ||
      prev.highFpsSinceMs !== null
    ) {
      return {
        tier,
        startedAtMs,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs,
      };
    }
    return prev;
  }

  let { lowFpsSinceMs, ecoFpsSinceMs, highFpsSinceMs } = prev;

  // 1. Track sustained low FPS for downgrade (shed bloom/shadows in BALANCED before ever reducing DPR in ECO)
  if (fps < ECO_FPS_THRESHOLD) {
    ecoFpsSinceMs = ecoFpsSinceMs ?? nowMs;
    lowFpsSinceMs = lowFpsSinceMs ?? nowMs;
    highFpsSinceMs = null;

    if (tier !== "ECO" && nowMs - ecoFpsSinceMs >= ECO_DOWNGRADE_MS) {
      return {
        tier: "ECO",
        startedAtMs,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: nowMs,
      };
    }
  } else {
    ecoFpsSinceMs = null;
  }

  if (fps < BALANCED_FPS_THRESHOLD) {
    lowFpsSinceMs = lowFpsSinceMs ?? nowMs;
    highFpsSinceMs = null;
    if (tier === "HIGH" && nowMs - lowFpsSinceMs >= BALANCED_DOWNGRADE_MS) {
      return {
        tier: "BALANCED",
        startedAtMs,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: nowMs,
      };
    }
  } else {
    lowFpsSinceMs = null;
  }

  // 2. Track sustained high FPS for recovery after cooldown
  const cooldownElapsed = nowMs - lastDowngradeAtMs >= DOWNGRADE_COOLING_MS;
  if (cooldownElapsed) {
    if (tier === "ECO" && fps >= RECOVER_TO_BALANCED_FPS) {
      highFpsSinceMs = highFpsSinceMs ?? nowMs;
      if (nowMs - highFpsSinceMs >= 4000) {
        return {
          tier: "BALANCED",
          startedAtMs,
          lowFpsSinceMs: null,
          ecoFpsSinceMs: null,
          highFpsSinceMs: null,
          lastDowngradeAtMs,
        };
      }
    } else if (tier === "BALANCED" && fps >= RECOVER_TO_HIGH_FPS) {
      highFpsSinceMs = highFpsSinceMs ?? nowMs;
      if (nowMs - highFpsSinceMs >= 5000) {
        return {
          tier: "HIGH",
          startedAtMs,
          lowFpsSinceMs: null,
          ecoFpsSinceMs: null,
          highFpsSinceMs: null,
          lastDowngradeAtMs,
        };
      }
    } else {
      highFpsSinceMs = null;
    }
  } else {
    highFpsSinceMs = null;
  }

  return {
    tier,
    startedAtMs,
    lowFpsSinceMs,
    ecoFpsSinceMs,
    highFpsSinceMs,
    lastDowngradeAtMs,
  };
}

export function resolveEffectiveQualityTier(
  autoTier: QualityTier,
  override: QualityOverride
): QualityTier {
  if (override === "HIGH" || override === "ECO") {
    return override;
  }
  return autoTier;
}

export interface DeviceHints {
  hardwareConcurrency?: number;
  coarsePointer?: boolean;
  viewportWidth?: number;
}

export function detectInitialQualityTier(hints: DeviceHints): QualityTier {
  const cores = hints.hardwareConcurrency ?? 8;
  const width = hints.viewportWidth ?? 1440;
  const isCoarse = Boolean(hints.coarsePointer);

  if (cores <= 2 || (isCoarse && width < 500 && cores <= 4)) {
    return "BALANCED";
  }
  if (isCoarse && width < 900) {
    return "BALANCED";
  }
  return "HIGH";
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface ResponsiveCameraPose extends CameraPose {
  distanceMultiplier: number;
}

export const BASE_CAMERA_PRESETS: Readonly<Record<CameraPreset, CameraPose>> = {
  studio: {
    position: [1.95, 1.85, 2.45],
    target: [0.0, 0.14, 0.02],
  },
  play: {
    position: [0.0, 2.25, 1.75],
    target: [0.0, 0.12, 0.1],
  },
  oled: {
    position: [-0.47, 0.94, 0.44],
    target: [-0.49, 0.27, -0.295],
  },
};

/**
 * Keeps landscape desktop framing identical to Phase 1-4 while pulling camera back cleanly
 * along the view ray on narrow/portrait mobile viewports so the 3.20-unit chassis never clips.
 */
export function computeResponsiveCameraPose(
  preset: CameraPreset,
  aspect: number
): ResponsiveCameraPose {
  const base = BASE_CAMERA_PRESETS[preset];
  if (!Number.isFinite(aspect) || aspect >= 1.15) {
    return {
      position: [...base.position],
      target: [...base.target],
      distanceMultiplier: 1,
    };
  }

  const safeAspect = Math.max(0.42, aspect);
  const referenceSpan = preset === "oled" ? 1.05 : 1.18;
  const multiplier = Math.min(2.35, Math.max(1, referenceSpan / safeAspect));

  const dx = base.position[0] - base.target[0];
  const dy = base.position[1] - base.target[1];
  const dz = base.position[2] - base.target[2];

  return {
    position: [
      base.target[0] + dx * multiplier,
      base.target[1] + dy * multiplier,
      base.target[2] + dz * multiplier,
    ],
    target: [...base.target],
    distanceMultiplier: multiplier,
  };
}
