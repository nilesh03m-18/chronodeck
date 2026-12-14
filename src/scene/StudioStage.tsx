"use client";

import { useEffect, useMemo, useRef } from "react";
import { ContactShadows, Environment, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import * as THREE from "three";
import { useSynthStore } from "@/store/useSynthStore";
import { useTelemetryStore } from "@/store/useTelemetryStore";
import { CameraRig } from "@/scene/CameraRig";
import { ChronoDeckModel } from "@/scene/ChronoDeckModel";

function createCycloramaGeometry(): THREE.BufferGeometry {
  // Smooth studio sweep: flat floor from Z=+8 to -2.2, curved cove radius 2.6, vertical backdrop up to Y=7
  const points: THREE.Vector2[] = [];
  points.push(new THREE.Vector2(9, -0.002));
  points.push(new THREE.Vector2(-2.2, -0.002));

  const coveRadius = 2.6;
  const coveCenterZ = -2.2;
  const coveCenterY = coveRadius - 0.002;
  const segments = 24;

  for (let i = 1; i <= segments; i++) {
    const t = (i / segments) * (Math.PI / 2);
    const z = coveCenterZ - Math.sin(t) * coveRadius;
    const y = coveCenterY - Math.cos(t) * coveRadius;
    points.push(new THREE.Vector2(z, y));
  }
  points.push(new THREE.Vector2(coveCenterZ - coveRadius, 8.5));

  const width = 26;
  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    const v = i / (points.length - 1);
    positions.push(-halfW, pt.y, pt.x);
    positions.push(halfW, pt.y, pt.x);
    uvs.push(0, v);
    uvs.push(1, v);

    if (i < points.length - 1) {
      const row = i * 2;
      indices.push(row, row + 1, row + 2);
      indices.push(row + 1, row + 3, row + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function StudioBackdrop() {
  const finish = useSynthStore((s) => s.finish);
  const isSilver = finish === "FIELD_SILVER";
  const bgColor = isSilver ? "#E6E9EF" : "#101217";
  const floorColor = isSilver ? "#E2E5EC" : "#12151B";

  const cycGeometry = useMemo(() => createCycloramaGeometry(), []);
  const cycMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: floorColor,
        roughness: 0.92,
        metalness: 0.02,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    cycMaterial.color.set(floorColor);
  }, [cycMaterial, floorColor]);

  useEffect(() => {
    return () => {
      cycGeometry.dispose();
      cycMaterial.dispose();
    };
  }, [cycGeometry, cycMaterial]);

  return (
    <>
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, 6.5, 16]} />
      <mesh
        geometry={cycGeometry}
        material={cycMaterial}
        receiveShadow
      />
    </>
  );
}

function TelemetryProbe() {
  const gl = useThree((s) => s.gl);
  const framesRef = useRef(0);
  const elapsedRef = useRef(0);

  useFrame((_, delta) => {
    framesRef.current += 1;
    elapsedRef.current += delta;
    if (elapsedRef.current >= 0.5) {
      const fps = Math.round(framesRef.current / elapsedRef.current);
      const dpr = gl.getPixelRatio();
      useTelemetryStore.getState().setTelemetry(fps, dpr);
      framesRef.current = 0;
      elapsedRef.current = 0;
    }
  });

  return null;
}

export function StudioStage() {
  const finish = useSynthStore((s) => s.finish);
  const isSilver = finish === "FIELD_SILVER";

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [1.95, 1.85, 2.45], fov: 34, near: 0.05, far: 30 }}
      gl={{
        antialias: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
    >
      <StudioBackdrop />

      {/* Procedural Studio Softbox Environment (zero external .hdr files) */}
      <Environment resolution={256} frames={1}>
        <group rotation={[-Math.PI / 3, 0, 0]}>
          <Lightformer
            form="rect"
            intensity={isSilver ? 2.1 : 2.6}
            color="#FFFFFF"
            position={[0, 5, -2]}
            scale={[9, 3.2, 1]}
          />
          <Lightformer
            form="rect"
            intensity={isSilver ? 1.2 : 1.7}
            color="#E2ECFF"
            position={[-5, 2.5, 1]}
            rotation={[0, Math.PI / 2.2, 0]}
            scale={[5, 4, 1]}
          />
          <Lightformer
            form="rect"
            intensity={isSilver ? 1.5 : 2.3}
            color="#FFF6EB"
            position={[5.5, 2.2, 0.5]}
            rotation={[0, -Math.PI / 2.2, 0]}
            scale={[4, 2, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.9}
            color="#FFFFFF"
            position={[0, 1.5, 5]}
            rotation={[0, Math.PI, 0]}
            scale={[7, 1.2, 1]}
          />
        </group>
      </Environment>

      {/* Studio Key + Rim Lighting */}
      <ambientLight intensity={isSilver ? 0.36 : 0.22} />
      <directionalLight
        position={[3.4, 5.2, 3.2]}
        intensity={isSilver ? 1.55 : 2.05}
        color="#FFFDF9"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={14}
        shadow-camera-left={-2.6}
        shadow-camera-right={2.6}
        shadow-camera-top={2.0}
        shadow-camera-bottom={-2.0}
        shadow-bias={-0.0003}
      />
      <directionalLight
        position={[-3.2, 2.4, -2.8]}
        intensity={isSilver ? 0.45 : 0.75}
        color="#C9DCFF"
      />

      {/* Hardware Assembly */}
      <ChronoDeckModel />

      {/* Grounding Contact Shadows on Y = 0 Desk */}
      <ContactShadows
        position={[0, 0.001, 0]}
        opacity={isSilver ? 0.38 : 0.68}
        scale={6.8}
        blur={1.8}
        far={1.1}
        resolution={512}
        color="#000000"
      />

      {/* GSAP Choreographed Camera + Floor-Safe OrbitControls */}
      <CameraRig />

      {/* Selective HDR Bloom strictly for emissive LEDs (luminance > 1.08) */}
      <EffectComposer multisampling={4}>
        <Bloom
          mipmapBlur
          luminanceThreshold={1.08}
          luminanceSmoothing={0.18}
          intensity={0.55}
        />
      </EffectComposer>

      <TelemetryProbe />
    </Canvas>
  );
}
