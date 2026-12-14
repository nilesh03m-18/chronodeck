import { cutoffNormToHz } from "@/audio/dspMath";
import type { KnobId } from "@/audio/types";

export const KEY_COUNT = 24;
export const MIN_OCTAVE = 2;
export const MAX_OCTAVE = 6;
export const DEFAULT_OCTAVE = 4;

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const SHARP_SEMITONES = new Set<number>([1, 3, 6, 8, 10]);

export const CODE_TO_SEMITONE: Readonly<Record<string, number>> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
  Quote: 17,
};

export const SEMITONE_TO_KEY_LABEL: Readonly<Record<number, string>> = {
  0: "A",
  1: "W",
  2: "S",
  3: "E",
  4: "D",
  5: "F",
  6: "T",
  7: "G",
  8: "Y",
  9: "H",
  10: "U",
  11: "J",
  12: "K",
  13: "O",
  14: "L",
  15: "P",
  16: ";",
  17: "'",
};

export interface KnobMeta {
  id: KnobId;
  label: string;
  shortLabel: string;
  colorHex: string;
  indicatorHex: string;
  oledAccentHex: string;
  defaultValue: number;
}

export const KNOB_ORDER: readonly KnobId[] = [
  "cutoff",
  "resonance",
  "warmth",
  "space",
];

export const KNOB_META: Readonly<Record<KnobId, KnobMeta>> = {
  cutoff: {
    id: "cutoff",
    label: "CUTOFF",
    shortLabel: "CUT",
    colorHex: "#FF5500",
    indicatorHex: "#FFFFFF",
    oledAccentHex: "#FF5500",
    defaultValue: 0.62,
  },
  resonance: {
    id: "resonance",
    label: "RESONANCE",
    shortLabel: "RESO",
    colorHex: "#2563EB",
    indicatorHex: "#FFFFFF",
    oledAccentHex: "#3B82F6",
    defaultValue: 0.28,
  },
  warmth: {
    id: "warmth",
    label: "TAPE WARMTH",
    shortLabel: "WARMTH",
    colorHex: "#EAB308",
    indicatorHex: "#15171B",
    oledAccentHex: "#EAB308",
    defaultValue: 0.45,
  },
  space: {
    id: "space",
    label: "SPACE MIX",
    shortLabel: "SPACE",
    colorHex: "#374151",
    indicatorHex: "#FF5500",
    oledAccentHex: "#E2E8F0",
    defaultValue: 0.32,
  },
};

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function octaveToBaseMidi(octave: number): number {
  return (octave + 1) * 12;
}

export function isSharpSemitone(semitone: number): boolean {
  const mod = ((semitone % 12) + 12) % 12;
  return SHARP_SEMITONES.has(mod);
}

export function midiToNoteName(midi: number): string {
  const noteIndex = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const noteName = NOTE_NAMES[noteIndex] ?? "C";
  return `${noteName}${octave}`;
}

export function formatKnobDisplay(id: KnobId, normalizedValue: number): string {
  const v = clamp01(normalizedValue);
  if (id === "cutoff") {
    const hz = cutoffNormToHz(v);
    if (hz >= 1000) {
      return `${(hz / 1000).toFixed(2)} kHz`;
    }
    return `${Math.round(hz)} Hz`;
  }
  return `${Math.round(v * 100)}%`;
}
