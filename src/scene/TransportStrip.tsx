"use client";

import { useEffect, useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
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

type TransportActionId = "play" | "rec" | "demo" | "finish";

const DECK_Y = 0.27;
const BTN_W = 0.195;
const BTN_H = 0.028;
const BTN_D = 0.195;

interface TransportButtonDef {
  id: TransportActionId;
  label: string;
  subText: string;
  x: number;
  z: number;
}

const TRANSPORT_BUTTONS: readonly TransportButtonDef[] = [
  { id: "play", label: "PLAY", subText: "SPC", x: -1.365, z: 0.135 },
  { id: "rec", label: "REC", subText: "ARM", x: -1.145, z: 0.135 },
  { id: "demo", label: "DEMO", subText: "SEQ", x: -1.365, z: 0.365 },
  { id: "finish", label: "FINISH", subText: "ALU", x: -1.145, z: 0.365 },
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
  const isDemoGroove = useSynthStore((s) => s.isDemoGroove);
  const togglePlay = useSynthStore((s) => s.togglePlay);
  const toggleRecord = useSynthStore((s) => s.toggleRecord);
  const toggleDemoGroove = useSynthStore((s) => s.toggleDemoGroove);
  const toggleFinish = useSynthStore((s) => s.toggleFinish);

  const groupRef = useRef<THREE.Group>(null);
  const pressAnimRef = useRef<number>(0);

  const palette = FINISH_PALETTES[finish];

  const labelTexture = useMemo(() => {
    return createLabelTexture({
      text: def.label,
      subText: def.subText,
      width: 160,
      height: 120,
      fontSize: 30,
      color: palette.naturalKeyLegend,
      subColor: palette.silkscreenMuted,
    });
  }, [def.label, def.subText, palette.naturalKeyLegend, palette.silkscreenMuted]);

  useEffect(() => {
    return () => {
      labelTexture.dispose();
    };
  }, [labelTexture]);

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const dt = Math.min(0.05, delta);
    pressAnimRef.current *= Math.exp(-16 * dt);
    group.position.y = DECK_Y + 0.017 - pressAnimRef.current;
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    pressAnimRef.current = 0.025; // 2.5mm tactile switch depression
    if (def.id === "play") togglePlay();
    else if (def.id === "rec") toggleRecord();
    else if (def.id === "demo") toggleDemoGroove();
    else toggleFinish();
  };

  let ledMat = materials.ledUnlit;
  if (def.id === "play" && isPlaying) {
    ledMat = materials.ledGreenBright;
  } else if (def.id === "rec" && isRecording) {
    ledMat = materials.ledRedBright;
  } else if (def.id === "demo" && isDemoGroove) {
    ledMat = materials.ledOrangeBright;
  } else if (def.id === "finish" && finish === "STEALTH_GRAPHITE") {
    ledMat = materials.ledOrangeDim;
  }

  return (
    <group
      ref={groupRef}
      position={[def.x, DECK_Y + 0.017, def.z]}
      onClick={handleClick}
    >
      <RoundedBox
        args={[BTN_W, BTN_H, BTN_D]}
        radius={0.008}
        smoothness={4}
        material={materials.transportKey}
        castShadow
        receiveShadow
      />
      <mesh
        position={[0, BTN_H * 0.5 + 0.0008, 0.014]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[0.145, 0.11]} />
        <meshBasicMaterial map={labelTexture} transparent depthWrite={false} />
      </mesh>
      <mesh
        position={[BTN_W * 0.31, BTN_H * 0.5 + 0.001, -BTN_D * 0.31]}
        material={ledMat}
      >
        <cylinderGeometry args={[0.0085, 0.0085, 0.003, 14]} />
      </mesh>
    </group>
  );
}

export function TransportStrip({ materials }: TransportStripProps) {
  return (
    <group>
      {/* Recessed left transport bay */}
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
