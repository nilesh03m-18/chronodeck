"use client";

import { useEffect, useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { getAudioEngine } from "@/audio/engine";
import { SEQUENCER_STEPS, useSynthStore } from "@/store/useSynthStore";
import {
  createLabelTexture,
  FINISH_PALETTES,
  type HardwareMaterialBank,
} from "@/scene/materials";

interface SequencerStripProps {
  materials: HardwareMaterialBank;
}

const DECK_Y = 0.27;
const START_X = -0.84;
const STEP_PITCH = 0.1495;
const STEP_Z = 0.025;
const BUTTON_W = 0.126;
const BUTTON_H = 0.024;
const BUTTON_D = 0.092;

interface StepButtonProps {
  index: number;
  x: number;
  materials: HardwareMaterialBank;
}

function StepButton({ index, x, materials }: StepButtonProps) {
  const finish = useSynthStore((s) => s.finish);
  const enabled = useSynthStore((s) => s.sequencerSteps[index] ?? false);
  const isCurrent = useSynthStore((s) => s.currentStep === index);
  const isRunning = useSynthStore((s) => s.isPlaying || s.isDemoGroove);
  const toggleSequencerStep = useSynthStore((s) => s.toggleSequencerStep);

  const buttonRef = useRef<THREE.Group>(null);
  const pressOffsetRef = useRef<number>(0);

  const palette = FINISH_PALETTES[finish];

  const labelTexture = useMemo(() => {
    return createLabelTexture({
      text: String(index + 1).padStart(2, "0"),
      width: 96,
      height: 64,
      fontSize: 30,
      color: palette.naturalKeyLegend,
    });
  }, [index, palette.naturalKeyLegend]);

  useEffect(() => {
    return () => {
      labelTexture.dispose();
    };
  }, [labelTexture]);

  useFrame((_, delta) => {
    const group = buttonRef.current;
    if (!group) return;
    const dt = Math.min(0.05, delta);
    pressOffsetRef.current *= Math.exp(-16 * dt);
    group.position.y = DECK_Y + 0.015 - pressOffsetRef.current;
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    pressOffsetRef.current = 0.018;
    toggleSequencerStep(index);
  };

  let ledMat = materials.ledUnlit;
  if (isCurrent && isRunning) {
    ledMat = materials.ledOrangeBright;
  } else if (enabled) {
    ledMat = materials.ledOrangeDim;
  }

  return (
    <group
      ref={buttonRef}
      position={[x, DECK_Y + 0.015, STEP_Z]}
      onClick={handleClick}
    >
      <RoundedBox
        args={[BUTTON_W, BUTTON_H, BUTTON_D]}
        radius={0.007}
        smoothness={4}
        material={materials.sequencerKey}
        castShadow
        receiveShadow
      />
      <mesh
        position={[0, BUTTON_H * 0.5 + 0.0008, 0.016]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[0.072, 0.044]} />
        <meshBasicMaterial map={labelTexture} transparent depthWrite={false} />
      </mesh>
      <mesh position={[0, BUTTON_H * 0.5 + 0.001, -0.025]} material={ledMat}>
        <cylinderGeometry args={[0.0075, 0.0075, 0.003, 14]} />
      </mesh>
    </group>
  );
}

export function SequencerStrip({ materials }: SequencerStripProps) {
  const stepAccumRef = useRef<number>(0);

  useFrame((_, delta) => {
    // Web Audio lookahead clock owns sequencer timing once audio is active
    if (getAudioEngine().isSchedulerActive()) {
      stepAccumRef.current = 0;
      return;
    }
    const state = useSynthStore.getState();
    if (!state.isPlaying && !state.isDemoGroove) {
      stepAccumRef.current = 0;
      return;
    }
    const stepDuration = 60 / state.bpm / 4; // 16th-note clock
    stepAccumRef.current += Math.min(0.05, delta);
    if (stepAccumRef.current >= stepDuration) {
      stepAccumRef.current -= stepDuration;
      state.advanceStep();
    }
  });

  return (
    <group>
      {/* Recessed sequencer channel */}
      <mesh
        position={[0.28, DECK_Y + 0.001, STEP_Z]}
        material={materials.cavity}
        receiveShadow
      >
        <boxGeometry args={[2.46, 0.004, 0.12]} />
      </mesh>

      {Array.from({ length: SEQUENCER_STEPS }, (_, idx) => (
        <StepButton
          key={idx}
          index={idx}
          x={START_X + idx * STEP_PITCH}
          materials={materials}
        />
      ))}
    </group>
  );
}
