import * as THREE from "three";
import type { ChassisFinish } from "@/store/useSynthStore";

export interface FinishPalette {
  chassis: string;
  bezelSeam: string;
  cavity: string;
  naturalKey: string;
  sharpKey: string;
  transportKey: string;
  sequencerKey: string;
  rubberFoot: string;
  silkscreenPrimary: string;
  silkscreenMuted: string;
  naturalKeyLegend: string;
  sharpKeyLegend: string;
  knobIndicatorGraphite: string;
}

export const FINISH_PALETTES: Readonly<Record<ChassisFinish, FinishPalette>> = {
  FIELD_SILVER: {
    chassis: "#E8EAEF",
    bezelSeam: "#B8BDC7",
    cavity: "#CFD4DC",
    naturalKey: "#F4F5F7",
    sharpKey: "#25282E",
    transportKey: "#DFE3EA",
    sequencerKey: "#E5E8EE",
    rubberFoot: "#181A1E",
    silkscreenPrimary: "#23262D",
    silkscreenMuted: "#5A606D",
    naturalKeyLegend: "#23262D",
    sharpKeyLegend: "#E8EAEF",
    knobIndicatorGraphite: "#FF5500",
  },
  STEALTH_GRAPHITE: {
    chassis: "#15171B",
    bezelSeam: "#090A0D",
    cavity: "#0C0E12",
    naturalKey: "#22252C",
    sharpKey: "#FF5500",
    transportKey: "#1C1F26",
    sequencerKey: "#1E2128",
    rubberFoot: "#090A0D",
    silkscreenPrimary: "#DCE0E8",
    silkscreenMuted: "#7E8594",
    naturalKeyLegend: "#E4E7EE",
    sharpKeyLegend: "#111317",
    knobIndicatorGraphite: "#FF5500",
  },
};

export interface HardwareMaterialBank {
  chassis: THREE.MeshStandardMaterial;
  bezelSeam: THREE.MeshStandardMaterial;
  cavity: THREE.MeshStandardMaterial;
  naturalKey: THREE.MeshStandardMaterial;
  sharpKey: THREE.MeshStandardMaterial;
  transportKey: THREE.MeshStandardMaterial;
  transportRecCap: THREE.MeshStandardMaterial;
  sequencerKey: THREE.MeshStandardMaterial;
  rubberFoot: THREE.MeshStandardMaterial;
  encoderWell: THREE.MeshStandardMaterial;
  encoderCollar: THREE.MeshStandardMaterial;
  portMetal: THREE.MeshStandardMaterial;
  speakerHole: THREE.MeshBasicMaterial;
  oledGlass: THREE.MeshPhysicalMaterial;
  ledUnlit: THREE.MeshStandardMaterial;
  ledOrangeDim: THREE.MeshStandardMaterial;
  ledOrangeBright: THREE.MeshStandardMaterial;
  ledAmberActive: THREE.MeshStandardMaterial;
  ledGreenBright: THREE.MeshStandardMaterial;
  ledPlayheadGreen: THREE.MeshStandardMaterial;
  ledRedBright: THREE.MeshStandardMaterial;
  ledRecPulse: THREE.MeshStandardMaterial;
  ledKeyActive: THREE.MeshStandardMaterial;
  ledKeyLoopPlayback: THREE.MeshStandardMaterial;
  radialBrushMap: THREE.CanvasTexture;
  microGrainMap: THREE.CanvasTexture;
  dispose: () => void;
}

let maxAnisotropyLimit = 16;

/**
 * Clamp anisotropic filtering to the WebGL context's hardware capability (up to 16x).
 */
export function configureTextureAnisotropy(gl: THREE.WebGLRenderer): number {
  const maxSupported =
    typeof gl.capabilities?.getMaxAnisotropy === "function"
      ? gl.capabilities.getMaxAnisotropy()
      : 16;
  maxAnisotropyLimit = Math.max(1, Math.min(maxSupported, 16));
  return maxAnisotropyLimit;
}

export function getTargetAnisotropy(): number {
  return maxAnisotropyLimit;
}

/** Deterministic PRNG so procedural aluminum micro-grain is identical across sessions. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createMicroGrainTexture(
  anisotropy: number = getTargetAnisotropy()
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const rand = mulberry32(0x4348524f);

    for (let i = 0; i < size * size; i++) {
      // Fine bead-blasted anodized micro-grain centered around mid-high grey
      const n1 = rand();
      const n2 = rand();
      const grain = Math.round(158 + (n1 - 0.5) * 46 + (n2 - 0.5) * 18);
      const val = Math.max(96, Math.min(228, grain));
      const idx = i * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 2.5);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function createRadialBrushedTexture(
  anisotropy: number = getTargetAnisotropy()
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.scale(2, 2);
    const logicalSize = 256;
    const cx = logicalSize / 2;
    const cy = logicalSize / 2;
    ctx.fillStyle = "#b8b8b8";
    ctx.fillRect(0, 0, logicalSize, logicalSize);

    const rand = mulberry32(0x4d4b31);
    for (let r = 4; r < logicalSize * 0.52; r += 1) {
      const shade = Math.round(165 + (rand() - 0.5) * 44);
      ctx.strokeStyle = `rgb(${shade}, ${shade}, ${shade})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createLabelTexture(options: {
  text: string;
  width?: number;
  height?: number;
  fontSize?: number;
  color: string;
  letterSpacing?: number;
  align?: CanvasTextAlign;
  subText?: string;
  subColor?: string;
  anisotropy?: number;
}): THREE.CanvasTexture {
  const width = options.width ?? 256;
  const height = options.height ?? 96;
  const fontSize = options.fontSize ?? 34;
  const hiDpiScale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * hiDpiScale;
  canvas.height = height * hiDpiScale;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.scale(hiDpiScale, hiDpiScale);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = options.color;
    ctx.textAlign = options.align ?? "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;

    const x =
      ctx.textAlign === "left"
        ? 10
        : ctx.textAlign === "right"
          ? width - 10
          : width / 2;

    const hasSub = Boolean(options.subText);
    const y = hasSub ? height * 0.36 : height * 0.52;

    if (options.letterSpacing && "letterSpacing" in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
        `${options.letterSpacing}px`;
    }

    ctx.fillText(options.text, x, y);

    if (options.subText) {
      ctx.fillStyle = options.subColor ?? options.color;
      ctx.font = `500 ${Math.round(fontSize * 0.68)}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(options.subText, x, height * 0.72);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = options.anisotropy ?? getTargetAnisotropy();
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createEncoderDialTexture(
  color: string,
  anisotropy: number = getTargetAnisotropy()
): THREE.CanvasTexture {
  const logicalSize = 256;
  const hiDpiScale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = logicalSize * hiDpiScale;
  canvas.height = logicalSize * hiDpiScale;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.scale(hiDpiScale, hiDpiScale);
    ctx.clearRect(0, 0, logicalSize, logicalSize);
    const cx = logicalSize / 2;
    const cy = logicalSize / 2;
    const rOuter = logicalSize * 0.44;
    const rInner = logicalSize * 0.39;
    const ticks = 21;

    ctx.strokeStyle = color;
    ctx.lineCap = "round";

    // -135 deg to +135 deg around top (-PI/2)
    for (let i = 0; i < ticks; i++) {
      const t = i / (ticks - 1);
      const angle = -Math.PI / 2 + (t - 0.5) * (Math.PI * 1.5);
      const isMajor = i === 0 || i === 10 || i === ticks - 1;
      const r0 = isMajor ? rInner - 6 : rInner;
      ctx.lineWidth = isMajor ? 3 : 1.7;
      ctx.globalAlpha = isMajor ? 0.92 : 0.55;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
      ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createHardwareMaterialBank(
  initialFinish: ChassisFinish,
  maxAnisotropy: number = getTargetAnisotropy()
): HardwareMaterialBank {
  const microGrainMap = createMicroGrainTexture(maxAnisotropy);
  const radialBrushMap = createRadialBrushedTexture(maxAnisotropy);
  const palette = FINISH_PALETTES[initialFinish];
  const isSilver = initialFinish === "FIELD_SILVER";

  const chassis = new THREE.MeshStandardMaterial({
    color: palette.chassis,
    metalness: isSilver ? 0.72 : 0.78,
    roughness: isSilver ? 0.34 : 0.28,
    bumpMap: microGrainMap,
    bumpScale: 0.0022,
    roughnessMap: microGrainMap,
  });

  const bezelSeam = new THREE.MeshStandardMaterial({
    color: palette.bezelSeam,
    metalness: 0.55,
    roughness: 0.45,
  });

  const cavity = new THREE.MeshStandardMaterial({
    color: palette.cavity,
    metalness: isSilver ? 0.35 : 0.5,
    roughness: isSilver ? 0.56 : 0.42,
    bumpMap: microGrainMap,
    bumpScale: 0.0012,
  });

  const naturalKey = new THREE.MeshStandardMaterial({
    color: palette.naturalKey,
    metalness: isSilver ? 0.04 : 0.08,
    roughness: isSilver ? 0.5 : 0.46,
  });

  const sharpKey = new THREE.MeshStandardMaterial({
    color: palette.sharpKey,
    metalness: 0.06,
    roughness: isSilver ? 0.42 : 0.38,
  });

  const transportKey = new THREE.MeshStandardMaterial({
    color: palette.transportKey,
    metalness: isSilver ? 0.06 : 0.1,
    roughness: 0.46,
  });

  const transportRecCap = new THREE.MeshStandardMaterial({
    color: "#FF5500",
    metalness: 0.08,
    roughness: 0.42,
  });

  const sequencerKey = new THREE.MeshStandardMaterial({
    color: palette.sequencerKey,
    metalness: isSilver ? 0.05 : 0.08,
    roughness: 0.48,
  });

  const rubberFoot = new THREE.MeshStandardMaterial({
    color: palette.rubberFoot,
    metalness: 0.02,
    roughness: 0.92,
  });

  const encoderWell = new THREE.MeshStandardMaterial({
    color: isSilver ? "#BAC0CA" : "#0A0B0E",
    metalness: 0.4,
    roughness: 0.55,
  });

  const encoderCollar = new THREE.MeshStandardMaterial({
    color: isSilver ? "#9AA2B1" : "#252932",
    metalness: 0.85,
    roughness: 0.25,
  });

  const portMetal = new THREE.MeshStandardMaterial({
    color: "#8E96A4",
    metalness: 0.9,
    roughness: 0.22,
  });

  const speakerHole = new THREE.MeshBasicMaterial({
    color: "#090B0E",
  });

  const oledGlass = new THREE.MeshPhysicalMaterial({
    color: "#06080B",
    metalness: 0.05,
    roughness: 0.07,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.9,
  });

  const ledUnlit = new THREE.MeshStandardMaterial({
    color: "#1B1E24",
    metalness: 0.1,
    roughness: 0.3,
  });

  const ledOrangeDim = new THREE.MeshStandardMaterial({
    color: "#FF5500",
    emissive: "#FF5500",
    emissiveIntensity: 1.35,
    toneMapped: false,
    roughness: 0.2,
  });

  const ledOrangeBright = new THREE.MeshStandardMaterial({
    color: "#FF6A1A",
    emissive: "#FF5500",
    emissiveIntensity: 2.6,
    toneMapped: false,
    roughness: 0.15,
  });

  const ledAmberActive = new THREE.MeshStandardMaterial({
    color: "#FBBF24",
    emissive: "#F59E0B",
    emissiveIntensity: 1.55,
    toneMapped: false,
    roughness: 0.18,
  });

  const ledGreenBright = new THREE.MeshStandardMaterial({
    color: "#4ADE80",
    emissive: "#22C55E",
    emissiveIntensity: 2.2,
    toneMapped: false,
    roughness: 0.15,
  });

  const ledPlayheadGreen = new THREE.MeshStandardMaterial({
    color: "#34D399",
    emissive: "#10B981",
    emissiveIntensity: 2.5,
    toneMapped: false,
    roughness: 0.14,
  });

  const ledRedBright = new THREE.MeshStandardMaterial({
    color: "#F87171",
    emissive: "#EF4444",
    emissiveIntensity: 2.4,
    toneMapped: false,
    roughness: 0.15,
  });

  const ledRecPulse = new THREE.MeshStandardMaterial({
    color: "#FF6A1A",
    emissive: "#FF5500",
    emissiveIntensity: 2.4,
    toneMapped: false,
    roughness: 0.14,
  });

  const ledKeyActive = new THREE.MeshStandardMaterial({
    color: "#FF8547",
    emissive: "#FF5500",
    emissiveIntensity: 2.3,
    toneMapped: false,
    roughness: 0.15,
  });

  const ledKeyLoopPlayback = new THREE.MeshStandardMaterial({
    color: "#34D399",
    emissive: "#10B981",
    emissiveIntensity: 1.45,
    toneMapped: false,
    roughness: 0.16,
  });

  return {
    chassis,
    bezelSeam,
    cavity,
    naturalKey,
    sharpKey,
    transportKey,
    transportRecCap,
    sequencerKey,
    rubberFoot,
    encoderWell,
    encoderCollar,
    portMetal,
    speakerHole,
    oledGlass,
    ledUnlit,
    ledOrangeDim,
    ledOrangeBright,
    ledAmberActive,
    ledGreenBright,
    ledPlayheadGreen,
    ledRedBright,
    ledRecPulse,
    ledKeyActive,
    ledKeyLoopPlayback,
    radialBrushMap,
    microGrainMap,
    dispose: () => {
      chassis.dispose();
      bezelSeam.dispose();
      cavity.dispose();
      naturalKey.dispose();
      sharpKey.dispose();
      transportKey.dispose();
      transportRecCap.dispose();
      sequencerKey.dispose();
      rubberFoot.dispose();
      encoderWell.dispose();
      encoderCollar.dispose();
      portMetal.dispose();
      speakerHole.dispose();
      oledGlass.dispose();
      ledUnlit.dispose();
      ledOrangeDim.dispose();
      ledOrangeBright.dispose();
      ledAmberActive.dispose();
      ledGreenBright.dispose();
      ledPlayheadGreen.dispose();
      ledRedBright.dispose();
      ledRecPulse.dispose();
      ledKeyActive.dispose();
      ledKeyLoopPlayback.dispose();
      radialBrushMap.dispose();
      microGrainMap.dispose();
    },
  };
}

export function applyFinishToMaterials(
  bank: HardwareMaterialBank,
  finish: ChassisFinish
): void {
  const palette = FINISH_PALETTES[finish];
  const isSilver = finish === "FIELD_SILVER";

  bank.chassis.color.set(palette.chassis);
  bank.chassis.metalness = isSilver ? 0.72 : 0.78;
  bank.chassis.roughness = isSilver ? 0.34 : 0.28;

  bank.bezelSeam.color.set(palette.bezelSeam);

  bank.cavity.color.set(palette.cavity);
  bank.cavity.metalness = isSilver ? 0.35 : 0.5;
  bank.cavity.roughness = isSilver ? 0.56 : 0.42;

  bank.naturalKey.color.set(palette.naturalKey);
  bank.naturalKey.metalness = isSilver ? 0.04 : 0.08;
  bank.naturalKey.roughness = isSilver ? 0.5 : 0.46;

  bank.sharpKey.color.set(palette.sharpKey);
  bank.sharpKey.roughness = isSilver ? 0.42 : 0.38;

  bank.transportKey.color.set(palette.transportKey);
  bank.transportKey.metalness = isSilver ? 0.06 : 0.1;

  bank.sequencerKey.color.set(palette.sequencerKey);
  bank.sequencerKey.metalness = isSilver ? 0.05 : 0.08;

  bank.rubberFoot.color.set(palette.rubberFoot);
  bank.encoderWell.color.set(isSilver ? "#BAC0CA" : "#0A0B0E");
  bank.encoderCollar.color.set(isSilver ? "#9AA2B1" : "#252932");
}
