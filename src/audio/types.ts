import type {
  DrumLanesState,
  SynthStepCell,
  TapeNoteEvent,
  TapeTrackId,
  TapeTracksTuple,
} from "@/store/sequencerTypes";

export type KnobId = "cutoff" | "resonance" | "warmth" | "space";

export type AudioStatus = "standby" | "initializing" | "ready" | "error";

export type SynthPatchId = 0 | 1 | 2 | 3;

export type DrumVoiceId = "kick" | "snare" | "clap" | "ch" | "oh" | "perc";

export interface SynthPatchParams {
  cutoff: number;
  resonance: number;
  warmth: number;
  space: number;
}

export interface SynthPatchDefinition {
  id: SynthPatchId;
  code: string;
  name: string;
  displayLabel: string;
  sawMix: number;
  pulseMix: number;
  triMix: number;
  sineMix: number;
  pulseWidth: number;
  detuneCents: number;
  subMix: number;
  noiseMix: number;
  ampA: number;
  ampD: number;
  ampS: number;
  ampR: number;
  fltA: number;
  fltD: number;
  fltS: number;
  fltR: number;
  fltEnvHz: number;
  slopCents: number;
  gainTrim: number;
}

export type TapeCommitListener = (
  trackId: TapeTrackId,
  event: TapeNoteEvent,
  captureUndo: boolean
) => void;

export interface AudioEngineAdapter {
  initialize(): Promise<void>;
  unlock(): Promise<void>;
  getStatus(): AudioStatus;
  noteOn(midi: number, velocity?: number): void;
  noteOff(midi: number): void;
  remoteNoteOn(playerId: string, midi: number, velocity?: number): void;
  remoteNoteOff(playerId: string, midi: number): void;
  releaseAllRemoteNotesForPlayer(playerId: string): void;
  releaseAllRemoteNotes(): void;
  setParameter(id: KnobId, normalizedValue: number): void;
  setPatch(id: SynthPatchId): void;
  setTransport(playing: boolean, bpm: number): void;
  syncTransportPhase(params: {
    isPlaying: boolean;
    bpm: number;
    nextTapeStep: number;
    delaySeconds: number;
    forceResync?: boolean;
  }): void;
  setSequencerPattern(
    steps: readonly boolean[],
    demoSynthEnabled: boolean,
    octave?: number
  ): void;
  setSequencerState(params: {
    drumLanes: DrumLanesState;
    synthSteps: readonly SynthStepCell[];
    swing: number;
    patternLength: number;
    demoSynthEnabled: boolean;
  }): void;
  setTapeState(params: {
    tapeTracks: TapeTracksTuple;
    activeTapeTrack: TapeTrackId;
    tapeQuantize: boolean;
    isRecording: boolean;
  }): void;
  seekTapeStep(tapeStep: number): void;
  onTapeNoteCommitted(listener: TapeCommitListener): () => void;
  setFoleyMuted(muted: boolean): void;
  triggerFoleyKeyDown(velocity?: number): void;
  triggerFoleyKeyUp(): void;
  triggerFoleyDetent(): void;
  triggerFoleySwitch(): void;
  triggerFoleyTapeScrub(direction: -1 | 1): void;
  triggerFoleyShutter(): void;
  startWavLoopBounce(bars: 4 | 8): Promise<boolean>;
  startWavLiveCapture(): Promise<boolean>;
  stopWavLiveCapture(): void;
  copyTimeDomainData(target: Float32Array<ArrayBuffer>): number;
  copyFrequencyData(target: Uint8Array<ArrayBuffer>): void;
  isSchedulerActive(): boolean;
  dispose(): void;
}

/**
 * Node-safe / fallback visual-only DSP adapter.
 */
export class NullAudioEngine implements AudioEngineAdapter {
  async initialize(): Promise<void> {
    return;
  }
  async unlock(): Promise<void> {
    return;
  }
  getStatus(): AudioStatus {
    return "standby";
  }
  noteOn(): void {
    return;
  }
  noteOff(): void {
    return;
  }
  remoteNoteOn(): void {
    return;
  }
  remoteNoteOff(): void {
    return;
  }
  releaseAllRemoteNotesForPlayer(): void {
    return;
  }
  releaseAllRemoteNotes(): void {
    return;
  }
  setParameter(): void {
    return;
  }
  setPatch(): void {
    return;
  }
  setTransport(): void {
    return;
  }
  syncTransportPhase(): void {
    return;
  }
  setSequencerPattern(): void {
    return;
  }
  setSequencerState(): void {
    return;
  }
  setTapeState(): void {
    return;
  }
  seekTapeStep(): void {
    return;
  }
  onTapeNoteCommitted(): () => void {
    return () => undefined;
  }
  setFoleyMuted(): void {
    return;
  }
  triggerFoleyKeyDown(): void {
    return;
  }
  triggerFoleyKeyUp(): void {
    return;
  }
  triggerFoleyDetent(): void {
    return;
  }
  triggerFoleySwitch(): void {
    return;
  }
  triggerFoleyTapeScrub(): void {
    return;
  }
  triggerFoleyShutter(): void {
    return;
  }
  async startWavLoopBounce(): Promise<boolean> {
    return false;
  }
  async startWavLiveCapture(): Promise<boolean> {
    return false;
  }
  stopWavLiveCapture(): void {
    return;
  }
  copyTimeDomainData(target: Float32Array<ArrayBuffer>): number {
    target.fill(0);
    return 0;
  }
  copyFrequencyData(target: Uint8Array<ArrayBuffer>): void {
    target.fill(0);
  }
  isSchedulerActive(): boolean {
    return false;
  }
  dispose(): void {
    return;
  }
}
