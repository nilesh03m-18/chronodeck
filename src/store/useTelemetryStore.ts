import { create } from "zustand";
import {
  type QualityOverride,
  type QualityTier,
  resolveEffectiveQualityTier,
} from "@/scene/performanceTier";

interface TelemetryState {
  fps: number;
  dpr: number;
  autoQualityTier: QualityTier;
  qualityOverride: QualityOverride;
  effectiveQualityTier: QualityTier;

  setTelemetry: (fps: number, dpr: number) => void;
  setAutoQualityTier: (tier: QualityTier) => void;
  setQualityOverride: (override: QualityOverride) => void;
}

export const useTelemetryStore = create<TelemetryState>((set) => ({
  fps: 60,
  dpr: 1,
  autoQualityTier: "HIGH",
  qualityOverride: "AUTO",
  effectiveQualityTier: "HIGH",

  setTelemetry: (fps, dpr) => set({ fps, dpr }),

  setAutoQualityTier: (autoQualityTier) =>
    set((state) => ({
      autoQualityTier,
      effectiveQualityTier: resolveEffectiveQualityTier(
        autoQualityTier,
        state.qualityOverride
      ),
    })),

  setQualityOverride: (qualityOverride) =>
    set((state) => ({
      qualityOverride,
      effectiveQualityTier: resolveEffectiveQualityTier(
        state.autoQualityTier,
        qualityOverride
      ),
    })),
}));
