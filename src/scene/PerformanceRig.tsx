"use client";

import { useEffect, useRef } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { registerSceneCaptureCallback } from "@/lib/sceneCapture";
import {
  createPerformanceHysteresisState,
  detectInitialQualityTier,
  evaluateQualityTransition,
  type PerformanceHysteresisState,
  QUALITY_PROFILES,
} from "@/scene/performanceTier";
import { useTelemetryStore } from "@/store/useTelemetryStore";

export function PerformanceRig() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const setDpr = useThree((s) => s.setDpr);

  const effectiveQualityTier = useTelemetryStore((s) => s.effectiveQualityTier);
  const qualityOverride = useTelemetryStore((s) => s.qualityOverride);

  const framesRef = useRef(0);
  const elapsedRef = useRef(0);
  const hysteresisRef = useRef<PerformanceHysteresisState>(
    createPerformanceHysteresisState("HIGH")
  );

  // Detect conservative starting tier on mobile/low-core devices once
  useEffect(() => {
    if (typeof window === "undefined") return;
    const initialTier = detectInitialQualityTier({
      hardwareConcurrency: navigator.hardwareConcurrency,
      coarsePointer: window.matchMedia?.("(pointer: coarse)")?.matches ?? false,
      viewportWidth: window.innerWidth,
    });
    hysteresisRef.current = createPerformanceHysteresisState(initialTier);
    useTelemetryStore.getState().setAutoQualityTier(initialTier);
  }, []);

  // Apply R3F DPR cap whenever resolved tier changes
  useEffect(() => {
    const profile = QUALITY_PROFILES[effectiveQualityTier];
    const nativeDpr =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const targetDpr = Math.min(nativeDpr, profile.maxDpr);
    setDpr(Math.max(1, targetDpr));
  }, [effectiveQualityTier, setDpr]);

  // Register on-demand synchronous WebGL snapshot callback (keeps preserveDrawingBuffer=false)
  useEffect(() => {
    return registerSceneCaptureCallback(() => {
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      return gl.domElement;
    });
  }, [camera, gl, scene]);

  // Half-second FPS + DPR telemetry probe & hysteresis evaluator
  useFrame((_, delta) => {
    framesRef.current += 1;
    elapsedRef.current += delta;
    if (elapsedRef.current >= 0.5) {
      const fps = Math.round(framesRef.current / elapsedRef.current);
      const dpr = gl.getPixelRatio();
      const store = useTelemetryStore.getState();
      store.setTelemetry(fps, dpr);

      if (store.qualityOverride === "AUTO") {
        const nextHysteresis = evaluateQualityTransition(
          hysteresisRef.current,
          fps,
          performance.now()
        );
        if (nextHysteresis.tier !== hysteresisRef.current.tier) {
          store.setAutoQualityTier(nextHysteresis.tier);
        }
        hysteresisRef.current = nextHysteresis;
      }

      framesRef.current = 0;
      elapsedRef.current = 0;
    }
  });

  const handleDecline = () => {
    if (qualityOverride !== "AUTO") return;
    const current = hysteresisRef.current.tier;
    const next = current === "HIGH" ? "BALANCED" : "ECO";
    if (next !== current) {
      hysteresisRef.current = {
        tier: next,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: performance.now(),
      };
      useTelemetryStore.getState().setAutoQualityTier(next);
    }
  };

  const handleIncline = () => {
    if (qualityOverride !== "AUTO") return;
    const now = performance.now();
    const state = hysteresisRef.current;
    if (now - state.lastDowngradeAtMs < 8000) return;
    const next =
      state.tier === "ECO"
        ? "BALANCED"
        : state.tier === "BALANCED"
          ? "HIGH"
          : "HIGH";
    if (next !== state.tier) {
      hysteresisRef.current = {
        tier: next,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: state.lastDowngradeAtMs,
      };
      useTelemetryStore.getState().setAutoQualityTier(next);
    }
  };

  const handleFallback = () => {
    if (qualityOverride !== "AUTO") return;
    hysteresisRef.current = {
      tier: "ECO",
      lowFpsSinceMs: null,
      ecoFpsSinceMs: null,
      highFpsSinceMs: null,
      lastDowngradeAtMs: performance.now(),
    };
    useTelemetryStore.getState().setAutoQualityTier("ECO");
  };

  return (
    <PerformanceMonitor
      ms={350}
      iterations={6}
      flipflops={3}
      bounds={(refreshrate) => (refreshrate > 90 ? [48, 85] : [42, 57])}
      onDecline={handleDecline}
      onIncline={handleIncline}
      onFallback={handleFallback}
    />
  );
}
