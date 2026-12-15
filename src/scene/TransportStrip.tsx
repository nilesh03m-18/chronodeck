"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { useSynthStore } from "@/store/useSynthStore";
import {
  createLabelTexture,
  FINISH_PALETTES,
  type HardwareMaterialBank,
} from "@/scene/materials";

interface TransportStripProps {
  materials: HardwareMaterialBank;
}

type TransportActionId = "rew" | "play" | "ff" | "stop" | "undo" | "rec";

const DECK_Y = 0.27;
const BTN_R = 0.056;
const BTN_H = 0.028;
const KEY_TRAVEL = 0.025;

interface TransportButtonDef {
  id: TransportActionId;
  label: string;
  subText: string;
  x: number;
  z: number;
}

const TRANSPORT_BUTTONS: readonly TransportButtonDef[] = [
  { id: "rew", label: "REW", subText: "<<", x: -1.40, z: 0.145 },
  { id: "play", label: "PLAY", subText: "SPC", x: -1.255, z: 0.145 },
  { id: "ff", label: "FF", subText: ">>", x: -1.11, z: 0.145 },
  { id: "stop", label: "STOP", subText: "RST", x: -1.40, z: 0.355 },
  { id: "undo", label: "UNDO", subText: "C-Z", x: -1.255, z: 0.355 },
  { id: "rec", label: "REC", subText: "ARM", x: -1.11, z: 0.355 },
];

function TransportButton({
  def,
  materials,
}: {
  def: TransportButtonDef;
  materials: HardwareMaterialBank;
}) {
  const finish = useSynthStore((s) => s.finish);
  const isPlaying = useSynthStore((s) => s.isPlaying);
  const isRecording = useSynthStore((s) => s.isRecording);
  const hasUndo = useSynthStore((s) => s.undoStack.length > 0);
  const playTransport = useSynthStore((s) => s.playTransport);
  const stopTransport = useSynthStore((s) => s.stopTransport);
  const toggleRecord = useSynthStore((s) => s.toggleRecord);
  const scrubTape = useSynthStore((s) => s.scrubTape);
  const undo = useSynthStore((s) => s.undo);
  const setInteractingHardware = useSynthStore(
    (s) => s.setInteractingHardware
  );

  const groupRef = useRef<THREE.Group>(null);
  const recLedMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const pressAnimRef = useRef<number>(0);

  const palette = FINISH_PALETTES[finish];
  const isRec = def.id === "rec";

  const labelTexture = useMemo(() => {
    return createLabelTexture({
      text: def.label,
      subText: def.subText,
      width: 128,
      height: 112,
      fontSize: 28,
      color: isRec ? "#111317" : palette.naturalKeyLegend,
      subColor: isRec ? "#291005" : palette.silkscreenMuted,
    });
  }, [
    def.label,
    def.subText,
    isRec,
    palette.naturalKeyLegend,
    palette.silkscreenMuted,
  ]);

  useEffect(() => {
    return () => {
      labelTexture.dispose();
    };
  }, [labelTexture]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const dt = Math.min(0.05, delta);
    pressAnimRef.current *= Math.exp(-16 * dt);
    group.position.y = DECK_Y + 0.017 - pressAnimRef.current;

    if (isRec && recLedMatRef.current) {
      if (isRecording) {
        const pulse = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 7.5);
        recLedMatRef.current.emissiveIntensity = 1.35 + pulse * 1.45;
      } else {
        recLedMatRef.current.emissiveIntensity = 0;
      }
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setInteractingHardware(true);
    pressAnimRef.current = KEY_TRAVEL;
    if (def.id === "rew") scrubTape(-1);
    else if (def.id === "play") playTransport();
    else if (def.id === "ff") scrubTape(1);
    else if (def.id === "stop") stopTransport();
    else if (def.id === "undo") undo();
    else toggleRecord();
  };

  let ledMat = materials.ledUnlit;
  if (def.id === "play" && isPlaying) {
    ledMat = materials.ledPlayheadGreen;
  } else if (def.id === "rec" && isRecording) {
    ledMat = materials.ledRecPulse;
  } else if (def.id === "undo" && hasUndo) {
    ledMat = materials.ledAmberActive;
  } else if (def.id === "stop" && !isPlaying) {
    ledMat = materials.ledOrangeDim;
  }

  return (
    <group
      ref={groupRef}
      position={[def.x, DECK_Y + 0.017, def.z]}
      onPointerDown={handlePointerDown}
    >
      {/* Machined recessed collar well */}
      <mesh
        position={[0, -0.008, 0]}
        material={materials.encoderWell}
        receiveShadow
      >
        <cylinderGeometry args={[BTN_R * 1.1, BTN_R * 1.1, 0.008, 28]} />
      </mesh>

      {/* Circular tactile hardware switch cap */}
      <mesh
        material={isRec ? materials.transportRecCap : materials.transportKey}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[BTN_R, BTN_R * 1.04, BTN_H, 32]} />
      </mesh>

      {/* Top silkscreen legend */}
      <mesh
        position={[0, BTN_H * 0.5 + 0.0008, 0.009]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[0.078, 0.068]} />
        <meshBasicMaterial map={labelTexture} transparent depthWrite={false} />
      </mesh>

      {/* Micro-LED tally */}
      {isRec ? (
        <mesh position={[0, BTN_H * 0.5 + 0.001, -BTN_R * 0.64]}>
          <cylinderGeometry args={[0.0065, 0.0065, 0.003, 14]} />
          <meshStandardMaterial
            ref={recLedMatRef}
            color={isRecording ? "#FF6A1A" : "#1B1E24"}
            emissive="#FF5500"
            emissiveIntensity={isRecording ? 2.4 : 0}
            toneMapped={false}
            roughness={0.14}
            metalness={0.1}
          />
        </mesh>
      ) : (
        <mesh
          position={[0, BTN_H * 0.5 + 0.001, -BTN_R * 0.64]}
          material={ledMat}
        >
          <cylinderGeometry args={[0.0065, 0.0065, 0.003, 14]} />
        </mesh>
      )}
    </group>
  );
}

export function TransportStrip({ materials }: TransportStripProps) {
  return (
    <group>
      {/* Recessed left 3x2 circular transport bay */}
      <mesh
        position={[-1.255, DECK_Y + 0.001, 0.25]}
        material={materials.cavity}
        receiveShadow
      >
        <boxGeometry args={[0.47, 0.004, 0.47]} />
      </mesh>

      {TRANSPORT_BUTTONS.map((def) => (
        <TransportButton key={def.id} def={def} materials={materials} />
      ))}
    </group>
  );
}
