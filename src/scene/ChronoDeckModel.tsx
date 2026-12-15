"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { getAudioEngine } from "@/audio/engine";
import { KNOB_ORDER } from "@/store/keyboardMap";
import { useExportStore } from "@/store/useExportStore";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";
import { KeyboardAssembly } from "@/scene/KeyboardAssembly";
import {
  applyFinishToMaterials,
  configureTextureAnisotropy,
  createHardwareMaterialBank,
  createLabelTexture,
  FINISH_PALETTES,
} from "@/scene/materials";
import { OledScreenRenderer } from "@/scene/oledRenderer";
import { RotaryEncoder } from "@/scene/RotaryEncoder";
import { SequencerStrip } from "@/scene/SequencerStrip";
import { TransportStrip } from "@/scene/TransportStrip";

const DECK_Y = 0.27;

const ENCODER_POSITIONS: readonly [number, number, number][] = [
  [0.2, DECK_Y, -0.295],
  [0.58, DECK_Y, -0.295],
  [0.96, DECK_Y, -0.295],
  [1.34, DECK_Y, -0.295],
];

const FOOT_POSITIONS: readonly [number, number, number][] = [
  [-1.38, 0.0125, -0.44],
  [1.38, 0.0125, -0.44],
  [-1.38, 0.0125, 0.44],
  [1.38, 0.0125, 0.44],
];

interface HoleOffset {
  x: number;
  z: number;
}

function buildSpeakerGrid(): HoleOffset[] {
  const holes: HoleOffset[] = [];
  const spacing = 0.024;
  const maxR = 0.165;
  for (let row = -8; row <= 8; row++) {
    const z = row * spacing * 0.866;
    const xShift = Math.abs(row % 2) === 1 ? spacing * 0.5 : 0;
    for (let col = -8; col <= 8; col++) {
      const x = col * spacing + xShift;
      if (Math.hypot(x, z) <= maxR) {
        holes.push({ x, z });
      }
    }
  }
  return holes;
}

const SPEAKER_HOLES = buildSpeakerGrid();

export function ChronoDeckModel() {
  const gl = useThree((s) => s.gl);
  const finish = useSynthStore((s) => s.finish);
  const maxAnisotropy = useMemo(() => configureTextureAnisotropy(gl), [gl]);

  const materials = useMemo(
    () =>
      createHardwareMaterialBank(
        useSynthStore.getState().finish,
        maxAnisotropy
      ),
    [maxAnisotropy]
  );
  const oledRenderer = useMemo(
    () => new OledScreenRenderer(maxAnisotropy),
    [maxAnisotropy]
  );

  const speakerMeshRef = useRef<THREE.InstancedMesh>(null);
  const waveBufferRef = useRef<Float32Array<ArrayBuffer>>(
    new Float32Array(512)
  );
  const fftBufferRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(512));
  const loopNoteScratchRef = useRef<number[]>([]);
  const wavCaptureScratchRef = useRef({
    active: false,
    elapsedSec: 0,
    targetSec: null as number | null,
    peak: 0,
  });

  useEffect(() => {
    applyFinishToMaterials(materials, finish);
  }, [finish, materials]);

  useEffect(() => {
    const clearHardwareLock = () => {
      useSynthStore.getState().setInteractingHardware(false);
    };
    window.addEventListener("pointerup", clearHardwareLock);
    window.addEventListener("pointercancel", clearHardwareLock);
    return () => {
      window.removeEventListener("pointerup", clearHardwareLock);
      window.removeEventListener("pointercancel", clearHardwareLock);
    };
  }, []);

  useEffect(() => {
    return () => {
      materials.dispose();
      oledRenderer.dispose();
    };
  }, [materials, oledRenderer]);

  const palette = FINISH_PALETTES[finish];

  const brandTexture = useMemo(() => {
    return createLabelTexture({
      text: "CHRONODECK",
      subText: "MK-I // FIELD SYNTH",
      width: 384,
      height: 96,
      fontSize: 34,
      color: palette.silkscreenPrimary,
      subColor: palette.silkscreenMuted,
      letterSpacing: 3,
      align: "left",
      anisotropy: maxAnisotropy,
    });
  }, [palette.silkscreenPrimary, palette.silkscreenMuted, maxAnisotropy]);

  useEffect(() => {
    return () => {
      brandTexture.dispose();
    };
  }, [brandTexture]);

  // Populate speaker perforation matrix once (zero allocations inside useFrame)
  useLayoutEffect(() => {
    const mesh = speakerMeshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    SPEAKER_HOLES.forEach((hole, index) => {
      dummy.position.set(hole.x, 0, hole.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  // Live 1024x440 multi-mode OLED CanvasTexture updates without allocating
  useFrame((_, delta) => {
    const engine = getAudioEngine();
    const s = useSynthStore.getState();

    // Sync step LEDs + 4-track tape head + loop key highlights to Web Audio lookahead clock
    const audioSync = engine.drainVisualSync();
    if (audioSync) {
      const scratch = loopNoteScratchRef.current;
      scratch.length = 0;
      for (let i = 0; i < audioSync.loopNoteCount; i++) {
        const midi = audioSync.loopNotes[i];
        if (midi !== undefined) scratch.push(midi);
      }
      s.syncStepFromAudio(
        audioSync.step,
        audioSync.demoNote,
        audioSync.tapeStep,
        scratch
      );
    }

    const audioRms = engine.copyTimeDomainData(waveBufferRef.current);
    engine.copyFrequencyData(fftBufferRef.current);
    const updated = useSynthStore.getState();
    const jam = useJamStore.getState();
    const exp = useExportStore.getState();
    const wavScratch = wavCaptureScratchRef.current;
    wavScratch.active = exp.wavMode !== "idle";
    wavScratch.elapsedSec = exp.wavElapsedSec;
    wavScratch.targetSec = exp.wavTargetSec;
    wavScratch.peak = exp.wavPeak;

    oledRenderer.render(
      {
        finish: updated.finish,
        oledMode: updated.oledMode,
        knobs: updated.knobs,
        activeKnob: updated.activeKnob,
        lastTouchedKnob: updated.lastTouchedKnob,
        lastKnobChangeAt: updated.lastKnobChangeAt,
        nowMs: Date.now(),
        octave: updated.octave,
        pressedNotes: updated.pressedNotes,
        loopActiveNotes: updated.loopActiveNotes,
        demoActiveNote: updated.demoActiveNote,
        lastNote: updated.lastNote,
        isPlaying: updated.isPlaying,
        isRecording: updated.isRecording,
        isDemoGroove: updated.isDemoGroove,
        bpm: updated.bpm,
        swing: updated.swing,
        patternLength: updated.patternLength,
        currentStep: updated.currentStep,
        tapeStep: updated.tapeStep,
        selectedLane: updated.selectedLane,
        drumLanes: updated.drumLanes,
        synthSteps: updated.synthSteps,
        tapeTracks: updated.tapeTracks,
        activeTapeTrack: updated.activeTapeTrack,
        tapeQuantize: updated.tapeQuantize,
        tapeScrubImpulse: updated.tapeScrubImpulse,
        audioStatus: updated.audioStatus,
        patchIndex: updated.patchIndex,
        waveform: waveBufferRef.current,
        fftData: fftBufferRef.current,
        audioRms,
        jamRoomCode: jam.roomCode,
        jamPlayerCount: jam.players.length,
        activityToast: jam.oledActivityToast,
        wavCapture: wavScratch,
      },
      delta
    );
  });

  const handleOledPointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const store = useSynthStore.getState();
    store.setInteractingHardware(true);
    store.cycleOledMode(1);
  };

  return (
    <group>
      {/* 4 Vulcanized rubber underside feet resting flush on Y = 0 */}
      {FOOT_POSITIONS.map((pos, idx) => (
        <mesh
          key={idx}
          position={pos}
          material={materials.rubberFoot}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.075, 0.082, 0.025, 24]} />
        </mesh>
      ))}

      {/* Main CNC-machined chamfered aluminum slab: 320mm x 24mm x 118mm */}
      <RoundedBox
        args={[3.2, 0.24, 1.18]}
        radius={0.036}
        smoothness={6}
        position={[0, 0.145, 0]}
        material={materials.chassis}
        castShadow
        receiveShadow
      />

      {/* Subtle top-deck anodized chamfer bezel seam */}
      <RoundedBox
        args={[3.08, 0.006, 1.08]}
        radius={0.002}
        smoothness={3}
        position={[0, 0.2655, 0]}
        material={materials.bezelSeam}
        receiveShadow
      />

      {/* Raised brushed aluminum top deck plate (top face = DECK_Y 0.270) */}
      <RoundedBox
        args={[3.04, 0.006, 1.04]}
        radius={0.002}
        smoothness={3}
        position={[0, 0.267, 0]}
        material={materials.chassis}
        receiveShadow
      />

      {/* Rear & side machined I/O ports (3.5mm jacks + USB-C) for 360° orbit inspection */}
      <group position={[0, 0.145, -0.592]}>
        {[-1.15, -0.98, -0.81].map((px, i) => (
          <group key={i} position={[px, 0, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} material={materials.portMetal}>
              <cylinderGeometry args={[0.028, 0.028, 0.012, 20]} />
            </mesh>
            <mesh
              position={[0, 0, -0.005]}
              rotation={[Math.PI / 2, 0, 0]}
              material={materials.speakerHole}
            >
              <cylinderGeometry args={[0.016, 0.016, 0.008, 16]} />
            </mesh>
          </group>
        ))}
        {/* USB-C machined slot */}
        <mesh position={[-0.55, 0, -0.002]} material={materials.speakerHole}>
          <boxGeometry args={[0.095, 0.032, 0.01]} />
        </mesh>
        {/* Recessed hardware power toggle */}
        <mesh position={[1.18, 0, -0.008]} material={materials.rubberFoot}>
          <boxGeometry args={[0.085, 0.036, 0.018]} />
        </mesh>
      </group>

      {/* Left-deck instanced circular speaker perforation matrix */}
      <group position={[-1.255, DECK_Y + 0.0012, -0.275]}>
        <instancedMesh
          ref={speakerMeshRef}
          args={[undefined, undefined, SPEAKER_HOLES.length]}
          material={materials.speakerHole}
        >
          <circleGeometry args={[0.0072, 12]} />
        </instancedMesh>
      </group>

      {/* CHRONODECK MK-I deck silkscreen above speaker */}
      <mesh
        position={[-1.245, DECK_Y + 0.0015, -0.49]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[0.42, 0.09]} />
        <meshBasicMaterial map={brandTexture} transparent depthWrite={false} />
      </mesh>

      {/* Flush Black-Glass OLED Bezel & Live 1024x440 Vector Telemetry Screen */}
      <group position={[-0.49, DECK_Y, -0.295]}>
        {/* Outer machined bezel recess */}
        <RoundedBox
          args={[0.88, 0.006, 0.4]}
          radius={0.002}
          smoothness={3}
          position={[0, 0.002, 0]}
          material={materials.encoderWell}
          receiveShadow
        />
        {/* Flush black-glass glossy bezel */}
        <RoundedBox
          args={[0.856, 0.006, 0.378]}
          radius={0.002}
          smoothness={3}
          position={[0, 0.004, 0]}
          material={materials.oledGlass}
        />
        {/* Crisp 1024x440 active OLED display (clickable to cycle TAPE/SCOPE/SEQ/SYNTH) */}
        <mesh
          position={[0, 0.0078, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerDown={handleOledPointerDown}
        >
          <planeGeometry args={[0.768, 0.33]} />
          <meshBasicMaterial map={oledRenderer.texture} toneMapped={false} />
        </mesh>
      </group>

      {/* 4 Tactile Color-Coded Rotary Encoders */}
      {KNOB_ORDER.map((knobId, idx) => {
        const pos = ENCODER_POSITIONS[idx];
        if (!pos) return null;
        return (
          <RotaryEncoder
            key={knobId}
            id={knobId}
            position={pos}
            materials={materials}
          />
        );
      })}

      {/* 2x2 Mechanical Transport Strip */}
      <TransportStrip materials={materials} />

      {/* 16 Tactile Sequencer LED Switches */}
      <SequencerStrip materials={materials} />

      {/* 24-Key Chromatic Tactile Keyboard */}
      <KeyboardAssembly materials={materials} />
    </group>
  );
}
