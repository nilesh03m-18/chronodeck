export type KnobId = "cutoff" | "resonance" | "warmth" | "space";

export interface SynthPatchParams {
  cutoff: number;
  resonance: number;
  warmth: number;
  space: number;
}

export interface AudioEngineAdapter {
  initialize(): Promise<void>;
  noteOn(midi: number, velocity?: number): void;
  noteOff(midi: number): void;
  setParameter(id: KnobId, normalizedValue: number): void;
  setTransport(playing: boolean, bpm: number): void;
  dispose(): void;
}

/**
 * Phase 1 visual-only DSP boundary.
 * Phase 2 replaces this with the Web Audio / AudioWorklet engine without modifying 3D hardware code.
 */
export class NullAudioEngine implements AudioEngineAdapter {
  async initialize(): Promise<void> {
    return;
  }
  noteOn(): void {
    return;
  }
  noteOff(): void {
    return;
  }
  setParameter(): void {
    return;
  }
  setTransport(): void {
    return;
  }
  dispose(): void {
    return;
  }
}
