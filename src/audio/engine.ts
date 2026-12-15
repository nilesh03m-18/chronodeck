import { AnalogDrumEngine } from "@/audio/drumEngine";
import {
  clamp01,
  cutoffNormToHz,
  getPatchDefinition,
  stepDurationSeconds,
} from "@/audio/dspMath";
import { MechanicalFoleyEngine } from "@/audio/foleyEngine";
import { MasterFxChain } from "@/audio/fxChain";
import {
  computeLookaheadWindow,
  LOOKAHEAD_SECONDS,
  SCHEDULER_INTERVAL_MS,
  type ScheduledStepEvent,
} from "@/audio/sequencer";
import {
  type ActiveTapeRecording,
  buildRecordedTapeEvent,
  getTapeEventsForStep,
  wrapTapeStep,
} from "@/audio/tapeLooper";
import {
  calculateLoopFrameCount,
  encodeStereoWavPcm16,
  formatWavFilename,
  MAX_LIVE_CAPTURE_SECONDS,
  triggerBlobDownload,
  WAV_CAPTURE_WORKLET_URL,
} from "@/audio/wavExporter";
import { useExportStore, type WavCaptureMode } from "@/store/useExportStore";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";
import type {
  AudioEngineAdapter,
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
  TapeCommitListener,
} from "@/audio/types";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  createInitialTapeTracks,
  getFactoryGroove,
} from "@/store/factoryGrooves";
import {
  DRUM_LANE_ORDER,
  type DrumLanesState,
  MAX_BPM,
  MAX_PATTERN_LENGTH,
  MAX_SWING,
  MIN_BPM,
  MIN_PATTERN_LENGTH,
  MIN_SWING,
  type SynthStepCell,
  type TapeTrackId,
  type TapeTracksTuple,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface ScheduledNoteTimeout {
  id: number;
}

interface VisualRingSlot {
  dueTime: number;
  step: number;
  tapeStep: number;
  demoNote: number | null;
  loopNoteCount: number;
  loopNotes: Int16Array;
}

export interface VisualSyncFrame {
  step: number;
  tapeStep: number;
  demoNote: number | null;
  loopNoteCount: number;
  loopNotes: Int16Array;
}

interface WavChunkMessage {
  type: "chunk";
  left: Float32Array;
  right: Float32Array;
  frames: number;
  peak: number;
  totalFrames: number;
  done: boolean;
}

const WORKLET_URL = "/worklets/chronodeck-synth.js";
const RING_BUFFER_SIZE = 64;
const MAX_SLOT_LOOP_NOTES = 12;

export class ChronoDeckAudioEngine implements AudioEngineAdapter {
  private ctx: AudioContext | null = null;
  private synthNode: AudioWorkletNode | null = null;
  private wavCaptureNode: AudioWorkletNode | null = null;
  private wavSilentSink: GainNode | null = null;
  private fxChain: MasterFxChain | null = null;
  private drumEngine: AnalogDrumEngine | null = null;
  private foleyEngine: MechanicalFoleyEngine | null = null;

  private wavChunksL: Float32Array[] = [];
  private wavChunksR: Float32Array[] = [];
  private wavCaptureActive = false;
  private wavCaptureMode: WavCaptureMode = "idle";
  private wavTargetFrames = 0;
  private wavPendingFilename = "chronodeck.wav";

  private status: AudioStatus = "standby";
  private initPromise: Promise<void> | null = null;
  private statusListeners = new Set<(status: AudioStatus) => void>();
  private tapeCommitListeners = new Set<TapeCommitListener>();

  // Latest desired synth/mixer/sequencer/tape state
  private params: SynthPatchParams = {
    cutoff: 0.62,
    resonance: 0.28,
    warmth: 0.45,
    space: 0.32,
  };
  private patchIndex: SynthPatchId = 0;
  private foleyMuted = false;
  private isPlaying = false;
  private isRecording = false;
  private bpm = 120;
  private swing = 10;
  private patternLength = 16;
  private octave = 4;
  private demoSynthEnabled = false;

  private drumLanes: DrumLanesState;
  private synthSteps: SynthStepCell[];
  private tapeTracks: TapeTracksTuple = createInitialTapeTracks();
  private activeTapeTrack: TapeTrackId = 0;
  private tapeQuantize = true;

  private pendingNotes = new Map<number, number>();
  private remoteHoldersByMidi = new Map<number, Set<string>>();
  private remoteNotesByPlayer = new Map<string, Set<number>>();
  private activeRecordings = new Map<number, ActiveTapeRecording>();
  private currentTakeId = 1;
  private takeUndoCaptured = false;
  private eventCounter = 0;

  // Lookahead step scheduler
  private schedulerTimer: number | null = null;
  private nextGridStepTime = 0;
  private schedulerTapeStep = 0;
  private anchorGridTime = 0;
  private anchorTapeStep = 0;
  private activeTimeouts = new Set<ScheduledNoteTimeout>();
  private activeGrooveNotes = new Set<number>();

  // Pre-allocated visual sync ring buffer (zero allocations in useFrame)
  private readonly visualRing: VisualRingSlot[] = Array.from(
    { length: RING_BUFFER_SIZE },
    () => ({
      dueTime: 0,
      step: 0,
      tapeStep: 0,
      demoNote: null,
      loopNoteCount: 0,
      loopNotes: new Int16Array(MAX_SLOT_LOOP_NOTES),
    })
  );
  private ringHead = 0;
  private ringTail = 0;
  private readonly latestSyncOut: VisualSyncFrame = {
    step: 0,
    tapeStep: 0,
    demoNote: null,
    loopNoteCount: 0,
    loopNotes: new Int16Array(MAX_SLOT_LOOP_NOTES),
  };

  constructor() {
    const groove = getFactoryGroove("night-drive");
    this.drumLanes = cloneDrumLanes(groove.drumLanes);
    this.synthSteps = cloneSynthSteps(groove.synthSteps);
  }

  public onStatusChange(listener: (status: AudioStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public onTapeNoteCommitted(listener: TapeCommitListener): () => void {
    this.tapeCommitListeners.add(listener);
    return () => {
      this.tapeCommitListeners.delete(listener);
    };
  }

  private setStatus(next: AudioStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public getStatus(): AudioStatus {
    return this.status;
  }

  public async initialize(): Promise<void> {
    return this.unlock();
  }

  /**
   * Gesture-safe AudioContext creation + resume + AudioWorklet registration.
   */
  public unlock(): Promise<void> {
    if (typeof window === "undefined") {
      return Promise.resolve();
    }

    if (this.status === "ready" && this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return Promise.resolve();
    }

    if (this.initPromise) {
      if (this.ctx && this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return this.initPromise;
    }

    const win = window as WindowWithWebkitAudio;
    const AudioCtxCtor = window.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtxCtor) {
      this.setStatus("error");
      return Promise.resolve();
    }

    this.setStatus("initializing");

    const ctx = new AudioCtxCtor({ latencyHint: "interactive" });
    this.ctx = ctx;
    const resumePromise =
      ctx.state === "suspended"
        ? ctx.resume().catch(() => undefined)
        : Promise.resolve();

    this.initPromise = (async () => {
      try {
        await resumePromise;
        await Promise.all([
          ctx.audioWorklet.addModule(WORKLET_URL),
          ctx.audioWorklet.addModule(WAV_CAPTURE_WORKLET_URL),
        ]);

        const fx = new MasterFxChain(ctx);
        const drums = new AnalogDrumEngine(ctx, fx.input);
        const foley = new MechanicalFoleyEngine(ctx);

        const synth = new AudioWorkletNode(ctx, "chronodeck-synth-processor", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        synth.connect(fx.input);

        const wavCapture = new AudioWorkletNode(ctx, "chronodeck-wav-capture", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          channelCountMode: "explicit",
          outputChannelCount: [2],
        });
        const silentSink = ctx.createGain();
        silentSink.gain.value = 0;
        fx.outputTap.connect(wavCapture);
        wavCapture.connect(silentSink);
        silentSink.connect(ctx.destination);

        wavCapture.port.onmessage = (event: MessageEvent<WavChunkMessage>) => {
          this.handleWavChunkMessage(event.data);
        };

        this.fxChain = fx;
        this.drumEngine = drums;
        this.foleyEngine = foley;
        this.synthNode = synth;
        this.wavCaptureNode = wavCapture;
        this.wavSilentSink = silentSink;

        this.applyParameter("cutoff", this.params.cutoff);
        this.applyParameter("resonance", this.params.resonance);
        this.applyParameter("warmth", this.params.warmth);
        this.applyParameter("space", this.params.space);
        fx.setBpm(this.bpm);
        foley.setMuted(this.foleyMuted);
        synth.port.postMessage({ type: "setPatch", patchIndex: this.patchIndex });

        this.setStatus("ready");

        this.pendingNotes.forEach((vel, midi) => {
          synth.port.postMessage({ type: "noteOn", midi, velocity: vel });
        });
        this.remoteHoldersByMidi.forEach((holders, midi) => {
          if (holders.size > 0 && !this.pendingNotes.has(midi)) {
            synth.port.postMessage({ type: "noteOn", midi, velocity: 0.85 });
          }
        });

        if (this.isPlaying && this.schedulerTimer === null) {
          this.startScheduler();
        }
      } catch (err) {
        console.error("ChronoDeck AudioEngine initialization failed:", err);
        this.setStatus("error");
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  private getCurrentRawTapeStep(): number {
    const ctx = this.ctx;
    if (!ctx || !this.isPlaying) {
      return this.schedulerTapeStep;
    }
    const stepDur = stepDurationSeconds(this.bpm);
    const deltaSteps = (ctx.currentTime - this.anchorGridTime) / stepDur;
    return wrapTapeStep(this.anchorTapeStep + deltaSteps, TAPE_TOTAL_STEPS);
  }

  public noteOn(midi: number, velocity = 0.85): void {
    const vel = clamp01(velocity);
    this.pendingNotes.set(midi, vel);
    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "noteOn", midi, velocity: vel });
    }

    if (this.isPlaying && this.isRecording) {
      this.activeRecordings.set(midi, {
        midi,
        velocity: vel,
        patchIndex: this.patchIndex,
        startRawStep: this.getCurrentRawTapeStep(),
        takeId: this.currentTakeId,
      });
    }
  }

  private isMidiHeldRemotely(midi: number): boolean {
    const holders = this.remoteHoldersByMidi.get(midi);
    return holders !== undefined && holders.size > 0;
  }

  public noteOff(midi: number): void {
    this.pendingNotes.delete(midi);
    if (
      this.synthNode &&
      this.status === "ready" &&
      !this.isMidiHeldRemotely(midi) &&
      !this.activeGrooveNotes.has(midi)
    ) {
      this.synthNode.port.postMessage({ type: "noteOff", midi });
    }

    const activeRec = this.activeRecordings.get(midi);
    if (activeRec) {
      this.activeRecordings.delete(midi);
      this.commitRecording(activeRec, this.getCurrentRawTapeStep());
    }
  }

  public remoteNoteOn(
    playerId: string,
    midi: number,
    velocity = 0.85
  ): void {
    const vel = clamp01(velocity);
    let holders = this.remoteHoldersByMidi.get(midi);
    if (!holders) {
      holders = new Set<string>();
      this.remoteHoldersByMidi.set(midi, holders);
    }
    holders.add(playerId);

    let playerNotes = this.remoteNotesByPlayer.get(playerId);
    if (!playerNotes) {
      playerNotes = new Set<number>();
      this.remoteNotesByPlayer.set(playerId, playerNotes);
    }
    playerNotes.add(midi);

    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "noteOn", midi, velocity: vel });
    }
  }

  public remoteNoteOff(playerId: string, midi: number): void {
    const holders = this.remoteHoldersByMidi.get(midi);
    if (holders) {
      holders.delete(playerId);
      if (holders.size === 0) {
        this.remoteHoldersByMidi.delete(midi);
      }
    }

    const playerNotes = this.remoteNotesByPlayer.get(playerId);
    if (playerNotes) {
      playerNotes.delete(midi);
      if (playerNotes.size === 0) {
        this.remoteNotesByPlayer.delete(playerId);
      }
    }

    if (
      this.synthNode &&
      this.status === "ready" &&
      !this.pendingNotes.has(midi) &&
      !this.isMidiHeldRemotely(midi) &&
      !this.activeGrooveNotes.has(midi)
    ) {
      this.synthNode.port.postMessage({ type: "noteOff", midi });
    }
  }

  public releaseAllRemoteNotesForPlayer(playerId: string): void {
    const playerNotes = this.remoteNotesByPlayer.get(playerId);
    if (!playerNotes) return;
    const notes = Array.from(playerNotes);
    for (const midi of notes) {
      this.remoteNoteOff(playerId, midi);
    }
  }

  public releaseAllRemoteNotes(): void {
    const playerIds = Array.from(this.remoteNotesByPlayer.keys());
    for (const pid of playerIds) {
      this.releaseAllRemoteNotesForPlayer(pid);
    }
  }

  private commitRecording(
    rec: ActiveTapeRecording,
    releaseRawStep: number
  ): void {
    this.eventCounter += 1;
    const eventId = `tape-${rec.takeId}-${this.eventCounter}`;
    const event = buildRecordedTapeEvent(
      rec,
      releaseRawStep,
      this.tapeQuantize,
      eventId,
      TAPE_TOTAL_STEPS
    );
    const captureUndo = !this.takeUndoCaptured;
    this.takeUndoCaptured = true;
    const trackId = this.activeTapeTrack;
    this.tapeCommitListeners.forEach((cb) => cb(trackId, event, captureUndo));
  }

  private flushActiveRecordings(): void {
    if (this.activeRecordings.size === 0) return;
    const nowStep = this.getCurrentRawTapeStep();
    this.activeRecordings.forEach((rec) => {
      this.commitRecording(rec, nowStep);
    });
    this.activeRecordings.clear();
  }

  public setParameter(id: KnobId, normalizedValue: number): void {
    const val = clamp01(normalizedValue);
    this.params[id] = val;
    if (this.status === "ready") {
      this.applyParameter(id, val);
    }
  }

  private applyParameter(id: KnobId, val: number): void {
    const ctx = this.ctx;
    const synth = this.synthNode;
    const fx = this.fxChain;
    if (!ctx || !synth || !fx) return;

    const now = ctx.currentTime;
    const paramMap = synth.parameters as unknown as {
      get(name: string): AudioParam | undefined;
    };

    if (id === "cutoff") {
      const hz = cutoffNormToHz(val);
      const param = paramMap.get("cutoffHz");
      param?.setTargetAtTime(hz, now, 0.015);
    } else if (id === "resonance") {
      const param = paramMap.get("resonance");
      param?.setTargetAtTime(val, now, 0.015);
    } else if (id === "warmth") {
      const param = paramMap.get("warmth");
      param?.setTargetAtTime(val, now, 0.02);
      fx.setWarmth(val);
    } else if (id === "space") {
      fx.setSpace(val);
    }
  }

  public setPatch(id: SynthPatchId): void {
    this.patchIndex = id;
    if (this.synthNode && this.status === "ready") {
      this.synthNode.port.postMessage({ type: "setPatch", patchIndex: id });
    }
  }

  public setTransport(playing: boolean, bpm: number): void {
    const clampedBpm = Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
    const bpmChanged = clampedBpm !== this.bpm;
    this.bpm = clampedBpm;

    if (bpmChanged && this.fxChain) {
      this.fxChain.setBpm(clampedBpm);
    }

    const wasPlaying = this.isPlaying;
    this.isPlaying = playing;

    if (playing && !wasPlaying) {
      if (this.status === "ready") {
        this.startScheduler();
      }
    } else if (!playing && wasPlaying) {
      this.flushActiveRecordings();
      this.stopScheduler();
    }
  }

  public syncTransportPhase(params: {
    isPlaying: boolean;
    bpm: number;
    nextTapeStep: number;
    delaySeconds: number;
    forceResync?: boolean;
  }): void {
    const clampedBpm = Math.min(MAX_BPM, Math.max(MIN_BPM, params.bpm));
    if (clampedBpm !== this.bpm) {
      this.bpm = clampedBpm;
      this.fxChain?.setBpm(clampedBpm);
    }

    const wrappedStep = wrapTapeStep(
      Math.floor(params.nextTapeStep),
      TAPE_TOTAL_STEPS
    );
    const wasPlaying = this.isPlaying;
    this.isPlaying = params.isPlaying;

    if (!params.isPlaying) {
      this.flushActiveRecordings();
      this.stopScheduler();
      this.seekTapeStep(wrappedStep);
      return;
    }

    if (this.status !== "ready" || !this.ctx) {
      this.schedulerTapeStep = wrappedStep;
      this.anchorTapeStep = wrappedStep;
      return;
    }

    const desiredNextTime =
      this.ctx.currentTime + Math.max(0.005, params.delaySeconds);
    const driftSec = Math.abs(this.nextGridStepTime - desiredNextTime);

    if (
      wasPlaying &&
      this.schedulerTimer !== null &&
      !params.forceResync &&
      driftSec < 0.025 &&
      this.schedulerTapeStep === wrappedStep
    ) {
      return;
    }

    if (this.schedulerTimer !== null) {
      this.stopScheduler();
    }

    this.schedulerTapeStep = wrappedStep;
    this.anchorTapeStep = wrappedStep;
    this.startSchedulerAt(desiredNextTime);
  }

  /**
   * Backward-compatible Phase 2 setter mapped onto the Synth lane active flags.
   */
  public setSequencerPattern(
    steps: readonly boolean[],
    demoSynthEnabled: boolean,
    octave = this.octave
  ): void {
    this.demoSynthEnabled = demoSynthEnabled;
    this.octave = octave;
    for (let i = 0; i < 16; i++) {
      const cell = this.synthSteps[i];
      if (cell) {
        cell.active = Boolean(steps[i]);
      }
    }
  }

  public setSequencerState(params: {
    drumLanes: DrumLanesState;
    synthSteps: readonly SynthStepCell[];
    swing: number;
    patternLength: number;
    demoSynthEnabled: boolean;
  }): void {
    this.drumLanes = cloneDrumLanes(params.drumLanes);
    this.synthSteps = cloneSynthSteps(params.synthSteps);
    this.swing = Math.min(MAX_SWING, Math.max(MIN_SWING, params.swing));
    this.patternLength = Math.min(
      MAX_PATTERN_LENGTH,
      Math.max(MIN_PATTERN_LENGTH, Math.round(params.patternLength))
    );
    this.demoSynthEnabled = params.demoSynthEnabled;
  }

  public setTapeState(params: {
    tapeTracks: TapeTracksTuple;
    activeTapeTrack: TapeTrackId;
    tapeQuantize: boolean;
    isRecording: boolean;
  }): void {
    const wasRecording = this.isRecording;
    this.tapeTracks = params.tapeTracks;
    this.activeTapeTrack = params.activeTapeTrack;
    this.tapeQuantize = params.tapeQuantize;
    this.isRecording = params.isRecording;

    if (!wasRecording && params.isRecording) {
      this.currentTakeId += 1;
      this.takeUndoCaptured = false;
    } else if (wasRecording && !params.isRecording) {
      this.flushActiveRecordings();
    }
  }

  public seekTapeStep(tapeStep: number): void {
    const wrapped = wrapTapeStep(Math.floor(tapeStep), TAPE_TOTAL_STEPS);
    this.schedulerTapeStep = wrapped;
    this.anchorTapeStep = wrapped;
    if (this.ctx) {
      this.anchorGridTime = this.ctx.currentTime;
    }
  }

  public isSchedulerActive(): boolean {
    return this.schedulerTimer !== null && this.status === "ready";
  }

  private startScheduler(): void {
    if (!this.ctx || this.schedulerTimer !== null) return;
    this.startSchedulerAt(this.ctx.currentTime + 0.02);
  }

  private startSchedulerAt(startTime: number): void {
    if (!this.ctx || this.schedulerTimer !== null) return;
    this.nextGridStepTime = startTime;
    this.anchorGridTime = startTime;
    this.anchorTapeStep = this.schedulerTapeStep;
    this.ringHead = 0;
    this.ringTail = 0;

    if (this.isRecording) {
      this.currentTakeId += 1;
      this.takeUndoCaptured = false;
    }

    this.runLookaheadTick();
    this.schedulerTimer = window.setInterval(() => {
      this.runLookaheadTick();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.activeTimeouts.forEach((item) => window.clearTimeout(item.id));
    this.activeTimeouts.clear();

    if (this.synthNode) {
      this.activeGrooveNotes.forEach((midi) => {
        if (!this.pendingNotes.has(midi) && !this.isMidiHeldRemotely(midi)) {
          this.synthNode?.port.postMessage({ type: "noteOff", midi });
        }
      });
    }
    this.activeGrooveNotes.clear();
    this.ringHead = 0;
    this.ringTail = 0;
  }

  private runLookaheadTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isPlaying || this.status !== "ready") return;

    const plan = computeLookaheadWindow({
      nextGridStepTime: this.nextGridStepTime,
      currentTime: ctx.currentTime,
      lookaheadSeconds: LOOKAHEAD_SECONDS,
      bpm: this.bpm,
      swingPercent: this.swing,
      startTapeStep: this.schedulerTapeStep,
      patternLength: this.patternLength,
    });

    this.nextGridStepTime = plan.nextGridStepTime;
    this.schedulerTapeStep = plan.nextTapeStep;

    for (let i = 0; i < plan.events.length; i++) {
      const evt = plan.events[i];
      if (!evt) continue;
      this.anchorGridTime = evt.gridTime;
      this.anchorTapeStep = evt.tapeStep;
      this.scheduleStep(evt);
    }
  }

  private scheduleSynthTrigger(
    notes: readonly number[],
    velocity: number,
    onTime: number,
    durationSec: number
  ): void {
    const ctx = this.ctx;
    if (!ctx || notes.length === 0) return;

    const delayMs = Math.max(0, (onTime - ctx.currentTime) * 1000);
    const gateMs = Math.max(45, durationSec * 1000);

    this.scheduleWorkletTimeout(delayMs, () => {
      if (!this.isPlaying || !this.synthNode) return;
      for (let i = 0; i < notes.length; i++) {
        const midi = notes[i];
        if (midi === undefined) continue;
        this.activeGrooveNotes.add(midi);
        this.synthNode.port.postMessage({
          type: "noteOn",
          midi,
          velocity,
        });
      }
    });

    this.scheduleWorkletTimeout(delayMs + gateMs, () => {
      if (!this.synthNode) return;
      for (let i = 0; i < notes.length; i++) {
        const midi = notes[i];
        if (midi === undefined) continue;
        this.activeGrooveNotes.delete(midi);
        if (!this.pendingNotes.has(midi) && !this.isMidiHeldRemotely(midi)) {
          this.synthNode.port.postMessage({ type: "noteOff", midi });
        }
      }
    });
  }

  private scheduleStep(evt: ScheduledStepEvent): void {
    const drums = this.drumEngine;
    if (!drums) return;

    const stepDur = stepDurationSeconds(this.bpm);

    // 1. Sample-accurate 6-track analog drum hits with swing
    for (const voice of DRUM_LANE_ORDER) {
      const cell = this.drumLanes[voice][evt.patternStep];
      if (cell && cell.active && cell.velocity > 0) {
        const boostedVel = cell.accent
          ? Math.min(1, cell.velocity * 1.12)
          : cell.velocity;
        drums.trigger(voice, evt.playTime, boostedVel);
      }
    }

    // Track up to 12 triggered notes into pre-allocated visual sync slot
    const slot = this.visualRing[this.ringHead];
    let loopCount = 0;
    let demoLeadNote: number | null = null;

    // 2. Polyphonic SYNTH sequencer lane
    const synthCell = this.synthSteps[evt.patternStep];
    if (
      this.demoSynthEnabled &&
      synthCell &&
      synthCell.active &&
      synthCell.notes.length > 0
    ) {
      const gateSec = Math.max(0.06, synthCell.gateSteps * stepDur);
      this.scheduleSynthTrigger(
        synthCell.notes,
        synthCell.velocity,
        evt.playTime,
        gateSec
      );
      demoLeadNote = synthCell.notes[synthCell.notes.length - 1] ?? null;

      if (slot) {
        for (
          let i = 0;
          i < synthCell.notes.length && loopCount < MAX_SLOT_LOOP_NOTES;
          i++
        ) {
          const midi = synthCell.notes[i];
          if (midi !== undefined) {
            slot.loopNotes[loopCount] = midi;
            loopCount += 1;
          }
        }
      }
    }

    // 3. 4-Track Quantized Tape Looper playback
    const tapeEvents = getTapeEventsForStep(this.tapeTracks, evt.tapeStep);
    for (let i = 0; i < tapeEvents.length; i++) {
      const item = tapeEvents[i];
      if (!item) continue;
      const startTime = evt.playTime + item.offsetSteps * stepDur;
      const gateSec = Math.max(0.06, item.event.durationSteps * stepDur);
      this.scheduleSynthTrigger(
        [item.event.midi],
        item.event.velocity,
        startTime,
        gateSec
      );
      if (slot && loopCount < MAX_SLOT_LOOP_NOTES) {
        slot.loopNotes[loopCount] = item.event.midi;
        loopCount += 1;
      }
    }

    // 4. Push cue into pre-allocated ring buffer for 3D OLED/LED lockstep sync
    if (slot) {
      slot.dueTime = evt.playTime;
      slot.step = evt.patternStep;
      slot.tapeStep = evt.tapeStep;
      slot.demoNote = demoLeadNote;
      slot.loopNoteCount = loopCount;
      this.ringHead = (this.ringHead + 1) % RING_BUFFER_SIZE;
      if (this.ringHead === this.ringTail) {
        this.ringTail = (this.ringTail + 1) % RING_BUFFER_SIZE;
      }
    }
  }

  private scheduleWorkletTimeout(delayMs: number, fn: () => void): void {
    const handle: ScheduledNoteTimeout = { id: 0 };
    handle.id = window.setTimeout(() => {
      this.activeTimeouts.delete(handle);
      fn();
    }, delayMs);
    this.activeTimeouts.add(handle);
  }

  /**
   * Drains due step-sync events inside R3F useFrame with zero allocations.
   */
  public drainVisualSync(): VisualSyncFrame | null {
    const ctx = this.ctx;
    if (!ctx || this.ringHead === this.ringTail) return null;

    const now = ctx.currentTime + 0.008;
    let updated = false;

    while (this.ringTail !== this.ringHead) {
      const evt = this.visualRing[this.ringTail];
      if (!evt || evt.dueTime > now) break;
      this.latestSyncOut.step = evt.step;
      this.latestSyncOut.tapeStep = evt.tapeStep;
      this.latestSyncOut.demoNote = evt.demoNote;
      this.latestSyncOut.loopNoteCount = evt.loopNoteCount;
      for (let i = 0; i < evt.loopNoteCount; i++) {
        this.latestSyncOut.loopNotes[i] = evt.loopNotes[i] ?? 0;
      }
      this.ringTail = (this.ringTail + 1) % RING_BUFFER_SIZE;
      updated = true;
    }

    return updated ? this.latestSyncOut : null;
  }

  public setFoleyMuted(muted: boolean): void {
    this.foleyMuted = muted;
    this.foleyEngine?.setMuted(muted);
  }

  public triggerFoleyKeyDown(velocity = 0.85): void {
    this.foleyEngine?.playKeyDown(velocity);
  }

  public triggerFoleyKeyUp(): void {
    this.foleyEngine?.playKeyUp();
  }

  public triggerFoleyDetent(): void {
    this.foleyEngine?.playEncoderDetent();
  }

  public triggerFoleySwitch(): void {
    this.foleyEngine?.playSwitchSnap();
  }

  public triggerFoleyTapeScrub(direction: -1 | 1): void {
    this.foleyEngine?.playTapeScrub(direction);
  }

  public triggerFoleyShutter(): void {
    this.foleyEngine?.playCameraShutter();
  }

  private handleWavChunkMessage(msg: WavChunkMessage | undefined): void {
    if (!msg || msg.type !== "chunk" || !this.wavCaptureActive) return;
    if (msg.frames > 0 && msg.left.length > 0 && msg.right.length > 0) {
      this.wavChunksL.push(msg.left);
      this.wavChunksR.push(msg.right);
    }

    const sampleRate = this.ctx?.sampleRate ?? 48000;
    const elapsedSec = msg.totalFrames / sampleRate;
    useExportStore.getState().updateWavProgress(elapsedSec, msg.peak);

    if (msg.done) {
      this.finalizeWavCapture(sampleRate);
    }
  }

  private finalizeWavCapture(sampleRate: number): void {
    const mode = this.wavCaptureMode;
    const targetFrames = this.wavTargetFrames;
    const filename = this.wavPendingFilename;
    const chunksL = this.wavChunksL;
    const chunksR = this.wavChunksR;

    // Release chunk references immediately so GC can reclaim Float32 buffers
    this.wavChunksL = [];
    this.wavChunksR = [];
    this.wavCaptureActive = false;
    this.wavCaptureMode = "idle";
    this.wavTargetFrames = 0;

    try {
      const exactFrames = mode === "live" ? undefined : targetFrames;
      const wavBuffer = encodeStereoWavPcm16(
        chunksL,
        chunksR,
        sampleRate,
        exactFrames
      );
      if (wavBuffer.byteLength > 44) {
        triggerBlobDownload(
          new Blob([wavBuffer], { type: "audio/wav" }),
          filename
        );
        useJamStore.getState().showHudToast("WAV EXPORTED", filename);
      }
    } finally {
      useExportStore.getState().resetWavStatus();
    }
  }

  public async startWavLoopBounce(bars: 4 | 8): Promise<boolean> {
    await this.unlock();
    const ctx = this.ctx;
    const captureNode = this.wavCaptureNode;
    if (!ctx || !captureNode || this.status !== "ready") {
      return false;
    }

    if (this.wavCaptureActive) {
      this.wavChunksL = [];
      this.wavChunksR = [];
      this.wavCaptureActive = false;
      captureNode.port.postMessage({ type: "stop" });
    }

    const patchName = getPatchDefinition(this.patchIndex).name;
    const targetFrames = calculateLoopFrameCount(bars, this.bpm, ctx.sampleRate);
    const targetSec = targetFrames / ctx.sampleRate;

    this.wavCaptureMode = bars === 4 ? "loop-4" : "loop-8";
    this.wavTargetFrames = targetFrames;
    this.wavPendingFilename = formatWavFilename(this.bpm, patchName, `${bars}bar`);
    this.wavChunksL = [];
    this.wavChunksR = [];
    this.wavCaptureActive = true;

    useExportStore.getState().startWavStatus(this.wavCaptureMode, targetSec);

    // Align transport & scheduler cleanly onto downbeat step 0
    const synthStore = useSynthStore.getState();
    synthStore.syncStepFromAudio(0, null, 0, []);
    if (!synthStore.isPlaying) {
      synthStore.playTransport();
    }
    this.syncTransportPhase({
      isPlaying: true,
      bpm: this.bpm,
      nextTapeStep: 0,
      delaySeconds: 0.008,
      forceResync: true,
    });

    captureNode.port.postMessage({
      type: "start",
      maxFrames: targetFrames,
    });
    return true;
  }

  public async startWavLiveCapture(): Promise<boolean> {
    await this.unlock();
    const ctx = this.ctx;
    const captureNode = this.wavCaptureNode;
    if (!ctx || !captureNode || this.status !== "ready") {
      return false;
    }

    if (this.wavCaptureActive) {
      this.stopWavLiveCapture();
      return false;
    }

    const patchName = getPatchDefinition(this.patchIndex).name;
    const maxFrames = Math.round(MAX_LIVE_CAPTURE_SECONDS * ctx.sampleRate);

    this.wavCaptureMode = "live";
    this.wavTargetFrames = maxFrames;
    this.wavPendingFilename = formatWavFilename(this.bpm, patchName, "live");
    this.wavChunksL = [];
    this.wavChunksR = [];
    this.wavCaptureActive = true;

    useExportStore
      .getState()
      .startWavStatus("live", MAX_LIVE_CAPTURE_SECONDS);

    captureNode.port.postMessage({
      type: "start",
      maxFrames,
    });
    return true;
  }

  public stopWavLiveCapture(): void {
    if (!this.wavCaptureActive || !this.wavCaptureNode) return;
    this.wavCaptureNode.port.postMessage({ type: "stop" });
  }

  public copyTimeDomainData(target: Float32Array<ArrayBuffer>): number {
    if (!this.fxChain || this.status !== "ready") {
      target.fill(0);
      return 0;
    }
    return this.fxChain.copyTimeDomainData(target);
  }

  public copyFrequencyData(target: Uint8Array<ArrayBuffer>): void {
    if (!this.fxChain || this.status !== "ready") {
      target.fill(0);
      return;
    }
    this.fxChain.copyFrequencyData(target);
  }

  public dispose(): void {
    this.stopScheduler();
    this.wavChunksL = [];
    this.wavChunksR = [];
    this.wavCaptureActive = false;
    this.wavCaptureMode = "idle";
    useExportStore.getState().resetWavStatus();
    this.wavCaptureNode?.disconnect();
    this.wavSilentSink?.disconnect();
    this.synthNode?.disconnect();
    this.drumEngine?.dispose();
    this.foleyEngine?.dispose();
    this.fxChain?.dispose();
    if (this.ctx && this.ctx.state !== "closed") {
      void this.ctx.close();
    }
    this.wavCaptureNode = null;
    this.wavSilentSink = null;
    this.synthNode = null;
    this.drumEngine = null;
    this.foleyEngine = null;
    this.fxChain = null;
    this.ctx = null;
    this.initPromise = null;
    this.setStatus("standby");
  }
}

let singletonEngine: ChronoDeckAudioEngine | null = null;

export function getAudioEngine(): ChronoDeckAudioEngine {
  if (!singletonEngine) {
    singletonEngine = new ChronoDeckAudioEngine();
  }
  return singletonEngine;
}
