"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { KnobId } from "@/audio/types";
import { KNOB_META } from "@/store/keyboardMap";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";
import {
  createEncoderDialTexture,
  createLabelTexture,
  FINISH_PALETTES,
  type HardwareMaterialBank,
} from "@/scene/materials";

interface RotaryEncoderProps {
  id: KnobId;
  position: [number, number, number];
  materials: HardwareMaterialBank;
}

const MIN_ANGLE = (135 * Math.PI) / 180; // +2.356 rad (0.0 value = bottom-left)
const MAX_ANGLE = -(135 * Math.PI) / 180; // -2.356 rad (1.0 value = bottom-right)

function valueToAngle(value: number): number {
  return MIN_ANGLE + value * (MAX_ANGLE - MIN_ANGLE);
}

export function RotaryEncoder({ id, position, materials }: RotaryEncoderProps) {
  const meta = KNOB_META[id];
  const finish = useSynthStore((s) => s.finish);
  const value = useSynthStore((s) => s.knobs[id]);
  const setKnobValue = useSynthStore((s) => s.setKnobValue);
  const nudgeKnob = useSynthStore((s) => s.nudgeKnob);
  const resetKnob = useSynthStore((s) => s.resetKnob);
  const setActiveKnob = useSynthStore((s) => s.setActiveKnob);
  const setDraggingKnob = useSynthStore((s) => s.setDraggingKnob);

  const rotorRef = useRef<THREE.Group>(null);
  const haloMeshRef = useRef<THREE.Mesh>(null);
  const haloMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloColorRef = useRef<THREE.Color>(new THREE.Color("#FF5500"));
  const lastHaloHexRef = useRef<string>("");
  const currentAngleRef = useRef<number>(valueToAngle(value));
  const targetAngleRef = useRef<number>(valueToAngle(value));
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    startValue: number;
  }>({ active: false, pointerId: null, startY: 0, startValue: value });

  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    targetAngleRef.current = valueToAngle(value);
  }, [value]);

  const palette = FINISH_PALETTES[finish];

  // Memoized cap & indicator materials per encoder, disposed on unmount
  const capMaterial = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: meta.colorHex,
      metalness: 0.14,
      roughness: 0.34,
      roughnessMap: materials.radialBrushMap,
      bumpMap: materials.radialBrushMap,
      bumpScale: 0.0014,
    });
  }, [meta.colorHex, materials.radialBrushMap]);

  const indicatorMaterial = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color:
        id === "space" ? palette.knobIndicatorGraphite : meta.indicatorHex,
      roughness: 0.25,
      metalness: 0.05,
    });
  }, [id, meta.indicatorHex, palette.knobIndicatorGraphite]);

  const dialTexture = useMemo(
    () => createEncoderDialTexture(palette.silkscreenMuted),
    [palette.silkscreenMuted]
  );

  const labelTexture = useMemo(
    () =>
      createLabelTexture({
        text: meta.shortLabel,
        width: 192,
        height: 64,
        fontSize: 32,
        color: palette.silkscreenPrimary,
        letterSpacing: 2,
      }),
    [meta.shortLabel, palette.silkscreenPrimary]
  );

  useEffect(() => {
    return () => {
      capMaterial.dispose();
      indicatorMaterial.dispose();
    };
  }, [capMaterial, indicatorMaterial]);

  useEffect(() => {
    return () => {
      dialTexture.dispose();
    };
  }, [dialTexture]);

  useEffect(() => {
    return () => {
      labelTexture.dispose();
    };
  }, [labelTexture]);

  useEffect(() => {
    if (hovered) {
      document.body.style.cursor = "ns-resize";
      return () => {
        if (!dragStateRef.current.active) {
          document.body.style.cursor = "auto";
        }
      };
    }
    return undefined;
  }, [hovered]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (
        !dragStateRef.current.active ||
        (dragStateRef.current.pointerId !== null &&
          e.pointerId !== dragStateRef.current.pointerId)
      ) {
        return;
      }
      const dy = dragStateRef.current.startY - e.clientY;
      const nextVal = dragStateRef.current.startValue + dy * 0.0052;
      setKnobValue(id, nextVal);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (
        !dragStateRef.current.active ||
        (dragStateRef.current.pointerId !== null &&
          e.pointerId !== dragStateRef.current.pointerId)
      ) {
        return;
      }
      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = null;
      setDraggingKnob(false);
      setActiveKnob(null);
      document.body.style.cursor = "auto";
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [id, setActiveKnob, setDraggingKnob, setKnobValue]);

  useFrame((_, delta) => {
    const rotor = rotorRef.current;
    if (rotor) {
      const dt = Math.min(0.05, delta);
      const alpha = 1 - Math.exp(-20 * dt);
      currentAngleRef.current = THREE.MathUtils.lerp(
        currentAngleRef.current,
        targetAngleRef.current,
        alpha
      );
      rotor.rotation.y = currentAngleRef.current;
    }

    const haloMesh = haloMeshRef.current;
    const haloMat = haloMatRef.current;
    if (haloMesh && haloMat) {
      const activity = useJamStore.getState().remoteKnobActivity[id];
      if (activity) {
        const elapsed = Date.now() - activity.updatedAt;
        if (elapsed >= 0 && elapsed < 1500) {
          const fade = Math.max(0, Math.min(1, 1 - elapsed / 1500));
          if (activity.colorHex !== lastHaloHexRef.current) {
            haloColorRef.current.set(activity.colorHex);
            lastHaloHexRef.current = activity.colorHex;
          }
          haloMesh.visible = true;
          haloMat.color.copy(haloColorRef.current);
          haloMat.emissive.copy(haloColorRef.current);
          haloMat.emissiveIntensity = 2.2 * fade;
          haloMat.opacity = 0.92 * fade;
          return;
        }
      }
      haloMesh.visible = false;
      haloMat.opacity = 0;
      haloMat.emissiveIntensity = 0;
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startValue: useSynthStore.getState().knobs[id],
    };
    setDraggingKnob(true);
    setActiveKnob(id);
    document.body.style.cursor = "ns-resize";
  };

  const handleWheel = (e: ThreeEvent<WheelEvent>) => {
    e.stopPropagation();
    const step = e.deltaY < 0 ? 0.032 : -0.032;
    nudgeKnob(id, step);
  };

  const handleDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    resetKnob(id);
  };

  return (
    <group position={position}>
      {/* Machined circular recessed well */}
      <mesh
        position={[0, 0.001, 0]}
        material={materials.encoderWell}
        receiveShadow
      >
        <cylinderGeometry args={[0.132, 0.132, 0.006, 40]} />
      </mesh>

      {/* Live remote player glowing halo ring inside machined knob well */}
      <mesh
        ref={haloMeshRef}
        position={[0, 0.0046, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <ringGeometry args={[0.114, 0.129, 40]} />
        <meshStandardMaterial
          ref={haloMatRef}
          color="#FF5500"
          emissive="#FF5500"
          emissiveIntensity={0}
          transparent
          opacity={0}
          toneMapped={false}
          roughness={0.2}
          depthWrite={false}
        />
      </mesh>

      {/* Perimeter dial tick marks */}
      <mesh position={[0, 0.0015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.31, 0.31]} />
        <meshBasicMaterial map={dialTexture} transparent depthWrite={false} />
      </mesh>

      {/* Deck silkscreen label */}
      <mesh position={[0, 0.0015, 0.165]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.24, 0.075]} />
        <meshBasicMaterial map={labelTexture} transparent depthWrite={false} />
      </mesh>

      {/* Rotating encoder assembly */}
      <group
        ref={rotorRef}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
        }}
        onPointerDown={handlePointerDown}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
      >
        {/* Metallic anodized lower collar */}
        <mesh
          position={[0, 0.018, 0]}
          material={materials.encoderCollar}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.108, 0.112, 0.03, 40]} />
        </mesh>

        {/* Main color-coded encoder body */}
        <mesh
          position={[0, 0.082, 0]}
          material={capMaterial}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.098, 0.102, 0.11, 44]} />
        </mesh>

        {/* Subtle beveled top crown */}
        <mesh
          position={[0, 0.141, 0]}
          material={capMaterial}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.09, 0.098, 0.01, 44]} />
        </mesh>

        {/* Inlaid top position notch */}
        <mesh
          position={[0, 0.1465, -0.052]}
          material={indicatorMaterial}
          castShadow
        >
          <boxGeometry args={[0.014, 0.004, 0.058]} />
        </mesh>

        {/* Side vertical notch for readability at low angles */}
        <mesh position={[0, 0.11, -0.097]} material={indicatorMaterial}>
          <boxGeometry args={[0.014, 0.055, 0.007]} />
        </mesh>
      </group>
    </group>
  );
}
