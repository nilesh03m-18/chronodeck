"use client";

import { useEffect, useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  KEY_COUNT,
  SEMITONE_TO_KEY_LABEL,
  isSharpSemitone,
  midiToNoteName,
  octaveToBaseMidi,
} from "@/store/keyboardMap";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";
import {
  createLabelTexture,
  FINISH_PALETTES,
  type HardwareMaterialBank,
} from "@/scene/materials";

interface KeyboardAssemblyProps {
  materials: HardwareMaterialBank;
}

interface KeySpec {
  index: number;
  semitone: number;
  isSharp: boolean;
  x: number;
  z: number;
  baseY: number;
}

const KEY_TRAVEL = 0.025; // Exact 2.5mm physical travel (1 unit = 10cm)
const DECK_Y = 0.27;

const NATURAL_START_X = -0.84;
const NATURAL_PITCH = 0.172;
const NATURAL_W = 0.156;
const NATURAL_H = 0.036;
const NATURAL_D = 0.345;
const NATURAL_Z = 0.342;

const SHARP_H = 0.044;
const SHARP_R = 0.054;
const SHARP_Z = 0.222;

function buildKeySpecs(): KeySpec[] {
  const specs: KeySpec[] = [];
  let naturalIdx = 0;
  let lastNaturalX = NATURAL_START_X;

  for (let i = 0; i < KEY_COUNT; i++) {
    const isSharp = isSharpSemitone(i);
    if (!isSharp) {
      const x = NATURAL_START_X + naturalIdx * NATURAL_PITCH;
      specs.push({
        index: i,
        semitone: i,
        isSharp: false,
        x,
        z: NATURAL_Z,
        baseY: DECK_Y + 0.022,
      });
      lastNaturalX = x;
      naturalIdx += 1;
    } else {
      specs.push({
        index: i,
        semitone: i,
        isSharp: true,
        x: lastNaturalX + NATURAL_PITCH * 0.5,
        z: SHARP_Z,
        baseY: DECK_Y + 0.03,
      });
    }
  }
  return specs;
}

const KEY_SPECS = buildKeySpecs();

interface SingleKeyProps {
  spec: KeySpec;
  materials: HardwareMaterialBank;
  pointerToMidiRef: React.MutableRefObject<Map<number, number>>;
  onReleasePointer: (pointerId: number, expectedMidi?: number) => void;
}

function isMidiStillHeld(
  map: ReadonlyMap<number, number>,
  midi: number
): boolean {
  for (const heldMidi of map.values()) {
    if (heldMidi === midi) return true;
  }
  return false;
}

function SingleKey({
  spec,
  materials,
  pointerToMidiRef,
  onReleasePointer,
}: SingleKeyProps) {
  const finish = useSynthStore((s) => s.finish);
  const octave = useSynthStore((s) => s.octave);
  const midi = octaveToBaseMidi(octave) + spec.semitone;
  const isManualPressed = useSynthStore((s) => Boolean(s.pressedNotes[midi]));
  const remotePress = useJamStore((s) => s.remoteNotesByMidi[midi]);
  const isLoopPressed = useSynthStore(
    (s) => Boolean(s.loopActiveNotes[midi]) || s.demoActiveNote === midi
  );
  const pressNote = useSynthStore((s) => s.pressNote);
  const releaseNote = useSynthStore((s) => s.releaseNote);
  const setInteractingHardware = useSynthStore(
    (s) => s.setInteractingHardware
  );

  const keyGroupRef = useRef<THREE.Group>(null);
  const travelRef = useRef<number>(0);

  const palette = FINISH_PALETTES[finish];
  const noteText = midiToNoteName(midi);
  const shortcutText = SEMITONE_TO_KEY_LABEL[spec.semitone];

  const legendTexture = useMemo(() => {
    return createLabelTexture({
      text: noteText,
      subText: shortcutText,
      width: 128,
      height: 96,
      fontSize: spec.isSharp ? 26 : 28,
      color: spec.isSharp ? palette.sharpKeyLegend : palette.naturalKeyLegend,
      subColor: spec.isSharp
        ? palette.sharpKeyLegend
        : palette.silkscreenMuted,
    });
  }, [
    noteText,
    shortcutText,
    spec.isSharp,
    palette.sharpKeyLegend,
    palette.naturalKeyLegend,
    palette.silkscreenMuted,
  ]);

  useEffect(() => {
    return () => {
      legendTexture.dispose();
    };
  }, [legendTexture]);

  useFrame((_, delta) => {
    const group = keyGroupRef.current;
    if (!group) return;
    const dt = Math.min(0.05, delta);
    const target = isManualPressed
      ? KEY_TRAVEL
      : remotePress
        ? KEY_TRAVEL * 0.9
        : isLoopPressed
          ? KEY_TRAVEL * 0.62
          : 0;

    // Unconditionally stable exponential damping (never diverges at low FPS)
    const speed = isManualPressed || remotePress || isLoopPressed ? 32 : 20;
    const alpha = 1 - Math.exp(-speed * dt);
    travelRef.current += (target - travelRef.current) * alpha;

    group.position.y = spec.baseY - travelRef.current;
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const map = pointerToMidiRef.current;
    const prevMidi = map.get(e.pointerId);
    map.set(e.pointerId, midi);
    setInteractingHardware(true);
    if (
      prevMidi !== undefined &&
      prevMidi >= 0 &&
      prevMidi !== midi &&
      !isMidiStillHeld(map, prevMidi)
    ) {
      releaseNote(prevMidi);
    }
    pressNote(midi);
  };

  const keyLedMaterial = isManualPressed
    ? materials.ledKeyActive
    : isLoopPressed
      ? materials.ledKeyLoopPlayback
      : materials.ledUnlit;

  const handlePointerEnter = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const map = pointerToMidiRef.current;
    if (!map.has(e.pointerId)) return;
    const prevMidi = map.get(e.pointerId);
    map.set(e.pointerId, midi);
    if (
      prevMidi !== undefined &&
      prevMidi >= 0 &&
      prevMidi !== midi &&
      !isMidiStillHeld(map, prevMidi)
    ) {
      releaseNote(prevMidi);
    }
    pressNote(midi);
  };

  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onReleasePointer(e.pointerId);
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    const map = pointerToMidiRef.current;
    if (map.get(e.pointerId) === midi) {
      map.set(e.pointerId, -1);
      if (!isMidiStillHeld(map, midi)) {
        releaseNote(midi);
      }
    }
  };

  return (
    <group
      ref={keyGroupRef}
      position={[spec.x, spec.baseY, spec.z]}
      onPointerDown={handlePointerDown}
      onPointerEnter={handlePointerEnter}
      onPointerUp={handlePointerUp}
      onPointerOut={handlePointerOut}
    >
      {spec.isSharp ? (
        <>
          <mesh material={materials.sharpKey} castShadow receiveShadow>
            <cylinderGeometry args={[SHARP_R, SHARP_R * 1.04, SHARP_H, 32]} />
          </mesh>
          <mesh
            position={[0, SHARP_H * 0.5 + 0.0008, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[0.075, 0.055]} />
            <meshBasicMaterial
              map={legendTexture}
              transparent
              depthWrite={false}
            />
          </mesh>
          {remotePress && !isManualPressed ? (
            <>
              <mesh position={[0, SHARP_H * 0.5 + 0.001, -SHARP_R * 0.56]}>
                <cylinderGeometry args={[0.0055, 0.0055, 0.003, 12]} />
                <meshStandardMaterial
                  color={remotePress.colorHex}
                  emissive={remotePress.colorHex}
                  emissiveIntensity={2.35}
                  toneMapped={false}
                  roughness={0.15}
                />
              </mesh>
              <mesh
                position={[0, SHARP_H * 0.5 + 0.0012, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <ringGeometry args={[SHARP_R * 0.82, SHARP_R * 0.96, 28]} />
                <meshStandardMaterial
                  color={remotePress.colorHex}
                  emissive={remotePress.colorHex}
                  emissiveIntensity={1.65}
                  toneMapped={false}
                  roughness={0.2}
                />
              </mesh>
            </>
          ) : (
            <mesh
              position={[0, SHARP_H * 0.5 + 0.001, -SHARP_R * 0.56]}
              material={keyLedMaterial}
            >
              <cylinderGeometry args={[0.0055, 0.0055, 0.003, 12]} />
            </mesh>
          )}
        </>
      ) : (
        <>
          <RoundedBox
            args={[NATURAL_W, NATURAL_H, NATURAL_D]}
            radius={0.01}
            smoothness={4}
            material={materials.naturalKey}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, NATURAL_H * 0.5 + 0.0008, NATURAL_D * 0.31]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[0.105, 0.078]} />
            <meshBasicMaterial
              map={legendTexture}
              transparent
              depthWrite={false}
            />
          </mesh>
          {remotePress && !isManualPressed ? (
            <>
              <mesh position={[0, NATURAL_H * 0.5 + 0.001, -NATURAL_D * 0.36]}>
                <cylinderGeometry args={[0.006, 0.006, 0.003, 12]} />
                <meshStandardMaterial
                  color={remotePress.colorHex}
                  emissive={remotePress.colorHex}
                  emissiveIntensity={2.35}
                  toneMapped={false}
                  roughness={0.15}
                />
              </mesh>
              <mesh position={[0, NATURAL_H * 0.5 + 0.0012, -NATURAL_D * 0.45]}>
                <boxGeometry args={[NATURAL_W - 0.018, 0.0025, 0.009]} />
                <meshStandardMaterial
                  color={remotePress.colorHex}
                  emissive={remotePress.colorHex}
                  emissiveIntensity={1.65}
                  toneMapped={false}
                  roughness={0.2}
                />
              </mesh>
            </>
          ) : (
            <mesh
              position={[0, NATURAL_H * 0.5 + 0.001, -NATURAL_D * 0.36]}
              material={keyLedMaterial}
            >
              <cylinderGeometry args={[0.006, 0.006, 0.003, 12]} />
            </mesh>
          )}
        </>
      )}
    </group>
  );
}

export function KeyboardAssembly({ materials }: KeyboardAssemblyProps) {
  const pointerToMidiRef = useRef<Map<number, number>>(new Map());

  const releasePointer = (pointerId: number, expectedMidi?: number) => {
    const map = pointerToMidiRef.current;
    const prevMidi = map.get(pointerId);
    if (prevMidi === undefined) return;
    if (expectedMidi !== undefined && prevMidi !== expectedMidi) return;

    map.delete(pointerId);
    if (prevMidi >= 0 && !isMidiStillHeld(map, prevMidi)) {
      useSynthStore.getState().releaseNote(prevMidi);
    }
    if (map.size === 0) {
      useSynthStore.getState().setInteractingHardware(false);
    }
  };

  useEffect(() => {
    const map = pointerToMidiRef.current;
    const handleGlobalPointerUp = (e: PointerEvent) => {
      const prevMidi = map.get(e.pointerId);
      if (prevMidi === undefined) return;
      map.delete(e.pointerId);
      if (prevMidi >= 0 && !isMidiStillHeld(map, prevMidi)) {
        useSynthStore.getState().releaseNote(prevMidi);
      }
      if (map.size === 0) {
        useSynthStore.getState().setInteractingHardware(false);
      }
    };
    window.addEventListener("pointerup", handleGlobalPointerUp);
    window.addEventListener("pointercancel", handleGlobalPointerUp);
    return () => {
      window.removeEventListener("pointerup", handleGlobalPointerUp);
      window.removeEventListener("pointercancel", handleGlobalPointerUp);
    };
  }, []);

  return (
    <group>
      {/* Recessed keywell floor */}
      <mesh
        position={[0.28, DECK_Y + 0.001, 0.342]}
        material={materials.cavity}
        receiveShadow
      >
        <boxGeometry args={[2.46, 0.004, 0.385]} />
      </mesh>

      {KEY_SPECS.map((spec) => (
        <SingleKey
          key={spec.index}
          spec={spec}
          materials={materials}
          pointerToMidiRef={pointerToMidiRef}
          onReleasePointer={releasePointer}
        />
      ))}
    </group>
  );
}
