"use client";

import { useEffect, useRef, type ComponentRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import gsap from "gsap";
import { type CameraPreset, useSynthStore } from "@/store/useSynthStore";

interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: Readonly<Record<CameraPreset, CameraPose>> = {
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

export function CameraRig() {
  const camera = useThree((s) => s.camera);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const tweenRef = useRef<gsap.core.Tween | null>(null);
  const targetTweenRef = useRef<gsap.core.Tween | null>(null);
  const isFirstMountRef = useRef(true);

  const cameraPreset = useSynthStore((s) => s.cameraPreset);
  const cameraRequestVersion = useSynthStore((s) => s.cameraRequestVersion);
  const isDraggingKnob = useSynthStore((s) => s.isDraggingKnob);
  const isInteractingHardware = useSynthStore((s) => s.isInteractingHardware);

  const cancelTweens = () => {
    tweenRef.current?.kill();
    targetTweenRef.current?.kill();
    tweenRef.current = null;
    targetTweenRef.current = null;
  };

  useEffect(() => {
    const pose = CAMERA_PRESETS[cameraPreset];
    const controls = controlsRef.current;

    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      camera.position.set(...pose.position);
      if (controls) {
        controls.target.set(...pose.target);
        controls.update();
      }
      return;
    }

    cancelTweens();

    tweenRef.current = gsap.to(camera.position, {
      x: pose.position[0],
      y: pose.position[1],
      z: pose.position[2],
      duration: 0.92,
      ease: "power3.inOut",
    });

    if (controls) {
      targetTweenRef.current = gsap.to(controls.target, {
        x: pose.target[0],
        y: pose.target[1],
        z: pose.target[2],
        duration: 0.92,
        ease: "power3.inOut",
        onUpdate: () => {
          controls.update();
        },
      });
    }
  }, [camera, cameraPreset, cameraRequestVersion]);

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
      maxDistance={6.0}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2 - 0.08}
      onStart={cancelTweens}
    />
  );
}
