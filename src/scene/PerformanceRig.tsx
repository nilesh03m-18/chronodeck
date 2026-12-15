"use client";

import { useEffect, useRef } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { registerSceneCaptureCallback } from "@/lib/sceneCapture";
import {
  BALANCED_FPS_THRESHOLD,
  computeTargetDpr,
  createPerformanceHysteresisState,
  detectInitialQualityTier,
  DOWNGRADE_COOLING_MS,
  ECO_FPS_THRESHOLD,
  evaluateQualityTransition,
  type PerformanceHysteresisState,
  STARTUP_WARMUP_MS,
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
  const latestFpsRef = useRef(60);
  const mountedAtRef = useRef<number>(0);
  const hysteresisRef = useRef<PerformanceHysteresisState>(
    createPerformanceHysteresisState("HIGH", 0)
  );

  // Detect initial tier on mount and anchor the 5-second startup warmup grace period
  useEffect(() => {
    if (typeof window === "undefined") return;
    const now = performance.now();
    mountedAtRef.current = now;
    const initialTier = detectInitialQualityTier({
      hardwareConcurrency: navigator.hardwareConcurrency,
      coarsePointer: window.matchMedia?.("(pointer: coarse)")?.matches ?? false,
      viewportWidth: window.innerWidth,
    });
    hysteresisRef.current = createPerformanceHysteresisState(initialTier, now);
    useTelemetryStore.getState().setAutoQualityTier(initialTier);
  }, []);

  // Apply native HiDPI DPR cleanly on mount, tier change, window resize, or monitor DPI change
  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncPixelRatio = () => {
      const store = useTelemetryStore.getState();
      const targetDpr = computeTargetDpr(
        window.devicePixelRatio || 1,
        store.effectiveQualityTier
      );
      setDpr(targetDpr);
      gl.setPixelRatio(targetDpr);
      store.setTelemetry(latestFpsRef.current, gl.getPixelRatio());
    };

    syncPixelRatio();

    window.addEventListener("resize", syncPixelRatio);
    let mediaCleanup: (() => void) | undefined;
    const attachMediaWatcher = () => {
      mediaCleanup?.();
      const mq = window.matchMedia?.(
        `(resolution: ${window.devicePixelRatio || 1}dppx)`
      );
      if (mq && typeof mq.addEventListener === "function") {
        const onDpiChange = () => {
          syncPixelRatio();
          attachMediaWatcher();
        };
        mq.addEventListener("change", onDpiChange, { once: true });
        mediaCleanup = () => mq.removeEventListener("change", onDpiChange);
      }
    };
    attachMediaWatcher();

    return () => {
      window.removeEventListener("resize", syncPixelRatio);
      mediaCleanup?.();
    };
  }, [effectiveQualityTier, gl, setDpr]);

  // Register on-demand synchronous WebGL snapshot callback (keeps preserveDrawingBuffer=false)
  useEffect(() => {
    return registerSceneCaptureCallback(() => {
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      return gl.domElement;
    });
  }, [camera, gl, scene]);

  // Half-second FPS + live gl.getPixelRatio() telemetry probe & hysteresis evaluator
  useFrame((_, delta) => {
    framesRef.current += 1;
    elapsedRef.current += delta;
    if (elapsedRef.current >= 0.5) {
      const fps = Math.round(framesRef.current / elapsedRef.current);
      latestFpsRef.current = fps;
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
    const now = performance.now();
    if (now - mountedAtRef.current < STARTUP_WARMUP_MS) return;
    if (latestFpsRef.current >= BALANCED_FPS_THRESHOLD) return;

    const current = hysteresisRef.current.tier;
    const next =
      current === "HIGH"
        ? "BALANCED"
        : current === "BALANCED" && latestFpsRef.current < ECO_FPS_THRESHOLD
          ? "ECO"
          : current;
    if (next !== current) {
      hysteresisRef.current = {
        tier: next,
        startedAtMs: hysteresisRef.current.startedAtMs,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: now,
      };
      useTelemetryStore.getState().setAutoQualityTier(next);
    }
  };

  const handleIncline = () => {
    if (qualityOverride !== "AUTO") return;
    const now = performance.now();
    const state = hysteresisRef.current;
    if (now - state.lastDowngradeAtMs < DOWNGRADE_COOLING_MS) return;
    const next =
      state.tier === "ECO"
        ? "BALANCED"
        : state.tier === "BALANCED"
          ? "HIGH"
          : "HIGH";
    if (next !== state.tier) {
      hysteresisRef.current = {
        tier: next,
        startedAtMs: state.startedAtMs,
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
    const now = performance.now();
    if (now - mountedAtRef.current < STARTUP_WARMUP_MS) return;
    if (latestFpsRef.current >= BALANCED_FPS_THRESHOLD) return;

    const current = hysteresisRef.current.tier;
    const next =
      current === "HIGH"
        ? "BALANCED"
        : latestFpsRef.current < ECO_FPS_THRESHOLD
          ? "ECO"
          : current;
    if (next !== current) {
      hysteresisRef.current = {
        tier: next,
        startedAtMs: hysteresisRef.current.startedAtMs,
        lowFpsSinceMs: null,
        ecoFpsSinceMs: null,
        highFpsSinceMs: null,
        lastDowngradeAtMs: now,
      };
      useTelemetryStore.getState().setAutoQualityTier(next);
    }
  };

  return (
    <PerformanceMonitor
      ms={500}
      iterations={8}
      flipflops={4}
      bounds={() => [28, 55]}
      onDecline={handleDecline}
      onIncline={handleIncline}
      onFallback={handleFallback}
    />
  );
}
