"use client";

import { useEffect, useRef, type ComponentRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import gsap from "gsap";
import {
  BASE_CAMERA_PRESETS,
  type CameraPose,
  computeResponsiveCameraPose,
} from "@/scene/performanceTier";
import { useSynthStore } from "@/store/useSynthStore";

export type { CameraPose };
export const CAMERA_PRESETS = BASE_CAMERA_PRESETS;

export function CameraRig() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const tweenRef = useRef<gsap.core.Tween | null>(null);
  const targetTweenRef = useRef<gsap.core.Tween | null>(null);
  const isFirstMountRef = useRef(true);
  const prevPresetKeyRef = useRef<string>("");

  const cameraPreset = useSynthStore((s) => s.cameraPreset);
  const cameraRequestVersion = useSynthStore((s) => s.cameraRequestVersion);
  const isDraggingKnob = useSynthStore((s) => s.isDraggingKnob);
  const isInteractingHardware = useSynthStore((s) => s.isInteractingHardware);

  const aspect = size.width / Math.max(1, size.height);
  const pose = computeResponsiveCameraPose(cameraPreset, aspect);
  const [px, py, pz] = pose.position;
  const [tx, ty, tz] = pose.target;

  const cancelTweens = () => {
    tweenRef.current?.kill();
    targetTweenRef.current?.kill();
    tweenRef.current = null;
    targetTweenRef.current = null;
  };

  useEffect(() => {
    const controls = controlsRef.current;
    const presetKey = `${cameraPreset}:${cameraRequestVersion}`;
    const presetChanged = prevPresetKeyRef.current !== presetKey;
    prevPresetKeyRef.current = presetKey;

    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      camera.position.set(px, py, pz);
      if (controls) {
        controls.target.set(tx, ty, tz);
        controls.update();
      }
      return;
    }

    if (!presetChanged) {
      cancelTweens();
      camera.position.set(px, py, pz);
      if (controls) {
        controls.target.set(tx, ty, tz);
        controls.update();
      }
      return;
    }

    cancelTweens();

    tweenRef.current = gsap.to(camera.position, {
      x: px,
      y: py,
      z: pz,
      duration: 0.92,
      ease: "power3.inOut",
    });

    if (controls) {
      targetTweenRef.current = gsap.to(controls.target, {
        x: tx,
        y: ty,
        z: tz,
        duration: 0.92,
        ease: "power3.inOut",
        onUpdate: () => {
          controls.update();
        },
      });
    }
  }, [camera, cameraPreset, cameraRequestVersion, px, py, pz, tx, ty, tz]);

  useEffect(() => {
    return () => {
      cancelTweens();
    };
  }, []);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!isDraggingKnob && !isInteractingHardware}
      enableDamping
      dampingFactor={0.075}
      enablePan={false}
      minDistance={0.78}
      maxDistance={Math.max(6.0, 6.0 * pose.distanceMultiplier)}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2 - 0.08}
      onStart={cancelTweens}
    />
  );
}
